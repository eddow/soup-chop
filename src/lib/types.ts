export interface TocEntry {
  depth: number;
  title: string;
  path: string;
  startLine: number;
  endLine: number;
  origin?: string;
  topicId?: string;
}

export interface Toc {
  package: string;
  version: string;
  origin?: string;
  entries: TocEntry[];
}

export type SearchSourceKind = 'readme' | 'package_doc' | 'top_level_doc';

export interface SearchSource {
  sourceId: string;
  sourceKind: SearchSourceKind;
  origin: string;
  title: string;
  content: string;
}

export interface SearchChunk {
  chunkId: string;
  sourceId: string;
  sourceKind: SearchSourceKind;
  sourceTitle: string;
  origin: string;
  title: string;
  path: string;
  startLine: number;
  endLine: number;
  content: string;
}

export interface SearchDocsResult {
  sourceKind: SearchSourceKind;
  sourceTitle: string;
  path: string;
  score: number;
  startLine: number;
  endLine: number;
  preview: string;
  origin: string;
  topicId: string;
}

export interface SearchDocsResponse {
  package: string;
  version: string;
  query: string;
  results: SearchDocsResult[];
}

export interface CodeExample {
  language: string | null;
  code: string;
  startLine: number;
  endLine: number;
  origin: string;
  path: string;
  topicId: string;
}

export interface GetExamplesResponse {
  package: string;
  version: string;
  origin: string;
  path: string;
  topicId: string;
  examples: CodeExample[];
}

export interface FindSymbolInDocsResponse {
  package: string;
  version: string;
  name: string;
  results: SearchDocsResult[];
}
