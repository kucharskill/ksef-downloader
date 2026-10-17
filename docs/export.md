# Eksport faktur

## Wyszukiwanie

Daty `YYYY-MM-DD` obejmują całe dni w strefie `Europe/Warsaw`. Daty z godziną muszą
zawierać offset, np. `2026-10-01T12:00:00+02:00`.

`Subject2` oznacza faktury kosztowe, a `Subject1` sprzedażowe. Biblioteka i MCP obsługują
także `Subject3` i `SubjectAuthorized`. W CLI dostępne są skróty `cost` i `sales`.

Okresy są dzielone na okna do 90 dni. Klient pobiera wszystkie strony i łączy wyniki
według numerów KSeF. Techniczne obcięcie odpowiedzi powoduje dalszy podział zakresu.
Jeśli kompletności nie da się potwierdzić, eksport zwraca błąd.

## Formaty

Każdy eksport zachowuje oryginalny XML. Opcja `--formats md,pdf` dodaje oba widoki.

Markdown obsługuje polskie dokumenty ze strukturą `Faktura`. Obejmuje dane stron,
daty, pozycje, kwotę ogółem oraz wybrane dane płatności. Szczegóły korekt i załączniki
pozostają w XML. Gdy XML zawiera takie dane, widok MD wskazuje, które z nich pominięto.
Komunikat opiera się na zawartości pól korekty i sekcji załącznika, a nie na samym
rodzaju faktury. Wartości kwot są przepisywane jako tekst.

PDF powstaje lokalnie przez `@mdab25/ksef-pdf` 1.1.1, niezależną adaptację generatora MF.
Zawiera numer KSeF i datę przyjęcia, jeśli jest dostępna. Obsługa kodów QR pozostaje poza
zakresem tej wersji. Generowanie widoku i walidacja XSD są odrębnymi operacjami.

## Kolejka

Po zalogowaniu klient odczytuje bieżące limity z `/rate-limits`. Kolejki dla metadanych,
XML i pozostałych operacji kontrolują okna sekundowe, minutowe i godzinowe.
Uwzględniają też globalne limity zwracane przez API.

Dostępny limit pozwala wykonać serię żądań. Po HTTP 429 wskazana grupa czeka zgodnie
z `Retry-After`, podanym w sekundach lub jako data HTTP. Stan kolejki dotyczy jednego
klienta w jednym procesie. Gdy konto jest używane również przez inne aplikacje,
odpowiedź API uwzględnia ich wykorzystanie limitu.

`KSEF_MAX_WAIT_SECONDS` określa budżet oczekiwania w pojedynczym żądaniu, domyślnie 60 s.
Po jego przekroczeniu eksport zwraca częściowy wynik i czas do wznowienia.

## Wznawianie

Powtórz tę samą operację z tym samym folderem docelowym:

- XML jest sprawdzany przez porównanie SHA-256 z metadanymi KSeF;
- MD jest porównywany z widokiem wygenerowanym z XML;
- PDF jest rozpoznawany po numerze KSeF i hashu źródła zapisanych w metadanych.

Metadane PDF służą do obsługi pamięci podręcznej. Nie potwierdzają integralności jego
treści. Pliki o innej zawartości lub bez informacji o źródle pozostają zachowane,
a operacja zwraca błąd.

Eksport zwraca JSON z polami `complete`, `matched`, `processed`, `downloaded`, `reused`
i `files`. Błąd może dodać `failedInvoice`, `error` i `retryAfterMs`.
Stan wznowienia wynika z plików w folderze docelowym; podsumowanie pozostaje w odpowiedzi.

Kody wyjścia CLI: `0` oznacza zakończoną operację, `1` błąd polecenia lub konfiguracji,
a `2` częściowy eksport. Pliki są publikowane atomowo po pełnym zapisie.
