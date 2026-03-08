export {
  buildClientInstallCommand,
  buildConfigSnippet,
  getSupportedSetupClientIds,
  listClientEntries,
  listClients,
  resolveClient,
  resolveClientConfigPath,
  setupClient,
} from './clientConfig.js';

export type {
  ClientConfigScope,
  ClientListEntry,
  ClientMode,
  McpServer,
  McpServerConfig,
  McpStdioServer,
  McpUrlServer,
  SetupOptions,
  SetupOutcome,
  SpawnLike,
  SoupChopClient,
} from './clientConfig.js';

export {
  formatInstallMcpCommand,
  installMcp,
  InstallMcpError,
} from './installMcp.js';

export type {
  InstallMcpOptions,
  InstallMcpResult,
  McpInstallCommand,
} from './installMcp.js';
