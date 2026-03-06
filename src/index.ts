#!/usr/bin/env node

import { buildConfigSnippet, configureClient, getSupportedAutoConfigClientIds, listClientEntries, prepareClientConfig, resolveClient } from './lib/clientConfig.js';
import { parseConfigureArgs } from './lib/configureArgs.js';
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
  const supported = getSupportedAutoConfigClientIds().join(', ');
  return [
    'soup-chop <command>',
    '',
    'Commands:',
    '  serve                     Run the MCP server over stdio',
    '  configure <client> [--project|--global] [--dry-run|--print] [--local-build]',
    '                            Write soup-chop into a supported client config',
    '  clients [--json]          List documented clients and auto-config support',
    '  help                      Show this help message',
    '',
    `Auto-config clients: ${supported}`,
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
    const { client, scope, localBuild, outputMode } = parseConfigureArgs(rest, getSupportedAutoConfigClientIds());
    if (outputMode === 'print') {
      const resolvedClient = resolveClient(client);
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
    const result = await configureClient(client, { scope, localBuild });
    process.stdout.write(`Configured ${result.client.name} at ${result.path}\n`);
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
