import { readdir } from 'node:fs/promises';
import { basename, posix, relative, resolve } from 'node:path';
import { readCached, writeCache } from './cache.js';
import { fetchMarkdownFileFromTarget, fetchReadmeFromTarget } from './fetchReadme.js';
import { isExactVersion } from './isExactVersion.js';
import type { RemotePackageTarget, ResolvedPackageTarget } from './packageTarget.js';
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

interface LocalDocFile {
  origin: string;
  sourceKind: SearchSourceKind;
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

async function fetchMetaFiles(target: RemotePackageTarget, dir: 'doc' | 'docs', canCache: boolean): Promise<string[]> {
  const cacheKey = `meta__${dir}.json`;
  if (canCache) {
    const cached = await readCached(target.package, target.version, cacheKey);
    if (cached !== null) {
      const parsed = JSON.parse(cached) as string[];
      return Array.isArray(parsed) ? parsed : [];
    }
  }

  const response = await fetch(`${UNPKG_BASE}/${target.package}@${target.version}/${dir}/?meta`);
  if (response.status === 404) {
    return [];
  }
  if (!response.ok) {
    throw new Error(`Failed to fetch package docs metadata for ${target.package}@${target.version} in ${dir}/: ${response.status} ${response.statusText}`);
  }

  const meta = await response.json() as UnpkgMetaResponse;
  const paths = selectPackageDocPaths(
    (meta.files ?? []).flatMap((file) => typeof file.path === 'string' ? [file.path] : []),
  );

  if (canCache) {
    await writeCache(target.package, target.version, cacheKey, JSON.stringify(paths));
  }

  return paths;
}

async function fetchRootMetaFiles(target: RemotePackageTarget, canCache: boolean): Promise<string[]> {
  const cacheKey = 'meta__root.json';
  if (canCache) {
    const cached = await readCached(target.package, target.version, cacheKey);
    if (cached !== null) {
      const parsed = JSON.parse(cached) as string[];
      return Array.isArray(parsed) ? parsed : [];
    }
  }

  const response = await fetch(`${UNPKG_BASE}/${target.package}@${target.version}/?meta`);
  if (!response.ok) {
    throw new Error(`Failed to fetch package root metadata for ${target.package}@${target.version}: ${response.status} ${response.statusText}`);
  }

  const meta = await response.json() as UnpkgMetaResponse;
  const paths = selectTopLevelDocPaths(
    (meta.files ?? []).flatMap((file) => typeof file.path === 'string' ? [file.path] : []),
  );

  if (canCache) {
    await writeCache(target.package, target.version, cacheKey, JSON.stringify(paths));
  }

  return paths;
}

async function fetchSource(target: ResolvedPackageTarget, sourceKind: SearchSourceKind, origin: string): Promise<SearchSource> {
  const normalized = normalizeOrigin(origin);
  const content = await fetchMarkdownFileFromTarget(target, normalized);
  return createSource(sourceKind, normalized, content);
}

async function collectLocalDocFiles(packageRoot: string): Promise<LocalDocFile[]> {
  const roots = ['doc', 'docs'];
  const entries = await readdir(packageRoot, { withFileTypes: true });
  const files: LocalDocFile[] = [];

  const readmeEntry = entries.find((entry) => entry.isFile() && /^readme\.md$/i.test(entry.name));
  if (readmeEntry) {
    files.push({ origin: readmeEntry.name, sourceKind: 'readme' });
  }

  await Promise.all(entries.map(async (entry) => {
    if (!entry.isDirectory()) {
      return;
    }
    if (!roots.includes(entry.name)) {
      return;
    }
    await visitLocalDocTree(resolve(packageRoot, entry.name), packageRoot, files);
  }));

  files.push(...entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((entry) => !entry.includes('/'))
    .filter((entry) => entry.toLowerCase() !== 'readme.md')
    .filter((entry) => /\.md$/i.test(entry))
    .filter((entry) => TOP_LEVEL_DOC_ALLOWLIST.has(canonicalTopLevelDocName(entry)))
    .map((origin) => ({ origin, sourceKind: 'top_level_doc' as const })));

  files.sort((left, right) => left.origin.localeCompare(right.origin));
  return files;
}

async function visitLocalDocTree(directory: string, packageRoot: string, files: LocalDocFile[]): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true });
  await Promise.all(entries.map(async (entry) => {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) {
      await visitLocalDocTree(fullPath, packageRoot, files);
      return;
    }
    if (!entry.isFile() || !/\.md$/i.test(entry.name)) {
      return;
    }
    files.push({
      origin: relative(packageRoot, fullPath).replace(/\\/g, '/'),
      sourceKind: 'package_doc',
    });
  }));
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

export async function discoverSourcesFromTarget(target: ResolvedPackageTarget): Promise<SearchSource[]> {
  const canCache = target.mode === 'npm' && isExactVersion(target.version);
  if (canCache) {
    const cached = await readManifestSources(target.package, target.version);
    if (cached !== null) {
      return cached;
    }
  }

  const sources = target.mode === 'npm'
    ? await discoverRemoteSources(target, canCache)
    : await discoverLocalSources(target);

  if (canCache) {
    await writeManifestSources(target.package, target.version, sources);
  }

  return sources;
}

async function discoverRemoteSources(target: RemotePackageTarget, canCache: boolean): Promise<SearchSource[]> {
  const readme = await fetchReadmeFromTarget(target);
  const [docPaths, docsPaths, topLevelDocPaths] = await Promise.all([
    fetchMetaFiles(target, 'doc', canCache),
    fetchMetaFiles(target, 'docs', canCache),
    fetchRootMetaFiles(target, canCache),
  ]);
  const packageDocOrigins = [...new Set([...docPaths, ...docsPaths])];
  return [
    createSource('readme', 'README.md', readme),
    ...(await Promise.all(packageDocOrigins.map((origin) => fetchSource(target, 'package_doc', origin)))),
    ...(await Promise.all(topLevelDocPaths.map((origin) => fetchSource(target, 'top_level_doc', origin)))),
  ];
}

async function discoverLocalSources(target: Extract<ResolvedPackageTarget, { mode: 'local' }>): Promise<SearchSource[]> {
  const files = await collectLocalDocFiles(target.packageRoot);
  return Promise.all(files.map((file) => fetchSource(target, file.sourceKind, file.origin)));
}

export async function discoverSources(pkg: string, version: string): Promise<SearchSource[]> {
  return discoverSourcesFromTarget({ mode: 'npm', package: pkg, version });
}
