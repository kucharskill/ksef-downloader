import { CertificateAuth } from './auth.js';
import { apiUrl, type Settings } from './config.js';
import { dateBoundary, iso } from './dates.js';
import { KsefError } from './errors.js';
import { KsefHttp } from './http.js';
import { RequestQueue, type Limits } from './rate-limit.js';
import type { Fetch, InvoiceMetadata, InvoiceQuery, Progress } from './types.js';

interface MetadataPage {
  invoices: InvoiceMetadata[];
  hasMore: boolean;
  isTruncated: boolean;
}
export interface ClientOptions {
  fetch?: Fetch;
  queue?: RequestQueue;
  token?: () => Promise<string>;
  onProgress?: (event: Progress) => void;
}

export class KsefClient {
  private readonly http: KsefHttp;
  private readonly token: () => Promise<string>;
  private readonly auth?: CertificateAuth;
  private ready?: Promise<void>;
  constructor(
    readonly settings: Settings,
    options: ClientOptions = {},
  ) {
    const queue =
      options.queue ??
      new RequestQueue({ maxWaitMs: settings.maxWaitMs, onProgress: options.onProgress });
    this.http = new KsefHttp(apiUrl(settings.environment), queue, options.fetch);
    if (options.token) this.token = options.token;
    else {
      this.auth = new CertificateAuth(settings, this.http);
      this.token = () => this.auth!.accessToken();
    }
  }
  /** Authenticate and load the effective limits for this KSeF account. */
  async connect(): Promise<void> {
    if (!this.ready)
      this.ready = this.initialize().catch((error) => {
        this.ready = undefined;
        throw error;
      });
    await this.ready;
  }
  private async initialize(): Promise<void> {
    const response = await this.authorized('/rate-limits');
    this.http.queue.configure((await response.json()) as Record<string, Limits>);
  }
  private async authorized(
    path: string,
    init: RequestInit = {},
    group = 'other',
  ): Promise<Response> {
    try {
      return await this.http.request(path, init, group, await this.token());
    } catch (error) {
      if (!(error instanceof KsefError) || error.status !== 401 || !this.auth) throw error;
      this.auth.invalidate();
      return this.http.request(path, init, group, await this.token());
    }
  }
  async list(query: InvoiceQuery, signal?: AbortSignal): Promise<InvoiceMetadata[]> {
    const start = dateBoundary(query.from),
      stop = dateBoundary(query.to, true);
    if (start > stop) throw new Error('from must not be later than to');
    await this.connect();
    const found = new Map<string, InvoiceMetadata>();
    for (let lower = start; ;) {
      const upper = Math.min(stop, lower + 90 * 86400000);
      await this.collect(query, lower, upper, found, signal);
      if (upper === stop) break;
      lower = upper;
    }
    return [...found.values()];
  }
  private async collect(
    query: InvoiceQuery,
    from: number,
    to: number,
    found: Map<string, InvoiceMetadata>,
    signal?: AbortSignal,
    depth = 0,
  ): Promise<void> {
    for (let page = 0; page <= 1000; page++) {
      const body = {
        subjectType: query.subject ?? 'Subject2',
        dateRange: { dateType: query.dateType ?? 'Issue', from: iso(from), to: iso(to) },
        ...(query.sellerNip ? { sellerNip: query.sellerNip } : {}),
        ...(query.invoiceNumber ? { invoiceNumber: query.invoiceNumber } : {}),
      };
      const response = await this.authorized(
        `/invoices/query/metadata?sortOrder=Asc&pageSize=250&pageOffset=${page}`,
        { method: 'POST', body: JSON.stringify(body), signal },
        'invoiceMetadata',
      );
      const data = (await response.json()) as MetadataPage;
      if (
        !Array.isArray(data.invoices) ||
        typeof data.hasMore !== 'boolean' ||
        typeof data.isTruncated !== 'boolean'
      ) {
        throw new KsefError('Unexpected KSeF metadata response; completeness cannot be confirmed');
      }
      for (const invoice of data.invoices) found.set(invoice.ksefNumber, invoice);
      if (data.isTruncated) {
        if (depth >= 48 || to - from <= 1)
          throw new KsefError('Too many invoices at one timestamp; use a bulk KSeF export');
        const middle = Math.floor((from + to) / 2);
        await this.collect(query, from, middle, found, signal, depth + 1);
        await this.collect(query, middle, to, found, signal, depth + 1);
        return;
      }
      if (!data.hasMore) return;
      if (!data.invoices.length) throw new KsefError('Empty KSeF page with hasMore=true');
    }
    throw new KsefError('KSeF pagination did not terminate');
  }
  async download(number: string, signal?: AbortSignal): Promise<{ xml: Buffer; hash?: string }> {
    if (!/^\d{10}-\d{8}-[A-Fa-f\d]{12}-[A-Fa-f\d]{2}$/.test(number))
      throw new Error('Invalid KSeF number');
    await this.connect();
    const response = await this.authorized(
      `/invoices/ksef/${number}`,
      { signal },
      'invoiceDownload',
    );
    return {
      xml: Buffer.from(await response.arrayBuffer()),
      hash: response.headers.get('x-ms-meta-hash') ?? undefined,
    };
  }
}
