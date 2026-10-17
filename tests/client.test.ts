import { describe, expect, it, vi } from 'vitest';
import { KsefClient } from '../src/client.js';
import { KsefHttp } from '../src/http.js';
import { RequestQueue } from '../src/rate-limit.js';
import { dateBoundary } from '../src/dates.js';
import { CertificateAuth } from '../src/auth.js';
import { json, metadata, number, settings, xml } from './helpers.js';

const page = (rows = [metadata], hasMore = false, isTruncated = false) =>
  json({ invoices: rows, hasMore, isTruncated });
function client(responses: Response[]) {
  const fetcher = vi.fn<typeof fetch>(async () => responses.shift()!);
  const instance = new KsefClient(settings, { fetch: fetcher, token: async () => 'test' });
  return { instance, fetcher };
}

describe('KsefClient', () => {
  it('reauthenticates once after an expired session is rejected', async () => {
    const token = vi
      .spyOn(CertificateAuth.prototype, 'accessToken')
      .mockResolvedValueOnce('expired')
      .mockResolvedValue('fresh');
    const invalidate = vi.spyOn(CertificateAuth.prototype, 'invalidate');
    try {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(json({}, 401))
        .mockResolvedValueOnce(json({}))
        .mockResolvedValueOnce(page());
      const instance = new KsefClient(settings, { fetch: fetcher });
      expect(await instance.list({ from: '2026-10-01', to: '2026-10-17' })).toHaveLength(1);
      expect(invalidate).toHaveBeenCalledOnce();
    } finally {
      token.mockRestore();
      invalidate.mockRestore();
    }
  });
  it('loads effective limits, follows pages and deduplicates results', async () => {
    const { instance, fetcher } = client([
      json({}),
      page([metadata], true),
      page([metadata, { ...metadata, ksefNumber: 'second' }]),
    ]);
    expect(await instance.list({ from: '2026-10-01', to: '2026-10-17' })).toHaveLength(2);
    expect(String(fetcher.mock.calls[2][0])).toContain('pageOffset=1');
  });
  it('splits long periods into <=90 days, preserving filter options', async () => {
    const { instance, fetcher } = client([json({}), page(), page(), page()]);
    await instance.list({
      from: '2026-04-01',
      to: '2026-10-17',
      sellerNip: '5261040828',
      dateType: 'PermanentStorage',
    });
    expect(fetcher).toHaveBeenCalledTimes(4);
    for (const call of fetcher.mock.calls.slice(1)) {
      const body = JSON.parse(call[1]?.body as string);
      expect(body.sellerNip).toBe('5261040828');
      expect(Date.parse(body.dateRange.to) - Date.parse(body.dateRange.from)).toBeLessThanOrEqual(
        90 * 86400000,
      );
    }
  });
  it('resolves truncation by querying overlapping halves', async () => {
    const { instance } = client([
      json({}),
      page([metadata], true, true),
      page(),
      page([{ ...metadata, ksefNumber: 'second' }]),
    ]);
    expect(await instance.list({ from: '2026-10-01', to: '2026-10-02' })).toHaveLength(2);
  });
  it('rejects malformed responses and empty incomplete pages', async () => {
    await expect(
      client([json({}), json({})]).instance.list({ from: '2026-10-01', to: '2026-10-02' }),
    ).rejects.toThrow('completeness');
    await expect(
      client([json({}), page([], true)]).instance.list({ from: '2026-10-01', to: '2026-10-02' }),
    ).rejects.toThrow('Empty');
  });
  it('downloads original bytes and their hash', async () => {
    const { instance } = client([
      json({}),
      new Response(xml, { headers: { 'x-ms-meta-hash': metadata.invoiceHash } }),
    ]);
    const result = await instance.download(number);
    expect(result.xml).toEqual(xml);
    expect(result.hash).toBe(metadata.invoiceHash);
    await expect(instance.download('../escape')).rejects.toThrow('Invalid');
  });
  it('validates date order before connecting', async () => {
    const { instance, fetcher } = client([]);
    await expect(instance.list({ from: '2026-10-20', to: '2026-10-01' })).rejects.toThrow('from');
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('HTTP and dates', () => {
  it('sends one XML content type, never a JSON/XML duplicate', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json({}));
    await new KsefHttp('https://example.test', new RequestQueue(), fetcher).request(
      '/auth',
      {
        method: 'POST',
        body: '<xml/>',
        headers: { 'Content-Type': 'application/xml' },
      },
      'other',
      'secret',
    );
    expect(new Headers(fetcher.mock.calls[0][1]?.headers).get('content-type')).toBe(
      'application/xml',
    );
  });
  it('respects Retry-After from a 429 response', async () => {
    let now = 0;
    const waits: number[] = [];
    const queue = new RequestQueue({
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms);
        now += ms;
      },
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({}, 429, { 'Retry-After': '58' }))
      .mockResolvedValueOnce(json({ ok: true }));
    expect((await new KsefHttp('https://test', queue, fetcher).request('/test')).ok).toBe(true);
    expect(waits).toEqual([58000]);
  });
  it('rejects HTTP errors without exposing response secrets', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response('secret', { status: 403 }));
    await expect(
      new KsefHttp('https://test', new RequestQueue(), fetcher).request('/test'),
    ).rejects.toThrow('HTTP 403');
  });
  it('uses Warsaw whole days, handles DST and requires explicit datetime offsets', () => {
    expect(new Date(dateBoundary('2026-04-01')).toISOString()).toBe('2026-03-31T22:00:00.000Z');
    expect(dateBoundary('2026-10-25', true) - dateBoundary('2026-10-25') + 1).toBe(25 * 3600000);
    expect(() => dateBoundary('2026-02-30')).toThrow();
    expect(() => dateBoundary('2026-10-01T10:00:00')).toThrow();
  });
});
