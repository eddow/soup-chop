import { unified } from 'unified';
import remarkParse from 'remark-parse';
import type { Heading, Text } from 'mdast';
import type { TocEntry } from './types.js';

function headingText(node: Heading): string {
  return node.children
    .filter((c): c is Text => c.type === 'text')
    .map((c) => c.value)
    .join('');
}

function buildPath(stack: { depth: number; title: string }[], current: { depth: number; title: string }): string {
  const ancestors = stack.filter((s) => s.depth < current.depth);
  return [...ancestors.map((s) => s.title), current.title].join('/');
}

export function extractToc(markdown: string): TocEntry[] {
  const tree = unified().use(remarkParse).parse(markdown);
  const totalLines = markdown.split('\n').length;

  const rawHeadings: { depth: number; title: string; startLine: number }[] = [];

  for (const node of tree.children) {
    if (node.type === 'heading' && node.position) {
      rawHeadings.push({
        depth: (node as Heading).depth,
        title: headingText(node as Heading),
        startLine: node.position.start.line,
      });
    }
  }

  const entries: TocEntry[] = [];
  const stack: { depth: number; title: string }[] = [];

  for (let i = 0; i < rawHeadings.length; i++) {
    const h = rawHeadings[i];
    const endLine = i + 1 < rawHeadings.length
      ? rawHeadings[i + 1].startLine - 1
      : totalLines;

    while (stack.length > 0 && stack[stack.length - 1].depth >= h.depth) {
      stack.pop();
    }

    const path = buildPath(stack, h);
    stack.push({ depth: h.depth, title: h.title });

    entries.push({ depth: h.depth, title: h.title, path, startLine: h.startLine, endLine });
  }

  return entries;
}
