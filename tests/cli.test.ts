import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { number, xml } from './helpers.js';
import { testDirectory } from './temp.js';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const fixture = fileURLToPath(new URL('./fixtures/cli.ts', import.meta.url));
const source = fileURLToPath(new URL('./fixtures/invoice.xml', import.meta.url));
const selection = ['--from', '2026-10-01', '--to', '2026-10-17'];
let root: string;
let temporary: string;
let workingDirectories: string[];
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^KSEF_|^FIXTURE_/.test(key)),
);

function command(args: string[], cwd = workingDirectories[0], fake = false, extra = {}) {
  return run(
    process.execPath,
    ['--import', import.meta.resolve('tsx'), fake ? fixture : cli, ...args],
    {
      cwd,
      env: {
        ...cleanEnv,
        NODE_OPTIONS: '--disable-warning=ExperimentalWarning',
        TMPDIR: temporary,
        TMP: temporary,
        TEMP: temporary,
        ...extra,
      },
      timeout: 30000,
    },
  );
}

beforeAll(async () => {
  root = await testDirectory('cli-');
  temporary = join(root, 'system-temp');
  workingDirectories = [join(root, 'cwd-a'), join(root, 'cwd-b')];
  await Promise.all([temporary, ...workingDirectories].map((path) => mkdir(path)));
});
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

describe('CLI', () => {
  it('reports the package version without credentials', async () => {
    const metadata = JSON.parse(
      await readFile(new URL('../package.json', import.meta.url), 'utf8'),
    );
    expect((await command(['--version'])).stdout.trim()).toBe(metadata.version);
  });
  it('documents commands, configuration, defaults, resuming and exit codes', async () => {
    const { stdout } = await command(['--help']);
    for (const text of [
      'list',
      'download',
      'get',
      'render',
      'auth-check',
      'KSEF_KEY_PASSWORD',
      'system temp',
      'Resume',
      'Exit codes:',
    ])
      expect(stdout).toContain(text);
    expect(stdout).not.toContain('mcp');
  });
  it.each(['list', 'download', 'get', 'render', 'auth-check'])(
    '%s has command help',
    async (name) => {
      expect((await command([name, '--help'])).stdout).toContain('Usage:');
    },
  );
  it('rejects the retired server entry point', async () => {
    await expect(command(['mcp'])).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("unknown command 'mcp'"),
    });
  });
  it('rejects Bun before loading commands or an environment file', async () => {
    const script = `Object.defineProperty(process.versions, 'bun', {value:'test'}); await import(${JSON.stringify(new URL('../src/cli.ts', import.meta.url).href)});`;
    await expect(
      run(process.execPath, [
        '--import',
        import.meta.resolve('tsx'),
        '--input-type=module',
        '-e',
        script,
      ]),
    ).rejects.toMatchObject({
      code: 1,
      stdout: '',
      stderr: expect.stringContaining('Bun is not supported'),
    });
  });
  it.each(['md', 'pdf'])(
    'renders local %s without login and preserves existing files',
    async (format) => {
      const path = join(root, `view.${format}`);
      expect(
        (await command(['render', source, '--out', path, '--format', format])).stdout.trim(),
      ).toBe(path);
      const data = await readFile(path);
      expect(data.toString()).toContain(format === 'md' ? 'Usługa testowa' : '%PDF-');
      await expect(
        command(['render', source, '--out', path, '--format', format]),
      ).rejects.toMatchObject({ code: 1 });
      expect(await readFile(path)).toEqual(data);
    },
  );
  it.each([
    ['render', source, '--out', 'unused', '--format', 'docx'],
    ['download', ...selection, '--formats', ''],
    ['download', ...selection, '--subject', 'unknown'],
    ['download', ...selection, '--seller-nip', '123'],
    ['download', '--from', '2026-10-30', '--to', '2026-10-01'],
    ['get', '../escaped'],
    ['get', number.slice(0, -2) + 'GH'],
  ])('rejects invalid arguments before authentication: %j', async (...args) => {
    await expect(command(args)).rejects.toMatchObject({ code: 1 });
  });
  it('does not expose credential values in configuration errors', async () => {
    try {
      await command(['auth-check'], undefined, false, { KSEF_KEY_PASSWORD: 'private-test-value' });
      throw new Error('Expected failure');
    } catch (error) {
      expect(error).toMatchObject({
        code: 1,
        stderr: expect.stringContaining('Invalid environment'),
      });
      expect((error as { stderr: string }).stderr).not.toContain('private-test-value');
    }
  });
  it.each(['cost', 'sales', 'Subject1', 'Subject2', 'Subject3', 'SubjectAuthorized'])(
    'passes subject %s and filters to the client',
    async (subject) => {
      const { stdout } = await command(
        [
          'list',
          ...selection,
          '--subject',
          subject,
          '--seller-nip',
          '5261040828',
          '--invoice-number',
          'TEST/10/2026',
          '--date-type',
          'Invoicing',
        ],
        undefined,
        true,
      );
      expect(JSON.parse(stdout)[0].query).toMatchObject({
        subject: subject === 'cost' ? 'Subject2' : subject === 'sales' ? 'Subject1' : subject,
        sellerNip: '5261040828',
        invoiceNumber: 'TEST/10/2026',
        dateType: 'Invoicing',
      });
    },
  );
  it('checks authentication through the same command path', async () => {
    expect((await command(['auth-check'], undefined, true)).stdout.trim()).toBe(
      'Authentication successful',
    );
  });
});

describe('CLI downloads from different working directories', () => {
  const args = (name: string) =>
    name === 'download' ? ['download', ...selection, '--formats', 'md,pdf'] : ['get', number];
  it.each(['download', 'get'])(
    '%s uses distinct temp folders and resumes across cwd',
    async (name) => {
      const directories = [];
      for (const cwd of workingDirectories) {
        const { stdout, stderr } = await command(args(name), cwd, true);
        expect(stderr).toBe('');
        const result = JSON.parse(stdout);
        expect(isAbsolute(result.directory)).toBe(true);
        expect(result.directory.startsWith(join(temporary, 'ksef-downloader', 'operation-'))).toBe(
          true,
        );
        expect(await readFile(join(result.directory, `${number}.xml`))).toEqual(xml);
        if (name === 'download') {
          expect(result).toMatchObject({ complete: true, downloaded: 1, processed: 1 });
          expect(result.files).toHaveLength(3);
        } else
          expect(result).toMatchObject({
            bytes: xml.length,
            path: join(result.directory, `${number}.xml`),
          });
        directories.push(result.directory);
      }
      expect(directories[0]).not.toBe(directories[1]);
      const resumed = JSON.parse(
        (await command([...args(name), '--out', directories[0]], workingDirectories[1], true))
          .stdout,
      );
      expect(resumed.directory).toBe(directories[0]);
      if (name === 'download')
        expect(resumed).toMatchObject({ complete: true, downloaded: 0, reused: 1 });
      for (const cwd of workingDirectories) expect(await readdir(cwd)).toEqual([]);
    },
  );
  it.each(['download', 'get'])('%s preserves conflicting XML', async (name) => {
    const directory = join(root, name);
    await command([...args(name), '--out', directory], undefined, true);
    const path = join(directory, `${number}.xml`);
    await writeFile(path, 'keep this file');
    await expect(
      command([...args(name), '--out', directory], workingDirectories[1], true),
    ).rejects.toMatchObject({ code: name === 'download' ? 2 : 1 });
    expect(await readFile(path, 'utf8')).toBe('keep this file');
  });
  it('returns an absolute directory and retry delay on partial export', async () => {
    try {
      await command(['download', ...selection], undefined, true, { FIXTURE_FAILURE: '1' });
      throw new Error('Expected partial export');
    } catch (error) {
      expect(error).toMatchObject({ code: 2, stderr: '' });
      const data = JSON.parse((error as { stdout: string }).stdout);
      expect(data).toMatchObject({ complete: false, failedInvoice: number, retryAfterMs: 90000 });
      expect(isAbsolute(data.directory)).toBe(true);
    }
  });
  it('resolves an explicitly relative output directory against the caller cwd', async () => {
    const cwd = join(root, 'relative-test');
    await mkdir(cwd);
    const data = JSON.parse(
      (await command(['get', number, '--out', 'invoices'], cwd, true)).stdout,
    );
    expect(data.directory).toBe(join(cwd, 'invoices'));
  });
});
