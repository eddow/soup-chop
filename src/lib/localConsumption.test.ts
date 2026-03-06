import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { discoverSourcesFromTarget } from './discoverSources.js';
import { fetchDtsFromTarget } from './fetchDts.js';
import { fetchMarkdownFileFromTarget } from './fetchReadme.js';
import { searchDocsWithTarget } from './searchDocs.js';
import { analyzeFindingsByKindWithTarget } from './mincer/analyzeFindings.js';

async function createTempDir(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

async function createLocalPackage(root: string, name: string, version: string): Promise<void> {
  await mkdir(resolve(root, 'docs'), { recursive: true });
  await mkdir(resolve(root, 'dist-types'), { recursive: true });
  await writeFile(
    resolve(root, 'package.json'),
    JSON.stringify({ name, version, types: 'dist-types/index.d.ts' }, null, 2),
    'utf-8',
  );
  await writeFile(
    resolve(root, 'README.md'),
    [
      '# Local Docs',
      '',
      'Warning: this adapter is not thread-safe.',
      '',
      'This legacy API is deprecated; use `createStableClient` instead.',
      '',
      'Requires Node 20 or newer.',
      '',
      'This traversal is O(n) for each lookup.',
    ].join('\n'),
    'utf-8',
  );
  await writeFile(
    resolve(root, 'docs', 'guide.md'),
    [
      '# Workspace Guide',
      '',
      'Search the local workspace docs from here.',
    ].join('\n'),
    'utf-8',
  );
  await writeFile(
    resolve(root, 'API.md'),
    '# API\n\nTop-level API reference.',
    'utf-8',
  );
  await writeFile(
    resolve(root, 'dist-types', 'index.d.ts'),
    [
      'export interface LocalRoot {',
      '  value: string;',
      '}',
      '',
      "export { LocalExtra } from './extra.js';",
    ].join('\n'),
    'utf-8',
  );
  await writeFile(
    resolve(root, 'dist-types', 'extra.d.ts'),
    [
      'export interface LocalExtra {',
      '  enabled: boolean;',
      '}',
    ].join('\n'),
    'utf-8',
  );
}

describe('local package consumption', () => {
  it('discovers markdown sources and reads local markdown files from local_path', async () => {
    const packageRoot = await createTempDir('soup-chop-local-docs-');
    await createLocalPackage(packageRoot, '@acme/local-docs', '0.4.0');

    const target = { mode: 'local' as const, package: '@acme/local-docs', version: '0.4.0', packageRoot };
    const sources = await discoverSourcesFromTarget(target);
    const readme = await fetchMarkdownFileFromTarget(target, 'README.md');

    assert.deepEqual(sources.map((source) => source.origin), ['API.md', 'docs/guide.md', 'README.md']);
    assert.ok(readme.includes('not thread-safe'));
  });

  it('searches and mines findings from a local workspace package', async () => {
    const workspaceRoot = await createTempDir('soup-chop-workspace-docs-');
    const packageRoot = resolve(workspaceRoot, 'packages', 'docs-pkg');
    await mkdir(packageRoot, { recursive: true });
    await createLocalPackage(packageRoot, '@acme/docs-pkg', '1.5.0');

    const search = await searchDocsWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'workspace guide', 5);
    const traps = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'traps', 5);
    const deprecations = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'deprecations', 5);
    const constraints = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'constraints', 5);
    const performance = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'performance', 5);

    assert.equal(search.package, '@acme/docs-pkg');
    assert.equal(search.version, '1.5.0');
    assert.equal(search.results[0]?.origin, 'docs/guide.md');
    assert.ok(traps.findings.some((finding) => finding.evidence.some((evidence) => /not thread-safe/i.test(evidence.snippet))));
    assert.ok(deprecations.findings.some((finding) => finding.evidence.some((evidence) => /deprecated/i.test(evidence.snippet))));
    assert.ok(constraints.findings.some((finding) => finding.evidence.some((evidence) => /Requires Node 20/i.test(evidence.snippet))));
    assert.ok(performance.findings.some((finding) => finding.evidence.some((evidence) => /O\(n\)/i.test(evidence.snippet))));
  });

  it('loads local declaration trees from local package targets', async () => {
    const packageRoot = await createTempDir('soup-chop-local-dts-');
    await createLocalPackage(packageRoot, '@acme/local-types', '3.1.0');

    const dts = await fetchDtsFromTarget({
      mode: 'local',
      package: '@acme/local-types',
      version: '3.1.0',
      packageRoot,
    });

    assert.ok(dts.includes('export interface LocalRoot'));
    assert.ok(dts.includes('export interface LocalExtra'));
  });
});
