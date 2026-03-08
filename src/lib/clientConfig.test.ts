import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import {
  buildClientInstallCommand,
  buildConfigSnippet,
  buildConfiguredRoot,
  CLIENTS,
  configureClient,
  getSupportedAutoConfigClientIds,
  getSupportedAutoConfigClients,
  getSupportedSetupClientIds,
  listClientEntries,
  prepareClientConfig,
  resolveClientConfigPath,
  resolveClient,
  setupClient,
  type SpawnLike,
} from './clientConfig.js';

const makeSuccessSpawn = (): SpawnLike => (_cmd, _args, options) => {
  class FakeChild extends EventEmitter {
    readonly stdout = options.stdio === 'pipe' ? new PassThrough() : null;
    readonly stderr = options.stdio === 'pipe' ? new PassThrough() : null;
  }
  const child = new FakeChild();
  queueMicrotask(() => {
    child.stdout?.end('');
    child.stderr?.end('');
    child.emit('close', 0, null);
  });
  return child;
};

function getClient(id: string) {
  const client = CLIENTS.find((entry) => entry.id === id);
  assert.ok(client);
  return client;
}

describe('buildConfiguredRoot', () => {
  it('writes soup-chop under mcpServers clients', () => {
    const root = buildConfiguredRoot({}, getClient('windsurf'));
    assert.deepEqual(root, {
      mcpServers: {
        'soup-chop': {
          command: 'npx',
          args: ['soup-chop', 'serve'],
        },
      },
    });
  });

  it('preserves existing entries', () => {
    const root = buildConfiguredRoot(
      {
        mcpServers: {
          existing: {
            command: 'npx',
            args: ['existing'],
          },
        },
      },
      getClient('cursor'),
    );

    assert.deepEqual(root, {
      mcpServers: {
        existing: {
          command: 'npx',
          args: ['existing'],
        },
        'soup-chop': {
          command: 'npx',
          args: ['soup-chop', 'serve'],
        },
      },
    });
  });

  it('writes to servers for vscode-style clients', () => {
    const root = buildConfiguredRoot({}, getClient('vscode-copilot'));
    assert.deepEqual(root, {
      servers: {
        'soup-chop': {
          command: 'npx',
          args: ['soup-chop', 'serve'],
        },
      },
    });
  });

  it('rejects manual-only clients', () => {
    assert.throws(() => buildConfiguredRoot({}, getClient('antigravity')));
  });
});

describe('buildClientInstallCommand', () => {
  it('builds the claude code installer command', () => {
    assert.deepEqual(buildClientInstallCommand(getClient('claude-code')), {
      command: 'claude',
      args: ['mcp', 'add', 'soup-chop', 'npx', '--', 'soup-chop', 'serve'],
    });
  });

  it('builds a local-build claude code installer command', () => {
    assert.deepEqual(buildClientInstallCommand(getClient('claude-code'), { cwd: '/tmp/workspace', localBuild: true }), {
      command: 'claude',
      args: ['mcp', 'add', 'soup-chop', 'node', '--', '/tmp/workspace/dist/index.js', 'serve'],
    });
  });
});

describe('getSupportedAutoConfigClients', () => {
  it('includes the implemented auto-config targets', () => {
    const ids = getSupportedAutoConfigClients().map((client) => client.id);
    assert.ok(ids.includes('windsurf'));
    assert.ok(ids.includes('cursor'));
    assert.ok(ids.includes('vscode-copilot'));
    assert.ok(ids.includes('firebase-studio'));
  });

  it('exposes stable supported client ids for CLI help', () => {
    const ids = getSupportedAutoConfigClientIds();
    assert.ok(ids.includes('windsurf'));
    assert.ok(ids.includes('cursor'));
    assert.ok(ids.includes('vscode-copilot'));
    assert.ok(ids.includes('firebase-studio'));
  });

  it('exposes direct setup clients separately from file-based auto-config', () => {
    const ids = getSupportedSetupClientIds();
    assert.ok(ids.includes('claude-code'));
  });
});

describe('resolveClient', () => {
  it('resolves common aliases', () => {
    assert.equal(resolveClient('claude').id, 'claude-desktop');
    assert.equal(resolveClient('copilot').id, 'vscode-copilot');
    assert.equal(resolveClient('firebase').id, 'firebase-studio');
  });

  it('throws for unknown clients', () => {
    assert.throws(() => resolveClient('clients'), /Run `soup-chop clients`/);
  });
});

describe('listClientEntries', () => {
  it('returns structured client metadata for JSON output', () => {
    const cursor = listClientEntries({ cwd: '/tmp/workspace' }).find((entry) => entry.id === 'cursor');
    assert.ok(cursor);
    assert.equal(cursor.mode, 'auto-config');
    assert.equal(cursor.defaultScope, 'global');
    assert.equal(cursor.displayPath, join(homedir(), '.cursor', 'mcp.json'));
  });

  it('shows cli-install clients with their installer command', () => {
    const claudeCode = listClientEntries().find((entry) => entry.id === 'claude-code');
    assert.ok(claudeCode);
    assert.equal(claudeCode.mode, 'cli-install');
    assert.equal(claudeCode.displayPath, 'claude mcp add soup-chop npx -- soup-chop serve');
  });

  it('keeps documented ui-managed clients visible', () => {
    const antigravity = listClientEntries().find((entry) => entry.id === 'antigravity');
    assert.ok(antigravity);
    assert.equal(antigravity.mode, 'documented');
    assert.equal(antigravity.displayPath, 'UI-managed');
  });
});

describe('resolveClientConfigPath', () => {
  it('resolves windsurf path', () => {
    const path = resolveClientConfigPath(getClient('windsurf'));
    assert.ok(path?.endsWith('/.codeium/windsurf/mcp_config.json'));
  });

  it('resolves cursor project path relative to cwd', () => {
    const path = resolveClientConfigPath(getClient('cursor'), {
      scope: 'project',
      cwd: '/tmp/workspace',
    });
    assert.equal(path, '/tmp/workspace/.cursor/mcp.json');
  });

  it('returns null for claude desktop on unsupported platforms', () => {
    if (process.platform !== 'darwin' && process.platform !== 'win32') {
      assert.equal(resolveClientConfigPath(getClient('claude-desktop')), null);
    }
  });

  it('returns null when a client does not support the requested scope', () => {
    assert.equal(resolveClientConfigPath(getClient('windsurf'), { scope: 'project' }), null);
  });

  it('reports created=false when target config file already exists (even if empty object)', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-config-'));
    const configPath = join(tempDir, 'mcp.json');
    await writeFile(configPath, '{}\n', 'utf8');

    CLIENTS.push({
      id: 'test-client-created-flag',
      name: 'Test Client Created Flag',
      status: 'implemented',
      configPath,
      scope: 'project',
      notes: 'Test-only client',
      format: 'mcpServers',
    });

    try {
      const result = await configureClient('test-client-created-flag');
      assert.equal(result.created, false);
    } finally {
      const idx = CLIENTS.findIndex((client) => client.id === 'test-client-created-flag');
      if (idx !== -1) {
        CLIENTS.splice(idx, 1);
      }
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe('configureClient', () => {
  it('writes cursor project config when project scope is requested', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-project-config-'));

    try {
      const result = await configureClient('cursor', { scope: 'project', cwd: tempDir });
      assert.equal(result.path, join(tempDir, '.cursor', 'mcp.json'));
      assert.equal(result.created, true);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('throws when an unsupported scope is requested', async () => {
    await assert.rejects(
      configureClient('windsurf', { scope: 'project' }),
      /Try `soup-chop configure windsurf --global` or omit the scope/,
    );
  });

  it('throws with manual guidance for documented but non-writable clients', async () => {
    await assert.rejects(
      configureClient('antigravity'),
      /Documented target: UI-managed/,
    );
  });
});

describe('prepareClientConfig', () => {
  it('prepares merged config content without writing the file', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-prepare-config-'));

    try {
      const prepared = await prepareClientConfig('cursor', { scope: 'project', cwd: tempDir });
      assert.equal(prepared.path, join(tempDir, '.cursor', 'mcp.json'));
      assert.equal(prepared.created, true);
      assert.equal(prepared.root['mcpServers'] !== undefined, true);
      assert.match(prepared.content, /"soup-chop"/);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('prepares local-build config content with a node dist entrypoint', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-prepare-local-build-'));

    try {
      const prepared = await prepareClientConfig('cursor', {
        scope: 'project',
        cwd: tempDir,
        localBuild: true,
      });
      assert.match(prepared.content, /"command": "node"/);
      assert.match(prepared.content, new RegExp(`${join(tempDir, 'dist', 'index.js').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe('McpUrlServer serialization', () => {
  it('writes url-only entry for mcpServers format (cursor)', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-url-'));
    try {
      const server = { type: 'http' as const, url: 'https://example.com/mcp' };
      const outcome = await setupClient('cursor', { name: 'my-server', scope: 'project', cwd: tempDir, server });
      assert.equal(outcome.mode, 'auto-config');
      if (outcome.mode === 'auto-config') {
        const content = JSON.parse(await readFile(outcome.path, 'utf8')) as Record<string, unknown>;
        const entry = (content['mcpServers'] as Record<string, unknown>)['my-server'];
        assert.deepEqual(entry, { url: 'https://example.com/mcp' });
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('writes type+url entry for servers format (vscode-copilot)', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-url-vscode-'));
    try {
      const server = { type: 'http' as const, url: 'https://example.com/mcp' };
      const outcome = await setupClient('vscode-copilot', { name: 'my-server', scope: 'project', cwd: tempDir, server });
      assert.equal(outcome.mode, 'auto-config');
      if (outcome.mode === 'auto-config') {
        const content = JSON.parse(await readFile(outcome.path, 'utf8')) as Record<string, unknown>;
        const entry = (content['servers'] as Record<string, unknown>)['my-server'];
        assert.deepEqual(entry, { type: 'http', url: 'https://example.com/mcp' });
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('throws when a url server is used with claude-code cli-install', async () => {
    const server = { type: 'http' as const, url: 'https://example.com/mcp' };
    await assert.rejects(
      setupClient('claude-code', { name: 'my-server', server, spawnImpl: makeSuccessSpawn() }),
      /only supports stdio servers/,
    );
  });

  it('omits type field from serialized stdio entry', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-stdio-type-'));
    try {
      const server = { type: 'stdio' as const, command: 'npx', args: ['my-server'] };
      const outcome = await setupClient('cursor', { name: 'my-server', scope: 'project', cwd: tempDir, server });
      assert.equal(outcome.mode, 'auto-config');
      if (outcome.mode === 'auto-config') {
        const content = JSON.parse(await readFile(outcome.path, 'utf8')) as Record<string, unknown>;
        const entry = (content['mcpServers'] as Record<string, unknown>)['my-server'] as Record<string, unknown>;
        assert.equal('type' in entry, false);
        assert.equal(entry['command'], 'npx');
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe('setupClient', () => {
  it('dispatches to cli-install for claude-code and returns the command', async () => {
    const server = { command: 'npx', args: ['soup-chop', 'serve'] };
    const outcome = await setupClient('claude-code', { name: 'soup-chop', server, spawnImpl: makeSuccessSpawn() });
    assert.equal(outcome.mode, 'cli-install');
    if (outcome.mode === 'cli-install') {
      assert.equal(outcome.command, 'claude');
      assert.deepEqual(outcome.args, ['mcp', 'add', 'soup-chop', 'npx', '--', 'soup-chop', 'serve']);
    }
  });

  it('dispatches to auto-config for file-based clients and writes the file', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'soup-chop-setup-'));
    try {
      const server = { command: 'npx', args: ['soup-chop', 'serve'] };
      const outcome = await setupClient('cursor', { name: 'my-server', scope: 'project', cwd: tempDir, server });
      assert.equal(outcome.mode, 'auto-config');
      if (outcome.mode === 'auto-config') {
        assert.equal(outcome.path, join(tempDir, '.cursor', 'mcp.json'));
        assert.equal(outcome.created, true);
      }
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it('throws for clients that are not automatically configurable', async () => {
    const server = { command: 'npx', args: ['soup-chop', 'serve'] };
    await assert.rejects(
      setupClient('antigravity', { name: 'my-server', server }),
      /not automatically configurable/,
    );
  });
});

describe('buildConfigSnippet', () => {
  it('returns a minimal copy-paste snippet for mcpServers clients', () => {
    assert.deepEqual(buildConfigSnippet(getClient('cursor')), {
      mcpServers: {
        'soup-chop': {
          command: 'npx',
          args: ['soup-chop', 'serve'],
        },
      },
    });
  });

  it('returns a local-build snippet when requested', () => {
    assert.deepEqual(buildConfigSnippet(getClient('cursor'), { cwd: '/tmp/workspace', localBuild: true }), {
      mcpServers: {
        'soup-chop': {
          command: 'node',
          args: ['/tmp/workspace/dist/index.js', 'serve'],
        },
      },
    });
  });

  it('returns a minimal copy-paste snippet for servers clients', () => {
    assert.deepEqual(buildConfigSnippet(getClient('vscode-copilot')), {
      servers: {
        'soup-chop': {
          command: 'npx',
          args: ['soup-chop', 'serve'],
        },
      },
    });
  });
});
