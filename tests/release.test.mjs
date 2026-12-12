import { describe, expect, it, vi } from 'vitest';
import { packedPackage, releaseInfo } from '../scripts/release-info.mjs';
import { publishArchive, registryPackage } from '../scripts/publish-release.mjs';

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
  const info = { name: pkg.name, version: '0.1.3', channel: 'latest' };
  const packed = { archive: 'fixture.tgz', integrity: 'sha512-test' };
  const ready = { version: info.version, dist: { integrity: packed.integrity } };
  it('publishes a new archive once and confirms latest', async () => {
    let current = null;
    const npm = vi.fn(() => {
      current = ready;
    });
    await publishArchive(info, packed, { registry: async () => current, npm });
    expect(npm).toHaveBeenCalledOnce();
    expect(npm.mock.calls[0]).toContain('--provenance');
  });
  it('skips an identical existing archive', async () => {
    const npm = vi.fn();
    await publishArchive(info, packed, { registry: async () => ready, npm });
    expect(npm).not.toHaveBeenCalled();
  });
  it('rejects replacing a published version', async () => {
    const npm = vi.fn();
    await expect(
      publishArchive(info, packed, {
        registry: async () => ({ dist: { integrity: 'sha512-other' } }),
        npm,
      }),
    ).rejects.toThrow('different contents');
    expect(npm).not.toHaveBeenCalled();
  });
  it('waits for staged metadata without republishing', async () => {
    const npm = vi.fn();
    const pause = vi.fn();
    let checks = 0;
    await publishArchive(info, packed, {
      registry: async (version) =>
        version === 'latest' || ++checks >= 3 ? ready : { version: info.version },
      npm,
      pause,
    });
    expect(npm).not.toHaveBeenCalled();
    expect(pause).toHaveBeenCalledOnce();
  });
  it('keeps an ambiguous publication on the same version for retry', async () => {
    const npm = vi.fn();
    await expect(
      publishArchive(info, packed, {
        registry: async () => null,
        npm,
        pause: async () => {},
        attempts: 2,
      }),
    ).rejects.toThrow('retry the same release');
    await publishArchive(info, packed, { registry: async () => ready, npm });
    expect(npm).toHaveBeenCalledOnce();
  });
  it('reports registry failures without treating them as missing versions', async () => {
    await expect(
      registryPackage(pkg.name, pkg.version, async () => new Response('', { status: 503 })),
    ).rejects.toThrow('HTTP 503');
    expect(
      await registryPackage(pkg.name, pkg.version, async () => new Response('', { status: 404 })),
    ).toBeNull();
  });
});
