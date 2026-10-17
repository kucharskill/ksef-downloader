import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { releaseInfo } from './release-info.mjs';

export async function needsPublishing(info, integrity, fetcher = fetch) {
  const response = await fetcher(
    `https://registry.npmjs.org/${encodeURIComponent(info.name)}/${info.version}`,
  );
  if (response.status === 404) return true;
  if (!response.ok) throw new Error(`Cannot check npm package: HTTP ${response.status}`);
  const published = await response.json();
  if (published.dist?.integrity !== integrity) {
    throw new Error(
      'This version is already published with different contents. Choose a new version.',
    );
  }
  return false;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const info = releaseInfo(pkg);
  const archive = process.env.PACKAGE_ARCHIVE;
  if (!archive || !process.env.npm_execpath)
    throw new Error('Run npm run release:publish with PACKAGE_ARCHIVE set');
  const integrity = `sha512-${createHash('sha512')
    .update(await readFile(archive))
    .digest('base64')}`;
  if (await needsPublishing(info, integrity)) {
    execFileSync(
      process.execPath,
      [
        process.env.npm_execpath,
        'publish',
        archive,
        '--access',
        'public',
        '--tag',
        info.channel,
        '--registry',
        'https://registry.npmjs.org',
      ],
      { stdio: 'inherit' },
    );
  } else
    console.log(`${info.name}@${info.version} already contains this archive; publication skipped.`);
}
