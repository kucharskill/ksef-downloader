import { execFileSync } from 'node:child_process';
import { lstat, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = join(root, 'dist');
// Bundled dependency metadata must describe the tested override for consumers.
// Only the dependency range changes; renderer code and licenses stay intact.
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const rendererPath = join(root, 'node_modules/@mdab25/ksef-pdf/package.json');
const renderer = JSON.parse(await readFile(rendererPath, 'utf8'));
if (renderer.version !== manifest.dependencies['@mdab25/ksef-pdf'])
  throw new Error('Unexpected PDF renderer version');
renderer.dependencies.i18next = manifest.overrides.i18next;
await writeFile(rendererPath, JSON.stringify(renderer, null, 2) + '\n');
try {
  const stat = await lstat(output);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error('Build output must be a regular dist directory');
  await rm(output, { recursive: true });
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
execFileSync(
  process.execPath,
  [join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.build.json'],
  { cwd: root, stdio: 'inherit' },
);
