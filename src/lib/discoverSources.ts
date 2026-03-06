import { posix } from 'node:path';
import { readCached, writeCache } from './cache.js';
import { fetchMarkdownFile, fetchReadme } from './fetchReadme.js';
import { isExactVersion } from './isExactVersion.js';
import type { SearchSource, SearchSourceKind } from './types.js';

const UNPKG_BASE = 'https://unpkg.com';
const SOURCE_MANIFEST_VERSION = 1;
const TOP_LEVEL_DOC_ALLOWLIST = new Set(['API.MD', 'FAQ.MD', 'MIGRATING.MD', 'UPGRADING.MD', 'CHANGELOG.MD', 'CONTRIBUTING.MD']);

interface CachedSourceManifestEntry {
  sourceId: string;
  sourceKind: SearchSourceKind;
  origin: string;
  title: string;
  cacheFile: string;
}

interface CachedSourceManifest {
  version: number;
  sources: CachedSourceManifestEntry[];
}

interface UnpkgMetaFile {
  path?: string;
}

interface UnpkgMetaResponse {
  files?: UnpkgMetaFile[];
}

function normalizeOrigin(origin: string): string {
  return origin.replace(/^\//, '');
}

function canonicalTopLevelDocName(path: string): string {
  return path.replace(/\.md$/i, '.md').toUpperCase();
}

function isSearchSource(source: SearchSource | null): source is SearchSource {
  return source !== null;
}

function cacheFileForOrigin(origin: string): string {
  const normalized = normalizeOrigin(origin);
  if (normalized === 'README.md') {
    return normalized;
  }
  return `source__${normalized.replace(/\//g, '__')}`;
}

function createSourceId(origin: string): string {
  return normalizeOrigin(origin).replace(/[^a-zA-Z0-9]+/g, '__').replace(/^__+|__+$/g, '').toLowerCase();
}

function createSource(sourceKind: SearchSourceKind, origin: string, content: string): SearchSource {
  const normalized = normalizeOrigin(origin);
  return {
    sourceId: createSourceId(normalized),
    sourceKind,
    origin: normalized,
    title: posix.basename(normalized),
    content,
  };
}

async function readManifestSources(pkg: string, version: string): Promise<SearchSource[] | null> {
  const raw = await readCached(pkg, version, 'sources-manifest.json');
  if (raw === null) {
    return null;
  }

  let manifest: CachedSourceManifest;
  try {
    manifest = JSON.parse(raw) as CachedSourceManifest;
  } catch {
    return null;
  }

  if (manifest.version !== SOURCE_MANIFEST_VERSION) {
    return null;
  }

  const sources = await Promise.all(
    manifest.sources.map(async (entry) => {
      const content = await readCached(pkg, version, entry.cacheFile);
      if (content === null) {
        return null;
      }
      return {
        sourceId: entry.sourceId,
        sourceKind: entry.sourceKind,
        origin: entry.origin,
        title: entry.title,
        content,
      } satisfies SearchSource;
    }),
  );

  return sources.every(isSearchSource) ? sources : null;
}

async function writeManifestSources(pkg: string, version: string, sources: SearchSource[]): Promise<void> {
  await Promise.all(
    sources.map((source) => writeCache(pkg, version, cacheFileForOrigin(source.origin), source.content)),
  );

  const manifest: CachedSourceManifest = {
    version: SOURCE_MANIFEST_VERSION,
    sources: sources.map((source) => ({
      sourceId: source.sourceId,
      sourceKind: source.sourceKind,
      origin: source.origin,
      title: source.title,
      cacheFile: cacheFileForOrigin(source.origin),
    })),
  };

  await writeCache(pkg, version, 'sources-manifest.json', JSON.stringify(manifest, null, 2));
}

async function fetchMetaFiles(pkg: string, version: string, dir: 'doc' | 'docs', canCache: boolean): Promise<string[]> {
  const cacheKey = `meta__${dir}.json`;
  if (canCache) {
    const cached = await readCached(pkg, version, cacheKey);
    if (cached !== null) {
      const parsed = JSON.parse(cached) as string[];
      return Array.isArray(parsed) ? parsed : [];
    }
  }

  const response = await fetch(`${UNPKG_BASE}/${pkg}@${version}/${dir}/?meta`);
  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch package docs metadata for ${pkg}@${version} in ${dir}/: ${response.status} ${response.statusText}`);
  }

  const meta = await response.json() as UnpkgMetaResponse;
  const paths = selectPackageDocPaths(
    (meta.files ?? []).flatMap((file) => typeof file.path === 'string' ? [file.path] : []),
  );

  if (canCache) {
    await writeCache(pkg, version, cacheKey, JSON.stringify(paths));
  }

  return paths;
}

async function fetchRootMetaFiles(pkg: string, version: string, canCache: boolean): Promise<string[]> {
  const cacheKey = 'meta__root.json';
  if (canCache) {
    const cached = await readCached(pkg, version, cacheKey);
    if (cached !== null) {
      const parsed = JSON.parse(cached) as string[];
      return Array.isArray(parsed) ? parsed : [];
    }
  }

  const response = await fetch(`${UNPKG_BASE}/${pkg}@${version}/?meta`);
  if (!response.ok) {
    throw new Error(`Failed to fetch package root metadata for ${pkg}@${version}: ${response.status} ${response.statusText}`);
  }

  const meta = await response.json() as UnpkgMetaResponse;
  const paths = selectTopLevelDocPaths(
    (meta.files ?? []).flatMap((file) => typeof file.path === 'string' ? [file.path] : []),
  );

  if (canCache) {
    await writeCache(pkg, version, cacheKey, JSON.stringify(paths));
  }

  return paths;
}

async function fetchSource(pkg: string, version: string, sourceKind: SearchSourceKind, origin: string): Promise<SearchSource> {
  const normalized = normalizeOrigin(origin);
  const content = await fetchMarkdownFile(pkg, version, normalized);
  return createSource(sourceKind, normalized, content);
}

export function selectPackageDocPaths(paths: string[]): string[] {
  return [...new Set(
    paths
      .map((path) => normalizeOrigin(path))
      .filter((path) => /^(?:docs|doc)\//.test(path))
      .filter((path) => /\.md$/i.test(path)),
  )].sort((left, right) => left.localeCompare(right));
}

export function selectTopLevelDocPaths(paths: string[]): string[] {
  return [...new Set(
    paths
      .map((path) => normalizeOrigin(path))
      .filter((path) => !path.includes('/'))
      .filter((path) => /\.md$/i.test(path))
      .filter((path) => TOP_LEVEL_DOC_ALLOWLIST.has(canonicalTopLevelDocName(path))),
  )].sort((left, right) => left.localeCompare(right));
}

export async function discoverSources(pkg: string, version: string): Promise<SearchSource[]> {
  const canCache = isExactVersion(version);
  if (canCache) {
    const cached = await readManifestSources(pkg, version);
    if (cached !== null) {
      return cached;
    }
  }

  const readme = await fetchReadme(pkg, version);
  const [docPaths, docsPaths, topLevelDocPaths] = await Promise.all([
    fetchMetaFiles(pkg, version, 'doc', canCache),
    fetchMetaFiles(pkg, version, 'docs', canCache),
    fetchRootMetaFiles(pkg, version, canCache),
  ]);
  const packageDocOrigins = [...new Set([...docPaths, ...docsPaths])];
  const sources = [
    createSource('readme', 'README.md', readme),
    ...(await Promise.all(packageDocOrigins.map((origin) => fetchSource(pkg, version, 'package_doc', origin)))),
    ...(await Promise.all(topLevelDocPaths.map((origin) => fetchSource(pkg, version, 'top_level_doc', origin)))),
  ];

  if (canCache) {
    await writeManifestSources(pkg, version, sources);
  }

  return sources;
}
