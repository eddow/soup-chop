import { discoverSourcesFromTarget } from './discoverSources.js';
import type { DiscoverSourcesOptions } from './discoverSources.js';
import { extractExamplesFromContent } from './extractExamples.js';
import { extractMarkdownChunks } from './extractChunks.js';
import type { PackageTargetInput, ResolvedPackageTarget } from './packageTarget.js';
import { resolvePackageTarget } from './packageTarget.js';
import { buildTopicId } from './tocUtils.js';
import type { FindSymbolInDocsResponse, SearchChunk, SearchDocsResult } from './types.js';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSymbolPattern(name: string): RegExp {
  if (/^[A-Za-z_$][\w$]*$/.test(name)) {
    return new RegExp(`(^|[^A-Za-z0-9_$])${escapeRegExp(name)}([^A-Za-z0-9_$]|$)`);
  }
  return new RegExp(escapeRegExp(name));
}

function createPreview(content: string, name: string, maxLength = 220): string {
  const collapsed = content.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }

  const matchIndex = collapsed.indexOf(name);
  if (matchIndex === -1) {
    return `${collapsed.slice(0, maxLength - 3).trimEnd()}...`;
  }

  const start = Math.max(0, matchIndex - Math.floor((maxLength - 3) / 2));
  const snippet = collapsed.slice(start, start + maxLength - 3).trim();
  return start === 0 ? `${snippet}...` : `...${snippet}`;
}

function scoreMatch(title: boolean, path: boolean, body: boolean): number {
  return (title ? 5 : 0) + (path ? 3 : 0) + (body ? 1 : 0);
}

export function findSymbolInChunks(chunks: SearchChunk[], name: string, limit = 10): SearchDocsResult[] {
  const pattern = buildSymbolPattern(name);
  const results = chunks
    .map((chunk, indexPosition) => {
      const titleMatch = pattern.test(chunk.title);
      pattern.lastIndex = 0;
      const pathMatch = pattern.test(chunk.path);
      pattern.lastIndex = 0;
      const bodyMatch = pattern.test(chunk.content);
      pattern.lastIndex = 0;
      if (!titleMatch && !pathMatch && !bodyMatch) {
        return null;
      }
      const score = scoreMatch(titleMatch, pathMatch, bodyMatch);
      const topicId = buildTopicId(chunk.origin, chunk.path);
      const examples = extractExamplesFromContent(chunk.content, {
        origin: chunk.origin,
        path: chunk.path,
        startLine: chunk.startLine,
        topicId,
      });
      const exampleLanguages = [...new Set(examples.flatMap((example) => example.language === null ? [] : [example.language]))];
      return {
        indexPosition,
        score,
        result: {
          endLine: chunk.endLine,
          origin: chunk.origin,
          path: chunk.path,
          preview: createPreview(chunk.content, name),
          score,
          sourceKind: chunk.sourceKind,
          sourceTitle: chunk.sourceTitle,
          startLine: chunk.startLine,
          topicId,
          lineCount: chunk.endLine - chunk.startLine + 1,
          hasExamples: examples.length > 0,
          exampleCount: examples.length,
          exampleLanguages,
        } satisfies SearchDocsResult,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }
      if (left.result.origin !== right.result.origin) {
        return left.result.origin.localeCompare(right.result.origin);
      }
      if (left.result.path !== right.result.path) {
        return left.result.path.localeCompare(right.result.path);
      }
      return left.indexPosition - right.indexPosition;
    })
    .slice(0, Math.max(1, limit));

  const maxScore = results[0]?.score ?? 1;
  return results.map(({ result, score }) => ({
    ...result,
    score: Number((score / maxScore).toFixed(3)),
  }));
}

export async function findSymbolInDocsFromTarget(target: ResolvedPackageTarget, name: string, limit = 10, options: DiscoverSourcesOptions = {}): Promise<FindSymbolInDocsResponse> {
  return {
    name,
    package: target.package,
    results: findSymbolInChunks((await discoverSourcesFromTarget(target, options)).flatMap((source) => extractMarkdownChunks(source)), name, limit),
    version: target.version,
  };
}

export async function findSymbolInDocsWithTarget(input: PackageTargetInput, name: string, limit = 10): Promise<FindSymbolInDocsResponse> {
  return findSymbolInDocsFromTarget(await resolvePackageTarget(input), name, limit, { docsUrl: input.docs_url });
}
