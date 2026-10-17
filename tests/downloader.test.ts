import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KsefClient } from '../src/client.js';
import { KsefDownloader } from '../src/downloader.js';
import { RateLimitError } from '../src/errors.js';
import { writeNewFile } from '../src/files.js';
import { metadata, number, xml } from './helpers.js';

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'ksef-test-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});
const query = () => ({ from: '2026-10-01', to: '2026-10-17', directory });
function setup() {
  const client = {
    list: vi.fn(async () => [metadata]),
    download: vi.fn(async () => ({ xml, hash: metadata.invoiceHash })),
  };
  return { client, downloader: new KsefDownloader(client as unknown as KsefClient) };
}
describe('export', () => {
  it('always stores original XML and creates MD without a manifest', async () => {
    const { downloader } = setup();
    const result = await downloader.export({ ...query(), formats: ['md'] });
    expect(result.complete).toBe(true);
    expect(result.downloaded).toBe(1);
    expect((await readdir(directory)).sort()).toEqual([`${number}.md`, `${number}.xml`]);
    expect(await readFile(join(directory, `${number}.xml`))).toEqual(xml);
  });
  it('resumes existing XML only after hash verification', async () => {
    const { client, downloader } = setup();
    await writeFile(join(directory, `${number}.xml`), xml);
    const result = await downloader.export(query());
    expect(result.complete).toBe(true);
    expect(result.reused).toBe(1);
    expect(client.download).not.toHaveBeenCalled();
  });
  it('preserves a corrupted existing file and returns a partial result', async () => {
    const { downloader } = setup();
    await writeFile(join(directory, `${number}.xml`), 'corrupt');
    const result = await downloader.export(query());
    expect(result.complete).toBe(false);
    expect(result.failedInvoice).toBe(number);
    expect(await readFile(join(directory, `${number}.xml`), 'utf8')).toBe('corrupt');
  });
  it('reports limits as resumable information', async () => {
    const { client, downloader } = setup();
    client.list.mockRejectedValue(new RateLimitError('invoiceMetadata', 3600000));
    const result = await downloader.export(query());
    expect(result.complete).toBe(false);
    expect(result.retryAfterMs).toBe(3600000);
  });
  it('validates formats before downloading', async () => {
    await expect(setup().downloader.export({ ...query(), formats: ['pdf'] })).rejects.toThrow(
      'renderer',
    );
  });
  it('uses a supplied PDF renderer and never overwrites an existing PDF', async () => {
    const { client } = setup();
    const downloader = new KsefDownloader(client as unknown as KsefClient, {
      pdf: async () => Buffer.from('%PDF-test'),
    });
    expect((await downloader.export({ ...query(), formats: ['pdf'] })).complete).toBe(true);
    expect((await downloader.export({ ...query(), formats: ['pdf'] })).error).toContain(
      'source metadata',
    );
  });
  it('publishes files atomically and refuses concurrent replacement', async () => {
    const path = join(directory, 'test');
    await writeNewFile(path, 'first');
    await expect(writeNewFile(path, 'second')).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await readFile(path, 'utf8')).toBe('first');
    expect(await readdir(directory)).toEqual(['test']);
  });
});
