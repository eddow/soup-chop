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

export type DiscoveryMethod = 'explicit' | 'readme_link' | 'homepage' | 'derived_pages';

export type SearchSourceKind = 'readme' | 'package_doc' | 'top_level_doc' | 'website_doc' | 'source_jsdoc' | 'wiki_doc';

export interface SearchSource {
  sourceId: string;
  sourceKind: SearchSourceKind;
  origin: string;
  title: string;
  content: string;
  discoveryMethod?: DiscoveryMethod;
}

export interface SourceCatalogEntry {
  sourceId: string;
  sourceKind: SearchSourceKind;
  origin: string;
  title: string;
  lineCount: number;
  discoveryMethod?: DiscoveryMethod;
}

export type CorpusFreshness = 'immutable_published_version' | 'mutable_local_filesystem' | 'mutable_published_range_or_tag';

export interface CorpusDebugMetadata {
  precedence: 'explicit_target_only';
  targetMode: 'npm' | 'local';
  freshness: CorpusFreshness;
  cacheEnabled: boolean;
  cacheReason: string;
  cachePaths: {
    manifest?: string;
    searchIndex?: string;
  };
  packageRoot?: string;
  sourceOrigins: string[];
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
  discoveryMethod?: DiscoveryMethod;
}

export interface SearchDocsResult {
  sourceKind: SearchSourceKind;
  sourceTitle: string;
  path: string;
  score: number;
  startLine: number;
  endLine: number;
  lineCount: number;
  preview: string;
  origin: string;
  topicId: string;
  hasExamples: boolean;
  exampleCount: number;
  exampleLanguages: string[];
}

export interface SearchDocsResponse {
  package: string;
  version: string;
  query: string;
  results: SearchDocsResult[];
  debug?: CorpusDebugMetadata;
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

export interface SearchExamplesResult {
  sourceKind: SearchSourceKind;
  sourceTitle: string;
  path: string;
  score: number;
  startLine: number;
  endLine: number;
  lineCount: number;
  preview: string;
  origin: string;
  topicId: string;
  exampleCount: number;
  exampleLanguages: string[];
  examples: CodeExample[];
}

export interface SearchExamplesResponse {
  package: string;
  version: string;
  query: string;
  results: SearchExamplesResult[];
  debug?: CorpusDebugMetadata;
}

export interface FindSymbolInDocsResponse {
  package: string;
  version: string;
  name: string;
  results: SearchDocsResult[];
}

export interface ListSourcesResponse {
  package: string;
  version: string;
  sources: SourceCatalogEntry[];
  debug: CorpusDebugMetadata;
}
