import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { buildConfiguredRoot, CLIENTS, getSupportedAutoConfigClientIds, getSupportedAutoConfigClients, resolveClientConfigPath, resolveClient } from './clientConfig.js';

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
  });

  it('exposes stable supported client ids for CLI help', () => {
    const ids = getSupportedAutoConfigClientIds();
    assert.ok(ids.includes('windsurf'));
    assert.ok(ids.includes('cursor'));
  });
});

describe('resolveClient', () => {
  it('resolves common aliases', () => {
    assert.equal(resolveClient('claude').id, 'claude-desktop');
    assert.equal(resolveClient('copilot').id, 'vscode-copilot');
    assert.equal(resolveClient('firebase').id, 'firebase-studio');
  });

  it('throws for unknown clients', () => {
    assert.throws(() => resolveClient('clients'));
  });
});

describe('resolveClientConfigPath', () => {
  it('resolves windsurf path', () => {
    const path = resolveClientConfigPath(getClient('windsurf'));
    assert.ok(path?.endsWith('/.codeium/windsurf/mcp_config.json'));
  });

  it('returns null for claude desktop on unsupported platforms', () => {
    if (process.platform !== 'darwin' && process.platform !== 'win32') {
      assert.equal(resolveClientConfigPath(getClient('claude-desktop')), null);
    }
  });
});
