import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { formatInstallMcpCommand, installMcp, InstallMcpError, type SpawnLike } from './installMcp.js';

interface FakeSpawnResult {
  code?: number | null;
  signal?: NodeJS.Signals | null;
  stdout?: string;
  stderr?: string;
  error?: Error;
}

function createSpawnLike(result: FakeSpawnResult): SpawnLike {
  return (_command, _args, options) => {
    class FakeChild extends EventEmitter {
      readonly stdout = options.stdio === 'pipe' ? new PassThrough() : null;
      readonly stderr = options.stdio === 'pipe' ? new PassThrough() : null;
    }

    const child = new FakeChild();
    queueMicrotask(() => {
      if (result.error) {
        child.emit('error', result.error);
        return;
      }
      if (child.stdout) {
        child.stdout.end(result.stdout ?? '');
      }
      if (child.stderr) {
        child.stderr.end(result.stderr ?? '');
      }
      child.emit('close', result.code ?? 0, result.signal ?? null);
    });
    return child;
  };
}

describe('formatInstallMcpCommand', () => {
  it('quotes arguments when needed', () => {
    assert.equal(
      formatInstallMcpCommand('claude', ['mcp', 'add', '/tmp/with space']),
      'claude mcp add "/tmp/with space"',
    );
  });
});

describe('installMcp', () => {
  it('collects piped stdout and stderr on success', async () => {
    const result = await installMcp('claude', ['mcp', 'add'], {
      stdio: 'pipe',
      spawnImpl: createSpawnLike({ stdout: 'ok\n', stderr: 'warn\n' }),
    });

    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout, 'ok\n');
    assert.equal(result.stderr, 'warn\n');
  });

  it('throws a typed error when the installer exits non-zero', async () => {
    await assert.rejects(
      installMcp('claude', ['mcp', 'add'], {
        stdio: 'pipe',
        spawnImpl: createSpawnLike({ code: 2, stderr: 'boom\n' }),
      }),
      (error: unknown) => {
        assert.ok(error instanceof InstallMcpError);
        assert.equal(error.result.exitCode, 2);
        assert.match(error.message, /Failed to install MCP server via claude mcp add/);
        assert.match(error.message, /boom/);
        return true;
      },
    );
  });
});
