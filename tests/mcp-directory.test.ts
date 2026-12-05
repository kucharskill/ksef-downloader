import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { number, xml } from './helpers.js';

const tools = ['download_invoice_xml', 'export_invoices'] as const;
const query = { from: '2026-10-01', to: '2026-10-17', formats: ['md'] };
const input = (tool: string) => (tool === 'export_invoices' ? query : { number });

describe('MCP output directories across working directories', () => {
  let root: string;
  let temporary: string;
  let workingDirectories: string[];
  const clients: Client[] = [];

  beforeAll(async () => {
    const testsRoot = fileURLToPath(new URL('../.tmp/mcp-tests/', import.meta.url));
    await mkdir(testsRoot, { recursive: true });
    root = await mkdtemp(join(testsRoot, 'run-'));
    temporary = join(root, 'system-temp');
    workingDirectories = [join(root, 'cwd-a'), join(root, 'cwd-b')];
    await Promise.all([temporary, ...workingDirectories].map((path) => mkdir(path)));
    for (const cwd of workingDirectories) {
      const client = new Client({ name: 'directory-test', version: '1.0.0' });
      clients.push(client);
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [
            '--import',
            import.meta.resolve('tsx'),
            fileURLToPath(new URL('./fixtures/mcp-server.ts', import.meta.url)),
          ],
          cwd,
          env: { TMPDIR: temporary, TMP: temporary, TEMP: temporary },
        }),
      );
    }
  }, 30000);

  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
    if (root) await rm(root, { recursive: true, force: true });
  });

  it.each(tools)(
    '%s defaults to distinct operation folders and resumes across cwd',
    async (tool) => {
      const directories = [];
      for (const client of clients) {
        const result = await client.callTool({ name: tool, arguments: input(tool) });
        expect(result.isError).not.toBe(true);
        const data = result.structuredContent as Record<string, unknown>;
        const directory = data.directory as string;
        expect(isAbsolute(directory)).toBe(true);
        expect(directory.startsWith(join(temporary, 'ksef-downloader', 'operation-'))).toBe(true);
        directories.push(directory);
        const path = join(directory, `${number}.xml`);
        expect(await readFile(path)).toEqual(xml);
        if (tool === 'export_invoices') {
          expect(data).toMatchObject({
            complete: true,
            downloaded: 1,
            files: [path, join(directory, `${number}.md`)],
          });
        } else expect(data).toMatchObject({ path, bytes: xml.length });
      }
      expect(directories[0]).not.toBe(directories[1]);
      const resumed = await clients[1].callTool({
        name: tool,
        arguments: { ...input(tool), directory: directories[0] },
      });
      expect(resumed.isError).not.toBe(true);
      expect((resumed.structuredContent as Record<string, unknown>).directory).toBe(directories[0]);
      if (tool === 'export_invoices')
        expect(resumed.structuredContent).toMatchObject({
          complete: true,
          downloaded: 0,
          reused: 1,
        });
      for (const cwd of workingDirectories) expect(await readdir(cwd)).toEqual([]);
    },
  );

  it.each(tools)(
    '%s accepts an explicit absolute directory and preserves conflicting XML',
    async (tool) => {
      const directory = join(root, tool);
      const first = await clients[0].callTool({
        name: tool,
        arguments: { ...input(tool), directory },
      });
      expect(first.isError).not.toBe(true);
      expect((first.structuredContent as Record<string, unknown>).directory).toBe(directory);
      const path = join(directory, `${number}.xml`);
      await writeFile(path, 'keep this existing file');
      const conflict = await clients[1].callTool({
        name: tool,
        arguments: { ...input(tool), directory },
      });
      if (tool === 'export_invoices')
        expect(conflict.structuredContent).toMatchObject({
          directory,
          complete: false,
          failedInvoice: number,
        });
      else expect(conflict.isError).toBe(true);
      expect(await readFile(path, 'utf8')).toBe('keep this existing file');
    },
  );

  it.each(tools)('%s rejects relative directories in either cwd', async (tool) => {
    const relative = ['', '.', 'invoices', '../invoices'];
    if (process.platform === 'win32') relative.push('C:invoices', '\\invoices', '/invoices');
    for (const client of clients) {
      for (const directory of relative) {
        const result = await client.callTool({
          name: tool,
          arguments: { ...input(tool), directory },
        });
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toContain('absolute path');
      }
    }
    for (const cwd of workingDirectories) expect(await readdir(cwd)).toEqual([]);
  });
});
