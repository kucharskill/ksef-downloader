import { readFileSync } from 'node:fs';
import type { InvoiceMetadata, Settings } from '../src/index.js';
import { xmlHash } from '../src/invoice.js';

export const xml = readFileSync(new URL('./fixtures/invoice.xml', import.meta.url));
export const number = '5261040828-20261001-000000000001-AB';
export const metadata: InvoiceMetadata = {
  ksefNumber: number,
  invoiceNumber: 'TEST/10/2026',
  issueDate: '2026-10-01',
  invoiceHash: xmlHash(xml),
  seller: { nip: '5261040828', name: 'Test' },
  buyer: { name: 'Test buyer' },
  netAmount: 100,
  vatAmount: 23,
  grossAmount: 123,
  currency: 'PLN',
};
export const settings: Settings = {
  environment: 'test',
  nip: '5250001009',
  certificatePath: '',
  privateKeyPath: '',
  privateKeyPassword: '',
  maxWaitMs: 60000,
};
export const json = (value: unknown, status = 200, headers?: HeadersInit) =>
  new Response(JSON.stringify(value), { status, headers });
