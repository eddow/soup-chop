import { extractToc } from './extractToc.js';
import { sliceLines } from './getTopic.js';
import type { SearchChunk, SearchSource } from './types.js';

export function extractMarkdownChunks(source: SearchSource): SearchChunk[] {
  const entries = extractToc(source.content);
  if (entries.length === 0) {
    const content = source.content.trim();
    if (content.length === 0) {
      return [];
    }
    const totalLines = source.content.split('\n').length;
    return [{
      chunkId: `${source.sourceId}#1`,
      sourceId: source.sourceId,
      sourceKind: source.sourceKind,
      sourceTitle: source.title,
      origin: source.origin,
      title: source.title,
      path: source.origin,
      startLine: 1,
      endLine: totalLines,
      content,
      discoveryMethod: source.discoveryMethod,
    }];
  }

  return entries.map((entry, index) => ({
    chunkId: `${source.sourceId}#${index + 1}`,
    sourceId: source.sourceId,
    sourceKind: source.sourceKind,
    sourceTitle: source.title,
    origin: source.origin,
    title: entry.title,
    path: entry.path,
    startLine: entry.startLine,
    endLine: entry.endLine,
    content: sliceLines(source.content, entry),
    discoveryMethod: source.discoveryMethod,
  }));
}
