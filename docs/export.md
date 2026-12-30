# Invoice exports

## Search

Dates in `YYYY-MM-DD` format include full days in `Europe/Warsaw`. Timestamps must
include an offset, for example `2026-10-01T12:00:00+02:00`.

`Subject2` selects purchase invoices and `Subject1` selects sales invoices. The
library and CLI also support `Subject3` and `SubjectAuthorized`. The CLI accepts
all four names and the aliases `cost` and `sales`.

The client splits a period into windows of up to 90 days, retrieves all pages,
and combines results by KSeF number. A truncated API response causes the window
to be split further. If completeness cannot be established, the export reports
an error.

## Formats

Every export preserves the original XML. `--formats md,pdf` adds both views.

Markdown supports Polish invoice documents with the `Faktura` structure. It
includes seller and buyer details, dates, line items, the total and selected
payment information. Labels are in Polish. Correction details and attachments
remain in XML. When those fields contain data, the Markdown view identifies the
omitted categories. An invoice's correction type alone does not trigger the
message. Amounts are copied as text.

PDF is rendered locally through `@mdab25/ksef-pdf` 1.1.4, an independent Node.js
adaptation of the MF generator. The view includes the KSeF number and acquisition
date when available. This integration does not supply QR codes. Rendering a view
and validating XML against an XSD are separate operations.

## Rate limits

After authentication, the client reads current limits from `/rate-limits`.
Queues for metadata, XML and other operations track per-second, per-minute and
per-hour windows, including global limits returned by the API.

Available capacity allows a burst of requests. After HTTP 429, the affected
group waits according to `Retry-After`, expressed as seconds or an HTTP date.
Queue state belongs to one client in one process. The API response also reflects
usage by other applications sharing the account.

`KSEF_MAX_WAIT_SECONDS` sets the maximum wait for a single request, defaulting to
60 seconds. If that budget is exceeded, the export returns a partial result
with information on when to resume.

## Resuming

Omitting `--out` in `download` or `get` creates a new operation folder in system
temp, regardless of the working directory. Both commands return the absolute
`directory`, including partial export results. To resume an export, pass that
directory with `--out` and repeat the original query and formats. Omitting it
again starts a separate operation. An explicit relative `--out` is resolved
from the caller's working directory. The library requires a directory argument.

Repeat the same operation with the same output directory:

- XML is checked against the SHA-256 hash in KSeF metadata.
- Markdown is compared with a view generated from the XML.
- PDF is recognized by its KSeF number and source hash stored in PDF metadata.

PDF metadata supports cache reuse; it does not verify the integrity of the PDF
content. Existing files with conflicting content or missing source information
are preserved, and the operation reports an error.

The JSON result contains `complete`, `matched`, `processed`, `downloaded`,
`reused` and `files`. A failure may add `failedInvoice`, `error` and `retryAfterMs`.
Files in the output directory provide the state needed to resume; the summary
is returned in the response.

CLI exit codes are `0` for success, `1` for a command or configuration error,
and `2` for a partial export. Output files become visible atomically after a
complete write.
