import { execFileSync } from 'node:child_process';
import { mkdir, readFile, appendFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { packedPackage, releaseInfo } from './release-info.mjs';

const pkg = JSON.parse(await readFile('package.json', 'utf8'));
const info = releaseInfo(pkg);
const directory = resolve('.tmp/releases', `${info.version}-${randomUUID().slice(0, 8)}`);
await mkdir(directory, { recursive: true });
if (!process.env.npm_execpath) throw new Error('Run this script with npm run release:prepare');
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
for (const file of ['dist/cli.js', 'dist/index.js', 'dist/index.d.ts', 'README.md', 'LICENSE']) {
  if (!paths.includes(file)) throw new Error(`Missing package file: ${file}`);
}
for (const file of paths) {
  if (
    !['README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'package.json'].includes(file) &&
    !file.startsWith('dist/') &&
    !file.startsWith('docs/')
  ) {
    throw new Error(`Unexpected package file: ${file}`);
  }
}
const archive = join(directory, packed.filename);
if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `archive=${archive}\n`);
}
console.log(
  JSON.stringify({ ...info, archive, integrity: packed.integrity, files: paths.length }, null, 2),
);
