import { setTimeout as delay } from 'node:timers/promises';
import { RateLimitError } from './errors.js';
import type { Progress } from './types.js';

export interface Limits {
  perSecond: number;
  perMinute: number;
  perHour: number;
}
const defaults: Record<string, Limits> = {
  invoiceMetadata: { perSecond: 8, perMinute: 16, perHour: 20 },
  invoiceDownload: { perSecond: 8, perMinute: 16, perHour: 64 },
  other: { perSecond: 10, perMinute: 30, perHour: 120 },
  anonymous: { perSecond: 60, perMinute: -1, perHour: -1 },
};
interface Queue {
  history: number[];
  blockedUntil: number;
}
export interface QueueOptions {
  maxWaitMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onProgress?: (event: Progress) => void;
}

/** Sliding windows permit bursts; only exhausted groups wait. One queue per client. */
export class RequestQueue {
  private limits = { ...defaults };
  private queues = new Map<string, Queue>();
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly maxWait: number;
  constructor(private options: QueueOptions = {}) {
    this.now = options.now ?? Date.now;
    this.sleep =
      options.sleep ??
      (async (ms, signal) => {
        await delay(ms, undefined, { signal });
      });
    this.maxWait = options.maxWaitMs ?? 60000;
  }
  configure(limits: Record<string, Limits>): void {
    for (const [group, value] of Object.entries(limits)) {
      if (
        ['perSecond', 'perMinute', 'perHour'].every(
          (k) => Number.isInteger(value[k as keyof Limits]) && value[k as keyof Limits] >= -1,
        )
      ) {
        this.limits[group] = value;
      }
    }
  }
  block(group: string, milliseconds: number): void {
    this.state(group).blockedUntil = Math.max(
      this.state(group).blockedUntil,
      this.now() + milliseconds,
    );
  }
  private state(group: string): Queue {
    if (!this.queues.has(group)) this.queues.set(group, { history: [], blockedUntil: 0 });
    return this.queues.get(group)!;
  }
  async acquire(group: string, signal?: AbortSignal): Promise<void> {
    const started = this.now();
    for (;;) {
      signal?.throwIfAborted();
      const now = this.now();
      const groups = [group, 'global'];
      let wait = 0;
      for (const name of groups) {
        const state = this.state(name);
        state.history = state.history.filter((t) => t > now - 3600000);
        wait = Math.max(wait, state.blockedUntil - now);
        const limits = this.limits[name];
        if (!limits) continue;
        for (const [window, count] of [
          [1000, limits.perSecond],
          [60000, limits.perMinute],
          [3600000, limits.perHour],
        ]) {
          if (count < 0) continue;
          if (count === 0) {
            wait = Math.max(wait, 3600000);
            continue;
          }
          const recent = state.history.filter((t) => t > now - window);
          if (recent.length >= count)
            wait = Math.max(wait, recent[recent.length - count] + window - now + 1);
        }
      }
      if (wait <= 0) {
        for (const name of groups) this.state(name).history.push(now);
        return;
      }
      if (this.now() - started + wait > this.maxWait) throw new RateLimitError(group, wait);
      this.options.onProgress?.({ phase: 'waiting', group, waitMs: wait });
      await this.sleep(wait, signal);
    }
  }
}

export function retryAfter(value: string | null, now = Date.now()): number {
  if (!value) return 1000;
  if (/^\d+(\.\d+)?$/.test(value)) return Math.ceil(Number(value) * 1000);
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - now) : 1000;
}
