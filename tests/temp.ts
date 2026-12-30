import { mkdir, mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export async function testDirectory(prefix: string): Promise<string> {
  const root = fileURLToPath(new URL('../.tmp/tests/', import.meta.url));
  await mkdir(root, { recursive: true });
  return mkdtemp(join(root, prefix));
}
