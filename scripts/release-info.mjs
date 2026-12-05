import { readFile, appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

export function packedPackage(report, name) {
  const packed = Array.isArray(report) ? report.find((pkg) => pkg.name === name) : report?.[name];
  if (
    !packed ||
    packed.name !== name ||
    !Array.isArray(packed.files) ||
    typeof packed.filename !== 'string'
  ) {
    throw new Error('npm pack did not return the expected package report');
  }
  return packed;
}

export function releaseInfo(pkg, { tag, repository, prerelease } = {}) {
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version)) {
    throw new Error('Expected a version such as 0.1.0 or 0.2.0-next.1');
  }
  if (tag && tag !== `v${pkg.version}`) {
    throw new Error(`Release tag ${tag} does not match package version ${pkg.version}`);
  }
  const next = pkg.version.includes('-');
  if (prerelease !== undefined && prerelease !== next) {
    throw new Error('GitHub prerelease flag must match the package version');
  }
  if (repository) {
    const url = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
    if (url?.replace(/^git\+/, '').replace(/\.git$/, '') !== `https://github.com/${repository}`) {
      throw new Error('Set package.json repository.url to the publishing GitHub repository');
    }
  }
  return { name: pkg.name, version: pkg.version, channel: next ? 'next' : 'latest' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const pkg = JSON.parse(await readFile('package.json', 'utf8'));
  const info = releaseInfo(pkg, {
    tag: process.env.RELEASE_TAG,
    repository: process.env.GITHUB_REPOSITORY,
    prerelease:
      process.env.RELEASE_PRERELEASE === undefined
        ? undefined
        : process.env.RELEASE_PRERELEASE === 'true',
  });
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(
      process.env.GITHUB_OUTPUT,
      `version=${info.version}\nchannel=${info.channel}\n`,
    );
  }
  console.log(JSON.stringify(info));
}
