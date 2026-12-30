import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { nextVersion } from './versions.mjs';
import { prepareArchive } from './prepare-release.mjs';
import { publishArchive, runNpm } from './publish-release.mjs';
import { releaseInfo } from './release-info.mjs';

export const policy = {
  repository: 'kucharskill/ksef-downloader',
  name: 'ksef-downloader',
  initial: { tag: 'v0.1.2', version: '0.1.2', source: '5a56fd3b1fe94b292d7b52b026c5930bcdf88f4b' },
};
const runGit = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

export function assertReleaseEnvironment(env = process.env) {
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_REPOSITORY !== policy.repository ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    !env.GH_TOKEN
  ) {
    throw new Error('Run automated releases only on main in this repository in GitHub Actions');
  }
}

async function githubRequest(path, body) {
  const response = await fetch(`https://api.github.com/repos/${policy.repository}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${process.env.GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'ksef-downloader-release',
    },
    body: body && JSON.stringify(body),
  });
  if (response.status === 404 && !body) return null;
  if (!response.ok) throw new Error(`GitHub release request failed: HTTP ${response.status}`);
  return response.json();
}

export async function releasePending({
  git = runGit,
  npm = runNpm,
  prepare = prepareArchive,
  publish = publishArchive,
  github = githubRequest,
  initial = policy.initial,
  log = console.log,
} = {}) {
  const tagCommit = (name) =>
    git('tag', '--list', name) ? git('rev-parse', `refs/tags/${name}^{commit}`) : null;
  git('fetch', 'origin', 'refs/heads/main:refs/remotes/origin/main', '--tags');
  git('merge-base', '--is-ancestor', initial.source, 'origin/main');
  if (tagCommit(initial.tag) !== initial.source) throw new Error('Invalid bootstrap tag');
  const baseline = JSON.parse(git('show', `${initial.source}:package.json`));
  if (baseline.name !== policy.name || baseline.version !== initial.version)
    throw new Error('Invalid bootstrap package');
  const pending = git('rev-list', '--reverse', '--topo-order', `${initial.source}..origin/main`)
    .split('\n')
    .filter(Boolean);
  let previous = initial.version;
  for (const source of pending) {
    const marker = `release-source-${source}`;
    const assigned = tagCommit(marker);
    const expected = nextVersion(previous, git('log', '-1', '--format=%B', source));
    const version = assigned
      ? JSON.parse(git('show', `${assigned}:package.json`)).version
      : expected;
    const tag = `v${version}`;
    if (
      version !== expected ||
      (assigned && (git('rev-parse', `${assigned}^`) !== source || tagCommit(tag) !== assigned))
    ) {
      throw new Error(`Inconsistent release assignment for ${source}`);
    }
    previous = version;
    const released = assigned ? await github(`/releases/tags/${tag}`) : null;
    if (released && !released.draft) continue;
    if (released?.draft) throw new Error(`Unexpected draft release: ${tag}`);
    if (!assigned && tagCommit(tag)) throw new Error(`Version already assigned: ${tag}`);

    // Version commits are detached children of their source and never update main.
    git('switch', '--detach', assigned ?? source);
    const lockfile = git('ls-files', 'npm-shrinkwrap.json')
      ? 'npm-shrinkwrap.json'
      : 'package-lock.json';
    if (!assigned) {
      npm('version', version, '--no-git-tag-version', '--ignore-scripts');
      git('add', 'package.json', lockfile);
      git('commit', '-m', `Release ${tag} from ${source}`);
      git('tag', marker);
      git('tag', tag);
      git('push', '--atomic', 'origin', `refs/tags/${marker}`, `refs/tags/${tag}`);
    }
    const manifest = JSON.parse(git('show', 'HEAD:package.json'));
    const lock = JSON.parse(git('show', `HEAD:${lockfile}`));
    const info = releaseInfo(manifest, { repository: policy.repository, tag });
    if (
      manifest.name !== policy.name ||
      manifest.version !== version ||
      lock.version !== version ||
      lock.packages?.['']?.version !== version
    )
      throw new Error('Wrong release package identity or lockfile version');
    npm('ci');
    npm('run', 'check');
    const packed = await prepare();
    if (packed.name !== policy.name || packed.version !== version || !packed.integrity)
      throw new Error('Prepared archive does not match the assigned release');
    await publish(info, packed);
    await github('/releases', {
      tag_name: tag,
      name: tag,
      body: `${git('log', '-1', '--format=%s', source)}\n\nSource: ${source}`,
    });
    log(`Released ${source} as ${tag}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assertReleaseEnvironment();
  runGit('config', 'user.name', 'github-actions[bot]');
  runGit('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
  await releasePending();
}
