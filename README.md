# KSeF Downloader

Pobieranie faktur z KSeF jako XML, PDF i Markdown. Biblioteka TypeScript, narzędzie CLI
i serwer MCP dla Node.js 22.14+.

XML jest zapisywany w oryginalnej postaci. Na jego podstawie powstają opcjonalne
wizualizacje PDF i uproszczone pliki Markdown. Klient obsługuje logowanie certyfikatem,
odświeżanie sesji, stronicowanie wyników i limity API.

**Status:** wersja rozwojowa, przed pierwszą publikacją w npm.

## Szybki start

Po publikacji pakietu:

```sh
npx -y --prefer-online ksef-downloader@latest --env-file .env download --from 2026-10-01 --to 2026-10-17 --out ./faktury --formats xml,pdf,md
```

`@latest` wybiera bieżące wydanie, a `--prefer-online` sprawdza aktualność danych w npm.
Numer konkretnej wersji, np. `@0.1.0`, pozwala pozostać przy wybranym wydaniu.

## Konfiguracja

Ustaw zmienne środowiskowe lub zapisz je w pliku wskazanym przez `--env-file`:

```dotenv
KSEF_ENVIRONMENT=test
KSEF_NIP=YOUR_COMPANY_NIP
KSEF_CERT_PATH=C:/certificates/authentication.crt
KSEF_KEY_PATH=C:/certificates/authentication.key
KSEF_KEY_PASSWORD=YOUR_PRIVATE_KEY_PASSWORD
```

`KSEF_ENVIRONMENT` przyjmuje `test`, `demo` lub `production`. Domyślne środowisko to `test`.
Do logowania służy certyfikat uwierzytelniający KSeF wraz z zaszyfrowanym kluczem PEM
typu RSA lub EC. Podmiot wskazany przez NIP musi być dostępny dla właściciela certyfikatu.
Plik z konfiguracją przechowuj poza katalogami przeznaczonymi do publikacji.

## CLI

```sh
# Sprawdzenie logowania
npx -y --prefer-online ksef-downloader@latest --env-file .env auth-check

# Lista faktur kosztowych
npx -y --prefer-online ksef-downloader@latest --env-file .env list --from 2026-10-01 --to 2026-10-17

# Pobranie XML i wizualizacji
npx -y --prefer-online ksef-downloader@latest --env-file .env download --from 2026-10-01 --to 2026-10-17 --out ./faktury --formats xml,pdf,md

# Konwersja lokalnego XML
npx -y --prefer-online ksef-downloader@latest render faktura.xml --out faktura.pdf --format pdf
```

Domyślnie pobierane są faktury kosztowe. Opcja `--subject sales` wybiera sprzedażowe.
Dostępne filtry to `--seller-nip`, `--invoice-number` i `--date-type`
(`Issue`, `Invoicing`, `PermanentStorage`). Daty kalendarzowe są interpretowane w strefie
`Europe/Warsaw`; daty z godziną wymagają jawnego offsetu.

| Format | Zawartość                                                                                                          |
| ------ | ------------------------------------------------------------------------------------------------------------------ |
| XML    | Oryginalny dokument z KSeF, zapisywany przy każdym eksporcie                                                       |
| PDF    | Wizualizacja oparta na generatorze MF, przez pakiet [`@mdab25/ksef-pdf`](https://github.com/mdabrowski25/ksef-pdf) |
| MD     | Dane stron, daty, pozycje, kwota ogółem i wybrane informacje o płatności                                           |

Pliki są nazywane numerami KSeF. Ponowne uruchomienie eksportu wykorzystuje istniejące
dokumenty po sprawdzeniu źródła. Szczegóły formatów i wznawiania opisano w
[dokumentacji eksportu](docs/export.md).

## MCP

Serwer uruchamia polecenie `ksef-downloader mcp`. Przykładowa konfiguracja klienta:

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

Klient przekazuje wartości z `env` do procesu MCP. Ścieżki certyfikatu i klucza powinny
być bezwzględne. Na Windows można użyć zapisu `E:/certificates/authentication.crt`.
Jeśli klient wymaga pełnej ścieżki do programu, wskaż `npx.cmd` z instalacji Node.js.
Opcja `--env-file` pozwala współdzielić osobny plik ustawień z CLI.
Lokalizację cache npm można ustawić w środowisku klienta, np.
`npm_config_cache=E:/mpc/npm-cache` dla instalacji portable.
Nowa wersja zostanie wybrana przy kolejnym uruchomieniu serwera MCP.

| Narzędzie              | Działanie                                                     |
| ---------------------- | ------------------------------------------------------------- |
| `list_invoices`        | Pobiera pełną listę metadanych dla wybranego okresu i filtrów |
| `download_invoice_xml` | Pobiera pojedynczy XML według numeru KSeF                     |
| `export_invoices`      | Zapisuje faktury we wskazanym folderze i formatach            |

## Biblioteka

```ts
import { KsefClient, KsefDownloader, settingsFromEnv, invoicePdf } from 'ksef-downloader';

const downloader = new KsefDownloader(new KsefClient(settingsFromEnv()), { pdf: invoicePdf });
const result = await downloader.export({
  from: '2026-10-01',
  to: '2026-10-17',
  directory: './faktury',
  formats: ['xml', 'pdf', 'md'],
});
```

`KsefClient.list()` zwraca metadane, a `KsefClient.download()` oryginalne bajty XML.
Funkcje `invoiceMarkdown()` i `invoicePdf()` przyjmują również lokalne dokumenty.

## Rozwój

```sh
npm ci
npm run dev -- --help
npm run check
```

Biblioteka znajduje się w `src/`; `cli.ts` i `mcp.ts` udostępniają ją przez CLI i MCP.
Testy wykorzystują syntetyczne faktury i certyfikaty. CI obejmuje Windows i Linux oraz
Node.js 22 i 24.

[Wydawanie wersji i lokalna praca z agentami](docs/releases.md).

## Licencja

[MIT](LICENSE). Licencje głównych zależności opisano w [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
