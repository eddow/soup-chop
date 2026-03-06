export interface TocEntry {
  depth: number;
  title: string;
  path: string;
  startLine: number;
  endLine: number;
}

export interface Toc {
  package: string;
  version: string;
  entries: TocEntry[];
}
