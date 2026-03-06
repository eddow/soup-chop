#!/usr/bin/env node

import { configureClient, getSupportedAutoConfigClientIds, getSupportedAutoConfigClients, listClients, resolveClientConfigPath } from './lib/clientConfig.js';
import { runStdioServer } from './server.js';

function usage(): string {
  const supported = getSupportedAutoConfigClientIds().join(', ');
  return [
    'soup-chop <command>',
    '',
    'Commands:',
    '  serve                     Run the MCP server over stdio',
    '  configure <client>        Write soup-chop into a supported client config',
    '  clients                   List documented clients and auto-config support',
    '  help                      Show this help message',
    '',
    `Auto-config clients: ${supported}`,
  ].join('\n');
}

function printClients(): void {
  const supported = new Set(getSupportedAutoConfigClients().map((client) => client.id));
  const lines = listClients().map((client) => {
    const resolvedPath = resolveClientConfigPath(client);
    const mode = supported.has(client.id)
      ? 'auto-config'
      : client.status === 'implemented'
        ? 'implemented elsewhere'
        : client.status;
    const path = resolvedPath ?? client.configPath ?? 'UI-managed';
    const suffix = client.status === 'implemented' && !supported.has(client.id)
      ? ' (not auto-configurable on this platform)'
      : '';
    return `- ${client.name} [${mode}] — ${path}${suffix}`;
  });
  process.stdout.write(`${lines.join('\n')}\n`);
}

async function main(): Promise<void> {
  const [command = 'serve', ...rest] = process.argv.slice(2);

  if (command === 'serve') {
    await runStdioServer();
    return;
  }

  if (command === 'configure') {
    const [client] = rest;
    if (!client) {
      throw new Error(`Missing client name.\n\nUsage: soup-chop configure <client>\nSupported clients: ${getSupportedAutoConfigClientIds().join(', ')}`);
    }
    const result = await configureClient(client);
    process.stdout.write(`Configured ${result.client.name} at ${result.path}\n`);
    return;
  }

  if (command === 'clients') {
    printClients();
    return;
  }

  if (command === 'help' || command === '--help' || command === '-h') {
    process.stdout.write(`${usage()}\n`);
    return;
  }

  throw new Error(`Unknown command: "${command}"\n\n${usage()}`);
}

await main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
