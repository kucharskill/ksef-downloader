import { join, resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import type { KsefClient } from './client.js';
import { RateLimitError } from './errors.js';
import { existingFile, writeNewFile } from './files.js';
import { verifyXml } from './invoice.js';
import { invoiceMarkdown } from './markdown.js';
import { matchingPdf } from './pdf.js';
import type {
  ExportOptions,
  ExportResult,
  InvoiceMetadata,
  OutputFormat,
  Progress,
} from './types.js';

export type PdfRenderer = (xml: Uint8Array, metadata: InvoiceMetadata) => Promise<Uint8Array>;

export class KsefDownloader {
  constructor(
    readonly client: KsefClient,
    private options: {
      pdf?: PdfRenderer;
      onProgress?: (event: Progress) => void;
    } = {},
  ) {}

  async export(options: ExportOptions): Promise<ExportResult> {
    const formats = [...new Set<OutputFormat>(['xml', ...(options.formats ?? [])])];
    if (formats.some((f) => !['xml', 'md', 'pdf'].includes(f)))
      throw new Error('Supported formats: xml, md, pdf');
    if (formats.includes('pdf') && !this.options.pdf)
      throw new Error('PDF renderer is not configured');
    const directory = resolve(options.directory);
    await mkdir(directory, { recursive: true });
    const result: ExportResult = {
      complete: false,
      matched: 0,
      processed: 0,
      downloaded: 0,
      reused: 0,
      files: [],
    };
    let invoices: InvoiceMetadata[];
    try {
      invoices = await this.client.list(options, options.signal);
    } catch (error) {
      return this.failure(result, error);
    }
    result.matched = invoices.length;
    for (const invoice of invoices) {
      options.signal?.throwIfAborted();
      try {
        if (!/^\d{10}-\d{8}-[a-fA-F\d]{12}-[a-fA-F\d]{2}$/.test(invoice.ksefNumber))
          throw new Error('Invalid KSeF number in metadata');
        const xmlPath = join(directory, `${invoice.ksefNumber}.xml`);
        let xml = await existingFile(xmlPath);
        if (xml) {
          if (!invoice.invoiceHash)
            throw new Error('Missing KSeF hash; refusing to reuse unverified XML');
          verifyXml(xml, invoice.invoiceHash);
          result.reused++;
          this.options.onProgress?.({ phase: 'reused', invoice: invoice.ksefNumber });
        } else {
          const downloaded = await this.client.download(invoice.ksefNumber, options.signal);
          xml = downloaded.xml;
          verifyXml(xml, invoice.invoiceHash || downloaded.hash);
          await writeNewFile(xmlPath, xml);
          result.downloaded++;
          this.options.onProgress?.({ phase: 'downloaded', invoice: invoice.ksefNumber });
        }
        result.files.push(xmlPath);
        if (formats.includes('md')) {
          const path = join(directory, `${invoice.ksefNumber}.md`);
          const markdown = Buffer.from(invoiceMarkdown(xml, invoice.ksefNumber));
          const previous = await existingFile(path);
          if (previous && !previous.equals(markdown))
            throw new Error(`Existing Markdown differs: ${path}`);
          if (!previous) await writeNewFile(path, markdown);
          result.files.push(path);
        }
        if (formats.includes('pdf')) {
          const path = join(directory, `${invoice.ksefNumber}.pdf`);
          const previous = await existingFile(path);
          if (previous) {
            if (!(await matchingPdf(previous, xml, invoice.ksefNumber)))
              throw new Error(`Existing PDF has different or missing source metadata: ${path}`);
          } else {
            const pdf = await this.options.pdf!(xml, invoice);
            if (Buffer.from(pdf.subarray(0, 5)).toString() !== '%PDF-')
              throw new Error('Renderer did not return a PDF');
            await writeNewFile(path, pdf);
          }
          result.files.push(path);
          this.options.onProgress?.({ phase: 'converted', invoice: invoice.ksefNumber });
        }
        result.processed++;
      } catch (error) {
        result.failedInvoice = invoice.ksefNumber;
        return this.failure(result, error);
      }
    }
    result.complete = true;
    return result;
  }

  private failure(result: ExportResult, error: unknown): ExportResult {
    result.error = error instanceof Error ? error.message : String(error);
    if (error instanceof RateLimitError) result.retryAfterMs = error.retryAfterMs;
    return result;
  }
}
