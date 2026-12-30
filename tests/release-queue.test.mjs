import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertReleaseEnvironment, policy, releasePending } from '../scripts/release.mjs';
import { nextVersion } from '../scripts/versions.mjs';

describe('version instructions', () => {
  it('defaults every commit, including documentation, to patch', () => {
    expect(nextVersion('0.1.2', 'Update documentation')).toBe('0.1.3');
  });
  it.each([
    ['patch', '0.1.3'],
    ['minor', '0.2.0'],
    ['major', '1.0.0'],
  ])('supports an explicit %s instruction', (bump, expected) => {
    expect(nextVersion('0.1.2', `Update API\n\nRelease-Bump: ${bump}\n`)).toBe(expected);
  });
  it('rejects ambiguous or invalid instructions', () => {
    expect(() => nextVersion('0.1.2', 'Release-Bump: minor\nRelease-Bump: major')).toThrow('one');
    expect(() => nextVersion('0.1.2', 'Release-Bump: unknown')).toThrow('Unknown');
    expect(() => nextVersion('latest', '')).toThrow('baseline');
  });
  it('pins the existing release and rejects local, foreign and feature-branch publication', () => {
    expect(policy.initial).toEqual({
      tag: 'v0.1.2',
      version: '0.1.2',
      source: '5a56fd3b1fe94b292d7b52b026c5930bcdf88f4b',
    });
    expect(() => assertReleaseEnvironment({})).toThrow('GitHub Actions');
    const env = {
      GITHUB_ACTIONS: 'true',
      GITHUB_REPOSITORY: policy.repository,
      GITHUB_REF: 'refs/heads/main',
      GH_TOKEN: 'fixture',
    };
    expect(() => assertReleaseEnvironment(env)).not.toThrow();
    expect(() => assertReleaseEnvironment({ ...env, GITHUB_REF: 'refs/heads/feature' })).toThrow();
    expect(() =>
      assertReleaseEnvironment({ ...env, GITHUB_REPOSITORY: 'example/other' }),
    ).toThrow();
  });
});

describe('release queue using isolated local Git repositories', () => {
  let root, checkout, git, initial;
  let published, releases, prepare, publish, github, npm;

  beforeEach(async () => {
    const directory = fileURLToPath(new URL('../.tmp/release-tests/', import.meta.url));
    await mkdir(directory, { recursive: true });
    root = await mkdtemp(join(directory, 'run-'));
    checkout = join(root, 'checkout');
    const remote = join(root, 'remote.git');
    execFileSync('git', ['init', '--bare', remote], { stdio: 'pipe' });
    execFileSync('git', ['init', '-b', 'main', checkout], { stdio: 'pipe' });
    git = (...args) =>
      execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim();
    git('config', 'user.name', 'Release Test');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'core.hooksPath', '.git/hooks');
    const pkg = {
      name: policy.name,
      version: '0.1.2',
      repository: { url: `git+https://github.com/${policy.repository}.git` },
    };
    await writeFile(join(checkout, 'package.json'), JSON.stringify(pkg));
    await writeFile(
      join(checkout, 'package-lock.json'),
      JSON.stringify({
        name: policy.name,
        version: pkg.version,
        lockfileVersion: 3,
        packages: { '': { name: policy.name, version: pkg.version } },
      }),
    );
    git('add', '.');
    git('commit', '-m', 'Existing published version');
    initial = { ...policy.initial, source: git('rev-parse', 'HEAD') };
    git('tag', initial.tag);
    git('remote', 'add', 'origin', remote);
    git('push', '-u', 'origin', 'main', '--tags');
    published = new Map();
    releases = new Map();
    npm = vi.fn((...args) => {
      if (args[0] === 'version')
        execFileSync(process.execPath, [process.env.npm_execpath, ...args], {
          cwd: checkout,
          stdio: 'pipe',
        });
    });
    prepare = vi.fn(async () => {
      const pkg = JSON.parse(await readFile(join(checkout, 'package.json'), 'utf8'));
      return {
        name: pkg.name,
        version: pkg.version,
        integrity: createHash('sha256').update(JSON.stringify(pkg)).digest('hex'),
      };
    });
    publish = vi.fn(async (info, packed) => {
      if (published.has(info.version)) expect(published.get(info.version)).toBe(packed.integrity);
      published.set(info.version, packed.integrity);
    });
    github = vi.fn(async (path, body) => {
      if (!body) return releases.get(path.split('/').pop()) ?? null;
      if (releases.has(body.tag_name)) throw new Error('Duplicate GitHub Release');
      releases.set(body.tag_name, body);
      return body;
    });
  });

  afterEach(async () => {
    if (root) await rm(root, { recursive: true, force: true });
  });
  const options = () => ({ git, initial, npm, prepare, publish, github, log: () => {} });
  async function sourceCommit(message) {
    await writeFile(join(checkout, 'README.md'), `${message}\n`);
    git('add', 'README.md');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  }

  it('does not republish history at or before the verified baseline', async () => {
    await releasePending(options());
    expect(publish).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });

  it('versions and records a published CLI shrinkwrap instead of a development lockfile', async () => {
    git('mv', 'package-lock.json', 'npm-shrinkwrap.json');
    const source = await sourceCommit('Pin CLI dependencies for npx installations');
    git('push', 'origin', 'main');
    await releasePending(options());
    const lock = JSON.parse(git('show', 'v0.1.3:npm-shrinkwrap.json'));
    expect(lock.version).toBe('0.1.3');
    expect(lock.packages[''].version).toBe('0.1.3');
    expect(git('rev-parse', 'v0.1.3^')).toBe(source);
    expect(git('status', '--porcelain')).toBe('');
    await releasePending(options());
    expect(publish).toHaveBeenCalledOnce();
  }, 30000);

  it('releases each commit from a multi-commit push, including documentation', async () => {
    const first = await sourceCommit('Document invoice exports');
    const second = await sourceCommit('Clarify version selection');
    git('push', 'origin', 'main');
    await releasePending(options());
    expect([...published.keys()]).toEqual(['0.1.3', '0.1.4']);
    expect([...releases.keys()]).toEqual(['v0.1.3', 'v0.1.4']);
    for (const [source, version] of [
      [first, '0.1.3'],
      [second, '0.1.4'],
    ]) {
      expect(git('rev-parse', `v${version}^`)).toBe(source);
      expect(git('rev-parse', `release-source-${source}`)).toBe(git('rev-parse', `v${version}`));
      const lock = JSON.parse(git('show', `v${version}:package-lock.json`));
      expect(lock.version).toBe(version);
      expect(lock.packages[''].version).toBe(version);
    }
    expect(git('rev-parse', 'origin/main')).toBe(second);
    await releasePending(options());
    expect(publish).toHaveBeenCalledTimes(2);
  }, 30000);

  it('retries the same assigned version after npm succeeds but GitHub Release fails', async () => {
    const source = await sourceCommit('Improve invoice output');
    git('push', 'origin', 'main');
    const original = github;
    let fail = true;
    github = async (path, body) => {
      if (body && fail) {
        fail = false;
        throw new Error('GitHub unavailable');
      }
      return original(path, body);
    };
    await expect(releasePending(options())).rejects.toThrow('GitHub unavailable');
    const assignment = git('rev-parse', `release-source-${source}`);
    await releasePending(options());
    expect(git('rev-parse', 'v0.1.3')).toBe(assignment);
    expect([...published.keys()]).toEqual(['0.1.3']);
    expect([...releases.keys()]).toEqual(['v0.1.3']);
    expect(npm.mock.calls.filter((call) => call[0] === 'version')).toHaveLength(1);
  }, 30000);

  it('retains the assignment and blocks later commits when a check fails', async () => {
    const source = await sourceCommit('Update downloader');
    await sourceCommit('Document output');
    git('push', 'origin', 'main');
    prepare.mockRejectedValueOnce(new Error('Package check failed'));
    await expect(releasePending(options())).rejects.toThrow('Package check failed');
    const assignment = git('rev-parse', `release-source-${source}`);
    expect(publish).not.toHaveBeenCalled();
    await releasePending(options());
    expect(git('rev-parse', 'v0.1.3')).toBe(assignment);
    expect([...published.keys()]).toEqual(['0.1.3', '0.1.4']);
  }, 30000);

  it('refuses an occupied version and an inconsistent bootstrap tag', async () => {
    const source = await sourceCommit('Update output');
    git('push', 'origin', 'main');
    await expect(releasePending({ ...options(), initial: { ...initial, source } })).rejects.toThrow(
      'bootstrap tag',
    );
    git('tag', 'v0.1.3');
    await expect(releasePending(options())).rejects.toThrow('already assigned');
    expect(publish).not.toHaveBeenCalled();
  });
});
