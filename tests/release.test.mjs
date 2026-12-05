import { describe, expect, it } from 'vitest';
import { packedPackage, releaseInfo } from '../scripts/release-info.mjs';
import { needsPublishing } from '../scripts/publish-release.mjs';

const pkg = {
  name: 'ksef-downloader',
  version: '0.1.0',
  repository: { url: 'git+https://github.com/example/ksef-downloader.git' },
};

describe('npm pack reports', () => {
  const packed = { name: pkg.name, filename: 'ksef-downloader-0.1.0.tgz', files: [] };
  it('accepts array reports from earlier npm versions', () => {
    expect(packedPackage([packed], pkg.name)).toEqual(packed);
  });
  it('accepts reports keyed by package name', () => {
    expect(packedPackage({ [pkg.name]: packed }, pkg.name)).toEqual(packed);
  });
  it('rejects missing or unexpected package metadata', () => {
    for (const report of [null, [], {}, { [pkg.name]: {} }]) {
      expect(() => packedPackage(report, pkg.name)).toThrow('expected package report');
    }
  });
});

describe('release metadata', () => {
  it('selects latest for regular releases and next for prereleases', () => {
    expect(
      releaseInfo(pkg, { tag: 'v0.1.0', repository: 'example/ksef-downloader', prerelease: false })
        .channel,
    ).toBe('latest');
    expect(releaseInfo({ ...pkg, version: '0.2.0-next.1' }, { prerelease: true }).channel).toBe(
      'next',
    );
  });
  it('rejects a tag for a different package version', () => {
    expect(() => releaseInfo(pkg, { tag: 'v0.1.1' })).toThrow('does not match');
  });
  it('requires the repository metadata used for publication', () => {
    expect(() =>
      releaseInfo({ ...pkg, repository: undefined }, { repository: 'example/ksef-downloader' }),
    ).toThrow('repository.url');
  });
  it('rejects inconsistent prerelease flags and malformed versions', () => {
    expect(() => releaseInfo(pkg, { prerelease: true })).toThrow('prerelease');
    expect(() => releaseInfo({ ...pkg, version: 'latest' })).toThrow('Expected a version');
  });
});

describe('repeat publication', () => {
  it('publishes a new version', async () => {
    expect(
      await needsPublishing(pkg, 'sha512-test', async () => new Response('', { status: 404 })),
    ).toBe(true);
  });
  it('skips an identical existing archive', async () => {
    expect(
      await needsPublishing(pkg, 'sha512-test', async () =>
        Response.json({ dist: { integrity: 'sha512-test' } }),
      ),
    ).toBe(false);
  });
  it('rejects replacing a published version', async () => {
    await expect(
      needsPublishing(pkg, 'sha512-new', async () =>
        Response.json({ dist: { integrity: 'sha512-old' } }),
      ),
    ).rejects.toThrow('different contents');
  });
  it('reports registry failures instead of treating them as a missing version', async () => {
    await expect(
      needsPublishing(pkg, 'sha512-test', async () => new Response('', { status: 503 })),
    ).rejects.toThrow('HTTP 503');
  });
});
