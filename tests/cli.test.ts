import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
const run = promisify(execFile);

describe('CLI adapter', () => {
  it('reports the package version', async () => {
    const metadata = JSON.parse(await readFile('package.json', 'utf8'));
    const { stdout } = await run(process.execPath, ['--import', 'tsx', 'src/cli.ts', '--version']);
    expect(stdout.trim()).toBe(metadata.version);
  });
  it('provides a short command with download, render and MCP subcommands', async () => {
    const { stdout } = await run(process.execPath, ['--import', 'tsx', 'src/cli.ts', '--help']);
    expect(stdout).toContain('download');
    expect(stdout).toContain('render');
    expect(stdout).toContain('mcp');
  });
  it('renders local Markdown without certificate settings', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ksef-cli-'));
    try {
      const path = join(directory, 'invoice.md');
      await run(process.execPath, [
        '--import',
        'tsx',
        'src/cli.ts',
        'render',
        'tests/fixtures/invoice.xml',
        '--out',
        path,
        '--format',
        'md',
      ]);
      expect(await readFile(path, 'utf8')).toContain('Usługa testowa');
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  it('rejects invalid formats before logging in', async () => {
    await expect(
      run(process.execPath, [
        '--import',
        'tsx',
        'src/cli.ts',
        'render',
        'tests/fixtures/invoice.xml',
        '--out',
        'unused',
        '--format',
        'docx',
      ]),
    ).rejects.toMatchObject({ code: 1 });
  });
});
