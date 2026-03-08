#!/usr/bin/env node

import { buildConfigSnippet, prepareClientConfig, getSupportedSetupClientIds, listClientEntries, resolveClient, setupClient } from './lib/clientConfig.js';
import { parseConfigureArgs } from './lib/configureArgs.js';
import { formatInstallMcpCommand } from './lib/installMcp.js';
import { runStdioServer } from './server.js';

function parseClientsArgs(args: string[]): { json: boolean } {
  let json = false;
  for (const flag of args) {
    if (flag === '--json') {
      json = true;
      continue;
    }
    throw new Error(`Unknown clients option: "${flag}"\n\nUsage: soup-chop clients [--json]`);
  }
  return { json };
}

function usage(): string {
  const supported = getSupportedSetupClientIds().join(', ');
  return [
    'soup-chop <command>',
    '',
    'Commands:',
    '  serve                     Run the MCP server over stdio',
    '  configure <client> [--project|--global] [--dry-run|--print] [--local-build]',
    '                            Configure soup-chop in a supported client',
    '  clients [--json]          List documented clients and setup support',
    '  help                      Show this help message',
    '',
    `Direct setup clients: ${supported}`,
  ].join('\n');
}

function printClients(json: boolean): void {
  const entries = listClientEntries();
  if (json) {
    process.stdout.write(`${JSON.stringify(entries, null, 2)}\n`);
    return;
  }
  const lines = entries.map((entry) => {
    const suffix = entry.mode === 'implemented elsewhere'
      ? ' (not auto-configurable on this platform)'
      : '';
    return `- ${entry.name} [${entry.mode}] — ${entry.displayPath}${suffix}`;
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
    const { client, scope, localBuild, outputMode } = parseConfigureArgs(rest, getSupportedSetupClientIds());
    const resolvedClient = resolveClient(client);
    const server = localBuild
      ? { command: 'node', args: [new URL('../index.js', import.meta.url).pathname, 'serve'] }
      : { command: 'npx', args: ['soup-chop', 'serve'] };
    if (outputMode === 'print') {
      const snippet = buildConfigSnippet(resolvedClient, { scope, localBuild });
      process.stdout.write(`${JSON.stringify(snippet, null, 2)}\n`);
      return;
    }
    if (outputMode === 'dry-run') {
      const prepared = await prepareClientConfig(client, { scope, localBuild });
      process.stdout.write(`Would configure ${prepared.client.name} at ${prepared.path}\n`);
      process.stdout.write(prepared.content);
      return;
    }
    const outcome = await setupClient(client, { name: 'soup-chop', scope, server });
    if (outcome.mode === 'cli-install') {
      process.stdout.write(`Configured ${resolvedClient.name} via ${formatInstallMcpCommand(outcome.command, outcome.args)}\n`);
    } else {
      process.stdout.write(`Configured ${resolvedClient.name} at ${outcome.path}\n`);
    }
    return;
  }

  if (command === 'clients') {
    const { json } = parseClientsArgs(rest);
    printClients(json);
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
