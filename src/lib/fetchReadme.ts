import { readCached, writeCache } from './cache.js';
import { isExactVersion } from './isExactVersion.js';

const UNPKG_BASE = 'https://unpkg.com';

export function normalizeMarkdownOrigin(origin = 'README.md'): string {
  const normalized = origin.replace(/^\/+/, '');
  return normalized.length > 0 ? normalized : 'README.md';
}

export function markdownCacheFile(origin = 'README.md'): string {
  const normalized = normalizeMarkdownOrigin(origin);
  return normalized === 'README.md' ? normalized : `source__${normalized.replace(/\//g, '__')}`;
}

export async function fetchMarkdownFile(pkg: string, version: string, origin = 'README.md'): Promise<string> {
  const normalizedOrigin = normalizeMarkdownOrigin(origin);
  const cacheFile = markdownCacheFile(normalizedOrigin);
  const canCache = isExactVersion(version);
  if (canCache) {
    const cached = await readCached(pkg, version, cacheFile);
    if (cached !== null) return cached;
  }

  const url = `${UNPKG_BASE}/${pkg}@${version}/${normalizedOrigin}`;
  const res = await fetch(url);

  if (!res.ok) {
    throw new Error(`Failed to fetch markdown file ${normalizedOrigin} for ${pkg}@${version}: ${res.status} ${res.statusText}`);
  }

  const content = await res.text();
  if (canCache) {
    await writeCache(pkg, version, cacheFile, content);
  }

  return content;
}

export async function fetchReadme(pkg: string, version: string): Promise<string> {
  return fetchMarkdownFile(pkg, version, 'README.md');
}
