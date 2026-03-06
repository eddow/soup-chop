import type { TocEntry } from './types.js';
import { extractToc } from './extractToc.js';

export interface TocDiff {
  added: TocEntry[];
  removed: TocEntry[];
  unchanged: TocEntry[];
}

export function compareTocs(oldMd: string, newMd: string): TocDiff {
  const oldEntries = extractToc(oldMd);
  const newEntries = extractToc(newMd);

  const oldPaths = new Set(oldEntries.map((e) => e.path));
  const newPaths = new Set(newEntries.map((e) => e.path));

  return {
    added:     newEntries.filter((e) => !oldPaths.has(e.path)),
    removed:   oldEntries.filter((e) => !newPaths.has(e.path)),
    unchanged: newEntries.filter((e) =>  oldPaths.has(e.path)),
  };
}
