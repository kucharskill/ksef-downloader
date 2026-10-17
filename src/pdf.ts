import { PDFDocument } from 'pdf-lib';
import { verifyXml, xmlHash } from './invoice.js';
import type { InvoiceMetadata } from './types.js';

function sourceMarker(xml: Uint8Array, number: string): string {
  return `ksef-downloader/v1; ${number}; sha256=${xmlHash(xml)}`;
}

export async function invoicePdf(
  xml: Uint8Array,
  metadata: Pick<InvoiceMetadata, 'ksefNumber' | 'acquisitionDate'>,
): Promise<Uint8Array> {
  verifyXml(xml);
  const { renderPdfFromXml } = await import('@mdab25/ksef-pdf');
  const rendered = await renderPdfFromXml(xml, {
    nrKSeF: metadata.ksefNumber,
    ksefAcquisitionDate: metadata.acquisitionDate,
  });
  const document = await PDFDocument.load(rendered);
  document.setSubject(sourceMarker(xml, metadata.ksefNumber));
  return document.save();
}

/** Cache provenance, not a digital signature or a check of PDF layout. */
export async function matchingPdf(
  pdf: Uint8Array,
  xml: Uint8Array,
  number: string,
): Promise<boolean> {
  try {
    const document = await PDFDocument.load(pdf, { updateMetadata: false });
    return document.getSubject() === sourceMarker(xml, number);
  } catch {
    return false;
  }
}
