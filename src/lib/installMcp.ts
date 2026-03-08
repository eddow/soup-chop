import { spawn, type SpawnOptions } from 'node:child_process';
import type { Readable } from 'node:stream';

export interface McpInstallCommand {
  command: string;
  args: string[];
}

export interface InstallMcpOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdio?: 'inherit' | 'pipe';
  spawnImpl?: SpawnLike;
}

export interface InstallMcpResult {
  command: string;
  args: string[];
  exitCode: number;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

export class InstallMcpError extends Error {
  readonly result: Omit<InstallMcpResult, 'exitCode'> & { exitCode: number | null };

  constructor(message: string, result: Omit<InstallMcpResult, 'exitCode'> & { exitCode: number | null }) {
    super(message);
    this.name = 'InstallMcpError';
    this.result = result;
  }
}

interface SpawnedProcess {
  stdout: Readable | null;
  stderr: Readable | null;
  on(event: 'error', listener: (error: Error) => void): this;
  on(event: 'close', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this;
}

interface SpawnInstallOptions extends SpawnOptions {
  stdio: 'inherit' | 'pipe';
}

export type SpawnLike = (command: string, args: readonly string[], options: SpawnInstallOptions) => SpawnedProcess;

export function formatInstallMcpCommand(command: string, args: readonly string[]): string {
  return [command, ...args].map(formatShellToken).join(' ');
}

export async function installMcp(
  command: string,
  args: readonly string[],
  options: InstallMcpOptions = {},
): Promise<InstallMcpResult> {
  const stdio = options.stdio ?? 'inherit';
  const spawnImpl = options.spawnImpl ?? defaultSpawn;
  const child = spawnImpl(command, args, {
    cwd: options.cwd,
    env: options.env,
    stdio,
  });
  const stdoutChunks: string[] = [];
  const stderrChunks: string[] = [];

  const stdoutReady = collectStream(child.stdout, stdoutChunks);
  const stderrReady = collectStream(child.stderr, stderrChunks);

  return await new Promise<InstallMcpResult>((resolve, reject) => {
    child.on('error', (error) => {
      reject(error);
    });
    child.on('close', async (code, signal) => {
      await Promise.all([stdoutReady, stderrReady]);
      const result = {
        command,
        args: [...args],
        exitCode: code ?? -1,
        signal,
        stdout: stdoutChunks.join(''),
        stderr: stderrChunks.join(''),
      } satisfies InstallMcpResult;
      if (code === 0) {
        resolve(result);
        return;
      }
      reject(new InstallMcpError(buildInstallFailureMessage(command, args, code, signal, result.stderr, result.stdout), {
        ...result,
        exitCode: code,
      }));
    });
  });
}

function defaultSpawn(command: string, args: readonly string[], options: SpawnInstallOptions): SpawnedProcess {
  return spawn(command, args, options);
}

function formatShellToken(value: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(value)
    ? value
    : JSON.stringify(value);
}

function collectStream(stream: Readable | null, chunks: string[]): Promise<void> {
  if (!stream) {
    return Promise.resolve();
  }
  stream.setEncoding('utf8');
  return new Promise<void>((resolve, reject) => {
    stream.on('data', (chunk: string) => {
      chunks.push(chunk);
    });
    stream.on('end', () => {
      resolve();
    });
    stream.on('error', (error: Error) => {
      reject(error);
    });
  });
}

function buildInstallFailureMessage(
  command: string,
  args: readonly string[],
  code: number | null,
  signal: NodeJS.Signals | null,
  stderr: string,
  stdout: string,
): string {
  const details: string[] = [];
  if (stderr.trim()) {
    details.push(stderr.trim());
  }
  if (stdout.trim()) {
    details.push(stdout.trim());
  }
  const status = code === null ? `signal ${signal ?? 'unknown'}` : `exit code ${code}`;
  const suffix = details.length > 0 ? `\n\n${details.join('\n\n')}` : '';
  return `Failed to install MCP server via ${formatInstallMcpCommand(command, args)} (${status}).${suffix}`;
}
