import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createMcpServer } from '../src/mcp.js';
import { RateLimitError } from '../src/errors.js';
import type { KsefClient } from '../src/client.js';
import { metadata, xml } from './helpers.js';

describe('MCP adapter', () => {
  it('exposes only download tools and calls the shared library', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ksef-mcp-'));
    const api = {
      list: vi.fn(async () => [metadata]),
      download: vi.fn(async () => ({ xml, hash: metadata.invoiceHash })),
    };
    const server = createMcpServer(api as unknown as KsefClient);
    const client = new Client({ name: 'test', version: '1.0.0' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    await client.connect(b);
    try {
      const metadata = JSON.parse(await readFile('package.json', 'utf8'));
      expect(client.getServerVersion()?.version).toBe(metadata.version);
      expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
        'download_invoice_xml',
        'export_invoices',
        'list_invoices',
      ]);
      const listed = await client.callTool({
        name: 'list_invoices',
        arguments: { from: '2026-10-01', to: '2026-10-17' },
      });
      expect(listed.isError).not.toBe(true);
      const exported = await client.callTool({
        name: 'export_invoices',
        arguments: { from: '2026-10-01', to: '2026-10-17', directory, formats: ['md'] },
      });
      expect(exported.structuredContent).toMatchObject({
        directory,
        complete: true,
        downloaded: 1,
      });
      api.list.mockRejectedValueOnce(new RateLimitError('invoiceMetadata', 3600000));
      const limited = await client.callTool({
        name: 'export_invoices',
        arguments: { from: '2026-10-01', to: '2026-10-17', directory },
      });
      expect(limited.structuredContent).toMatchObject({
        directory,
        complete: false,
        retryAfterMs: 3600000,
      });
      const resumed = await client.callTool({
        name: 'export_invoices',
        arguments: {
          from: '2026-10-01',
          to: '2026-10-17',
          directory: (limited.structuredContent as Record<string, unknown>).directory,
        },
      });
      expect(resumed.structuredContent).toMatchObject({ directory, complete: true, reused: 1 });
    } finally {
      await client.close();
      await server.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
