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
  for (const required of [
    'dist/cli.js',
    'dist/index.js',
    'dist/index.d.ts',
    'README.md',
    'LICENSE',
  ]) {
    if (!paths.includes(required)) throw new Error(`Missing package file: ${required}`);
  }
  for (const file of paths) {
    if (
      ![
        'README.md',
        'LICENSE',
        'THIRD_PARTY_NOTICES.md',
        'package.json',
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
