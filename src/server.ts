import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fetchMarkdownFile, fetchReadme } from './lib/fetchReadme.js';
import { discoverSources } from './lib/discoverSources.js';
import { getTopic } from './lib/getTopic.js';
import { searchDocs } from './lib/searchDocs.js';
import { buildDocumentTocEntries, buildPackageTocEntries, resolveTopicSelection } from './lib/tocUtils.js';
import { fetchDts } from './lib/fetchDts.js';
import { extractApiRef, extractDeclaration } from './lib/extractApiRef.js';
import { compareTocs } from './lib/compareVersions.js';
import { getConstraints } from './lib/mincer/getConstraints.js';
import { getDeprecations } from './lib/mincer/getDeprecations.js';
import { getPerformanceNotes } from './lib/mincer/getPerformanceNotes.js';
import { getTraps } from './lib/mincer/getTraps.js';

export function createServer(): McpServer {
  const server = new McpServer({
    name: 'soup-chop',
    version: '1.0.0',
  });

  server.registerResource(
    'capabilities',
    'soup-chop://capabilities',
    {
      title: 'soup-chop capabilities',
      description: 'Overview of the soup-chop MCP surface and the recommended tool-first workflow.',
      mimeType: 'text/plain',
    },
    async () => ({
      contents: [
        {
          uri: 'soup-chop://capabilities',
          text: [
            'soup-chop is a tool-first MCP server for version-accurate NPM documentation.',
            '',
            'Main tools:',
            '- search_docs: ranked cross-document discovery over README.md, doc/, docs/, and a narrow top-level markdown allowlist.',
            '- get_toc: package-wide TOC when origin is omitted, or single-document TOC when origin is provided.',
            '- get_topic: fetch a section or whole document via topic_id, or via path plus optional origin.',
            '- get_traps / get_deprecations / get_constraints / get_performance_notes: evidence-backed findings mined deterministically from markdown docs.',
            '- get_api_ref / get_declaration: inspect published TypeScript declarations.',
            '- compare_versions: diff documentation structure between two package versions.',
            '',
            'Recommended flow:',
            '1. Call search_docs when you do not know the exact section yet.',
            '2. Use the returned topicId directly with get_topic, or inspect the document with get_toc(origin).',
            '3. Use get_api_ref / get_declaration for exact type-level answers.',
            '',
            'Current search behavior: lexical ranking is optimized for English tokenization today.',
          ].join('\n'),
        },
      ],
    }),
  );

  server.registerTool(
    'get_toc',
    {
      description:
        'Returns a structured table of contents for an NPM package markdown corpus or a specific markdown doc. ' +
        'Omit origin for a package-wide multi-document TOC, or pass origin to inspect one non-README doc directly.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        origin: z.string().optional().describe('Optional markdown source path from search_docs (e.g., "docs/faq.md" or "CHANGELOG.md"). Omit it for a package-wide TOC.'),
      },
    },
    async ({ package: pkg, version, origin }) => {
      const response = origin
        ? {
            package: pkg,
            version,
            origin,
            entries: buildDocumentTocEntries(await fetchMarkdownFile(pkg, version, origin), origin),
          }
        : {
            package: pkg,
            version,
            entries: buildPackageTocEntries(await discoverSources(pkg, version)),
          };
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(response, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_topic',
    {
      description:
        'Returns the raw markdown content for a specific section of an NPM package markdown doc. ' +
        'Use get_toc or search_docs first to discover the exact section path, and pass origin or topic_id when the section comes from a non-README doc.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        path: z.string().optional().describe('Section path from get_toc (e.g., "Installation" or "API/Methods/parse")'),
        origin: z.string().optional().describe('Optional markdown source path from search_docs (e.g., "docs/faq.md" or "API.md"). Defaults to README.md'),
        topic_id: z.string().optional().describe('Stable topic identifier from search_docs or aggregated get_toc (e.g., "README.md#Installation" or "CHANGELOG.md").'),
      },
    },
    async ({ package: pkg, version, path, origin, topic_id }) => {
      const selection = resolveTopicSelection(path, origin, topic_id);
      const markdown = await fetchMarkdownFile(pkg, version, selection.origin);
      const content = getTopic(markdown, selection.path, selection.origin);
      return {
        content: [
          {
            type: 'text' as const,
            text: content,
          },
        ],
      };
    },
  );

  server.registerTool(
    'search_docs',
    {
      description:
        'Searches README and package-local markdown docs for an NPM package using local lexical ranking. ' +
        'Use this when you have keywords or a natural-language question but do not know the exact section path yet.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        query: z.string().describe('Keywords or natural-language search query (e.g., "track state changes")'),
        limit: z.number().int().min(1).max(20).optional().describe('Maximum number of ranked results to return (default: 5)'),
      },
    },
    async ({ package: pkg, version, query, limit }) => {
      const results = await searchDocs(pkg, version, query, limit ?? 5);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(results, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_traps',
    {
      description:
        'Returns compact, evidence-backed trap findings extracted deterministically from package markdown docs. ' +
        'Use this to surface warnings, caveats, and operational gotchas with source lines and origin paths.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked trap findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, limit }) => {
      const results = await getTraps(pkg, version, limit ?? 10);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(results, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_deprecations',
    {
      description:
        'Returns evidence-backed deprecation findings extracted deterministically from package markdown docs. ' +
        'Use this to surface deprecated APIs, legacy guidance, removals, and suggested replacements.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked deprecation findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, limit }) => {
      const results = await getDeprecations(pkg, version, limit ?? 10);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(results, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_constraints',
    {
      description:
        'Returns evidence-backed operational constraints extracted deterministically from package markdown docs. ' +
        'Use this to surface prerequisites, unsupported scenarios, and ordering requirements.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked constraint findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, limit }) => {
      const results = await getConstraints(pkg, version, limit ?? 10);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(results, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_performance_notes',
    {
      description:
        'Returns evidence-backed performance findings extracted deterministically from package markdown docs. ' +
        'Use this to surface complexity notes, expensive operations, cache behavior, and hot paths.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked performance findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, limit }) => {
      const results = await getPerformanceNotes(pkg, version, limit ?? 10);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(results, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_api_ref',
    {
      description:
        'Returns a compact TypeScript API index grouped by identifier name. ' +
        'Each entry lists the compile-time and runtime kinds associated with that name.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
      },
    },
    async ({ package: pkg, version }) => {
      const dts = await fetchDts(pkg, version);
      const apiRef = extractApiRef(dts, pkg, version);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(apiRef, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_declaration',
    {
      description:
        'Returns the explicit TypeScript declaration text for a given exported identifier name. ' +
        'Use get_api_ref first to discover names and kinds, then call this for the full declaration body.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        name: z.string().describe('Exported identifier name (e.g., "ZodSchema", "parse", "ZodTypeAny")'),
      },
    },
    async ({ package: pkg, version, name }) => {
      const dts = await fetchDts(pkg, version);
      const declaration = extractDeclaration(dts, name);
      return {
        content: [
          {
            type: 'text' as const,
            text: declaration,
          },
        ],
      };
    },
  );

  server.registerTool(
    'compare_versions',
    {
      description:
        'Returns a structural diff of documentation headings between two versions of an NPM package. ' +
        'Shows which sections were added, removed, or unchanged — useful for spotting breaking changes.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        v_old: z.string().describe('Older version to compare from (e.g., "3.22.0")'),
        v_new: z.string().describe('Newer version to compare to (e.g., "3.23.8")'),
      },
    },
    async ({ package: pkg, v_old, v_new }) => {
      const [oldReadme, newReadme] = await Promise.all([
        fetchReadme(pkg, v_old),
        fetchReadme(pkg, v_new),
      ]);
      const diff = compareTocs(oldReadme, newReadme);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ package: pkg, v_old, v_new, diff }, null, 2),
          },
        ],
      };
    },
  );

  return server;
}

export async function runStdioServer(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write('[soup-chop] MCP server running on stdio — connect your client via stdio transport\n');
}
