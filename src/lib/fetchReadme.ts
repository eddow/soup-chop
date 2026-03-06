import { readdir, readFile } from 'node:fs/promises';
import { readCached, writeCache } from './cache.js';
import { isExactVersion } from './isExactVersion.js';
import type { RemotePackageTarget, ResolvedPackageTarget } from './packageTarget.js';

const UNPKG_BASE = 'https://unpkg.com';

export function normalizeMarkdownOrigin(origin = 'README.md'): string {
  const normalized = origin.replace(/^\/+/, '');
  return normalized.length > 0 ? normalized : 'README.md';
}

export function markdownCacheFile(origin = 'README.md'): string {
  const normalized = normalizeMarkdownOrigin(origin);
  return normalized === 'README.md' ? normalized : `source__${normalized.replace(/\//g, '__')}`;
}

async function resolveLocalReadmeOrigin(packageRoot: string): Promise<string> {
  const entries = await readdir(packageRoot, { withFileTypes: true });
  const readmeEntry = entries.find((entry) => entry.isFile() && /^readme\.md$/i.test(entry.name));
  return readmeEntry?.name ?? 'README.md';
}

async function fetchRemoteMarkdownFile(target: RemotePackageTarget, origin = 'README.md'): Promise<string> {
  const normalizedOrigin = normalizeMarkdownOrigin(origin);
  const cacheFile = markdownCacheFile(normalizedOrigin);
  const canCache = isExactVersion(target.version);
  if (canCache) {
    const cached = await readCached(target.package, target.version, cacheFile);
    if (cached !== null) return cached;
  }

  const url = `${UNPKG_BASE}/${target.package}@${target.version}/${normalizedOrigin}`;
  const res = await fetch(url);

  if (!res.ok) {
    throw new Error(`Failed to fetch markdown file ${normalizedOrigin} for ${target.package}@${target.version}: ${res.status} ${res.statusText}`);
  }

  const content = await res.text();
  if (canCache) {
    await writeCache(target.package, target.version, cacheFile, content);
  }

  return content;
}

export async function fetchMarkdownFileFromTarget(target: ResolvedPackageTarget, origin = 'README.md'): Promise<string> {
  if (target.mode === 'npm') {
    return fetchRemoteMarkdownFile(target, origin);
  }

  const requestedOrigin = normalizeMarkdownOrigin(origin);
  const resolvedOrigin = requestedOrigin === 'README.md'
    ? await resolveLocalReadmeOrigin(target.packageRoot)
    : requestedOrigin;
  return readFile(`${target.packageRoot}/${resolvedOrigin}`, 'utf-8');
}

export async function fetchMarkdownFile(pkg: string, version: string, origin = 'README.md'): Promise<string> {
  return fetchMarkdownFileFromTarget({ mode: 'npm', package: pkg, version }, origin);
}

export async function fetchReadmeFromTarget(target: ResolvedPackageTarget): Promise<string> {
  return fetchMarkdownFileFromTarget(target, 'README.md');
}

export async function fetchReadme(pkg: string, version: string): Promise<string> {
  return fetchReadmeFromTarget({ mode: 'npm', package: pkg, version });
}
