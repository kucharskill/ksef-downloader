import { rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { outputDirectory } from '../src/output.js';
import { testDirectory } from './temp.js';

let root: string | undefined;
afterEach(async () => {
  vi.unstubAllEnvs();
  if (root) await rm(root, { recursive: true, force: true });
  root = undefined;
});

describe('output directory selection', () => {
  it('creates distinct default directories under system temp', async () => {
    root = await testDirectory('outputs-');
    for (const name of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(name, root);
    const first = await outputDirectory();
    const second = await outputDirectory();
    expect(first.startsWith(join(root, 'ksef-downloader', 'operation-'))).toBe(true);
    expect(first).not.toBe(second);
  });
  it('resolves explicit paths and rejects an empty output', async () => {
    expect(await outputDirectory('invoices')).toBe(resolve('invoices'));
    await expect(outputDirectory(' ')).rejects.toThrow('must not be empty');
  });
  it('rejects a relative system temporary directory', async () => {
    for (const name of ['TEMP', 'TMP', 'TMPDIR']) vi.stubEnv(name, 'relative-temp');
    await expect(outputDirectory()).rejects.toThrow('absolute path');
  });
});
