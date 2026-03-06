import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fetchMarkdownFile, fetchMarkdownFileFromTarget, fetchReadme } from './lib/fetchReadme.js';
import { getExamplesWithTarget } from './lib/extractExamples.js';
import { discoverSources, discoverSourcesFromTarget } from './lib/discoverSources.js';
import { findSymbolInDocsWithTarget } from './lib/findSymbolInDocs.js';
import { getTopic } from './lib/getTopic.js';
import { searchDocsWithTarget } from './lib/searchDocs.js';
import { buildDocumentTocEntries, buildPackageTocEntries, resolveTopicSelection } from './lib/tocUtils.js';
import { fetchDts, fetchDtsFromTarget } from './lib/fetchDts.js';
import { extractApiRef, extractDeclaration } from './lib/extractApiRef.js';
import { compareTocs, extractChangelogRange } from './lib/compareVersions.js';
import { analyzeFindingsByKindWithTarget } from './lib/mincer/analyzeFindings.js';
import type { PackageTargetInput } from './lib/packageTarget.js';
import { resolvePackageTarget } from './lib/packageTarget.js';

const packageField = z.string().optional().describe('NPM package name or local workspace package name (e.g., "zod", "express")');
const versionField = z.string().optional().describe('NPM version string for remote usage, or an optional exact check for local packages');
const localPathField = z.string().optional().describe('Optional local package path or local package.json path to consume docs and declarations from the filesystem');
const workspacePathField = z.string().optional().describe('Optional workspace/monorepo root. Requires `package` and resolves that package locally from the workspace.');

function capabilitiesText(): string {
  return [
    'soup-chop is a tool-first MCP server for version-accurate NPM documentation.',
    '',
    'Main tools:',
    '- search_docs: ranked cross-document discovery over README.md, doc/, docs/, and a narrow top-level markdown allowlist.',
    '- get_examples: extract fenced code examples from a whole doc or a specific section.',
    '- find_symbol_in_docs: exact identifier lookup across docs when you already know the symbol name.',
    '- get_toc: package-wide TOC when origin is omitted, or single-document TOC when origin is provided.',
    '- get_topic: fetch a section or whole document via topic_id, or via path plus optional origin.',
    '- get_traps / get_deprecations / get_constraints / get_performance_notes / get_security_notes: evidence-backed findings mined deterministically from markdown docs.',
    '- get_api_ref / get_declaration: inspect published TypeScript declarations.',
    '- compare_versions: diff documentation structure between two package versions.',
    '',
    'Recommended flow:',
    '1. Call search_docs when you do not know the exact section yet.',
    '2. Use the returned topicId directly with get_topic, or inspect the document with get_toc(origin).',
    '3. Use get_examples for runnable examples and get_api_ref / get_declaration for exact type-level answers.',
    '',
    'Current search behavior: lexical ranking is optimized for English tokenization today.',
  ].join('\n');
}

async function resolveToolTarget(input: PackageTargetInput) {
  return resolvePackageTarget(input);
}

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
          text: capabilitiesText(),
        },
      ],
    }),
  );

  server.registerTool(
    'get_capabilities',
    {
      description:
        'Returns a concise welcome overview of soup-chop, including its main tools and the recommended usage flow.',
      inputSchema: {},
    },
    async () => ({
      content: [
        {
          type: 'text' as const,
          text: capabilitiesText(),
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        origin: z.string().optional().describe('Optional markdown source path from search_docs (e.g., "docs/faq.md" or "CHANGELOG.md"). Omit it for a package-wide TOC.'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, origin }) => {
      const target = await resolveToolTarget({ package: pkg, version, local_path, workspace_path });
      const response = origin
        ? {
            package: target.package,
            version: target.version,
            origin,
            entries: buildDocumentTocEntries(await fetchMarkdownFileFromTarget(target, origin), origin),
          }
        : {
            package: target.package,
            version: target.version,
            entries: buildPackageTocEntries(await discoverSourcesFromTarget(target)),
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
    'find_symbol_in_docs',
    {
      description:
        'Finds sections that mention a specific exported identifier or literal symbol name across package docs. ' +
        'Use this after get_api_ref when you want the documentation that mentions a known symbol.',
      inputSchema: {
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        name: z.string().describe('Identifier or literal symbol to locate in docs (e.g., "createClient" or "z.object")'),
        limit: z.number().int().min(1).max(20).optional().describe('Maximum number of ranked results to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, name, limit }) => {
      const results = await findSymbolInDocsWithTarget({ package: pkg, version, local_path, workspace_path }, name, limit ?? 10);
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
    'get_topic',
    {
      description:
        'Returns the raw markdown content for a specific section of an NPM package markdown doc. ' +
        'Use get_toc or search_docs first to discover the exact section path, and pass origin or topic_id when the section comes from a non-README doc.',
      inputSchema: {
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        path: z.string().optional().describe('Section path from get_toc (e.g., "Installation" or "API/Methods/parse")'),
        origin: z.string().optional().describe('Optional markdown source path from search_docs (e.g., "docs/faq.md" or "API.md"). Defaults to README.md'),
        topic_id: z.string().optional().describe('Stable topic identifier from search_docs or aggregated get_toc (e.g., "README.md#Installation" or "CHANGELOG.md").'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, path, origin, topic_id }) => {
      const target = await resolveToolTarget({ package: pkg, version, local_path, workspace_path });
      const selection = resolveTopicSelection(path, origin, topic_id);
      const markdown = await fetchMarkdownFileFromTarget(target, selection.origin);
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
    'get_examples',
    {
      description:
        'Returns fenced code examples from a package markdown doc or a specific section. ' +
        'Use topic_id, or path plus optional origin, to narrow extraction to one section.',
      inputSchema: {
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        path: z.string().optional().describe('Optional section path from get_toc (e.g., "Installation" or "API/Examples")'),
        origin: z.string().optional().describe('Optional markdown source path from search_docs such as "docs/faq.md" or "CHANGELOG.md". Defaults to README.md.'),
        topic_id: z.string().optional().describe('Stable topic identifier from search_docs or aggregated get_toc (e.g., "README.md#Installation" or "CHANGELOG.md").'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, path, origin, topic_id }) => {
      const examples = await getExamplesWithTarget({ package: pkg, version, local_path, workspace_path }, path, origin, topic_id);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify(examples, null, 2),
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        query: z.string().describe('Keywords or natural-language search query (e.g., "track state changes")'),
        limit: z.number().int().min(1).max(20).optional().describe('Maximum number of ranked results to return (default: 5)'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, query, limit }) => {
      const results = await searchDocsWithTarget({ package: pkg, version, local_path, workspace_path }, query, limit ?? 5);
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked trap findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, limit }) => {
      const results = await analyzeFindingsByKindWithTarget({ package: pkg, version, local_path, workspace_path }, 'traps', limit ?? 10);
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked deprecation findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, limit }) => {
      const results = await analyzeFindingsByKindWithTarget({ package: pkg, version, local_path, workspace_path }, 'deprecations', limit ?? 10);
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked constraint findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, limit }) => {
      const results = await analyzeFindingsByKindWithTarget({ package: pkg, version, local_path, workspace_path }, 'constraints', limit ?? 10);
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked performance findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, limit }) => {
      const results = await analyzeFindingsByKindWithTarget({ package: pkg, version, local_path, workspace_path }, 'performance', limit ?? 10);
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
    'get_security_notes',
    {
      description:
        'Returns evidence-backed security findings extracted deterministically from package markdown docs. ' +
        'Use this to surface authentication, authorization, token handling, sanitization, and attack-surface guidance.',
      inputSchema: {
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of ranked security findings to return (default: 10)'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, limit }) => {
      const results = await analyzeFindingsByKindWithTarget({ package: pkg, version, local_path, workspace_path }, 'security', limit ?? 10);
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
      },
    },
    async ({ package: pkg, version, local_path, workspace_path }) => {
      const target = await resolveToolTarget({ package: pkg, version, local_path, workspace_path });
      const dts = await fetchDtsFromTarget(target);
      const apiRef = extractApiRef(dts, target.package, target.version);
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
        package: packageField,
        version: versionField,
        local_path: localPathField,
        workspace_path: workspacePathField,
        name: z.string().describe('Exported identifier name (e.g., "ZodSchema", "parse", "ZodTypeAny")'),
      },
    },
    async ({ package: pkg, version, local_path, workspace_path, name }) => {
      const target = await resolveToolTarget({ package: pkg, version, local_path, workspace_path });
      const dts = await fetchDtsFromTarget(target);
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
      let changelog: ReturnType<typeof extractChangelogRange> = [];
      try {
        changelog = extractChangelogRange(await fetchMarkdownFile(pkg, v_new, 'CHANGELOG.md'), v_old, v_new);
      } catch {
        changelog = [];
      }
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ package: pkg, v_old, v_new, diff, changelog }, null, 2),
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
