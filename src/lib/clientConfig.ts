import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

export interface McpServerConfig {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface SoupChopClient {
  id: string;
  name: string;
  status: 'implemented' | 'documented' | 'planned';
  configPath?: string;
  scope?: 'global' | 'project' | 'ui';
  notes: string;
  format: 'mcpServers' | 'servers' | 'manual';
}

export interface ConfigureResult {
  client: SoupChopClient;
  path: string;
  created: boolean;
}

const CLIENT_ALIASES: Record<string, string> = {
  'claude': 'claude-desktop',
  'claude_desktop': 'claude-desktop',
  'claude-desktop': 'claude-desktop',
  'claudecode': 'claude-code',
  'claude_code': 'claude-code',
  'claude-code': 'claude-code',
  'vscode': 'vscode-copilot',
  'vscode_copilot': 'vscode-copilot',
  'vscode-copilot': 'vscode-copilot',
  'copilot': 'vscode-copilot',
  'gemini': 'gemini-cli',
  'geminicli': 'gemini-cli',
  'gemini_cli': 'gemini-cli',
  'gemini-code-assist': 'gemini-code-assist',
  'gemini_code_assist': 'gemini-code-assist',
  'firebase': 'firebase-studio',
  'firebase_studio': 'firebase-studio',
  'firebase-studio': 'firebase-studio',
};

const SOUP_CHOP_SERVER: McpServerConfig = {
  command: 'npx',
  args: ['soup-chop', 'serve'],
};

export const CLIENTS: SoupChopClient[] = [
  {
    id: 'windsurf',
    name: 'Windsurf',
    status: 'implemented',
    configPath: '~/.codeium/windsurf/mcp_config.json',
    scope: 'global',
    notes: 'Official Windsurf docs use mcp_config.json with an mcpServers object.',
    format: 'mcpServers',
  },
  {
    id: 'cursor',
    name: 'Cursor',
    status: 'implemented',
    configPath: '~/.cursor/mcp.json',
    scope: 'global',
    notes: 'Official docs also support per-project .cursor/mcp.json.',
    format: 'mcpServers',
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    status: 'implemented',
    scope: 'global',
    notes: 'Official docs expose this file via Claude > Settings > Developer > Edit Config on macOS and Windows.',
    format: 'mcpServers',
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    status: 'documented',
    scope: 'ui',
    notes: 'Official docs recommend claude mcp add or plugin installation rather than direct file editing.',
    format: 'manual',
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    status: 'documented',
    scope: 'ui',
    notes: 'Official docs describe MCP Store / View raw config flow, but do not expose a stable file path.',
    format: 'manual',
  },
  {
    id: 'cline',
    name: 'Cline',
    status: 'documented',
    scope: 'ui',
    notes: 'Official docs expose cline_mcp_settings.json from the MCP Servers UI, but path varies by install.',
    format: 'manual',
  },
  {
    id: 'vscode-copilot',
    name: 'VS Code Copilot',
    status: 'documented',
    configPath: '.vscode/mcp.json',
    scope: 'project',
    notes: 'Official docs support project .vscode/mcp.json or user settings under mcp.servers.',
    format: 'servers',
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    status: 'documented',
    configPath: '~/.gemini/settings.json',
    scope: 'global',
    notes: 'Official docs also support project .gemini/settings.json.',
    format: 'mcpServers',
  },
  {
    id: 'gemini-code-assist',
    name: 'Gemini Code Assist',
    status: 'documented',
    configPath: '~/.gemini/settings.json',
    scope: 'global',
    notes: 'Official docs share the Gemini settings format with Gemini CLI.',
    format: 'mcpServers',
  },
  {
    id: 'firebase-studio',
    name: 'Firebase Studio',
    status: 'documented',
    configPath: '.idx/mcp.json',
    scope: 'project',
    notes: 'Official docs use a project-local .idx/mcp.json file.',
    format: 'mcpServers',
  },
];

function expandHome(path: string): string {
  return path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
}

export function resolveClientConfigPath(client: SoupChopClient): string | null {
  if (client.id === 'claude-desktop') {
    if (process.platform === 'darwin') {
      return join(homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
    }
    if (process.platform === 'win32') {
      const appData = process.env['APPDATA'];
      return appData ? join(appData, 'Claude', 'claude_desktop_config.json') : null;
    }
    return null;
  }

  return client.configPath ? expandHome(client.configPath) : null;
}

function normalizeClientId(input: string): string {
  const normalized = input.trim().toLowerCase();
  return CLIENT_ALIASES[normalized] ?? normalized;
}

export function resolveClient(input: string): SoupChopClient {
  const id = normalizeClientId(input);
  const client = CLIENTS.find((entry) => entry.id === id);
  if (!client) {
    throw new Error(`Unknown client: "${input}"`);
  }
  return client;
}

function parseJsonObject(content: string): Record<string, unknown> {
  const parsed = JSON.parse(content) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a JSON object at config root');
  }
  return parsed as Record<string, unknown>;
}

export function buildConfiguredRoot(root: Record<string, unknown>, client: SoupChopClient): Record<string, unknown> {
  if (client.format === 'manual') {
    throw new Error(`Client ${client.name} is documented but not file-configurable automatically`);
  }

  const key = client.format;
  const existing = root[key];
  const servers = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? { ...(existing as Record<string, unknown>) }
    : {};

  servers['soup-chop'] = SOUP_CHOP_SERVER;
  return { ...root, [key]: servers };
}

async function readConfig(path: string): Promise<Record<string, unknown>> {
  try {
    const content = await readFile(path, 'utf8');
    return parseJsonObject(content);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return {};
    }
    throw error;
  }
}

export async function configureClient(id: string): Promise<ConfigureResult> {
  const client = resolveClient(id);
  const path = resolveClientConfigPath(client);
  if (!path) {
    throw new Error(`Client ${client.name} does not expose a stable file path for automatic configuration`);
  }
  const root = await readConfig(path);
  const hadFile = Object.keys(root).length > 0;
  const updated = buildConfiguredRoot(root, client);

  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');

  return {
    client,
    path,
    created: !hadFile,
  };
}

export function listClients(): SoupChopClient[] {
  return CLIENTS;
}

export function getSupportedAutoConfigClients(): SoupChopClient[] {
  return CLIENTS.filter((client) => client.status === 'implemented' && resolveClientConfigPath(client) !== null);
}

export function getSupportedAutoConfigClientIds(): string[] {
  return getSupportedAutoConfigClients().map((client) => client.id);
}
