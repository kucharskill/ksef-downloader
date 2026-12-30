import { Command, InvalidArgumentError, Option } from 'commander';
import { mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { KsefClient } from './client.js';
import { KsefDownloader } from './downloader.js';
import { settingsFromEnv } from './config.js';
import { dateBoundary } from './dates.js';
import { invoicePdf } from './pdf.js';
import { invoiceMarkdown } from './markdown.js';
import { verifyXml } from './invoice.js';
import { existingFile, writeNewFile } from './files.js';
import { outputDirectory } from './output.js';
import { version } from './version.js';
import type { DateType, InvoiceQuery, OutputFormat, Subject } from './types.js';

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
    .requiredOption('--from <date>', 'Inclusive start: YYYY-MM-DD or ISO timestamp with offset')
    .requiredOption('--to <date>', 'Inclusive end: YYYY-MM-DD or ISO timestamp with offset')
    .addOption(
      new Option('--subject <type>', 'cost=Subject2; sales=Subject1')
        .choices(['cost', 'sales', 'Subject1', 'Subject2', 'Subject3', 'SubjectAuthorized'])
        .default('cost'),
    )
    .addOption(
      new Option('--date-type <type>', 'Date used for filtering')
        .choices(['Issue', 'Invoicing', 'PermanentStorage'])
        .default('Issue'),
    )
    .option('--seller-nip <nip>', "Filter by the seller's 10-digit NIP", (value) => {
      if (!/^\d{10}$/.test(value)) throw new InvalidArgumentError('Expected a 10-digit NIP');
      return value;
    })
    .option('--invoice-number <number>', 'Filter by invoice number');
}

function query(args: Record<string, string>): InvoiceQuery {
  if (dateBoundary(args.from) > dateBoundary(args.to, true))
    throw new InvalidArgumentError('--from must not be later than --to');
  const aliases: Record<string, Subject> = { cost: 'Subject2', sales: 'Subject1' };
  return {
    from: args.from,
    to: args.to,
    subject: (aliases[args.subject] ?? args.subject) as Subject,
    dateType: args.dateType as DateType,
    sellerNip: args.sellerNip,
    invoiceNumber: args.invoiceNumber,
  };
}

function formats(value: string): OutputFormat[] {
  const result = value.split(',').map((s) => s.trim());
  if (result.some((s) => !['xml', 'md', 'pdf'].includes(s)))
    throw new InvalidArgumentError('Expected xml,pdf,md');
  return [...new Set(result)] as OutputFormat[];
}

export function createProgram(makeClient: () => KsefClient = client): Command {
  const program = new Command()
    .name('ksef-downloader')
    .version(version)
    .description('Search and download KSeF invoices as XML, PDF and Markdown')
    .option('--env-file <path>', 'Load credentials from an explicit private environment file')
    .showHelpAfterError()
    .addHelpText(
      'after',
      `
Examples:
  ksef-downloader list --from 2026-10-01 --to 2026-10-31
  ksef-downloader download --from 2026-10-01 --to 2026-10-31 --formats xml,pdf,md
  ksef-downloader render invoice.xml --format pdf --out invoice.pdf

Credentials (environment or --env-file):
  KSEF_ENVIRONMENT       test (default), demo, production
  KSEF_NIP               Company context, 10 digits
  KSEF_CERT_PATH         Authentication certificate, PEM
  KSEF_KEY_PATH          Matching private key, PEM
  KSEF_KEY_PASSWORD      Private key password
  KSEF_MAX_WAIT_SECONDS  Maximum wait per request (default: 60)

Results: list/download/get print JSON to stdout; progress and errors go to stderr.
Downloads preserve XML and return absolute file paths and directory.
Without --out, downloads use a new operation folder in system temp.
Resume download with the same query and --out set to the returned directory.
Dates without a time cover the full day in Europe/Warsaw.
Exit codes: 0 success, 1 command/configuration error, 2 partial export.
Run <command> --help for command options. Requires Node.js 22.14 or later.
`,
    )
    .hook('preAction', () => {
      const path = program.opts().envFile;
      if (path) process.loadEnvFile(resolve(path));
    });

  withQuery(
    program.command('list').description('List all matching invoice metadata as JSON'),
  ).action(async (args) => {
    const selection = query(args);
    console.log(JSON.stringify(await makeClient().list(selection), null, 2));
  });

  withQuery(program.command('download').description('Export a period; always keep original XML'))
    .option('--out <directory>', 'Output directory (default: a new folder in system temp)')
    .option('--formats <list>', 'Comma-separated xml,pdf,md; XML is always included', formats, [
      'xml',
    ])
    .action(async (args) => {
      const selection = query(args);
      const api = makeClient();
      const directory = await outputDirectory(args.out);
      const result = await new KsefDownloader(api, { pdf: invoicePdf }).export({
        ...selection,
        directory,
        formats: args.formats,
      });
      console.log(JSON.stringify({ directory, ...result }, null, 2));
      if (!result.complete) process.exitCode = 2;
    });

  program
    .command('get')
    .description('Download one original XML by its KSeF number')
    .argument('<number>', 'KSeF number', (value) => {
      if (!/^\d{10}-\d{8}-[a-fA-F\d]{12}-[a-fA-F\d]{2}$/.test(value))
        throw new InvalidArgumentError('Invalid KSeF number');
      return value;
    })
    .option('--out <directory>', 'Output directory (default: a new folder in system temp)')
    .action(async (number, args) => {
      const api = makeClient();
      const { xml, hash } = await api.download(number);
      verifyXml(xml, hash);
      const directory = await outputDirectory(args.out);
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const path = join(directory, `${number}.xml`);
      const previous = await existingFile(path);
      if (previous) {
        if (!previous.equals(xml)) throw new Error('Existing XML differs from KSeF response');
      } else await writeNewFile(path, xml);
      console.log(JSON.stringify({ directory, path, bytes: xml.length }, null, 2));
    });

  program
    .command('render')
    .description('Render a local XML as PDF or Markdown; no KSeF login required')
    .argument('<xml>', 'Source XML file')
    .requiredOption('--out <file>', 'Output file; existing files are preserved')
    .addOption(
      new Option('--format <format>', 'Output format').choices(['md', 'pdf']).makeOptionMandatory(),
    )
    .option('--ksef-number <number>', 'Assigned KSeF number for the view', '')
    .option('--acquisition-date <timestamp>', 'KSeF acquisition date for the PDF')
    .action(async (path, args) => {
      const xml = await readFile(path);
      verifyXml(xml);
      const output =
        args.format === 'md'
          ? invoiceMarkdown(xml, args.ksefNumber)
          : await invoicePdf(xml, {
              ksefNumber: args.ksefNumber,
              acquisitionDate: args.acquisitionDate,
            });
      await writeNewFile(args.out, output);
      console.log(resolve(args.out));
    });

  program
    .command('auth-check')
    .description('Check certificate login and account rate-limit access')
    .action(async () => {
      await makeClient().connect();
      console.log('Authentication successful');
    });
  return program;
}
