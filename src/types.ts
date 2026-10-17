export type Environment = 'test' | 'demo' | 'production';
export type Subject = 'Subject1' | 'Subject2' | 'Subject3' | 'SubjectAuthorized';
export type DateType = 'Issue' | 'Invoicing' | 'PermanentStorage';
export type OutputFormat = 'xml' | 'md' | 'pdf';

export interface InvoiceMetadata {
  ksefNumber: string;
  invoiceNumber: string;
  issueDate: string;
  invoiceHash: string;
  seller: { nip: string; name: string };
  buyer: { name?: string; identifier?: { type: string; value: string } };
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  currency: string;
  acquisitionDate?: string;
  [key: string]: unknown;
}

export interface InvoiceQuery {
  from: string;
  to: string;
  subject?: Subject;
  dateType?: DateType;
  sellerNip?: string;
  invoiceNumber?: string;
}

export interface ExportOptions extends InvoiceQuery {
  directory: string;
  formats?: OutputFormat[];
  signal?: AbortSignal;
}

export interface ExportResult {
  complete: boolean;
  matched: number;
  processed: number;
  downloaded: number;
  reused: number;
  files: string[];
  failedInvoice?: string;
  error?: string;
  retryAfterMs?: number;
}

export interface Progress {
  phase: 'waiting' | 'downloaded' | 'reused' | 'converted';
  invoice?: string;
  group?: string;
  waitMs?: number;
}

export type Fetch = typeof globalThis.fetch;
