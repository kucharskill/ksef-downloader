# Releases

[GitHub](https://github.com/kucharskill/ksef-downloader) hosts the source, tests
and release notes. [npm](https://www.npmjs.com/package/ksef-downloader) distributes
the compiled CLI, JavaScript API and TypeScript declarations.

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

`latest` changes after a new stable package is published. Each invocation resolves
the selected package version when it starts. Source changes on GitHub become
available through npm after package publication completes.

## Reproducible installations

The CLI includes an npm shrinkwrap file to pin its dependency tree. An explicit
package version selects that release and its recorded dependencies.

For a reproducible dependency tree, install the chosen version in your own
project, retain its `package-lock.json`, and restore it with `npm ci`.
