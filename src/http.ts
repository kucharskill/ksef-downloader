import { KsefError, RateLimitError } from './errors.js';
import { RequestQueue, retryAfter } from './rate-limit.js';
import type { Fetch } from './types.js';

export class KsefHttp {
  constructor(
    readonly baseUrl: string,
    readonly queue: RequestQueue,
    private fetcher: Fetch = fetch,
  ) {}
  async request(
    path: string,
    init: RequestInit = {},
    group = 'other',
    token?: string,
  ): Promise<Response> {
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.queue.acquire(group, init.signal ?? undefined);
      const headers = new Headers(init.headers);
      if (!headers.has('Accept')) headers.set('Accept', 'application/json');
      if (init.body && !headers.has('Content-Type'))
        headers.set('Content-Type', 'application/json');
      if (token) headers.set('Authorization', `Bearer ${token}`);
      const response = await this.fetcher(this.baseUrl + path, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(30000),
        redirect: 'error',
        headers,
      });
      if (response.status === 429) {
        const wait = retryAfter(response.headers.get('Retry-After'));
        await response.body?.cancel();
        this.queue.block(group, wait);
        if (attempt === 3) throw new RateLimitError(group, wait);
        continue;
      }
      if (!response.ok) {
        // API messages can include identifiers; credentials and raw headers are never logged.
        throw new KsefError(
          `KSeF ${init.method ?? 'GET'} ${path.split('?')[0]} returned HTTP ${response.status}`,
          response.status,
        );
      }
      return response;
    }
    throw new KsefError('KSeF request did not finish');
  }
}
