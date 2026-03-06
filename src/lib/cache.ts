import envPaths from 'env-paths';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const paths = envPaths('soup-chop');

export function cachePath(pkg: string, version: string, filename: string): string {
  return join(paths.cache, pkg, version, filename);
}

export async function readCached(pkg: string, version: string, filename: string): Promise<string | null> {
  try {
    return await readFile(cachePath(pkg, version, filename), 'utf-8');
  } catch {
    return null;
  }
}

export async function writeCache(pkg: string, version: string, filename: string, content: string): Promise<void> {
  const dir = join(paths.cache, pkg, version);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, filename), content, 'utf-8');
}
