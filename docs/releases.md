# Wydawanie wersji

GitHub przechowuje źródła, historię i wydania projektu. npm przechowuje gotową paczkę,
którą uruchamia `npx`. Zmiany w lokalnym katalogu trafiają do agentów po opublikowaniu
nowej wersji i ponownym uruchomieniu MCP.

## Codzienna praca

Kod rozwijamy w tym repozytorium. Polecenie `npm run dev -- ...` uruchamia bieżące źródła,
a `npm run check` sprawdza typy, testy i budowanie.

Agenci korzystają z opublikowanej wersji:

```sh
npx -y --prefer-online ksef-downloader@latest mcp
```

Ustawienia KSeF przekazujemy w sekcji `env` konfiguracji klienta MCP, jak w przykładzie
w README. Po aktualizacji paczki wystarczy ponownie uruchomić serwer MCP. `npx` sprawdzi wskazanie
`latest`, a potrzebne pliki pobierze przez npm. Działający proces pozostaje przy wersji,
z którą został uruchomiony. Zasady rozwiązywania wersji i pamięci podręcznej opisuje
[dokumentacja npm exec](https://docs.npmjs.com/cli/v11/commands/npm-exec/).

Do sprawdzania zmian przed publikacją służy osobny testowy MCP uruchamiany ze źródeł
lub z lokalnego archiwum `.tgz`. Pozwala to zachować zwykłe MCP agentów na wydaniu `latest`.

## Pierwsza publikacja

1. Utwórz publiczne repozytorium `kucharskill/ksef-downloader` i wybierz nazwę paczki dostępną na swoim koncie npm.
2. Sprawdź `name` i `repository.url` w `package.json`. Metadane wskazują
   `https://github.com/kucharskill/ksef-downloader`. Jeśli zmieniasz nazwę lub właściciela,
   uaktualnij też przykłady w README. Uruchom `npm install --package-lock-only`.
3. Zapisz zmiany w Git, wypchnij repozytorium i sprawdź wynik CI.
4. Uruchom `npm run release:prepare`. Polecenie sprawdzi projekt i utworzy gotowe archiwum
   w `work/releases/`. W końcowym podsumowaniu znajdziesz jego ścieżkę i sumę integralności.
5. Zaloguj się do swojego konta przez `npm login`, a następnie opublikuj wskazane archiwum:

   ```sh
   npm publish /path/to/ksef-downloader-0.1.0.tgz --access public --tag latest
   ```

6. W ustawieniach paczki npm dodaj Trusted Publisher: właściciela repozytorium, nazwę
   repozytorium i workflow `release.yml`. Zezwól na `npm publish`.
   Pierwsza publikacja przez nowe powiązanie musi nastąpić w ciągu dwóch dni od jego utworzenia.
   Szczegóły wymagań i OIDC: [Trusted publishing](https://docs.npmjs.com/trusted-publishers/).

Powiązanie można też dodać przez CLI npm 11.15.0 lub nowsze:

```sh
npm trust github ksef-downloader --repo kucharskill/ksef-downloader --file release.yml --allow-publish
```

Polecenie wymaga potwierdzenia 2FA. Po zapisaniu powiązania wydaj nową wersję przez
GitHub Release, aby sprawdzić publikację i aktywować powiązanie przed jego wygaśnięciem.
CLI i MCP odczytują numer wersji z `package.json`.

Workflow używa GitHub-hosted runnera z Node.js 24 i wymaga npm co najmniej 11.5.1.
Adres repozytorium w `package.json` musi odpowiadać repozytorium publikującemu.
Publikacja to osobna operacja od przygotowania archiwum.

## Kolejne wydanie

Po zakończeniu zmian wybierz nowy numer, np.:

```sh
npm version patch --no-git-tag-version
npm run release:prepare
```

Sprawdź utworzone archiwum i zapisz zmianę wersji w Git. Dodaj tag zgodny z `package.json`,
np. `v0.1.1`, i wypchnij zaakceptowane commity oraz tag. W GitHub utwórz wydanie dla tego tagu.

Opublikowanie GitHub Release uruchamia `.github/workflows/release.yml`:

1. sprawdzenie zgodności tagu, wersji paczki i adresu repozytorium;
2. instalacja zależności według `package-lock.json`;
3. kontrola typów, testy i budowanie;
4. utworzenie i kontrola zawartości archiwum;
5. publikacja tego archiwum w npm przez OIDC.

Wersja zwykła trafia do `latest`, a wersja taka jak `0.2.0-next.1` do `next`.
GitHub Release dla wersji z przyrostkiem musi mieć zaznaczone `prerelease`.

```sh
# Zwykłe użycie
npx -y --prefer-online ksef-downloader@latest mcp

# Wydanie testowe
npx -y --prefer-online ksef-downloader@next mcp

# Konkretne wydanie, np. do porównania zachowania
npx -y ksef-downloader@0.1.0 mcp
```

Ponowne uruchomienie workflow pomija publikację, jeżeli npm zawiera już dokładnie to
samo archiwum. Inna zawartość pod istniejącym numerem kończy się błędem.
Opublikowany numer jest niezmienny; korekta wymaga nowej wersji.
[Zasady publikowania npm](https://docs.npmjs.com/cli/v11/commands/npm-publish/).

## Lokalne sprawdzenie paczki

Uruchom archiwum zwrócone przez `npm run release:prepare`:

```sh
npx -y --package /absolute/path/ksef-downloader-0.1.0.tgz ksef-downloader --help
```

Na tym komputerze cache można wskazać przez `--cache E:/mpc/ksef-downloader/work/npm-cache`.
Powstaje wówczas lokalnie, obok materiałów roboczych projektu.

## Powtarzalność

CI i budowanie korzystają z `npm ci` oraz wersjonowanego `package-lock.json`.
Numer wydania identyfikuje gotowe archiwum. `latest` jest świadomie ruchomym wskazaniem
na bieżące zwykłe wydanie, a `next` na wydanie testowe.

Przypięcie numeru paczki ustala wersję jej kodu. npm może nadal dobierać zależności
przechodnie w dopuszczonych zakresach. Gdy potrzebne jest odtworzenie całego drzewa
zależności, zainstaluj wybrane wydanie w osobnym projekcie uruchomieniowym,
zachowaj jego `package-lock.json` i odtwarzaj instalację przez `npm ci`.
