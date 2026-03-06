import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildConfigSnippet, buildConfiguredRoot, CLIENTS, configureClient, getSupportedAutoConfigClientIds, getSupportedAutoConfigClients, listClientEntries, prepareClientConfig, resolveClientConfigPath, resolveClient } from './clientConfig.js';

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
