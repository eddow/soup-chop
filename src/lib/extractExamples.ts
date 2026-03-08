import type { DiscoverSourcesOptions } from './discoverSources.js';
import { getSourceContentFromTarget } from './discoverSources.js';
import { normalizeMarkdownOrigin } from './fetchReadme.js';
import { extractToc } from './extractToc.js';
import type { PackageTargetInput, ResolvedPackageTarget } from './packageTarget.js';
import { resolvePackageTarget } from './packageTarget.js';
import { buildTopicId, resolveTopicSelection } from './tocUtils.js';
import type { CodeExample, GetExamplesResponse } from './types.js';

interface ExampleWindow {
  endLine: number;
  origin: string;
  path: string;
  startLine: number;
  topicId: string;
}

function resolveExampleWindow(markdown: string, path: string, origin: string): ExampleWindow {
  const normalizedOrigin = normalizeMarkdownOrigin(origin);
  if (path === normalizedOrigin) {
    return {
      endLine: markdown.split('\n').length,
      origin: normalizedOrigin,
      path,
      startLine: 1,
      topicId: buildTopicId(normalizedOrigin),
    };
  }

  const entry = extractToc(markdown).find((candidate) => candidate.path === path);
  if (entry === undefined) {
    const available = extractToc(markdown).map((candidate) => candidate.path).join('\n  ');
    throw new Error(`Topic not found: "${path}"\nAvailable paths:\n  ${available}`);
  }

  return {
    endLine: entry.endLine,
    origin: normalizedOrigin,
    path: entry.path,
    startLine: entry.startLine,
    topicId: buildTopicId(normalizedOrigin, entry.path),
  };
}

function parseFence(line: string): { indent: string; info: string; marker: string } | null {
  const match = line.match(/^(\s*)([`~]{3,})([^`]*)$/);
  if (match === null) {
    return null;
  }
  return {
    indent: match[1],
    marker: match[2],
    info: match[3].trim(),
  };
}

function isClosingFence(line: string, marker: string): boolean {
  const match = line.match(/^\s*([`~]{3,})\s*$/);
  return match !== null && match[1][0] === marker[0] && match[1].length >= marker.length;
}

interface ExampleExtractionContext {
  origin: string;
  path: string;
  startLine: number;
  topicId: string;
}

export function extractExamplesFromContent(markdown: string, context: ExampleExtractionContext): CodeExample[] {
  const lines = markdown.split('\n');
  const examples: CodeExample[] = [];
  let openFence: { codeStartLine: number; info: string; marker: string; startLine: number } | null = null;

  for (let lineNumber = 1; lineNumber <= lines.length; lineNumber += 1) {
    const line = lines[lineNumber - 1] ?? '';
    if (openFence === null) {
      const fence = parseFence(line);
      if (fence !== null) {
        openFence = {
          codeStartLine: lineNumber + 1,
          info: fence.info,
          marker: fence.marker,
          startLine: lineNumber,
        };
      }
      continue;
    }

    if (!isClosingFence(line, openFence.marker)) {
      continue;
    }

    const languageToken = openFence.info.split(/\s+/)[0] ?? '';
    const code = lines.slice(openFence.codeStartLine - 1, lineNumber - 1).join('\n').trim();
    examples.push({
      code,
      endLine: context.startLine + lineNumber - 1,
      language: languageToken.length > 0 ? languageToken : null,
      origin: context.origin,
      path: context.path,
      startLine: context.startLine + openFence.startLine - 1,
      topicId: context.topicId,
    });
    openFence = null;
  }

  return examples.filter((example) => example.code.length > 0);
}

export function extractExamples(markdown: string, path = 'README.md', origin = 'README.md'): CodeExample[] {
  const window = resolveExampleWindow(markdown, path, origin);
  return extractExamplesFromContent(
    markdown.split('\n').slice(window.startLine - 1, window.endLine).join('\n'),
    {
      origin: window.origin,
      path: window.path,
      startLine: window.startLine,
      topicId: window.topicId,
    },
  );
}

export async function getExamplesFromTarget(target: ResolvedPackageTarget, path?: string, origin?: string, topicId?: string, options: DiscoverSourcesOptions = {}): Promise<GetExamplesResponse> {
  const selection = topicId !== undefined || path !== undefined || origin !== undefined
    ? resolveTopicSelection(path, origin, topicId)
    : {
        origin: 'README.md',
        path: 'README.md',
        topicId: buildTopicId('README.md'),
      };
  const markdown = await getSourceContentFromTarget(target, selection.origin, options);
  return {
    examples: extractExamples(markdown, selection.path, selection.origin),
    origin: selection.origin,
    package: target.package,
    path: selection.path,
    topicId: selection.topicId,
    version: target.version,
  };
}

export async function getExamplesWithTarget(input: PackageTargetInput, path?: string, origin?: string, topicId?: string): Promise<GetExamplesResponse> {
  return getExamplesFromTarget(await resolvePackageTarget(input), path, origin, topicId, { docsUrl: input.docs_url });
}
