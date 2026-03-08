import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { resolvePackageTarget } from './packageTarget.js';

async function createTempDir(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

describe('resolvePackageTarget', () => {
  it('resolves a local package from local_path', async () => {
    const root = await createTempDir('soup-chop-local-path-');
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: '@acme/local-docs', version: '2.3.4' }), 'utf-8');

    const target = await resolvePackageTarget({ local_path: root });

    assert.deepEqual(target, {
      mode: 'local',
      package: '@acme/local-docs',
      version: '2.3.4',
      packageRoot: root,
    });
  });

  it('resolves a workspace package by name from workspace_path', async () => {
    const workspaceRoot = await createTempDir('soup-chop-workspace-');
    const packageRoot = resolve(workspaceRoot, 'packages', 'alpha');
    await mkdir(packageRoot, { recursive: true });
    await writeFile(join(packageRoot, 'package.json'), JSON.stringify({ name: '@acme/alpha', version: '1.2.0' }), 'utf-8');

    const target = await resolvePackageTarget({ package: '@acme/alpha', workspace_path: workspaceRoot });

    assert.deepEqual(target, {
      mode: 'local',
      package: '@acme/alpha',
      version: '1.2.0',
      packageRoot,
      workspaceRoot,
    });
  });

  it('requires package plus version for remote usage', async () => {
    await assert.rejects(
      () => resolvePackageTarget({ package: 'zod' }),
      /requires both "package" and "version"/i,
    );
  });
});
