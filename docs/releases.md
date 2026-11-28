# Releases

[GitHub](https://github.com/kucharskill/ksef-downloader) hosts the source, tests
and release notes. [npm](https://www.npmjs.com/package/ksef-downloader) distributes
the compiled CLI, MCP server, library and TypeScript declarations.

## Choosing a version

Run the current stable release:

```sh
npx -y --prefer-online ksef-downloader@latest --version
```

Select a particular release when you need to compare behavior or keep using a
known version:

```sh
npx -y ksef-downloader@0.1.1 --version
```

`latest` changes after a new stable package is published. An already running MCP
server keeps its loaded version until it is restarted. Source changes on GitHub
become available through npm after package publication completes.

## Reproducible installations

Selecting a package version fixes that package's code; dependencies may still
resolve within their allowed version ranges.

For a reproducible dependency tree, install the chosen version in your own
project, retain its `package-lock.json`, and restore it with `npm ci`.
