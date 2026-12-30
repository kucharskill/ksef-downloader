# KSeF Downloader

Search and download invoices from Poland's KSeF system for local archiving and
review. Keep the original XML and add PDF or Markdown views when needed.

```sh
npx -y --prefer-online ksef-downloader@latest --help
```

This prints the commands, credential settings, output options and exit codes.
Requires Node.js 22.14 or later. Bun is unsupported because some encrypted
PKCS8 private keys fail to decode; use Node.js and npx.

## Configuration

Set these environment variables, or save them in a private file and pass its
path with `--env-file`:

```dotenv
KSEF_ENVIRONMENT=test
KSEF_NIP=YOUR_COMPANY_NIP
KSEF_CERT_PATH=C:/certificates/authentication.crt
KSEF_KEY_PATH=C:/certificates/authentication.key
KSEF_KEY_PASSWORD=YOUR_PRIVATE_KEY_PASSWORD
```

Environments: `test` (default), `demo`, `production`. Authentication requires a
KSeF authentication certificate, its matching RSA or EC PEM private key, and
permissions for the company NIP. Use absolute certificate and key paths when
running from different directories. Keep credentials outside your repository.
Existing process environment variables take precedence over `--env-file` values.

## Commands

```sh
# Check certificate authentication
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env auth-check

# List purchase invoice metadata as JSON
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env list --from 2026-10-01 --to 2026-10-31

# Export XML, PDF and Markdown
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env download --from 2026-10-01 --to 2026-10-31 --out ./invoices --formats xml,pdf,md

# Download one original XML by its KSeF number
npx -y --prefer-online ksef-downloader@latest --env-file /path/to/ksef.env get 5261040828-20261001-000000000001-AB --out ./invoices

# Render a local XML without logging in
npx -y --prefer-online ksef-downloader@latest render invoice.xml --format pdf --out invoice.pdf
```

Use `<command> --help` for all options. `list` and `download` accept:

| Option             | Meaning                                                                               |
| ------------------ | ------------------------------------------------------------------------------------- |
| `--from`, `--to`   | Inclusive period; date-only values cover the full day in Europe/Warsaw                |
| `--subject`        | `cost` (default), `sales`, or `Subject1`, `Subject2`, `Subject3`, `SubjectAuthorized` |
| `--date-type`      | `Issue` (default), `Invoicing`, `PermanentStorage`                                    |
| `--seller-nip`     | Seller's 10-digit NIP                                                                 |
| `--invoice-number` | Invoice number filter                                                                 |

Include an offset in timestamps, for example `2026-10-01T12:00:00+02:00`.
`cost` means `Subject2`; `sales` means `Subject1`. Long periods and multiple
result pages are handled automatically.

## Files and results

`download` always preserves XML, including with `--formats pdf,md`. Files use
their KSeF number as the filename. PDF uses the MF generator through the
independent [`@mdab25/ksef-pdf`](https://github.com/mdabrowski25/ksef-pdf) adapter.
Markdown contains seller and buyer details, dates, items, totals and selected
payment information, with Polish labels. When correction details or attachments
are omitted, the Markdown view names the omitted categories.

`download` and `get` print JSON with an absolute `directory` and file paths.
Without `--out`, each invocation creates a separate operation folder in system
temp. An explicit relative `--out` is resolved from the caller's working
directory. Choose a persistent directory for archiving.

Repeat `download` with the same query, formats and output directory to resume.
Matching files are reused; conflicting files are preserved and reported as an
error. Progress and errors go to stderr. A partial export returns
`complete: false`, an error, and `retryAfterMs` when a rate limit caused the stop.

| Exit code | Result                                                  |
| --------- | ------------------------------------------------------- |
| `0`       | Success                                                 |
| `1`       | Command, configuration or operation error               |
| `2`       | Partial export; inspect the JSON result before resuming |

KSeF limits and `Retry-After` are respected. Set `KSEF_MAX_WAIT_SECONDS` to change
the maximum wait for one request (default: 60). Each command keeps authentication
tokens in memory for its duration. See [exports](docs/export.md) for format and
resume details.

## JavaScript API

```js
import { KsefClient, KsefDownloader, settingsFromEnv, invoicePdf } from 'ksef-downloader';

const downloader = new KsefDownloader(new KsefClient(settingsFromEnv()), { pdf: invoicePdf });
const result = await downloader.export({
  from: '2026-10-01',
  to: '2026-10-31',
  directory: './invoices',
  formats: ['xml', 'pdf', 'md'],
});
```

`KsefClient.list()` returns metadata; `KsefClient.download()` returns original
XML bytes. `invoiceMarkdown()` and `invoicePdf()` also accept local documents.

## Updates

`npx -y --prefer-online ksef-downloader@latest` checks npm for the current stable
release when a command starts. Use an explicit version to keep a chosen release.
See [versions](docs/releases.md).

The CLI replaces the former MCP server. Existing MCP configurations should be
removed; call `list`, `get` or `download` from a shell instead.

## License

[MIT](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency licenses.
