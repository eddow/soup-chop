import { readCached, writeCache } from './cache.js';

const UNPKG_BASE = 'https://unpkg.com';

export async function fetchReadme(pkg: string, version: string): Promise<string> {
  const cached = await readCached(pkg, version, 'README.md');
  if (cached !== null) return cached;

  const url = `${UNPKG_BASE}/${pkg}@${version}/README.md`;
  const res = await fetch(url);

  if (!res.ok) {
    throw new Error(`Failed to fetch README for ${pkg}@${version}: ${res.status} ${res.statusText}`);
  }

  const content = await res.text();
  await writeCache(pkg, version, 'README.md', content);

  return content;
}
