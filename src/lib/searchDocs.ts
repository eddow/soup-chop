import { readCached, writeCache } from './cache.js';
import { describeCorpusDebug, discoverSourcesFromTarget } from './discoverSources.js';
import type { DiscoverSourcesOptions } from './discoverSources.js';
import { extractExamplesFromContent } from './extractExamples.js';
import { extractMarkdownChunks } from './extractChunks.js';
import { isExactVersion } from './isExactVersion.js';
import type { PackageTargetInput, ResolvedPackageTarget } from './packageTarget.js';
import { resolvePackageTarget } from './packageTarget.js';
import { stemPorter } from './stemmer.js';
import { buildTopicId } from './tocUtils.js';
import type { DiscoveryMethod, SearchChunk, SearchDocsResponse, SearchDocsResult, SearchExamplesResponse, SearchExamplesResult } from './types.js';

const STOPWORDS = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'how', 'in', 'is', 'it', 'of', 'on', 'or', 'that', 'the', 'to', 'with']);
const FIELD_WEIGHTS = { title: 5, path: 3, body: 1 } as const;
const SEARCH_INDEX_VERSION = 5;

interface SerializedIndexedChunk {
  chunk: SearchChunk;
  normalizedTitle: string;
  normalizedPath: string;
  normalizedBody: string;
  titleFrequencies: Array<[string, number]>;
  pathFrequencies: Array<[string, number]>;
  bodyFrequencies: Array<[string, number]>;
}

interface SerializedSearchIndex {
  version: number;
  chunks: SerializedIndexedChunk[];
  documentFrequencies: Array<[string, number]>;
}

interface IndexedChunk {
  chunk: SearchChunk;
  normalizedTitle: string;
  normalizedPath: string;
  normalizedBody: string;
  titleFrequencies: Map<string, number>;
  pathFrequencies: Map<string, number>;
  bodyFrequencies: Map<string, number>;
}

interface SearchIndex {
  chunks: IndexedChunk[];
  documentFrequencies: Map<string, number>;
}

interface RankedChunkEntry {
  chunk: SearchChunk;
  indexPosition: number;
  score: number;
}

function searchIndexCacheFile(): string {
  return 'search-index.json';
}

function normalizeText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .filter((token) => !STOPWORDS.has(token))
    .map((token) => stemPorter(token));
}

function countTokens(tokens: string[]): Map<string, number> {
  const frequencies = new Map<string, number>();
  for (const token of tokens) {
    frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  }
  return frequencies;
}

export function buildSearchIndex(chunks: SearchChunk[]): SearchIndex {
  const documentFrequencies = new Map<string, number>();
  const indexedChunks = chunks.map((chunk) => {
    const titleTokens = tokenize(chunk.title);
    const pathTokens = tokenize(chunk.path);
    const bodyTokens = tokenize(chunk.content);
    const seenTokens = new Set([...titleTokens, ...pathTokens, ...bodyTokens]);
    for (const token of seenTokens) {
      documentFrequencies.set(token, (documentFrequencies.get(token) ?? 0) + 1);
    }
    return {
      chunk,
      normalizedTitle: normalizeText(chunk.title),
      normalizedPath: normalizeText(chunk.path),
      normalizedBody: normalizeText(chunk.content),
      titleFrequencies: countTokens(titleTokens),
      pathFrequencies: countTokens(pathTokens),
      bodyFrequencies: countTokens(bodyTokens),
    } satisfies IndexedChunk;
  });

  return { chunks: indexedChunks, documentFrequencies };
}

export function serializeSearchIndex(index: SearchIndex): string {
  const serialized: SerializedSearchIndex = {
    version: SEARCH_INDEX_VERSION,
    chunks: index.chunks.map((entry) => ({
      chunk: entry.chunk,
      normalizedTitle: entry.normalizedTitle,
      normalizedPath: entry.normalizedPath,
      normalizedBody: entry.normalizedBody,
      titleFrequencies: [...entry.titleFrequencies.entries()],
      pathFrequencies: [...entry.pathFrequencies.entries()],
      bodyFrequencies: [...entry.bodyFrequencies.entries()],
    })),
    documentFrequencies: [...index.documentFrequencies.entries()],
  };

  return JSON.stringify(serialized);
}

export function deserializeSearchIndex(raw: string): SearchIndex | null {
  let parsed: SerializedSearchIndex;
  try {
    parsed = JSON.parse(raw) as SerializedSearchIndex;
  } catch {
    return null;
  }

  if (parsed.version !== SEARCH_INDEX_VERSION) {
    return null;
  }

  return {
    chunks: parsed.chunks.map((entry) => ({
      chunk: entry.chunk,
      normalizedTitle: entry.normalizedTitle,
      normalizedPath: entry.normalizedPath,
      normalizedBody: entry.normalizedBody,
      titleFrequencies: new Map(entry.titleFrequencies),
      pathFrequencies: new Map(entry.pathFrequencies),
      bodyFrequencies: new Map(entry.bodyFrequencies),
    })),
    documentFrequencies: new Map(parsed.documentFrequencies),
  };
}

export async function readCachedSearchIndex(pkg: string, version: string): Promise<SearchIndex | null> {
  const raw = await readCached(pkg, version, searchIndexCacheFile());
  if (raw === null) {
    return null;
  }
  return deserializeSearchIndex(raw);
}

export async function writeCachedSearchIndex(pkg: string, version: string, index: SearchIndex): Promise<void> {
  await writeCache(pkg, version, searchIndexCacheFile(), serializeSearchIndex(index));
}

async function resolveSearchIndex(target: ResolvedPackageTarget, options: DiscoverSourcesOptions = {}): Promise<SearchIndex> {
  const canCache = target.mode === 'npm' && isExactVersion(target.version);
  if (canCache && options.docsUrl === undefined) {
    const cached = await readCachedSearchIndex(target.package, target.version);
    if (cached !== null) {
      return cached;
    }
  }

  const sources = await discoverSourcesFromTarget(target, options);
  const chunks = sources.flatMap((source) => extractMarkdownChunks(source));
  const index = buildSearchIndex(chunks);

  if (canCache && options.docsUrl === undefined) {
    await writeCachedSearchIndex(target.package, target.version, index);
  }

  return index;
}

function inverseDocumentFrequency(documentCount: number, documentFrequency: number): number {
  return Math.log((documentCount + 1) / (documentFrequency + 1)) + 1;
}

function createPreview(content: string, queryTokens: string[], maxLength = 220): string {
  const collapsed = content.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }

  const lowerCollapsed = collapsed.toLowerCase();
  const matchIndex = queryTokens.reduce<number>((best, token) => {
    const index = lowerCollapsed.indexOf(token.toLowerCase());
    if (index === -1) {
      return best;
    }
    return best === -1 ? index : Math.min(best, index);
  }, -1);

  if (matchIndex === -1) {
    return `${collapsed.slice(0, maxLength - 3).trimEnd()}...`;
  }

  const start = Math.max(0, matchIndex - Math.floor((maxLength - 3) / 2));
  const snippet = collapsed.slice(start, start + maxLength - 3).trim();
  return start === 0 ? `${snippet}...` : `...${snippet}`;
}

function buildExampleMetadata(chunk: SearchChunk) {
  const topicId = buildTopicId(chunk.origin, chunk.path);
  const examples = extractExamplesFromContent(chunk.content, {
    origin: chunk.origin,
    path: chunk.path,
    startLine: chunk.startLine,
    topicId,
  });
  const exampleLanguages = [...new Set(examples.flatMap((example) => example.language === null ? [] : [example.language]))];
  return {
    exampleCount: examples.length,
    exampleLanguages,
    examples,
    hasExamples: examples.length > 0,
    lineCount: chunk.endLine - chunk.startLine + 1,
    topicId,
  };
}

function discoveryMethodScore(discoveryMethod?: DiscoveryMethod): number {
  switch (discoveryMethod) {
    case 'explicit':
      return 0.3;
    case 'readme_link':
      return 0.2;
    case 'homepage':
      return 0.1;
    case 'derived_pages':
      return 0;
    default:
      return 0;
  }
}

function rankIndexEntries(index: SearchIndex, query: string): RankedChunkEntry[] {
  const queryTokens = [...new Set(tokenize(query))];
  if (queryTokens.length === 0) {
    return [];
  }

  const normalizedQuery = normalizeText(query);
  const documentCount = index.chunks.length;
  return index.chunks
    .map((entry, indexPosition) => {
      let score = 0;
      let matchedTokens = 0;

      for (const token of queryTokens) {
        const titleFrequency = entry.titleFrequencies.get(token) ?? 0;
        const pathFrequency = entry.pathFrequencies.get(token) ?? 0;
        const bodyFrequency = entry.bodyFrequencies.get(token) ?? 0;
        const weightedFrequency =
          titleFrequency * FIELD_WEIGHTS.title +
          pathFrequency * FIELD_WEIGHTS.path +
          bodyFrequency * FIELD_WEIGHTS.body;

        if (weightedFrequency === 0) {
          continue;
        }

        matchedTokens += 1;
        score += weightedFrequency * inverseDocumentFrequency(documentCount, index.documentFrequencies.get(token) ?? 0);
      }

      if (matchedTokens === 0) {
        return null;
      }

      const coverage = matchedTokens / queryTokens.length;
      score += coverage * 2;

      if (normalizedQuery.length > 0) {
        if (entry.normalizedTitle.includes(normalizedQuery) || entry.normalizedPath.includes(normalizedQuery)) {
          score += 3;
        } else if (entry.normalizedBody.includes(normalizedQuery)) {
          score += 1.5;
        }
      }

      score += discoveryMethodScore(entry.chunk.discoveryMethod);

      return {
        chunk: entry.chunk,
        indexPosition,
        score,
      } satisfies RankedChunkEntry;
    })
    .filter((entry): entry is RankedChunkEntry => entry !== null)
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }
      if (left.chunk.origin !== right.chunk.origin) {
        return left.chunk.origin.localeCompare(right.chunk.origin);
      }
      if (left.chunk.path !== right.chunk.path) {
        return left.chunk.path.localeCompare(right.chunk.path);
      }
      return left.indexPosition - right.indexPosition;
    });
}

export function searchIndex(index: SearchIndex, query: string, limit = 5): SearchDocsResult[] {
  const queryTokens = [...new Set(tokenize(query))];
  const ranked = rankIndexEntries(index, query).slice(0, Math.max(1, limit));

  const maxScore = ranked[0]?.score ?? 1;
  return ranked.map(({ chunk, score }) => {
    const metadata = buildExampleMetadata(chunk);
    return {
      sourceKind: chunk.sourceKind,
      sourceTitle: chunk.sourceTitle,
      path: chunk.path,
      score: Number((score / maxScore).toFixed(3)),
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      lineCount: metadata.lineCount,
      preview: createPreview(chunk.content, queryTokens),
      origin: chunk.origin,
      topicId: metadata.topicId,
      hasExamples: metadata.hasExamples,
      exampleCount: metadata.exampleCount,
      exampleLanguages: metadata.exampleLanguages,
    } satisfies SearchDocsResult;
  });
}

export function searchExampleIndex(index: SearchIndex, query: string, limit = 5): SearchExamplesResult[] {
  const queryTokens = [...new Set(tokenize(query))];
  const ranked = rankIndexEntries(index, query)
    .map(({ chunk, indexPosition, score }) => ({
      chunk,
      indexPosition,
      metadata: buildExampleMetadata(chunk),
      score,
    }))
    .filter((entry) => entry.metadata.hasExamples)
    .slice(0, Math.max(1, limit));

  const maxScore = ranked[0]?.score ?? 1;
  return ranked.map(({ chunk, metadata, score }) => ({
    endLine: chunk.endLine,
    exampleCount: metadata.exampleCount,
    exampleLanguages: metadata.exampleLanguages,
    examples: metadata.examples.slice(0, 3),
    lineCount: metadata.lineCount,
    origin: chunk.origin,
    path: chunk.path,
    preview: createPreview(chunk.content, queryTokens),
    score: Number((score / maxScore).toFixed(3)),
    sourceKind: chunk.sourceKind,
    sourceTitle: chunk.sourceTitle,
    startLine: chunk.startLine,
    topicId: metadata.topicId,
  } satisfies SearchExamplesResult));
}

export async function searchDocsFromTarget(target: ResolvedPackageTarget, query: string, limit = 5, options: DiscoverSourcesOptions = {}): Promise<SearchDocsResponse> {
  const index = await resolveSearchIndex(target, options);
  const debug = target.mode === 'local'
    ? (() => discoverSourcesFromTarget(target, options).then((sources) => describeCorpusDebug(target, sources)))()
    : undefined;
  return {
    package: target.package,
    version: target.version,
    query,
    results: searchIndex(index, query, limit),
    debug: debug === undefined ? undefined : await debug,
  };
}

export async function searchExamplesFromTarget(target: ResolvedPackageTarget, query: string, limit = 5, options: DiscoverSourcesOptions = {}): Promise<SearchExamplesResponse> {
  const index = await resolveSearchIndex(target, options);
  const debug = target.mode === 'local'
    ? (() => discoverSourcesFromTarget(target, options).then((sources) => describeCorpusDebug(target, sources)))()
    : undefined;
  return {
    package: target.package,
    version: target.version,
    query,
    results: searchExampleIndex(index, query, limit),
    debug: debug === undefined ? undefined : await debug,
  };
}

export async function searchDocsWithTarget(input: PackageTargetInput, query: string, limit = 5): Promise<SearchDocsResponse> {
  return searchDocsFromTarget(await resolvePackageTarget(input), query, limit, { docsUrl: input.docs_url });
}

export async function searchExamplesWithTarget(input: PackageTargetInput, query: string, limit = 5): Promise<SearchExamplesResponse> {
  return searchExamplesFromTarget(await resolvePackageTarget(input), query, limit, { docsUrl: input.docs_url });
}

export async function searchDocs(pkg: string, version: string, query: string, limit = 5): Promise<SearchDocsResponse> {
  return searchDocsFromTarget({ mode: 'npm', package: pkg, version }, query, limit);
}
