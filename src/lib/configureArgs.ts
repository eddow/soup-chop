export type ConfigureOutputMode = 'write' | 'dry-run' | 'print';

export interface ConfigureCommandArgs {
  client: string;
  scope?: 'global' | 'project';
  localBuild: boolean;
  outputMode: ConfigureOutputMode;
}

export function parseConfigureArgs(args: string[], supportedClientIds: string[]): ConfigureCommandArgs {
  const [client, ...flags] = args;
  if (!client) {
    throw new Error(`Missing client name.\n\nUsage: soup-chop configure <client> [--project|--global] [--dry-run|--print] [--local-build]\nSupported clients: ${supportedClientIds.join(', ')}`);
  }

  let scope: 'global' | 'project' | undefined;
  let localBuild = false;
  let outputMode: ConfigureOutputMode = 'write';
  for (const flag of flags) {
    if (flag === '--project') {
      if (scope && scope !== 'project') {
        throw new Error('Choose only one configure scope: --project or --global');
      }
      scope = 'project';
      continue;
    }
    if (flag === '--global') {
      if (scope && scope !== 'global') {
        throw new Error('Choose only one configure scope: --project or --global');
      }
      scope = 'global';
      continue;
    }
    if (flag === '--dry-run') {
      if (outputMode !== 'write') {
        throw new Error('Choose only one configure output mode: --dry-run or --print');
      }
      outputMode = 'dry-run';
      continue;
    }
    if (flag === '--print') {
      if (outputMode !== 'write') {
        throw new Error('Choose only one configure output mode: --dry-run or --print');
      }
      outputMode = 'print';
      continue;
    }
    if (flag === '--local-build') {
      localBuild = true;
      continue;
    }
    throw new Error(`Unknown configure option: "${flag}"\n\nUsage: soup-chop configure <client> [--project|--global] [--dry-run|--print] [--local-build]`);
  }

  return { client, scope, localBuild, outputMode };
}
