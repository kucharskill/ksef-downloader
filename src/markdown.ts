import { parseInvoice, type Party } from './invoice.js';

function escape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_{}\[\]()#+.!|~-])/g, '\\$1')
    .replace(/[\r\n]+/g, ' ');
}

export function invoiceMarkdown(xml: Uint8Array, ksefNumber: string): string {
  const invoice = parseInvoice(xml);
  const omitted = [
    ...(invoice.hasCorrectionDetails ? ['szczegóły korekty'] : []),
    ...(invoice.hasAttachment ? ['załącznik'] : []),
  ];
  const party = (title: string, value: Party): string[] => [
    `## ${title}`,
    '',
    escape(value.name),
    '',
    `Identyfikator podatkowy: ${escape(value.taxId)}`,
    ...value.address.map((line) => escape(line)),
    '',
  ];
  const rows = [
    `# Faktura ${escape(invoice.number)}`,
    '',
    `- KSeF: ${escape(ksefNumber)}`,
    `- Data wystawienia: ${escape(invoice.issueDate)}`,
    ...(invoice.saleDate ? [`- Data sprzedaży: ${escape(invoice.saleDate)}`] : []),
    `- Rodzaj: ${escape(invoice.kind)}`,
    `- Waluta: ${escape(invoice.currency)}`,
    '',
    ...party('Sprzedawca', invoice.seller),
    ...party('Nabywca', invoice.buyer),
    '## Pozycje',
    '',
    '| Lp. | Nazwa | Ilość | Jednostka | Cena netto | Wartość netto | VAT |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...invoice.lines.map(
      (row) =>
        '| ' +
        [row.number, row.name, row.quantity, row.unit, row.unitPrice, row.net, row.vat]
          .map(escape)
          .join(' | ') +
        ' |',
    ),
    '',
    `**Kwota ogółem: ${escape(invoice.total)} ${escape(invoice.currency)}**`,
    '',
    ...invoice.paymentDue.map((date) => `Termin płatności: ${escape(date)}`),
    ...invoice.bankAccounts.map((account) => `Rachunek bankowy: ${escape(account)}`),
    '',
    ...(invoice.notes.length
      ? ['## Dodatkowe informacje', '', ...invoice.notes.map((note) => `- ${escape(note)}`), '']
      : []),
    ...(omitted.length
      ? [
          `W tym widoku MD pominięto dane obecne w źródłowym XML: ${omitted.join(' i ')}. Sprawdź je w XML.`,
          '',
        ]
      : []),
    '',
  ];
  return rows.join('\n');
}
