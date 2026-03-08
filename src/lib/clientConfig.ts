import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { formatInstallMcpCommand, installMcp, type McpInstallCommand, type SpawnLike } from './installMcp.js';

export type { SpawnLike };

export type ClientConfigScope = 'global' | 'project';

export interface McpStdioServer {
  type?: 'stdio';
  command: string;
  args: string[];
  env?: Record<string, string>;
}

export interface McpUrlServer {
  type: 'http' | 'sse';
  url: string;
  headers?: Record<string, string>;
}

export type McpServer = McpStdioServer | McpUrlServer;

/** @deprecated Use McpServer instead */
export type McpServerConfig = McpStdioServer;

export interface SoupChopClient {
  id: string;
  name: string;
  status: 'implemented' | 'documented' | 'planned';
  configPath?: string;
  globalConfigPath?: string;
  projectConfigPath?: string;
  scope?: ClientConfigScope | 'ui';
  notes: string;
  format: 'mcpServers' | 'servers' | 'manual';
}

export interface ConfigureOptions {
  scope?: ClientConfigScope;
  cwd?: string;
  localBuild?: boolean;
}

export interface ConfigureResult {
  client: SoupChopClient;
  path: string;
  created: boolean;
}

export interface PreparedConfig {
  client: SoupChopClient;
  path: string;
  created: boolean;
  root: Record<string, unknown>;
  content: string;
}

export type ClientMode = 'auto-config' | 'cli-install' | 'implemented elsewhere' | 'documented' | 'planned';

export type SetupOutcome =
  | { mode: 'cli-install'; command: string; args: string[] }
  | { mode: 'auto-config'; path: string; created: boolean };

export interface SetupOptions {
  /** The name under which the server will be registered in the client config or CLI. */
  name: string;
  scope?: ClientConfigScope;
  cwd?: string;
  server: McpServer;
  spawnImpl?: SpawnLike;
}

export interface ClientListEntry {
  id: string;
  name: string;
  status: SoupChopClient['status'];
  mode: ClientMode;
  format: SoupChopClient['format'];
  supportedScopes: ClientConfigScope[];
  defaultScope: ClientConfigScope | null;
  displayPath: string;
  resolvedPath: string | null;
  notes: string;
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

const DEFAULT_SOUP_CHOP_SERVER: McpServerConfig = {
  command: 'npx',
  args: ['soup-chop', 'serve'],
};

function buildSoupChopServer(options: ConfigureOptions = {}): McpServerConfig {
  if (!options.localBuild) {
    return DEFAULT_SOUP_CHOP_SERVER;
  }

  return {
    command: 'node',
    args: [resolve(options.cwd ?? process.cwd(), 'dist', 'index.js'), 'serve'],
  };
}

export function buildClientInstallCommand(client: SoupChopClient, options: ConfigureOptions = {}): McpInstallCommand | null {
  if (client.id === 'claude-code') {
    const server = buildSoupChopServer(options);
    return {
      command: 'claude',
      args: ['mcp', 'add', 'soup-chop', server.command, '--', ...server.args],
    };
  }
  return null;
}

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
    projectConfigPath: '.cursor/mcp.json',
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
    status: 'implemented',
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
    status: 'implemented',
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
    status: 'implemented',
    configPath: '.idx/mcp.json',
    scope: 'project',
    notes: 'Official docs use a project-local .idx/mcp.json file.',
    format: 'mcpServers',
  },
];

function expandHome(path: string): string {
  return path.startsWith('~/') ? join(homedir(), path.slice(2)) : path;
}

function resolvePathForScope(path: string, scope: ClientConfigScope, cwd: string): string {
  if (path.startsWith('~/')) {
    return expandHome(path);
  }
  if (scope === 'project' && !isAbsolute(path)) {
    return join(cwd, path);
  }
  return path;
}

function resolveClaudeDesktopConfigPath(scope: ClientConfigScope): string | null {
  if (scope !== 'global') {
    return null;
  }
  if (process.platform === 'darwin') {
    return join(homedir(), 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  if (process.platform === 'win32') {
    const appData = process.env['APPDATA'];
    return appData ? join(appData, 'Claude', 'claude_desktop_config.json') : null;
  }
  return null;
}

export function getClientConfigScopes(client: SoupChopClient): ClientConfigScope[] {
  const scopes = new Set<ClientConfigScope>();
  if (client.scope === 'global' && client.configPath) {
    scopes.add('global');
  }
  if (client.scope === 'project' && client.configPath) {
    scopes.add('project');
  }
  if (client.globalConfigPath) {
    scopes.add('global');
  }
  if (client.projectConfigPath) {
    scopes.add('project');
  }
  if (client.id === 'claude-desktop') {
    scopes.add('global');
  }
  return [...scopes];
}

function getDefaultClientConfigScope(client: SoupChopClient): ClientConfigScope | null {
  if (client.scope === 'global' || client.scope === 'project') {
    return client.scope;
  }
  const [first] = getClientConfigScopes(client);
  return first ?? null;
}

function getDocumentedClientTargets(client: SoupChopClient): string[] {
  const targets = new Set<string>();
  if (client.configPath) {
    targets.add(client.configPath);
  }
  if (client.globalConfigPath) {
    targets.add(client.globalConfigPath);
  }
  if (client.projectConfigPath) {
    targets.add(client.projectConfigPath);
  }
  return [...targets];
}

function getClientDisplayPath(client: SoupChopClient, options: ConfigureOptions = {}): string {
  const installCommand = buildClientInstallCommand(client, options);
  if (installCommand) {
    return formatInstallMcpCommand(installCommand.command, installCommand.args);
  }
  return resolveClientConfigPath(client, options) ?? getDocumentedClientTargets(client)[0] ?? 'UI-managed';
}

export function getClientMode(client: SoupChopClient, options: ConfigureOptions = {}): ClientMode {
  if (buildClientInstallCommand(client, options)) {
    return 'cli-install';
  }
  if (client.status === 'implemented' && resolveClientConfigPath(client, options) !== null) {
    return 'auto-config';
  }
  if (client.status === 'implemented') {
    return 'implemented elsewhere';
  }
  return client.status;
}

export function listClientEntries(options: ConfigureOptions = {}): ClientListEntry[] {
  return CLIENTS.map((client) => ({
    id: client.id,
    name: client.name,
    status: client.status,
    mode: getClientMode(client, options),
    format: client.format,
    supportedScopes: getClientConfigScopes(client),
    defaultScope: getDefaultClientConfigScope(client),
    displayPath: getClientDisplayPath(client, options),
    resolvedPath: resolveClientConfigPath(client, options),
    notes: client.notes,
  }));
}

export function getClientSetupGuidance(client: SoupChopClient, options: ConfigureOptions = {}): string {
  const entry = listClientEntries(options).find((candidate) => candidate.id === client.id);
  const installCommand = buildClientInstallCommand(client, options);
  const targets = getDocumentedClientTargets(client);
  const targetText = installCommand
    ? formatInstallMcpCommand(installCommand.command, installCommand.args)
    : targets.length > 0 ? targets.join(', ') : entry?.displayPath ?? 'UI-managed';
  return `Documented target: ${targetText}. ${client.notes} See \`soup-chop clients\` for the full client matrix.`;
}

export function resolveClientConfigPath(client: SoupChopClient, options: ConfigureOptions = {}): string | null {
  const scope = options.scope ?? getDefaultClientConfigScope(client);
  if (!scope) {
    return null;
  }

  if (client.id === 'claude-desktop') {
    return resolveClaudeDesktopConfigPath(scope);
  }

  const template = scope === 'global'
    ? client.globalConfigPath ?? (client.scope === 'global' ? client.configPath : undefined)
    : client.projectConfigPath ?? (client.scope === 'project' ? client.configPath : undefined);

  if (!template) {
    return null;
  }

  return resolvePathForScope(template, scope, options.cwd ?? process.cwd());
}

function normalizeClientId(input: string): string {
  const normalized = input.trim().toLowerCase();
  return CLIENT_ALIASES[normalized] ?? normalized;
}

export function resolveClient(input: string): SoupChopClient {
  const id = normalizeClientId(input);
  const client = CLIENTS.find((entry) => entry.id === id);
  if (!client) {
    throw new Error(`Unknown client: "${input}". Run \`soup-chop clients\` to see supported client IDs.`);
  }
  return client;
}

function getSupportedScopeOrThrow(client: SoupChopClient, requestedScope?: ClientConfigScope): ClientConfigScope {
  if (!requestedScope) {
    const defaultScope = getDefaultClientConfigScope(client);
    if (defaultScope) {
      return defaultScope;
    }
    if (client.format === 'manual') {
      throw new Error(`Client ${client.name} is documented but not file-configurable automatically. ${getClientSetupGuidance(client)}`);
    }
    throw new Error(`Client ${client.name} is not auto-configurable on this platform. ${getClientSetupGuidance(client)}`);
  }

  const supportedScopes = getClientConfigScopes(client);
  if (supportedScopes.includes(requestedScope)) {
    return requestedScope;
  }

  const supported = supportedScopes.length > 0 ? supportedScopes.join(', ') : 'none';
  const suggestedScope = getDefaultClientConfigScope(client);
  const suggestion = suggestedScope
    ? ` Try \`soup-chop configure ${client.id}${suggestedScope === 'project' ? ' --project' : ' --global'}\` or omit the scope.`
    : '';
  throw new Error(`Client ${client.name} does not support ${requestedScope} configuration. Supported scopes: ${supported}.${suggestion} ${getClientSetupGuidance(client)}`);
}

function parseJsonObject(content: string): Record<string, unknown> {
  const parsed = JSON.parse(content) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected a JSON object at config root');
  }
  return parsed as Record<string, unknown>;
}

export async function configureClient(id: string, options: ConfigureOptions = {}): Promise<ConfigureResult> {
  const prepared = await prepareClientConfig(id, options);

  await mkdir(dirname(prepared.path), { recursive: true });
  await writeFile(prepared.path, prepared.content, 'utf8');

  return {
    client: prepared.client,
    path: prepared.path,
    created: prepared.created,
  };
}

export async function prepareClientConfig(id: string, options: ConfigureOptions = {}): Promise<PreparedConfig> {
  const client = resolveClient(id);
  const scope = getSupportedScopeOrThrow(client, options.scope);
  const path = resolveClientConfigPath(client, { ...options, scope });
  if (!path) {
    throw new Error(`Client ${client.name} does not expose a stable file path for automatic configuration`);
  }
  const { root, existed } = await readConfig(path);
  const updated = buildConfiguredRoot(root, client, options);

  return {
    client,
    path,
    created: !existed,
    root: updated,
    content: `${JSON.stringify(updated, null, 2)}\n`,
  };
}

export function buildConfigSnippet(client: SoupChopClient, options: ConfigureOptions = {}): Record<string, unknown> {
  return buildConfiguredRoot({}, client, options);
}

export function buildConfiguredRoot(root: Record<string, unknown>, client: SoupChopClient, options: ConfigureOptions = {}): Record<string, unknown> {
  if (client.format === 'manual') {
    throw new Error(`Client ${client.name} is documented but not file-configurable automatically. ${getClientSetupGuidance(client, options)}`);
  }

  const key = client.format;
  const existing = root[key];
  const servers = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? { ...(existing as Record<string, unknown>) }
    : {};

  servers['soup-chop'] = buildSoupChopServer(options);
  return { ...root, [key]: servers };
}

async function readConfig(path: string): Promise<{ root: Record<string, unknown>; existed: boolean }> {
  try {
    const content = await readFile(path, 'utf8');
    return { root: parseJsonObject(content), existed: true };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { root: {}, existed: false };
    }
    throw error;
  }
}

export function listClients(): SoupChopClient[] {
  return CLIENTS;
}

export function getSupportedAutoConfigClients(options: ConfigureOptions = {}): SoupChopClient[] {
  return CLIENTS.filter((client) => getClientMode(client, options) === 'auto-config');
}

export function getSupportedAutoConfigClientIds(options: ConfigureOptions = {}): string[] {
  return getSupportedAutoConfigClients(options).map((client) => client.id);
}

export function getSupportedSetupClients(options: ConfigureOptions = {}): SoupChopClient[] {
  return CLIENTS.filter((client) => {
    const mode = getClientMode(client, options);
    return mode === 'auto-config' || mode === 'cli-install';
  });
}

export function getSupportedSetupClientIds(options: ConfigureOptions = {}): string[] {
  return getSupportedSetupClients(options).map((client) => client.id);
}

export async function setupClient(id: string, options: SetupOptions): Promise<SetupOutcome> {
  const client = resolveClient(id);
  const installCommand = buildClientInstallCommandForServer(client, options.name, options.server);
  if (installCommand) {
    if (options.scope) {
      throw new Error(`Client ${client.name} is installed via its own CLI. Omit scope and rerun.`);
    }
    await installMcp(installCommand.command, installCommand.args, {
      stdio: 'inherit',
      spawnImpl: options.spawnImpl,
    });
    return { mode: 'cli-install', command: installCommand.command, args: installCommand.args };
  }
  const scope = options.scope ?? getDefaultClientConfigScope(client);
  if (!scope) {
    throw new Error(`Client ${client.name} is not automatically configurable. ${getClientSetupGuidance(client)}`);
  }
  const path = resolveClientConfigPath(client, { scope, cwd: options.cwd });
  if (!path) {
    throw new Error(`Client ${client.name} does not expose a stable file path for automatic configuration.`);
  }
  const { root, existed } = await readConfig(path);
  const updated = buildConfiguredRootForServer(root, client, options.name, options.server);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
  return { mode: 'auto-config', path, created: !existed };
}

function isStdioServer(server: McpServer): server is McpStdioServer {
  return !('url' in server);
}

function buildClientInstallCommandForServer(client: SoupChopClient, name: string, server: McpServer): McpInstallCommand | null {
  if (client.id === 'claude-code') {
    if (!isStdioServer(server)) {
      throw new Error(`Client ${client.name} CLI installer only supports stdio servers. Use a stdio server config.`);
    }
    return {
      command: 'claude',
      args: ['mcp', 'add', name, server.command, '--', ...server.args],
    };
  }
  return null;
}

function serializeServerForFormat(server: McpServer, format: 'mcpServers' | 'servers'): Record<string, unknown> {
  if (isStdioServer(server)) {
    const { type: _type, ...rest } = server;
    return rest as Record<string, unknown>;
  }
  if (format === 'servers') {
    return { type: server.type, url: server.url, ...(server.headers ? { headers: server.headers } : {}) };
  }
  return { url: server.url, ...(server.headers ? { headers: server.headers } : {}) };
}

function buildConfiguredRootForServer(root: Record<string, unknown>, client: SoupChopClient, name: string, server: McpServer): Record<string, unknown> {
  if (client.format === 'manual') {
    throw new Error(`Client ${client.name} is not file-configurable automatically. ${getClientSetupGuidance(client)}`);
  }
  const key = client.format;
  const existing = root[key];
  const servers = existing && typeof existing === 'object' && !Array.isArray(existing)
    ? { ...(existing as Record<string, unknown>) }
    : {};
  servers[name] = serializeServerForFormat(server, key);
  return { ...root, [key]: servers };
}
