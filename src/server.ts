import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { fetchReadme } from './lib/fetchReadme.js';
import { extractToc } from './lib/extractToc.js';
import { getTopic } from './lib/getTopic.js';
import { fetchDts } from './lib/fetchDts.js';
import { extractApiRef, extractDeclaration } from './lib/extractApiRef.js';
import { compareTocs } from './lib/compareVersions.js';

export function createServer(): McpServer {
  const server = new McpServer({
    name: 'soup-chop',
    version: '1.0.0',
  });

  server.registerTool(
    'get_toc',
    {
      description:
        'Returns a structured table of contents (headings tree) for an NPM package README. ' +
        'Use this to discover what topics are documented before requesting specific sections.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
      },
    },
    async ({ package: pkg, version }) => {
      const readme = await fetchReadme(pkg, version);
      const entries = extractToc(readme);
      return {
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({ package: pkg, version, entries }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    'get_topic',
    {
      description:
        'Returns the raw markdown content for a specific section of an NPM package README. ' +
        'Use get_toc first to discover available paths, then call this with the exact path string.',
      inputSchema: {
        package: z.string().describe('NPM package name (e.g., "zod", "express")'),
        version: z.string().describe('NPM version string: exact version or published dist-tag (e.g., "3.23.8", "latest")'),
        path: z.string().describe('Section path from get_toc (e.g., "Installation" or "API/Methods/parse")'),
      },
    },
    async ({ package: pkg, version, path }) => {
      const readme = await fetchReadme(pkg, version);
      const content = getTopic(readme, path);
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
