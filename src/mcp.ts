import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { KsefClient } from './client.js';
import { KsefDownloader } from './downloader.js';
import { settingsFromEnv } from './config.js';
import { invoicePdf } from './pdf.js';
import { verifyXml } from './invoice.js';
import { existingFile, writeNewFile } from './files.js';
import { isAbsolute, parse, resolve, join } from 'node:path';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { version } from './version.js';

const query = {
  from: z.string().describe('YYYY-MM-DD (Europe/Warsaw) or ISO datetime with offset'),
  to: z.string().describe('Inclusive end date'),
  subject: z.enum(['Subject1', 'Subject2', 'Subject3', 'SubjectAuthorized']).default('Subject2'),
  dateType: z.enum(['Issue', 'Invoicing', 'PermanentStorage']).default('Issue'),
  sellerNip: z
    .string()
    .regex(/^\d{10}$/)
    .optional(),
  invoiceNumber: z.string().optional(),
};

function absoluteDirectory(path: string): boolean {
  return isAbsolute(path) && (process.platform !== 'win32' || parse(path).root.length > 1);
}

const directoryInput = z
  .string()
  .refine(
    absoluteDirectory,
    'Output directory must be an absolute path; omit it to use system temp',
  )
  .optional()
  .describe(
    'Absolute output directory. Omit for a new operation folder in system temp. Reuse the returned directory to resume.',
  );

async function outputDirectory(directory?: string): Promise<string> {
  if (directory !== undefined) return resolve(directory);
  const temporary = tmpdir();
  if (!absoluteDirectory(temporary))
    throw new Error('System temp directory must be an absolute path');
  const root = join(temporary, 'ksef-downloader');
  await mkdir(root, { recursive: true, mode: 0o700 });
  return mkdtemp(join(root, 'operation-'));
}

export function createMcpServer(client = new KsefClient(settingsFromEnv())): McpServer {
  const server = new McpServer(
    { name: 'ksef-downloader', version },
    {
      instructions:
        'Read-only KSeF downloader. Subject2 means cost invoices. Always preserves original XML. PDF and simplified MD are optional derived views. No invoice creation or submission tools.',
    },
  );
  const downloader = new KsefDownloader(client, { pdf: invoicePdf });
  const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };
  const reply = (value: Record<string, unknown>) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    structuredContent: value,
  });
  server.registerTool(
    'list_invoices',
    {
      description:
        'List all invoice metadata, with automatic pagination and long-period splitting. Does not download XML.',
      inputSchema: query,
      annotations,
    },
    async (args) => reply({ invoices: await client.list(args) }),
  );
  server.registerTool(
    'export_invoices',
    {
      description:
        'Download invoices to a new system temp folder, or an explicit absolute directory. XML is always preserved; add pdf and/or md. To resume, repeat the query with the returned directory. complete=false includes error and optional retryAfterMs. Returns the absolute directory and file paths, not invoice contents.',
      inputSchema: {
        ...query,
        directory: directoryInput,
        formats: z.array(z.enum(['xml', 'pdf', 'md'])).default(['xml']),
      },
      annotations: { ...annotations, readOnlyHint: false },
    },
    async (args) => {
      const directory = await outputDirectory(args.directory);
      return reply({ directory, ...(await downloader.export({ ...args, directory })) });
    },
  );
  server.registerTool(
    'download_invoice_xml',
    {
      description:
        'Download one original XML by KSeF number. Defaults to a new system temp folder. Returns the absolute directory and file path. Refuses to overwrite conflicting files.',
      inputSchema: { number: z.string(), directory: directoryInput },
      annotations: { ...annotations, readOnlyHint: false },
    },
    async ({ number, directory }) => {
      const folder = await outputDirectory(directory);
      const { xml, hash } = await client.download(number);
      verifyXml(xml, hash);
      await mkdir(folder, { recursive: true });
      const path = join(folder, `${number}.xml`);
      const previous = await existingFile(path);
      if (previous) {
        if (!previous.equals(xml)) throw new Error('Existing XML differs from KSeF response');
      } else await writeNewFile(path, xml);
      return reply({ directory: folder, path, bytes: xml.length });
    },
  );
  return server;
}

export async function runMcp(): Promise<void> {
  await createMcpServer().connect(new StdioServerTransport());
}
