#!/usr/bin/env node
import { Command, InvalidArgumentError } from 'commander';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { KsefClient } from './client.js';
import { KsefDownloader } from './downloader.js';
import { settingsFromEnv } from './config.js';
import { invoicePdf } from './pdf.js';
import { invoiceMarkdown } from './markdown.js';
import { verifyXml } from './invoice.js';
import { writeNewFile } from './files.js';
import { version } from './version.js';
import type { DateType, InvoiceQuery, OutputFormat, Subject } from './types.js';

const program = new Command()
  .name('ksef-downloader')
  .version(version)
  .description('Download KSeF invoices as original XML and optional PDF/Markdown views')
  .option('--env-file <path>', 'Load environment variables from a private local file')
  .hook('preAction', () => {
    const path = program.opts().envFile;
    if (path) process.loadEnvFile(resolve(path));
  });

function client(): KsefClient {
  return new KsefClient(settingsFromEnv(), {
    onProgress: (event) => {
      if (event.phase === 'waiting')
        console.error(`Waiting ${Math.ceil((event.waitMs ?? 0) / 1000)}s for ${event.group}`);
    },
  });
}
function withQuery(command: Command): Command {
  return command
    .requiredOption('--from <date>', 'Start date')
    .requiredOption('--to <date>', 'End date')
    .option(
      '--subject <type>',
      'cost or sales',
      (value) => {
        if (!['cost', 'sales'].includes(value))
          throw new InvalidArgumentError('Expected cost or sales');
        return value;
      },
      'cost',
    )
    .option(
      '--date-type <type>',
      'Issue, Invoicing or PermanentStorage',
      (value) => {
        if (!['Issue', 'Invoicing', 'PermanentStorage'].includes(value))
          throw new InvalidArgumentError('Invalid date type');
        return value;
      },
      'Issue',
    )
    .option('--seller-nip <nip>', 'Filter by seller NIP')
    .option('--invoice-number <number>', 'Exact invoice number');
}
function query(args: Record<string, string>): InvoiceQuery {
  return {
    from: args.from,
    to: args.to,
    subject: (args.subject === 'sales' ? 'Subject1' : 'Subject2') as Subject,
    dateType: args.dateType as DateType,
    sellerNip: args.sellerNip,
    invoiceNumber: args.invoiceNumber,
  };
}
function formats(value: string): OutputFormat[] {
  const result = value.split(',').map((s) => s.trim());
  if (result.some((s) => !['xml', 'md', 'pdf'].includes(s)))
    throw new InvalidArgumentError('Expected xml,pdf,md');
  return result as OutputFormat[];
}
withQuery(program.command('list').description('List all matching invoice metadata')).action(
  async (args) => {
    console.log(JSON.stringify(await client().list(query(args)), null, 2));
  },
);
withQuery(program.command('download').description('Export invoices, always preserving XML'))
  .requiredOption('--out <directory>', 'Output directory')
  .option('--formats <list>', 'Comma-separated formats: xml,pdf,md', formats, ['xml'])
  .action(async (args) => {
    const downloader = new KsefDownloader(client(), { pdf: invoicePdf });
    const result = await downloader.export({
      ...query(args),
      directory: args.out,
      formats: args.formats,
    });
    console.log(JSON.stringify(result, null, 2));
    if (!result.complete) process.exitCode = 2;
  });
program
  .command('render')
  .description('Convert a local XML without logging in to KSeF')
  .argument('<xml>', 'Source XML')
  .requiredOption('--out <file>', 'Output file')
  .requiredOption('--format <format>', 'md or pdf', (value) => {
    if (!['md', 'pdf'].includes(value)) throw new InvalidArgumentError('Expected md or pdf');
    return value;
  })
  .option('--ksef-number <number>', 'Assigned KSeF number', '')
  .action(async (path, args) => {
    const xml = await readFile(path);
    verifyXml(xml);
    const output =
      args.format === 'md'
        ? invoiceMarkdown(xml, args.ksefNumber)
        : await invoicePdf(xml, { ksefNumber: args.ksefNumber });
    await writeNewFile(args.out, output);
    console.log(resolve(args.out));
  });
program
  .command('auth-check')
  .description('Check certificate login and access to account rate limits')
  .action(async () => {
    await client().connect();
    console.log('Authentication successful');
  });
program
  .command('mcp')
  .description('Start the read-only MCP server over STDIO')
  .action(async () => {
    const { runMcp } = await import('./mcp.js');
    await runMcp();
  });

program.parseAsync().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
