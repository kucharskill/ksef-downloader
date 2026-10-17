import { describe, expect, it } from 'vitest';
import { parseInvoice, verifyXml, decodeXml, xmlHash } from '../src/invoice.js';
import { invoiceMarkdown } from '../src/markdown.js';
import { settingsFromEnv, apiUrl } from '../src/config.js';
import { number, xml } from './helpers.js';

describe('XML and Markdown', () => {
  it('preserves decimal strings and Polish text', () => {
    const invoice = parseInvoice(xml);
    expect(invoice.total).toBe('123.00');
    expect(invoice.seller.name).toContain('Spółka');
    expect(invoice.lines[0].unitPrice).toBe('50.00');
    expect(invoice.paymentDue).toEqual(['2026-10-15']);
    expect(invoice.bankAccounts).toHaveLength(1);
  });
  it('produces a deterministic, simplified Markdown view', () => {
    const result = invoiceMarkdown(xml, number);
    expect(result).toContain('123\\.00 PLN');
    expect(result).toContain('Usługa testowa');
    expect(result).not.toContain('pominięto');
    expect(result).not.toContain('Uproszczona wizualizacja');
    expect(result).toBe(invoiceMarkdown(xml, number));
  });
  it.each([
    ['correction', '<PrzyczynaKorekty>Zmiana ceny</PrzyczynaKorekty>', '', 'szczegóły korekty'],
    [
      'attachment',
      '',
      '<Zalacznik><BlokDanych><ZNaglowek>Dane</ZNaglowek></BlokDanych></Zalacznik>',
      'załącznik',
    ],
    [
      'both',
      '<DaneFaKorygowanej><NrFaKorygowanej>FV/1</NrFaKorygowanej></DaneFaKorygowanej>',
      '<Zalacznik><BlokDanych><ZNaglowek>Dane</ZNaglowek></BlokDanych></Zalacznik>',
      'szczegóły korekty i załącznik',
    ],
  ])('identifies only omitted data present in XML: %s', (_, correction, attachment, expected) => {
    const changed = Buffer.from(
      xml
        .toString()
        .replace('</Fa>', `${correction}</Fa>`)
        .replace('</Faktura>', `${attachment}</Faktura>`),
    );
    const result = invoiceMarkdown(changed, number);
    expect(result).toContain(
      `W tym widoku MD pominięto dane obecne w źródłowym XML: ${expected}. Sprawdź je w XML.`,
    );
    if (!attachment) expect(result).not.toContain('załącznik');
    if (!correction) expect(result).not.toContain('szczegóły korekty');
  });
  it.each([
    '<TypKorekty>1</TypKorekty>',
    '<OkresFaKorygowanej>2026-09</OkresFaKorygowanej>',
    '<NrFaKorygowany>FV/2</NrFaKorygowany>',
    '<Podmiot1K><DaneIdentyfikacyjne><Nazwa>Poprzednia nazwa</Nazwa></DaneIdentyfikacyjne></Podmiot1K>',
    '<Podmiot2K><DaneIdentyfikacyjne><Nazwa>Poprzednia nazwa</Nazwa></DaneIdentyfikacyjne></Podmiot2K>',
    '<P_15ZK>0.00</P_15ZK>',
    '<KursWalutyZK>4.00</KursWalutyZK>',
    '<FaWiersz><NrWierszaFa>2</NrWierszaFa><StanPrzed>1</StanPrzed></FaWiersz>',
    '<Zamowienie><ZamowienieWiersz><StanPrzedZ>1</StanPrzedZ></ZamowienieWiersz></Zamowienie>',
  ])('recognizes correction details: %s', (detail) => {
    const changed = Buffer.from(xml.toString().replace('</Fa>', `${detail}</Fa>`));
    expect(invoiceMarkdown(changed, number)).toContain('szczegóły korekty');
  });
  it('does not infer missing details from invoice kind, empty elements or free text', () => {
    const changed = Buffer.from(
      xml
        .toString()
        .replace('<RodzajFaktury>VAT</RodzajFaktury>', '<RodzajFaktury>KOR</RodzajFaktury>')
        .replace('Usługa testowa', 'PrzyczynaKorekty i Zalacznik')
        .replace(
          '</Fa>',
          '<PrzyczynaKorekty> </PrzyczynaKorekty><DaneFaKorygowanej/><Podmiot2K><DaneIdentyfikacyjne/></Podmiot2K></Fa>',
        )
        .replace(
          '</Faktura>',
          '<Zalacznik xmlns:test="urn:test"><BlokDanych/></Zalacznik></Faktura>',
        ),
    );
    expect(invoiceMarkdown(changed, number)).not.toContain('pominięto');
  });
  it('detects namespaced FA(2) correction data', () => {
    const changed = xml
      .toString()
      .replace(
        'http://crd.gov.pl/wzor/2025/06/25/13775/',
        'http://crd.gov.pl/wzor/2023/06/29/12648/',
      )
      .replace(
        '<WariantFormularza>3</WariantFormularza>',
        '<WariantFormularza>2</WariantFormularza>',
      )
      .replace('</Fa>', '<PrzyczynaKorekty>Zmiana ceny</PrzyczynaKorekty></Fa>')
      .replace('xmlns=', 'xmlns:fa=')
      .replace(/<(\/?)([A-Za-z][A-Za-z0-9_]*)/g, '<$1fa:$2');
    expect(invoiceMarkdown(Buffer.from(changed), number)).toContain('szczegóły korekty');
  });
  it('escapes markup supplied in invoice text', () => {
    const changed = Buffer.from(
      xml.toString().replace('Usługa testowa', '&lt;script&gt; | [link](https://test)'),
    );
    const markdown = invoiceMarkdown(changed, number);
    expect(markdown).toContain('&lt;script&gt; \\| \\[link\\]');
    expect(markdown).not.toContain('<script>');
  });
  it('detects hash mismatches and rejects non-invoice XML', () => {
    expect(() => verifyXml(xml, xmlHash(xml))).not.toThrow();
    expect(() => verifyXml(xml, 'wrong')).toThrow('SHA-256');
    expect(() => verifyXml(Buffer.from('<error/>'))).toThrow('invoice');
    expect(() => verifyXml(Buffer.from('<Faktura>'))).toThrow('Malformed');
  });
  it('rejects external entities, DTD and oversized input', () => {
    expect(() =>
      verifyXml(Buffer.from('<!DOCTYPE x [<!ENTITY a SYSTEM "file:///secret">]><Faktura/>')),
    ).toThrow('DTD');
    expect(() => decodeXml(Buffer.alloc(10 * 1024 * 1024 + 1))).toThrow('10 MiB');
  });
  it('decodes UTF-16 and permits non-FA XML storage but not the MD parser', () => {
    const utf16 = Buffer.concat([Buffer.from([255, 254]), Buffer.from(xml.toString(), 'utf16le')]);
    expect(decodeXml(utf16)).toContain('Przykładowa');
    expect(() => verifyXml(Buffer.from('<Invoice/>'))).not.toThrow();
    expect(() => parseInvoice(Buffer.from('<Invoice/>'))).toThrow('FA(2)');
  });
});

describe('environment settings', () => {
  const env = {
    KSEF_NIP: '5250001009',
    KSEF_CERT_PATH: 'auth.crt',
    KSEF_KEY_PATH: 'auth.key',
    KSEF_KEY_PASSWORD: 'test-only',
  };
  it('defaults to test and accepts an explicit production environment', () => {
    expect(settingsFromEnv(env).environment).toBe('test');
    expect(apiUrl(settingsFromEnv({ ...env, KSEF_ENVIRONMENT: 'production' }).environment)).toBe(
      'https://api.ksef.mf.gov.pl/v2',
    );
  });
  it('reports missing variables without exposing input secrets', () => {
    expect(() => settingsFromEnv({ ...env, KSEF_NIP: 'bad' })).toThrow('KSEF_NIP');
    try {
      settingsFromEnv({ ...env, KSEF_NIP: 'bad' });
    } catch (error) {
      expect(String(error)).not.toContain('test-only');
    }
  });
});
