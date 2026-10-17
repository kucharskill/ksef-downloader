import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { invoicePdf, matchingPdf } from '../src/pdf.js';
import { metadata, xml } from './helpers.js';

describe('MF-derived Node PDF renderer', () => {
  it('creates a readable PDF and records source provenance for resuming', async () => {
    const pdf = await invoicePdf(xml, metadata);
    expect(Buffer.from(pdf.subarray(0, 5)).toString()).toBe('%PDF-');
    const document = await PDFDocument.load(pdf);
    expect(document.getPageCount()).toBeGreaterThan(0);
    expect(await matchingPdf(pdf, xml, metadata.ksefNumber)).toBe(true);
    expect(await matchingPdf(pdf, xml, 'another-number')).toBe(false);
    expect(await matchingPdf(Buffer.from('bad'), xml, metadata.ksefNumber)).toBe(false);
  });
});
