import { extractToc } from './extractToc.js';
import { buildSyntheticReadmeEntries } from './tocUtils.js';
import type { TocEntry } from './types.js';

export function getTopic(markdown: string, path: string, documentPath?: string): string {
  if (documentPath === path) {
    return markdown.trim();
  }

  const entries = [
    ...extractToc(markdown),
    ...buildSyntheticReadmeEntries(markdown, documentPath ?? 'README.md'),
  ];
  const entry = entries.find((e) => e.path === path);

  if (!entry) {
    const available = entries.map((e) => e.path).join('\n  ');
    throw new Error(`Topic not found: "${path}"\nAvailable paths:\n  ${available}`);
  }

  return sliceLines(markdown, entry);
}

export function sliceLines(markdown: string, entry: TocEntry): string {
  const lines = markdown.split('\n');
  return lines.slice(entry.startLine - 1, entry.endLine).join('\n').trim();
}
