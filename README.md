# KSeF Downloader

Biblioteka TypeScript/Node.js, CLI i serwer MCP do pobierania faktur z KSeF 2.0.
Nie tworzy ani nie wysyła faktur. XML pobrany z KSeF jest zawsze zachowywany w oryginalnej
postaci. PDF i uproszczony Markdown są opcjonalnymi widokami tego samego dokumentu.

Projekt wymaga Node.js 22.14 lub nowszego. Nie wymaga Pythona, Dockera ani przeglądarki.

## Uruchomienie

Pakiet nie został jeszcze opublikowany. Poniższe krótkie wywołanie będzie dostępne po
publikacji w npm pod wybraną nazwą:

```powershell
npx ksef-downloader download --from 2026-04-01 --to 2026-10-17 --out ./faktury --formats xml,pdf,md
```

Z lokalnych źródeł:

```powershell
npm ci
npm run build
node dist/cli.js --help
node dist/cli.js --env-file .env auth-check
node dist/cli.js --env-file .env download --from 2026-04-01 --to 2026-10-17 --out ./work/faktury --formats xml,pdf,md
```

Przy rozwijaniu projektu można pominąć osobne budowanie:

```powershell
npm run dev -- --help
npm run dev -- --env-file .env list --from 2026-10-01 --to 2026-10-17
```

Użytkownik opublikowanego pakietu otrzyma gotowy JavaScript. Nie uruchamia kompilatora
i nie pobiera źródeł MF w trakcie generowania faktury. npm instaluje gotową zależność
`@mdab25/ksef-pdf` 1.1.1, która jest niezależnym portem generatora MF dla Node.js.

## Konfiguracja certyfikatu

Skopiuj `.env.example` do prywatnego `.env` i uzupełnij:

| Zmienna                 | Znaczenie                                                                 |
| ----------------------- | ------------------------------------------------------------------------- |
| `KSEF_ENVIRONMENT`      | `test` (domyślne), `demo` lub `production`                                |
| `KSEF_NIP`              | NIP podmiotu, w którego kontekście następuje logowanie                    |
| `KSEF_CERT_PATH`        | Ścieżka do certyfikatu uwierzytelniającego PEM (`.crt`)                   |
| `KSEF_KEY_PATH`         | Ścieżka do odpowiadającego klucza prywatnego PEM (`.key`)                 |
| `KSEF_KEY_PASSWORD`     | Hasło do zaszyfrowanego klucza                                            |
| `KSEF_MAX_WAIT_SECONDS` | Maksymalne oczekiwanie na dostępny limit w jednym żądaniu, domyślnie 60 s |

Certyfikat offline nie służy do logowania. Obsługiwane są klucze RSA i EC, które muszą
pasować do ważnego certyfikatu. Certyfikat musi mieć odpowiednie uprawnienia do podanego NIP.

Hasła nie przekazuje się w argumentach CLI. `.env`, certyfikaty, pobrane faktury i katalog
`work/` są pomijane przez Git. Sesje i tokeny są przechowywane wyłącznie w pamięci procesu.
Ochrona pliku `.env` i konfiguracji klienta MCP należy do właściciela komputera.

## Wybór faktur i formatów

```powershell
node dist/cli.js --env-file .env list --from 2026-10-01 --to 2026-10-17 --subject cost
node dist/cli.js --env-file .env download --from 2026-10-01 --to 2026-10-17 --subject sales --seller-nip 5261040828 --out ./work/faktury
node dist/cli.js --env-file .env download --from 2026-10-01 --to 2026-10-17 --invoice-number "FV/123/2026" --out ./work/wybrane --formats md,pdf
```

- `cost` oznacza `Subject2`, `sales` oznacza `Subject1`.
- Daty `YYYY-MM-DD` oznaczają całe dni w strefie `Europe/Warsaw`.
- Daty z godziną muszą zawierać offset, np. `2026-10-01T12:00:00+02:00`.
- `--date-type` przyjmuje `Issue`, `Invoicing` lub `PermanentStorage`.
- Długie okresy są dzielone na okna do 90 dni. Wszystkie strony są pobierane,
  a wyniki na granicach okien deduplikowane po numerze KSeF.
- Przy technicznym obcięciu wyników zakres jest dzielony na mniejsze okna.
  Jeśli podział nie zapewnia kompletności, operacja zgłasza błąd.
- `--formats md,pdf` również zapisuje XML. Nazwa każdego pliku bazuje na numerze KSeF.

Markdown zawiera dane stron, daty, pozycje, kwotę ogółem oraz wybrane dane płatności.
Jest formatem uproszczonym: pomija część pól, szczegóły korekt i załączniki.
Kwoty są przepisywane jako ciągi znaków, bez ponownego obliczania z użyciem liczb zmiennoprzecinkowych.
Obecny parser MD obsługuje polską strukturę `Faktura`; inne typy dokumentów można zachować w XML.

PDF wykorzystuje układ z niezależnej adaptacji generatora MF. Przekazujemy mu rzeczywisty
numer KSeF i datę przyjęcia, jeżeli jest dostępna. W tej wersji nie generujemy URL ani kodów QR.
Wizualizacja nie zastępuje pełnego XML i nie stanowi walidacji XSD ani potwierdzenia podatkowego.

## Limity, kolejka i wznowienie

Klient po zalogowaniu pobiera aktualne limity z `/rate-limits`. Osobne kolejki dla metadanych,
pobierania XML i pozostałych operacji pilnują okien sekundowych, minutowych i godzinowych.
Limity globalne są stosowane dodatkowo, jeżeli API je zwróci.

Nie ma stałej pauzy po każdej fakturze. Dostępny limit pozwala pobrać serię dokumentów.
Po HTTP 429 kolejka respektuje `Retry-After` w sekundach lub jako datę HTTP. Wstrzymuje
daną grupę, bez blokowania innych grup. Stan lokalnej kolejki dotyczy jednego klienta
w jednym procesie. Inne aplikacje lub procesy mogą zużywać ten sam limit konta;
w takim przypadku wiążąca jest odpowiedź KSeF.

Jeżeli oczekiwanie przekracza `KSEF_MAX_WAIT_SECONDS`, eksport zwraca `complete: false`,
opis błędu i `retryAfterMs`. CLI kończy się kodem 2. Powtórz tę samą operację po wskazanym
czasie. Możesz zwiększyć budżet oczekiwania, jeżeli świadomie chcesz utrzymać długą kolejkę.

Przy wznowieniu istniejący XML jest porównywany z SHA-256 zwracanym przez KSeF.
MD jest porównywany z aktualnym widokiem źródłowego XML. PDF utworzony przez ten projekt
zawiera identyfikator źródłowego XML w metadanych, używany do rozpoznania pasującego pliku.
To informacja do obsługi pamięci podręcznej, nie podpis cyfrowy ani dowód niezmienności PDF.
Pliki z inną zawartością lub bez informacji o źródle nie są nadpisywane.

Eksport nie zapisuje manifestu. Wynik jest zwracany jako JSON z liczbą znalezionych,
przetworzonych, pobranych i wykorzystanych ponownie dokumentów oraz ścieżkami plików.
Pliki są publikowane atomowo po pełnym zapisie, bez zastępowania istniejącego celu.

## Konwersja lokalnego XML

Nie wymaga logowania ani ustawień KSeF:

```powershell
node dist/cli.js render faktura.xml --out faktura.md --format md
node dist/cli.js render faktura.xml --out faktura.pdf --format pdf --ksef-number NUMER_KSEF
```

## Biblioteka

```typescript
import { KsefClient, KsefDownloader, settingsFromEnv, invoicePdf } from 'ksef-downloader';

const client = new KsefClient(settingsFromEnv());
const downloader = new KsefDownloader(client, { pdf: invoicePdf });
const result = await downloader.export({
  from: '2026-10-01',
  to: '2026-10-17',
  subject: 'Subject2',
  directory: './faktury',
  formats: ['xml', 'pdf', 'md'],
});
console.log(result);
```

`client.list()` zwraca metadane. `client.download(numerKsef)` zwraca oryginalne bajty XML
i hash odpowiedzi. `invoiceMarkdown()` oraz `invoicePdf()` działają także na lokalnych danych.
Biblioteka nie zależy od CLI ani od uruchomionego MCP.

## MCP

Po publikacji: `npx ksef-downloader mcp`. Lokalnie: `node dist/cli.js mcp`.
Przykład konfiguracji klienta MCP:

```json
{
  "mcpServers": {
    "ksef-downloader": {
      "command": "node",
      "args": ["E:/mpc/ksef-downloader/dist/cli.js", "--env-file", "E:/private/ksef.env", "mcp"]
    }
  }
}
```

Serwer udostępnia tylko trzy narzędzia:

| Narzędzie              | Zastosowanie                                          |
| ---------------------- | ----------------------------------------------------- |
| `list_invoices`        | Pełna lista metadanych dla wybranego okresu i filtrów |
| `download_invoice_xml` | Pojedynczy XML na podstawie numeru KSeF               |
| `export_invoices`      | Eksport do folderu w wybranych formatach              |

Parametry okresu to `from`, `to`, `subject`, `dateType`, opcjonalnie `sellerNip` i `invoiceNumber`.
Eksport dodatkowo przyjmuje `directory` oraz `formats`. Przy dużych eksportach zwiększ
timeout narzędzi w swoim kliencie MCP albo pozostaw krótki budżet oczekiwania i wznawiaj operację.
STDOUT jest zarezerwowane dla protokołu MCP. Dane certyfikatu i hasło nie są narzędziami MCP.

## Rozwój i testy

```powershell
npm run typecheck
npm test
npm run test:coverage
npm run build
npm pack --dry-run
```

`src/` zawiera bibliotekę oraz cienkie adaptery `cli.ts` i `mcp.ts`.
Testy offline używają sztucznych faktur i certyfikatów tworzonych podczas testu.
Nie wymagają konta KSeF. CI jest przygotowane dla Windows/Linux oraz Node 22/24;
te środowiska zostaną sprawdzone po uruchomieniu workflow w GitHub.
Pomiar pokrycia obejmuje bibliotekę. CLI i MCP mają osobne testy integracyjne adapterów.

Przed publikacją należy wybrać docelową nazwę i właściciela pakietu, uzupełnić adres
repozytorium w `package.json`, przejrzeć licencję, uruchomić `npm run check` i sprawdzić
zawartość `npm pack`. Publikacja w GitHub i npm jest osobnym krokiem.

## Źródła

- [Oficjalne API KSeF](https://api.ksef.mf.gov.pl/docs/v2)
- [Uwierzytelnianie](https://github.com/CIRFMF/ksef-api/blob/main/uwierzytelnianie.md)
- [Generator PDF dla Node.js](https://github.com/mdabrowski25/ksef-pdf)
- [Licencje zależności](THIRD_PARTY_NOTICES.md)
