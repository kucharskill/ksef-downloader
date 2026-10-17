import { describe, expect, it } from 'vitest';
import { RequestQueue, retryAfter } from '../src/rate-limit.js';
import { RateLimitError } from '../src/errors.js';

function clock(maxWaitMs = 60000) {
  let now = 0;
  const waits: number[] = [];
  const queue = new RequestQueue({
    maxWaitMs,
    now: () => now,
    sleep: async (ms) => {
      waits.push(ms);
      now += ms;
    },
  });
  return { queue, waits, now: () => now };
}

describe('RequestQueue', () => {
  it('allows a burst then waits only for the exhausted window', async () => {
    const { queue, waits } = clock();
    queue.configure({ invoiceDownload: { perSecond: 2, perMinute: 100, perHour: 1000 } });
    await queue.acquire('invoiceDownload');
    await queue.acquire('invoiceDownload');
    expect(waits).toEqual([]);
    await queue.acquire('invoiceDownload');
    expect(waits).toEqual([1001]);
  });
  it('honors minute and hour limits', async () => {
    const { queue, waits } = clock(4000000);
    queue.configure({ invoiceDownload: { perSecond: 99, perMinute: 1, perHour: 2 } });
    await queue.acquire('invoiceDownload');
    await queue.acquire('invoiceDownload');
    await queue.acquire('invoiceDownload');
    expect(waits).toEqual([60001, 3540000]);
  });
  it('blocks one group without slowing the other', async () => {
    const { queue, waits } = clock();
    queue.block('invoiceDownload', 58000);
    await queue.acquire('invoiceMetadata');
    expect(waits).toEqual([]);
    await queue.acquire('invoiceDownload');
    expect(waits).toEqual([58000]);
  });
  it('reports resumable delays instead of waiting beyond the configured budget', async () => {
    const { queue } = clock(1000);
    queue.block('invoiceDownload', 58000);
    await expect(queue.acquire('invoiceDownload')).rejects.toBeInstanceOf(RateLimitError);
  });
  it('applies the shared global window to different groups', async () => {
    const { queue, waits } = clock();
    queue.configure({ global: { perSecond: 1, perMinute: -1, perHour: -1 } });
    await queue.acquire('invoiceDownload');
    await queue.acquire('invoiceMetadata');
    expect(waits).toEqual([1001]);
  });
  it('handles cancellation before a request', async () => {
    await expect(clock().queue.acquire('other', AbortSignal.abort())).rejects.toThrow();
  });
  it('parses seconds, HTTP dates, missing and malformed Retry-After', () => {
    expect(retryAfter('58')).toBe(58000);
    expect(retryAfter('1.5')).toBe(1500);
    expect(retryAfter('Thu, 01 Jan 1970 00:01:00 GMT', 0)).toBe(60000);
    expect(retryAfter('Thu, 01 Jan 1970 00:00:00 GMT', 1000)).toBe(0);
    expect(retryAfter(null)).toBe(1000);
    expect(retryAfter('bad')).toBe(1000);
  });
});
