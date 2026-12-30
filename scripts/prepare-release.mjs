import { execFileSync } from 'node:child_process';
import { mkdir, readFile, appendFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { packedPackage, releaseInfo } from './release-info.mjs';

export async function prepareArchive() {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const info = releaseInfo(pkg);
  const directory = resolve('.tmp/releases', `${info.version}-${randomUUID().slice(0, 8)}`);
  await mkdir(directory, { recursive: true });
  if (!process.env.npm_execpath) throw new Error('Run package preparation through npm');
  const report = JSON.parse(
    execFileSync(
      process.execPath,
      [
        process.env.npm_execpath,
        'pack',
        '--ignore-scripts',
        '--json',
        '--pack-destination',
        directory,
      ],
      { encoding: 'utf8' },
    ),
  );
  const packed = packedPackage(report, info.name);
  const paths = packed.files.map((file) => file.path);
  // The renderer is bundled so npm consumers retain the patched i18next tree.
  const rendererPackages = new Set([
    '@mdab25/ksef-pdf',
    '@noble/ciphers',
    '@noble/hashes',
    '@swc/helpers',
    'base64-js',
    'brotli',
    'browserify-zlib',
    'clone',
    'dfa',
    'fast-deep-equal',
    'fontkit',
    'i18next',
    'js-md5',
    'linebreak',
    'pako',
    'pdfkit',
    'pdfmake',
    'png-js',
    'restructure',
    'sax',
    'tiny-inflate',
    'tslib',
    'unicode-properties',
    'unicode-trie',
    'xml-js',
    'xmldoc',
  ]);
  if (
    !packed.bundled?.includes('@mdab25/ksef-pdf') ||
    !packed.bundled?.includes('i18next') ||
    packed.bundled.some((name) => !rendererPackages.has(name))
  )
    throw new Error('Unexpected bundled renderer dependencies');
  for (const required of [
    'dist/cli.js',
    'dist/index.js',
    'dist/index.d.ts',
    'README.md',
    'LICENSE',
    'npm-shrinkwrap.json',
  ]) {
    if (!paths.includes(required)) throw new Error(`Missing package file: ${required}`);
  }
  for (const file of paths) {
    if (file.startsWith('node_modules/')) {
      const name = file.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
      if (
        !rendererPackages.has(name) ||
        /(?:^|\/)(?:\.env(?:\.[^/]*)?|\.npmrc|AGENTS\.md|CODEX\.md|CLAUDE\.md|GEMINI\.md|\.local|\.git|\.tmp)(?:\/|$)/i.test(
          file,
        )
      )
        throw new Error(`Unexpected bundled file: ${file}`);
      continue;
    }
    if (
      ![
        'README.md',
        'LICENSE',
        'THIRD_PARTY_NOTICES.md',
        'package.json',
        'npm-shrinkwrap.json',
        'docs/export.md',
        'docs/releases.md',
      ].includes(file) &&
      !/^dist\/[a-z-]+\.(?:js|d\.ts)$/.test(file)
    ) {
      throw new Error(`Unexpected package file: ${file}`);
    }
  }
  return {
    ...info,
    archive: join(directory, packed.filename),
    integrity: packed.integrity,
    files: paths.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const packed = await prepareArchive();
  if (process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, `archive=${packed.archive}\n`);
  console.log(JSON.stringify(packed, null, 2));
}
