import { mkdir, mkdtemp } from 'node:fs/promises';
import { isAbsolute, join, parse, resolve } from 'node:path';
import { tmpdir } from 'node:os';

/** Explicit CLI paths follow the caller's cwd; defaults never do. */
export async function outputDirectory(directory?: string): Promise<string> {
  if (directory !== undefined) {
    if (!directory.trim()) throw new Error('Output directory must not be empty');
    return resolve(directory);
  }
  const temporary = tmpdir();
  if (!isAbsolute(temporary) || (process.platform === 'win32' && parse(temporary).root.length < 2))
    throw new Error('System temp directory must be an absolute path');
  const root = join(temporary, 'ksef-downloader');
  await mkdir(root, { recursive: true, mode: 0o700 });
  return mkdtemp(join(root, 'operation-'));
}
