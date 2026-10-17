import { createHash } from 'node:crypto';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

export interface Party {
  name: string;
  taxId: string;
  address: string[];
}
export interface InvoiceLine {
  number: string;
  name: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  net: string;
  vat: string;
}
export interface Invoice {
  number: string;
  issueDate: string;
  saleDate: string;
  currency: string;
  kind: string;
  total: string;
  seller: Party;
  buyer: Party;
  lines: InvoiceLine[];
  paymentDue: string[];
  bankAccounts: string[];
  notes: string[];
  hasCorrectionDetails: boolean;
  hasAttachment: boolean;
}

export function xmlHash(xml: Uint8Array): string {
  return createHash('sha256').update(xml).digest('base64');
}

export function verifyXml(xml: Uint8Array, expectedHash?: string): void {
  if (expectedHash && xmlHash(xml) !== expectedHash)
    throw new Error('Invoice SHA-256 does not match KSeF metadata');
  const text = decodeXml(xml);
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('DTD and XML entities are not supported');
  if (XMLValidator.validate(text) !== true) throw new Error('Malformed invoice XML');
  const root = new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    processEntities: false,
  }).parse(text);
  if (!['Faktura', 'Invoice', 'CreditNote'].some((name) => Object.hasOwn(root, name)))
    throw new Error('XML does not contain an invoice');
}

export function decodeXml(xml: Uint8Array): string {
  if (xml.byteLength > 10 * 1024 * 1024) throw new Error('Invoice XML exceeds 10 MiB');
  const bytes = Buffer.from(xml);
  if ((bytes[0] === 0xfe && bytes[1] === 0xff) || (bytes[0] === 0 && bytes[1] === 60))
    return new TextDecoder('utf-16be', { fatal: true }).decode(bytes);
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 60 && bytes[1] === 0))
    return new TextDecoder('utf-16le', { fatal: true }).decode(bytes);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

type Node = Record<string, unknown>;
const object = (value: unknown): Node =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Node) : {};
const list = (value: unknown): unknown[] =>
  value == null ? [] : Array.isArray(value) ? value : [value];
const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

function hasContent(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasContent);
  if (value && typeof value === 'object')
    return Object.entries(value).some(([key, child]) => !key.startsWith('@_') && hasContent(child));
  return text(value).trim().length > 0;
}

function hasCorrectionDetails(fa: Node): boolean {
  const fields = [
    'PrzyczynaKorekty',
    'TypKorekty',
    'DaneFaKorygowanej',
    'OkresFaKorygowanej',
    'NrFaKorygowany',
    'Podmiot1K',
    'Podmiot2K',
    'P_15ZK',
    'KursWalutyZK',
  ];
  return (
    fields.some((field) => hasContent(fa[field])) ||
    list(fa.FaWiersz).some((row) => hasContent(object(row).StanPrzed)) ||
    list(object(fa.Zamowienie).ZamowienieWiersz).some((row) => hasContent(object(row).StanPrzedZ))
  );
}

function party(value: unknown): Party {
  const node = object(value),
    id = object(node.DaneIdentyfikacyjne),
    address = object(node.Adres);
  return {
    name: text(id.Nazwa),
    taxId: text(id.NIP ?? id.NrID ?? id.NrVatUE),
    address: [text(address.AdresL1), text(address.AdresL2), text(address.KodKraju)].filter(Boolean),
  };
}

/** Simplified view for reading; the original XML remains authoritative. */
export function parseInvoice(xml: Uint8Array): Invoice {
  verifyXml(xml);
  const parsed = new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
    processEntities: true,
  }).parse(decodeXml(xml));
  if (!Object.hasOwn(parsed, 'Faktura'))
    throw new Error('MD view currently supports Polish FA(2) and FA(3) invoices');
  const root = object(parsed.Faktura),
    fa = object(root.Fa),
    payment = object(fa.Platnosc);
  return {
    number: text(fa.P_2),
    issueDate: text(fa.P_1),
    saleDate: text(fa.P_6),
    currency: text(fa.KodWaluty),
    kind: text(fa.RodzajFaktury),
    total: text(fa.P_15),
    seller: party(root.Podmiot1),
    buyer: party(root.Podmiot2),
    lines: list(fa.FaWiersz).map((value) => {
      const row = object(value);
      return {
        number: text(row.NrWierszaFa),
        name: text(row.P_7),
        quantity: text(row.P_8B),
        unit: text(row.P_8A),
        unitPrice: text(row.P_9A),
        net: text(row.P_11),
        vat: text(row.P_12),
      };
    }),
    paymentDue: list(payment.TerminPlatnosci)
      .map((v) => text(object(v).Termin))
      .filter(Boolean),
    bankAccounts: list(payment.RachunekBankowy)
      .map((v) => text(object(v).NrRB))
      .filter(Boolean),
    hasCorrectionDetails: hasCorrectionDetails(fa),
    hasAttachment: hasContent(root.Zalacznik),
    notes: list(fa.DodatkowyOpis)
      .map((v) => {
        const note = object(v);
        return [text(note.Klucz), text(note.Wartosc)].filter(Boolean).join(': ');
      })
      .filter(Boolean),
  };
}
