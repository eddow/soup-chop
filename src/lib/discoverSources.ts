import { readdir } from 'node:fs/promises';
import { basename, posix, relative, resolve } from 'node:path';
import { cachePath, readCached, writeCache } from './cache.js';
import { collectDocsCandidates, crawlDocsSite, isWebsiteOrigin, probeDocsCandidates } from './fetchWebsite.js';
import { extractJsDocFromContent } from './extractJsDoc.js';
import { discoverSourceCodeFetcher, type SourceFile } from './fetchSourceCode.js';
import { fetchMarkdownFileFromTarget, fetchReadmeFromTarget } from './fetchReadme.js';
import { isExactVersion } from './isExactVersion.js';
import type { RemotePackageTarget, ResolvedPackageTarget } from './packageTarget.js';
import type { CorpusDebugMetadata, DiscoveryMethod, ListSourcesResponse, SearchSource, SearchSourceKind, SourceCatalogEntry } from './types.js';

const UNPKG_BASE = 'https://unpkg.com';
const SOURCE_MANIFEST_VERSION = 4;
const TOP_LEVEL_DOC_ALLOWLIST = new Set(['API.MD', 'FAQ.MD', 'MIGRATING.MD', 'UPGRADING.MD', 'CHANGELOG.MD', 'CONTRIBUTING.MD']);
const LOCAL_TS_DIR_EXCLUDES = new Set(['.git', '.windsurf', 'coverage', 'dist', 'dist-test', 'node_modules', 'sandbox']);
const MAX_WEBSITE_CANDIDATES = 2;

interface PackageJsonLike {
  name?: unknown;
  homepage?: unknown;
  repository?: unknown;
  dependencies?: unknown;
  peerDependencies?: unknown;
}

export interface DiscoverSourcesOptions {
  docsUrl?: string;
}

interface CachedSourceManifestEntry {
  sourceId: string;
  sourceKind: SearchSourceKind;
  origin: string;
  title: string;
  cacheFile: string;
  discoveryMethod?: DiscoveryMethod;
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

interface RemotePackageFile {
  path: string;
}

interface WorkspacePackageRecord {
  name: string;
  root: string;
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

function createSource(sourceKind: SearchSourceKind, origin: string, content: string, discoveryMethod?: DiscoveryMethod): SearchSource {
  const normalized = normalizeOrigin(origin);
  return {
    sourceId: createSourceId(normalized),
    sourceKind,
    origin: normalized,
    title: posix.basename(normalized),
    content,
    discoveryMethod,
  };
}

function mapSourceKind(source: SearchSource, sourceKind: SearchSourceKind, originPrefix?: string): SearchSource {
  const origin = originPrefix === undefined ? source.origin : `${originPrefix}/${source.origin}`;
  return createSourceWithTitle(sourceKind, origin, source.title, source.content, source.discoveryMethod);
}

function createSourceWithTitle(sourceKind: SearchSourceKind, origin: string, title: string, content: string, discoveryMethod?: DiscoveryMethod): SearchSource {
  const normalized = normalizeOrigin(origin);
  return {
    sourceId: createSourceId(normalized),
    sourceKind,
    origin: normalized,
    title,
    content,
    discoveryMethod,
  };
}

function countLines(content: string): number {
  return content.length === 0 ? 0 : content.split('\n').length;
}

async function discoverWebsiteSources(readme: string, options: DiscoverSourcesOptions = {}): Promise<SearchSource[]> {
  const candidates = await probeDocsCandidates(collectDocsCandidates({}, readme, options.docsUrl));
  if (candidates.length === 0) {
    return [];
  }
  return discoverWebsiteSourcesFromCandidates(candidates);
}

async function discoverWebsiteSourcesFromTarget(target: ResolvedPackageTarget, readme: string, canCache: boolean, options: DiscoverSourcesOptions = {}): Promise<SearchSource[]> {
  const packageJson = await readPackageJsonFromTarget(target, canCache);
  const candidates = await probeDocsCandidates(collectDocsCandidates(packageJson, readme, options.docsUrl));
  if (candidates.length === 0) {
    return [];
  }
  return discoverWebsiteSourcesFromCandidates(candidates);
}

async function discoverWebsiteSourcesFromCandidates(candidates: Array<{ url: string; discoveryMethod: DiscoveryMethod }>): Promise<SearchSource[]> {
  const crawled = await Promise.all(candidates
    .slice(0, MAX_WEBSITE_CANDIDATES)
    .map(async (candidate) => {
      try {
        const sources = await crawlDocsSite(candidate.url);
        return sources.map((source) => ({ ...source, discoveryMethod: candidate.discoveryMethod } satisfies SearchSource));
      } catch {
        return [] as SearchSource[];
      }
    }));

  return dedupeWebsiteSources(crawled.flat());
}

function dedupeWebsiteSources(sources: SearchSource[]): SearchSource[] {
  const deduped = new Map<string, SearchSource>();
  for (const source of sources) {
    const key = source.content.replace(/\s+/g, ' ').trim();
    if (key.length === 0) {
      continue;
    }
    const existing = deduped.get(key);
    if (existing === undefined || compareDiscoveryMethod(existing.discoveryMethod, source.discoveryMethod) > 0) {
      deduped.set(key, source);
    }
  }
  return [...deduped.values()].sort((left, right) => left.origin.localeCompare(right.origin));
}

function compareDiscoveryMethod(left?: DiscoveryMethod, right?: DiscoveryMethod): number {
  const rank = (value?: DiscoveryMethod): number => {
    switch (value) {
      case 'explicit':
        return 0;
      case 'readme_link':
        return 1;
      case 'homepage':
        return 2;
      case 'derived_pages':
        return 3;
      default:
        return 4;
    }
  };
  return rank(left) - rank(right);
}

async function discoverWikiSourcesFromTarget(target: ResolvedPackageTarget, canCache: boolean): Promise<SearchSource[]> {
  const packageJson = await readPackageJsonFromTarget(target, canCache);
  const wikiUrl = detectWikiUrl(packageJson);
  if (wikiUrl === null) {
    return [];
  }
  try {
    const sources = await crawlDocsSite(wikiUrl);
    return sources.map((source) => mapSourceKind(source, 'wiki_doc', 'wiki'));
  } catch {
    return [];
  }
}

function isPackageJsonLike(value: unknown): value is PackageJsonLike {
  return typeof value === 'object' && value !== null;
}

function readRepositoryUrl(repository: unknown): string | null {
  if (typeof repository === 'string' && repository.trim().length > 0) {
    return repository.trim();
  }
  if (typeof repository === 'object' && repository !== null && 'url' in repository && typeof repository.url === 'string' && repository.url.trim().length > 0) {
    return repository.url.trim();
  }
  return null;
}

function normalizeRepositoryUrl(raw: string): URL | null {
  const trimmed = raw.trim().replace(/^git\+/, '').replace(/\.git$/i, '');
  const scpMatch = trimmed.match(/^git@([^:]+):(.+)$/);
  if (scpMatch) {
    return new URL(`https://${scpMatch[1]}/${scpMatch[2]}`);
  }
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

function detectWikiUrl(packageJson: PackageJsonLike): string | null {
  const repositoryUrl = readRepositoryUrl(packageJson.repository);
  if (repositoryUrl === null) {
    return null;
  }
  const normalized = normalizeRepositoryUrl(repositoryUrl);
  if (normalized === null) {
    return null;
  }

  const segments = normalized.pathname.replace(/^\/+/,'').split('/').filter((segment) => segment.length > 0);
  if (segments.length < 2) {
    return null;
  }
  const owner = segments[0]!;
  const repo = segments[1]!;

  if (/github\.com$/i.test(normalized.hostname)) {
    return `https://github.com/${owner}/${repo}/wiki`;
  }
  if (/gitlab\.com$/i.test(normalized.hostname)) {
    return `https://gitlab.com/${owner}/${repo}/-/wikis/home`;
  }
  return null;
}

async function readPackageJsonFromTarget(target: ResolvedPackageTarget, canCache: boolean): Promise<PackageJsonLike> {
  if (target.mode === 'local') {
    const raw = await fetchMarkdownFileFromTarget(target, 'package.json');
    const parsed = JSON.parse(raw) as unknown;
    return isPackageJsonLike(parsed) ? parsed : {};
  }

  const cacheKey = 'package.json';
  if (canCache) {
    const cached = await readCached(target.package, target.version, cacheKey);
    if (cached !== null) {
      const parsed = JSON.parse(cached) as unknown;
      return isPackageJsonLike(parsed) ? parsed : {};
    }
  }

  const response = await fetch(`${UNPKG_BASE}/${target.package}@${target.version}/package.json`);
  if (!response.ok) {
    throw new Error(`Failed to fetch package.json for ${target.package}@${target.version}: ${response.status} ${response.statusText}`);
  }

  const raw = await response.text();
  if (canCache) {
    await writeCache(target.package, target.version, cacheKey, raw);
  }
  const parsed = JSON.parse(raw) as unknown;
  return isPackageJsonLike(parsed) ? parsed : {};
}

async function discoverJsDocSourcesFromTarget(
  target: ResolvedPackageTarget,
  packageJson: PackageJsonLike,
  canCache: boolean
): Promise<SearchSource[]> {
  const fetcher = await discoverSourceCodeFetcher(target, packageJson, { canCache });
  if (fetcher === null) {
    return [];
  }
  
  try {
    const files = await fetcher.fetchAll();
    if (files.length === 0 || files.length > 500) {
      return [];
    }
    
    const sections = files.flatMap((file: SourceFile) => 
      extractJsDocFromContent({ content: file.content, origin: file.path })
    );
    
    return sections.map((section) => createSource('source_jsdoc', section.origin, section.content));
  } catch {
    return [];
  }
}

// Legacy functions kept for backward compatibility - now delegate to unified function
async function discoverJsDocSourcesFromLocalTarget(
  target: Extract<ResolvedPackageTarget, { mode: 'local' }>,
  packageJson: PackageJsonLike
): Promise<SearchSource[]> {
  return discoverJsDocSourcesFromTarget(target, packageJson, false);
}

async function discoverJsDocSourcesFromRemoteTarget(
  target: RemotePackageTarget,
  canCache: boolean,
  packageJson: PackageJsonLike
): Promise<SearchSource[]> {
  return discoverJsDocSourcesFromTarget(target, packageJson, canCache);
}

function findSourceByOrigin(sources: SearchSource[], origin: string): SearchSource | undefined {
  return sources.find((source) => source.origin === normalizeOrigin(origin));
}

export function buildSourceCatalogEntries(sources: SearchSource[]): SourceCatalogEntry[] {
  return sources.map((source) => ({
    sourceId: source.sourceId,
    sourceKind: source.sourceKind,
    origin: source.origin,
    title: source.title,
    lineCount: countLines(source.content),
    discoveryMethod: source.discoveryMethod,
  }));
}

async function collectWorkspacePackages(workspaceRoot: string): Promise<WorkspacePackageRecord[]> {
  const packages: WorkspacePackageRecord[] = [];

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    const packageJsonEntry = entries.find((entry) => entry.isFile() && entry.name === 'package.json');
    if (packageJsonEntry) {
      try {
        const raw = await fetchMarkdownFileFromTarget({ mode: 'local', package: basename(directory), version: 'local', packageRoot: directory }, 'package.json');
        const parsed = JSON.parse(raw) as unknown;
        if (isPackageJsonLike(parsed) && typeof parsed.name === 'string' && parsed.name.trim().length > 0) {
          packages.push({ name: parsed.name.trim(), root: directory });
        }
      } catch {
      }
    }

    await Promise.all(entries.map(async (entry) => {
      if (!entry.isDirectory() || LOCAL_TS_DIR_EXCLUDES.has(entry.name)) {
        return;
      }
      await visit(resolve(directory, entry.name));
    }));
  }

  await visit(workspaceRoot);
  return packages.sort((left, right) => left.name.localeCompare(right.name) || left.root.localeCompare(right.root));
}

function readDependencyNames(packageJson: PackageJsonLike): string[] {
  const dependencyMaps = [packageJson.dependencies, packageJson.peerDependencies];
  return [...new Set(dependencyMaps.flatMap((value) => {
    if (typeof value !== 'object' || value === null) {
      return [] as string[];
    }
    return Object.keys(value as Record<string, unknown>);
  }))].sort((left, right) => left.localeCompare(right));
}

async function discoverWorkspaceDependencySources(target: Extract<ResolvedPackageTarget, { mode: 'local' }>): Promise<SearchSource[]> {
  if (target.workspaceRoot === undefined) {
    return [];
  }

  const packageJson = await readPackageJsonFromTarget(target, false);
  const dependencyNames = new Set(readDependencyNames(packageJson));
  if (dependencyNames.size === 0) {
    return [];
  }

  const workspacePackages = await collectWorkspacePackages(target.workspaceRoot);
  const dependencyPackages = workspacePackages.filter((entry) => entry.name !== target.package && dependencyNames.has(entry.name));
  const sources = await Promise.all(dependencyPackages.map(async (dependency) => {
    const files = await collectLocalDocFiles(dependency.root);
    return Promise.all(files.map(async (file) => {
      const dependencyTarget: Extract<ResolvedPackageTarget, { mode: 'local' }> = {
        mode: 'local',
        package: dependency.name,
        version: 'local',
        packageRoot: dependency.root,
        workspaceRoot: target.workspaceRoot,
      };
      const source = await fetchSource(dependencyTarget, file.sourceKind, file.origin);
      const prefixedOrigin = `${dependency.name}/${source.origin}`;
      const prefixedTitle = `${dependency.name} ${source.title}`;
      return createSourceWithTitle(source.sourceKind, prefixedOrigin, prefixedTitle, source.content);
    }));
  }));

  return sources.flat().sort((left, right) => left.origin.localeCompare(right.origin));
}

export function describeCorpusDebug(target: ResolvedPackageTarget, sources: SearchSource[]): CorpusDebugMetadata {
  const cacheEnabled = target.mode === 'npm' && isExactVersion(target.version);
  return {
    precedence: 'explicit_target_only',
    targetMode: target.mode,
    freshness: target.mode === 'local'
      ? 'mutable_local_filesystem'
      : cacheEnabled
        ? 'immutable_published_version'
        : 'mutable_published_range_or_tag',
    cacheEnabled,
    cacheReason: target.mode === 'local'
      ? 'Local filesystem targets are mutable, so corpus and search caches stay disabled.'
      : cacheEnabled
        ? 'Exact published npm versions are immutable, so manifest and search caches are safe.'
        : 'Non-exact npm versions may move, so corpus and search caches stay disabled.',
    cachePaths: cacheEnabled
      ? {
          manifest: cachePath(target.package, target.version, 'sources-manifest.json'),
          searchIndex: cachePath(target.package, target.version, 'search-index.json'),
        }
      : {},
    packageRoot: target.mode === 'local' ? target.packageRoot : undefined,
    sourceOrigins: sources.map((source) => source.origin),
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
        discoveryMethod: entry.discoveryMethod,
      } satisfies SearchSource;
    }),
  );

  const resolvedSources: SearchSource[] = [];
  for (const source of sources) {
    if (source === null) {
      return null;
    }
    resolvedSources.push(source);
  }

  return resolvedSources;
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
      discoveryMethod: source.discoveryMethod,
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

export async function discoverSourcesFromTarget(target: ResolvedPackageTarget, options: DiscoverSourcesOptions = {}): Promise<SearchSource[]> {
  const canCache = target.mode === 'npm' && isExactVersion(target.version);
  if (canCache && options.docsUrl === undefined) {
    const cached = await readManifestSources(target.package, target.version);
    if (cached !== null) {
      return cached;
    }
  }

  const sources = target.mode === 'npm'
    ? await discoverRemoteSources(target, canCache, options)
    : await discoverLocalSources(target, options);

  if (canCache && options.docsUrl === undefined) {
    await writeManifestSources(target.package, target.version, sources);
  }

  return sources;
}

async function discoverRemoteSources(target: RemotePackageTarget, canCache: boolean, options: DiscoverSourcesOptions): Promise<SearchSource[]> {
  const readme = await fetchReadmeFromTarget(target);
  const [docPaths, docsPaths, topLevelDocPaths] = await Promise.all([
    fetchMetaFiles(target, 'doc', canCache),
    fetchMetaFiles(target, 'docs', canCache),
    fetchRootMetaFiles(target, canCache),
  ]);
  const packageDocOrigins = [...new Set([...docPaths, ...docsPaths])];
  const packageJson = await readPackageJsonFromTarget(target, canCache);
  const [websiteSources, jsDocSources, wikiSources] = await Promise.all([
    discoverWebsiteSourcesFromTarget(target, readme, canCache, options),
    discoverJsDocSourcesFromRemoteTarget(target, canCache, packageJson),
    discoverWikiSourcesFromTarget(target, canCache),
  ]);
  const sources = [
    createSource('readme', 'README.md', readme),
    ...(await Promise.all(packageDocOrigins.map((origin) => fetchSource(target, 'package_doc', origin)))),
    ...(await Promise.all(topLevelDocPaths.map((origin) => fetchSource(target, 'top_level_doc', origin)))),
    ...jsDocSources,
    ...wikiSources,
  ];
  return [...sources, ...websiteSources];
}

async function discoverLocalSources(target: Extract<ResolvedPackageTarget, { mode: 'local' }>, options: DiscoverSourcesOptions): Promise<SearchSource[]> {
  const files = await collectLocalDocFiles(target.packageRoot);
  const packageJson = await readPackageJsonFromTarget(target, false);
  const [sources, jsDocSources, workspaceSources, wikiSources] = await Promise.all([
    Promise.all(files.map((file) => fetchSource(target, file.sourceKind, file.origin))),
    discoverJsDocSourcesFromLocalTarget(target, packageJson),
    discoverWorkspaceDependencySources(target),
    discoverWikiSourcesFromTarget(target, false),
  ]);
  const readme = findSourceByOrigin(sources, 'README.md')?.content;
  if (readme === undefined) {
    return [...sources, ...jsDocSources, ...workspaceSources, ...wikiSources];
  }
  return [...sources, ...jsDocSources, ...workspaceSources, ...wikiSources, ...(await discoverWebsiteSourcesFromTarget(target, readme, false, options))];
}

export async function discoverSources(pkg: string, version: string): Promise<SearchSource[]> {
  return discoverSourcesFromTarget({ mode: 'npm', package: pkg, version });
}

export async function getSourceContentFromTarget(target: ResolvedPackageTarget, origin: string, options: DiscoverSourcesOptions = {}): Promise<string> {
  const normalizedOrigin = normalizeOrigin(origin);
  const source = findSourceByOrigin(await discoverSourcesFromTarget(target, options), normalizedOrigin);
  if (source !== undefined) {
    return source.content;
  }
  if (!isWebsiteOrigin(normalizedOrigin)) {
    return fetchMarkdownFileFromTarget(target, normalizedOrigin);
  }
  throw new Error(`Source not found: "${normalizedOrigin}"`);
}

export async function listSourcesFromTarget(target: ResolvedPackageTarget, options: DiscoverSourcesOptions = {}): Promise<ListSourcesResponse> {
  const sources = await discoverSourcesFromTarget(target, options);
  return {
    package: target.package,
    version: target.version,
    sources: buildSourceCatalogEntries(sources),
    debug: describeCorpusDebug(target, sources),
  };
}
