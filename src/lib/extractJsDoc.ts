import { readFile } from 'node:fs/promises';

export interface JsDocFileInput {
  content: string;
  origin: string;
}

export interface ExtractJsDocSection {
  title: string;
  origin: string;
  content: string;
}

interface ParsedJsDocBlock {
  description: string[];
  params: string[];
  returns: string[];
  examples: string[];
}

interface ExportCandidate {
  name: string;
  title: string;
}

const EXCLUDED_EXPORT_NAMES = new Set(['default']);

function cleanupJsDocLine(line: string): string {
  return line.replace(/^\s*\*\s?/, '').trimEnd();
}

function slugifySegment(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
}

function parseJsDocBlock(raw: string): ParsedJsDocBlock {
  const lines = raw
    .replace(/^\s*\/\*\*/, '')
    .replace(/\*\/\s*$/, '')
    .split('\n')
    .map((line) => cleanupJsDocLine(line));

  const description: string[] = [];
  const params: string[] = [];
  const returns: string[] = [];
  const examples: string[] = [];

  let currentTag: 'description' | 'param' | 'returns' | 'example' = 'description';

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      if (currentTag === 'example') {
        examples.push('');
      } else if (currentTag === 'description') {
        description.push('');
      }
      continue;
    }

    const paramMatch = trimmed.match(/^@param\s+(.*)$/);
    if (paramMatch) {
      currentTag = 'param';
      params.push(paramMatch[1]!.trim());
      continue;
    }

    const returnsMatch = trimmed.match(/^@returns?\s+(.*)$/);
    if (returnsMatch) {
      currentTag = 'returns';
      returns.push(returnsMatch[1]!.trim());
      continue;
    }

    const exampleMatch = trimmed.match(/^@example\s*(.*)$/);
    if (exampleMatch) {
      currentTag = 'example';
      if (exampleMatch[1]!.trim().length > 0) {
        examples.push(exampleMatch[1]!.trim());
      }
      continue;
    }

    if (trimmed.startsWith('@')) {
      currentTag = 'description';
      continue;
    }

    if (currentTag === 'param' && params.length > 0) {
      params[params.length - 1] = `${params[params.length - 1]} ${trimmed}`.trim();
      continue;
    }

    if (currentTag === 'returns' && returns.length > 0) {
      returns[returns.length - 1] = `${returns[returns.length - 1]} ${trimmed}`.trim();
      continue;
    }

    if (currentTag === 'example') {
      examples.push(trimmed);
      continue;
    }

    description.push(trimmed);
  }

  return {
    description: collapseBlankLines(description),
    params: params.filter((entry) => entry.trim().length > 0),
    returns: returns.filter((entry) => entry.trim().length > 0),
    examples: trimExampleBlocks(examples),
  };
}

function collapseBlankLines(lines: string[]): string[] {
  const collapsed: string[] = [];
  for (const line of lines) {
    if (line.length === 0 && collapsed[collapsed.length - 1] === '') {
      continue;
    }
    collapsed.push(line);
  }
  while (collapsed[0] === '') {
    collapsed.shift();
  }
  while (collapsed[collapsed.length - 1] === '') {
    collapsed.pop();
  }
  return collapsed;
}

function trimExampleBlocks(lines: string[]): string[] {
  const blocks: string[] = [];
  let current: string[] = [];

  const flush = () => {
    const value = collapseBlankLines(current).join('\n').trim();
    if (value.length > 0) {
      blocks.push(value);
    }
    current = [];
  };

  for (const line of lines) {
    if (line.length === 0 && current.length > 0 && current[current.length - 1] === '') {
      flush();
      continue;
    }
    current.push(line);
  }
  flush();
  return blocks;
}

function escapeMarkdown(value: string): string {
  return value.replace(/\|/g, '\\|');
}

function renderJsDocSection(title: string, block: ParsedJsDocBlock): string {
  const parts: string[] = [`# ${title}`];

  if (block.description.length > 0) {
    parts.push(block.description.join('\n'));
  }

  if (block.params.length > 0) {
    parts.push('## Parameters');
    parts.push(...block.params.map((entry) => `- ${escapeMarkdown(entry)}`));
  }

  if (block.returns.length > 0) {
    parts.push('## Returns');
    parts.push(...block.returns.map((entry) => `- ${escapeMarkdown(entry)}`));
  }

  if (block.examples.length > 0) {
    parts.push('## Examples');
    for (const example of block.examples) {
      parts.push('```ts');
      parts.push(example);
      parts.push('```');
    }
  }

  return parts.join('\n\n').trim();
}

function detectExportCandidate(statement: string): ExportCandidate | null {
  const candidates: Array<{ regex: RegExp; titlePrefix?: string }> = [
    { regex: /^export\s+(?:declare\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/m },
    { regex: /^export\s+(?:declare\s+)?class\s+([A-Za-z_$][\w$]*)/m },
    { regex: /^export\s+(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)/m },
    { regex: /^export\s+(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)/m },
    { regex: /^export\s+(?:declare\s+)?enum\s+([A-Za-z_$][\w$]*)/m },
    { regex: /^export\s+(?:declare\s+)?const\s+([A-Za-z_$][\w$]*)/m },
    { regex: /^export\s+(?:declare\s+)?let\s+([A-Za-z_$][\w$]*)/m },
    { regex: /^export\s+(?:declare\s+)?var\s+([A-Za-z_$][\w$]*)/m },
  ];

  for (const candidate of candidates) {
    const match = statement.match(candidate.regex);
    const name = match?.[1]?.trim();
    if (name !== undefined && name.length > 0 && !EXCLUDED_EXPORT_NAMES.has(name)) {
      return { name, title: name };
    }
  }

  const namedExports = statement.match(/^export\s*\{([^}]+)\}/m)?.[1];
  if (namedExports) {
    const names = namedExports
      .split(',')
      .map((entry) => entry.trim())
      .map((entry) => entry.split(/\s+as\s+/i)[1] ?? entry.split(/\s+as\s+/i)[0])
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0 && !EXCLUDED_EXPORT_NAMES.has(entry));
    if (names.length === 1) {
      return { name: names[0]!, title: names[0]! };
    }
  }

  return null;
}

export function extractJsDocFromContent(input: JsDocFileInput): ExtractJsDocSection[] {
  const sections: ExtractJsDocSection[] = [];
  const pattern = /\/\*\*[\s\S]*?\*\/\s*export\s+[\s\S]*?(?=\n\/\*\*|$)/g;
  const matches = input.content.match(pattern) ?? [];

  for (const match of matches) {
    const blockMatch = match.match(/\/\*[\s\S]*?\*\//);
    if (!blockMatch) {
      continue;
    }
    const jsDoc = parseJsDocBlock(blockMatch[0]);
    const statement = match.slice(blockMatch[0].length).trim();
    const exportCandidate = detectExportCandidate(statement);
    if (!exportCandidate) {
      continue;
    }
    if (jsDoc.description.length === 0 && jsDoc.params.length === 0 && jsDoc.returns.length === 0 && jsDoc.examples.length === 0) {
      continue;
    }

    sections.push({
      title: exportCandidate.title,
      origin: `jsdoc/${slugifySegment(exportCandidate.name)}`,
      content: renderJsDocSection(exportCandidate.title, jsDoc),
    });
  }

  return sections;
}

export async function extractJsDoc(files: string[]): Promise<ExtractJsDocSection[]> {
  const sections = await Promise.all(files.map(async (file) => {
    const content = await readFile(file, 'utf-8');
    return extractJsDocFromContent({ content, origin: file });
  }));
  return sections.flat();
}
