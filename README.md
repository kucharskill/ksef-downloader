# KSeF Downloader

Download invoices from Poland's KSeF system as XML, PDF and Markdown for local
archiving and review. Use the CLI for exports, connect the MCP server to your
client, or integrate the TypeScript library into an application.

Supports certificate authentication, session refresh and resumable exports.
Every export preserves the original XML alongside any PDF or Markdown views.
Requires Node.js 22.14 or later.

## Quick start

Set up your [credentials](#configuration), then download invoices:

```sh
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env download --from 2026-10-01 --to 2026-10-17 --out ./invoices --formats xml,pdf,md
```

`@latest` selects the current stable release when the command starts. Replace it
with a version such as `@0.1.1` to select a specific release.

## Configuration

Set environment variables or put them in a file passed through `--env-file`:

```dotenv
KSEF_ENVIRONMENT=test
KSEF_NIP=YOUR_COMPANY_NIP
KSEF_CERT_PATH=C:/certificates/authentication.crt
KSEF_KEY_PATH=C:/certificates/authentication.key
KSEF_KEY_PASSWORD=YOUR_PRIVATE_KEY_PASSWORD
```

Available environments are `test` (default), `demo` and `production`.
Authentication requires a KSeF authentication certificate, its matching RSA or EC
PEM private key, and permissions for the specified company NIP. Keep credentials
outside your source repository.

## CLI

```sh
# Check authentication
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env auth-check

# List purchase invoices
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env list --from 2026-10-01 --to 2026-10-17

# Download XML with PDF and Markdown views
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env download --from 2026-10-01 --to 2026-10-17 --out ./invoices --formats xml,pdf,md

# Render a local XML file
npx -y --prefer-online ksef-downloader@latest render invoice.xml --out invoice.pdf --format pdf
```

Purchase invoices are selected by default. Use `--subject sales` for sales
invoices. Additional filters are `--seller-nip`, `--invoice-number` and
`--date-type` (`Issue`, `Invoicing`, `PermanentStorage`). Date-only values include
the full day in `Europe/Warsaw`. Include an offset with timestamps, for example
`2026-10-01T12:00:00+02:00`.

| Format | Contents                                                                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| XML    | Original KSeF document, preserved with every export                                                           |
| PDF    | Invoice view based on the MF generator through [`@mdab25/ksef-pdf`](https://github.com/mdabrowski25/ksef-pdf) |
| MD     | Seller and buyer details, dates, line items, total and selected payment information, with Polish labels       |

Files are named after their KSeF numbers. Repeat an export to check existing
files and download missing ones. See [formats, limits and resuming](docs/export.md).

## MCP

Add the server to your MCP client's configuration:

```json
{
  "mcpServers": {
    "ksef-downloader": {
      "command": "npx",
      "args": ["-y", "--prefer-online", "ksef-downloader@latest", "mcp"],
      "env": {
        "KSEF_ENVIRONMENT": "test",
        "KSEF_NIP": "YOUR_COMPANY_NIP",
        "KSEF_CERT_PATH": "C:/certificates/authentication.crt",
        "KSEF_KEY_PATH": "C:/certificates/authentication.key",
        "KSEF_KEY_PASSWORD": "YOUR_PRIVATE_KEY_PASSWORD"
      }
    }
  }
}
```

Use absolute paths for the certificate and key. Windows paths can use forward
slashes, as in `C:/certificates/authentication.crt`. If your client needs an
absolute executable path, point it to `npx.cmd` in your Node.js installation.
Restart the MCP server to pick up a newly published version.

| Tool                   | Operation                                            |
| ---------------------- | ---------------------------------------------------- |
| `list_invoices`        | List invoice metadata for a period and filters       |
| `download_invoice_xml` | Download one XML document by KSeF number             |
| `export_invoices`      | Save invoices in the requested directory and formats |

Both download tools accept an optional `directory`. Omit it to create a separate
operation folder under the system temporary directory's `ksef-downloader` folder.
Each result includes its absolute `directory` and the individual file paths.
Pass the returned directory to a later call to resume an export or retrieve the
same XML again. Explicit directories must be absolute; relative paths are rejected.

## Library

```ts
import { KsefClient, KsefDownloader, settingsFromEnv, invoicePdf } from 'ksef-downloader';

const downloader = new KsefDownloader(new KsefClient(settingsFromEnv()), { pdf: invoicePdf });
const result = await downloader.export({
  from: '2026-10-01',
  to: '2026-10-17',
  directory: './invoices',
  formats: ['xml', 'pdf', 'md'],
});
```

`KsefClient.list()` returns metadata; `KsefClient.download()` returns the original
XML bytes. `invoiceMarkdown()` and `invoicePdf()` also accept local documents.

## Versions

See [releases](docs/releases.md) for version selection and updates.

## License

[MIT](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency licenses.
