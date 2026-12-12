import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

export async function registryPackage(name, version, fetcher = fetch) {
  const response = await fetcher(
    `https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`,
    {
      headers: { 'cache-control': 'no-cache' },
    },
  );
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Cannot check npm package: HTTP ${response.status}`);
  return response.json();
}

export function runNpm(...args) {
  if (!process.env.npm_execpath) throw new Error('Run release commands through npm');
  execFileSync(process.execPath, [process.env.npm_execpath, ...args], { stdio: 'inherit' });
}

export async function publishArchive(
  info,
  packed,
  {
    registry = (version) => registryPackage(info.name, version),
    npm = runNpm,
    pause = () => wait(10000),
    attempts = 60,
  } = {},
) {
  const checkIntegrity = (current) => {
    if (current?.dist?.integrity && current.dist.integrity !== packed.integrity)
      throw new Error('This version is already published with different contents');
  };
  const existing = await registry(info.version);
  checkIntegrity(existing);
  // A staged package already exists: wait for it instead of publishing it again.
  if (!existing)
    npm(
      'publish',
      packed.archive,
      '--access',
      'public',
      '--tag',
      info.channel,
      '--registry',
      'https://registry.npmjs.org',
      '--provenance',
    );
  for (let attempt = 0; attempt < attempts; attempt++) {
    const current = await registry(info.version);
    checkIntegrity(current);
    if (
      current?.dist?.integrity === packed.integrity &&
      (await registry(info.channel))?.version === info.version
    )
      return;
    if (attempt + 1 < attempts) await pause();
  }
  throw new Error(`Registry confirmation pending for ${info.version}; retry the same release`);
}
