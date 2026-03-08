import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { discoverSourcesFromTarget, getSourceContentFromTarget, listSourcesFromTarget } from './discoverSources.js';
import { fetchDtsFromTarget } from './fetchDts.js';
import { fetchMarkdownFileFromTarget } from './fetchReadme.js';
import { searchDocsWithTarget, searchExamplesWithTarget } from './searchDocs.js';
import { analyzeFindingsByKindWithTarget } from './mincer/analyzeFindings.js';

const STUBBED_DOCS_URL = 'https://docs.example.test';
const STUBBED_WIKI_URL = 'https://github.com/acme/local-docs/wiki';

interface CreateLocalPackageOptions {
  repositoryUrl?: string;
}

async function createTempDir(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

async function createLocalPackage(root: string, name: string, version: string, options: CreateLocalPackageOptions = {}): Promise<void> {
  await mkdir(resolve(root, 'docs'), { recursive: true });
  await mkdir(resolve(root, 'dist-types'), { recursive: true });
  await mkdir(resolve(root, 'src'), { recursive: true });
  await writeFile(
    resolve(root, 'package.json'),
    JSON.stringify({
      name,
      version,
      types: 'dist-types/index.d.ts',
      ...(options.repositoryUrl === undefined
        ? {}
        : {
            repository: {
              type: 'git',
              url: options.repositoryUrl,
            },
          }),
    }, null, 2),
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
      '',
      'Package doc only phrase: package-doc-signal.',
      '',
      '```ts',
      'createWorkspaceGuide();',
      '```',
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
  await writeFile(
    resolve(root, 'src', 'index.ts'),
    [
      '/**',
      ' * Creates the stable local client.',
      ' * Source JSDoc only phrase: jsdoc-signal.',
      ' *',
      ' * @param options Client options for local development.',
      ' * @returns A stable local client instance.',
      ' * @example',
      ' * createStableClient({ mode: "local" });',
      ' */',
      'export function createStableClient(options: { mode: string }) {',
      '  return options;',
      '}',
    ].join('\n'),
    'utf-8',
  );
}

async function withStubbedExternalDocs<T>(callback: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

    if (url === STUBBED_DOCS_URL || url === `${STUBBED_DOCS_URL}/`) {
      return new Response([
        '<html><head><title>Hosted Docs</title></head><body>',
        '<main>',
        '<h1>Hosted Docs</h1>',
        '<p>Website doc only phrase: website-doc-signal.</p>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url === STUBBED_WIKI_URL || url === `${STUBBED_WIKI_URL}/`) {
      return new Response([
        '<html><head><title>Local Docs Wiki</title></head><body>',
        '<main>',
        '<h1>Local Docs Wiki</h1>',
        '<p>Wiki doc only phrase: wiki-doc-signal.</p>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('local package consumption', () => {
  it('discovers markdown sources and reads local markdown files from local_path', async () => {
    const packageRoot = await createTempDir('soup-chop-local-docs-');
    await createLocalPackage(packageRoot, '@acme/local-docs', '0.4.0');

    const target = { mode: 'local' as const, package: '@acme/local-docs', version: '0.4.0', packageRoot };
    const sources = await discoverSourcesFromTarget(target);
    const listedSources = await listSourcesFromTarget(target);
    const readme = await fetchMarkdownFileFromTarget(target, 'README.md');

    assert.deepEqual(sources.map((source) => source.origin), ['API.md', 'docs/guide.md', 'README.md', 'jsdoc/createstableclient']);
    assert.deepEqual(listedSources.sources.map((source) => source.origin), ['API.md', 'docs/guide.md', 'README.md', 'jsdoc/createstableclient']);
    assert.equal(listedSources.debug.targetMode, 'local');
    assert.equal(listedSources.debug.freshness, 'mutable_local_filesystem');
    assert.equal(listedSources.debug.cacheEnabled, false);
    assert.equal(listedSources.debug.packageRoot, packageRoot);
    assert.ok(readme.includes('not thread-safe'));
    assert.ok(sources.find((source) => source.origin === 'jsdoc/createstableclient')?.content.includes('Creates the stable local client.'));
  });

  it('exercises every source kind explicitly', async () => {
    const packageRoot = await createTempDir('soup-chop-local-source-kinds-');
    await createLocalPackage(packageRoot, '@acme/local-docs', '0.4.0', { repositoryUrl: 'https://github.com/acme/local-docs.git' });

    const target = { mode: 'local' as const, package: '@acme/local-docs', version: '0.4.0', packageRoot };

    await withStubbedExternalDocs(async () => {
      const sources = await discoverSourcesFromTarget(target, { docsUrl: STUBBED_DOCS_URL });
      const listedSources = await listSourcesFromTarget(target, { docsUrl: STUBBED_DOCS_URL });
      const readmeContent = await getSourceContentFromTarget(target, 'README.md', { docsUrl: STUBBED_DOCS_URL });
      const packageDocContent = await getSourceContentFromTarget(target, 'docs/guide.md', { docsUrl: STUBBED_DOCS_URL });
      const topLevelContent = await getSourceContentFromTarget(target, 'API.md', { docsUrl: STUBBED_DOCS_URL });
      const jsdocContent = await getSourceContentFromTarget(target, 'jsdoc/createstableclient', { docsUrl: STUBBED_DOCS_URL });
      const websiteContent = await getSourceContentFromTarget(target, 'website/docs.example.test', { docsUrl: STUBBED_DOCS_URL });
      const wikiContent = await getSourceContentFromTarget(target, 'wiki/website/github.com/acme/local-docs/wiki', { docsUrl: STUBBED_DOCS_URL });
      const readmeSearch = await searchDocsWithTarget({ local_path: packageRoot, docs_url: STUBBED_DOCS_URL }, 'thread-safe', 5);
      const packageDocSearch = await searchDocsWithTarget({ local_path: packageRoot, docs_url: STUBBED_DOCS_URL }, 'package-doc-signal', 5);
      const topLevelSearch = await searchDocsWithTarget({ local_path: packageRoot, docs_url: STUBBED_DOCS_URL }, 'top-level API reference', 5);
      const jsdocSearch = await searchDocsWithTarget({ local_path: packageRoot, docs_url: STUBBED_DOCS_URL }, 'jsdoc-signal', 5);
      const websiteSearch = await searchDocsWithTarget({ local_path: packageRoot, docs_url: STUBBED_DOCS_URL }, 'website-doc-signal', 5);
      const wikiSearch = await searchDocsWithTarget({ local_path: packageRoot, docs_url: STUBBED_DOCS_URL }, 'wiki-doc-signal', 5);

      assert.equal(sources.find((source) => source.origin === 'README.md')?.sourceKind, 'readme');
      assert.equal(sources.find((source) => source.origin === 'docs/guide.md')?.sourceKind, 'package_doc');
      assert.equal(sources.find((source) => source.origin === 'API.md')?.sourceKind, 'top_level_doc');
      assert.equal(sources.find((source) => source.origin === 'jsdoc/createstableclient')?.sourceKind, 'source_jsdoc');
      assert.equal(sources.find((source) => source.origin === 'website/docs.example.test')?.sourceKind, 'website_doc');
      assert.equal(sources.find((source) => source.origin === 'wiki/website/github.com/acme/local-docs/wiki')?.sourceKind, 'wiki_doc');
      assert.equal(listedSources.sources.find((source) => source.origin === 'README.md')?.sourceKind, 'readme');
      assert.equal(listedSources.sources.find((source) => source.origin === 'docs/guide.md')?.sourceKind, 'package_doc');
      assert.equal(listedSources.sources.find((source) => source.origin === 'API.md')?.sourceKind, 'top_level_doc');
      assert.equal(listedSources.sources.find((source) => source.origin === 'jsdoc/createstableclient')?.sourceKind, 'source_jsdoc');
      assert.equal(listedSources.sources.find((source) => source.origin === 'website/docs.example.test')?.sourceKind, 'website_doc');
      assert.equal(listedSources.sources.find((source) => source.origin === 'wiki/website/github.com/acme/local-docs/wiki')?.sourceKind, 'wiki_doc');
      assert.ok(readmeContent.includes('not thread-safe'));
      assert.ok(packageDocContent.includes('package-doc-signal'));
      assert.ok(topLevelContent.includes('Top-level API reference'));
      assert.ok(jsdocContent.includes('jsdoc-signal'));
      assert.ok(websiteContent.includes('website-doc-signal'));
      assert.ok(wikiContent.includes('wiki-doc-signal'));
      assert.ok(readmeSearch.results.some((result) => result.origin === 'README.md' && result.sourceKind === 'readme'));
      assert.ok(packageDocSearch.results.some((result) => result.origin === 'docs/guide.md' && result.sourceKind === 'package_doc'));
      assert.ok(topLevelSearch.results.some((result) => result.origin === 'API.md' && result.sourceKind === 'top_level_doc'));
      assert.ok(jsdocSearch.results.some((result) => result.origin === 'jsdoc/createstableclient' && result.sourceKind === 'source_jsdoc'));
      assert.ok(websiteSearch.results.some((result) => result.origin === 'website/docs.example.test' && result.sourceKind === 'website_doc'));
      assert.ok(wikiSearch.results.some((result) => result.origin === 'wiki/website/github.com/acme/local-docs/wiki' && result.sourceKind === 'wiki_doc'));
    });
  });

  it('searches and mines findings from a local workspace package', async () => {
    const workspaceRoot = await createTempDir('soup-chop-workspace-docs-');
    const packageRoot = resolve(workspaceRoot, 'packages', 'docs-pkg');
    const sharedRoot = resolve(workspaceRoot, 'packages', 'shared-docs');
    await mkdir(packageRoot, { recursive: true });
    await mkdir(sharedRoot, { recursive: true });
    await createLocalPackage(packageRoot, '@acme/docs-pkg', '1.5.0');
    await createLocalPackage(sharedRoot, '@acme/shared-docs', '1.0.0');
    await writeFile(
      resolve(packageRoot, 'package.json'),
      JSON.stringify({
        name: '@acme/docs-pkg',
        version: '1.5.0',
        types: 'dist-types/index.d.ts',
        dependencies: {
          '@acme/shared-docs': 'workspace:*',
        },
      }, null, 2),
      'utf-8',
    );

    const search = await searchDocsWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'workspace guide', 5);
    const searchExamples = await searchExamplesWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'workspace guide', 5);
    const dependencySearch = await searchDocsWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, '@acme shared docs', 5);
    const traps = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'traps', 5);
    const deprecations = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'deprecations', 5);
    const constraints = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'constraints', 5);
    const performance = await analyzeFindingsByKindWithTarget({ package: '@acme/docs-pkg', workspace_path: workspaceRoot }, 'performance', 5);

    assert.equal(search.package, '@acme/docs-pkg');
    assert.equal(search.version, '1.5.0');
    assert.ok(search.results.some((result) => result.origin === 'docs/guide.md'));
    assert.ok(search.results.some((result) => result.origin === '@acme/shared-docs/docs/guide.md'));
    const localGuideResult = search.results.find((result) => result.origin === 'docs/guide.md');
    assert.equal(localGuideResult?.hasExamples, true);
    assert.equal(localGuideResult?.exampleCount, 1);
    assert.deepEqual(localGuideResult?.exampleLanguages, ['ts']);
    assert.equal(search.debug?.targetMode, 'local');
    assert.equal(search.debug?.freshness, 'mutable_local_filesystem');
    assert.ok(search.debug?.sourceOrigins.includes('docs/guide.md'));
    assert.ok(search.debug?.sourceOrigins.includes('@acme/shared-docs/README.md'));
    assert.ok(searchExamples.results.some((result) => result.origin === 'docs/guide.md'));
    const localGuideExampleResult = searchExamples.results.find((result) => result.origin === 'docs/guide.md');
    assert.equal(localGuideExampleResult?.exampleCount, 1);
    assert.equal(localGuideExampleResult?.examples[0]?.code, 'createWorkspaceGuide();');
    assert.equal(searchExamples.debug?.packageRoot, packageRoot);
    assert.ok(dependencySearch.results.some((result) => result.origin === '@acme/shared-docs/README.md'));
    assert.ok(traps.findings.some((finding) => finding.evidence.some((evidence) => /not thread-safe/i.test(evidence.snippet))));
    assert.equal(traps.debug?.packageRoot, packageRoot);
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
