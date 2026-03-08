import { posix } from 'node:path';
import { normalizeMarkdownOrigin } from './fetchReadme.js';
import { extractToc } from './extractToc.js';
import type { SearchSource, TocEntry } from './types.js';

const STRUCTURED_README_TITLES = new Set([
  'api',
  'installation',
  'usage',
  'configuration',
  'config',
  'options',
  'examples',
  'migration',
  'upgrading',
  'changelog',
  'faq',
  'troubleshooting',
  'contributing',
]);

export interface TopicSelection {
  origin: string;
  path: string;
  topicId: string;
}

export function buildTopicId(origin: string, path?: string): string {
  const normalizedOrigin = normalizeMarkdownOrigin(origin);
  if (path === undefined || path === normalizedOrigin) {
    return normalizedOrigin;
  }
  return `${normalizedOrigin}#${path}`;
}

export function parseTopicId(topicId: string): TopicSelection {
  const trimmed = topicId.trim();
  if (trimmed.length === 0) {
    throw new Error('Topic id must not be empty.');
  }

  const separatorIndex = trimmed.indexOf('#');
  if (separatorIndex === -1) {
    const origin = normalizeMarkdownOrigin(trimmed);
    return { origin, path: origin, topicId: buildTopicId(origin) };
  }

  const origin = normalizeMarkdownOrigin(trimmed.slice(0, separatorIndex));
  const path = trimmed.slice(separatorIndex + 1).trim();
  if (path.length === 0) {
    throw new Error(`Topic id "${topicId}" is missing a path after "#".`);
  }

  return { origin, path, topicId: buildTopicId(origin, path) };
}

export function resolveTopicSelection(path?: string, origin?: string, topicId?: string): TopicSelection {
  if (topicId !== undefined) {
    const selection = parseTopicId(topicId);
    if (origin !== undefined && normalizeMarkdownOrigin(origin) !== selection.origin) {
      throw new Error(`Provided origin "${origin}" does not match topic_id origin "${selection.origin}".`);
    }
    if (path !== undefined && path !== selection.path) {
      throw new Error(`Provided path "${path}" does not match topic_id path "${selection.path}".`);
    }
    return selection;
  }

  if (path === undefined) {
    if (origin === undefined) {
      throw new Error('Either `topic_id` or `path` must be provided.');
    }
    const normalizedOrigin = normalizeMarkdownOrigin(origin);
    return { origin: normalizedOrigin, path: normalizedOrigin, topicId: buildTopicId(normalizedOrigin) };
  }

  const normalizedOrigin = normalizeMarkdownOrigin(origin);
  return { origin: normalizedOrigin, path, topicId: buildTopicId(normalizedOrigin, path) };
}

export function buildSyntheticReadmeEntries(markdown: string, origin: string): TocEntry[] {
  const normalizedOrigin = normalizeMarkdownOrigin(origin);
  if (normalizedOrigin !== 'README.md') {
    return [];
  }

  return extractToc(markdown)
    .filter((entry) => entry.depth >= 2 && STRUCTURED_README_TITLES.has(entry.title.trim().toLowerCase()))
    .filter((entry, index, entries) => entries.findIndex((candidate) => candidate.title.trim().toLowerCase() === entry.title.trim().toLowerCase()) === index)
    .map((entry) => ({
      ...entry,
      path: entry.title,
      origin: normalizedOrigin,
      topicId: buildTopicId(normalizedOrigin, entry.title),
    }));
}

export function buildDocumentTocEntries(markdown: string, origin = 'README.md', title = posix.basename(normalizeMarkdownOrigin(origin))): TocEntry[] {
  const normalizedOrigin = normalizeMarkdownOrigin(origin);
  const entries = extractToc(markdown);
  if (entries.length === 0) {
    return [{
      depth: 0,
      title,
      path: normalizedOrigin,
      startLine: 1,
      endLine: markdown.split('\n').length,
      origin: normalizedOrigin,
      topicId: buildTopicId(normalizedOrigin),
    }];
  }

  return [
    ...entries.map((entry) => ({
      ...entry,
      origin: normalizedOrigin,
      topicId: buildTopicId(normalizedOrigin, entry.path),
    })),
    ...buildSyntheticReadmeEntries(markdown, normalizedOrigin),
  ];
}

export function buildPackageTocEntries(sources: SearchSource[]): TocEntry[] {
  return sources.flatMap((source) => {
    const totalLines = source.content.split('\n').length;
    const documentEntry: TocEntry = {
      depth: 0,
      title: source.title,
      path: source.origin,
      startLine: 1,
      endLine: totalLines,
      origin: source.origin,
      topicId: buildTopicId(source.origin),
    };
    const entries = extractToc(source.content);
    if (entries.length === 0) {
      return [documentEntry];
    }

    return [
      documentEntry,
      ...entries.map((entry) => ({
        ...entry,
        origin: source.origin,
        topicId: buildTopicId(source.origin, entry.path),
      })),
      ...buildSyntheticReadmeEntries(source.content, source.origin),
    ];
  });
}
