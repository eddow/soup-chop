import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { readCached } from './cache.js';
import { discoverSourcesFromTarget, getSourceContentFromTarget, listSourcesFromTarget } from './discoverSources.js';
import { searchDocsWithTarget } from './searchDocs.js';

const QS_TARGET = {
  mode: 'npm' as const,
  package: 'qs',
  version: '6.15.0',
};

const ZOD_TARGET = {
  mode: 'npm' as const,
  package: 'zod',
  version: '3.23.8',
};

async function withBlockedFetch<T>(callback: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    throw new Error('network disabled for cache verification');
  }) as typeof fetch;

  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function withStubbedQsPages<T>(callback: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

    if (url === 'https://ljharb.github.io/qs' || url === 'https://ljharb.github.io/qs/') {
      return new Response([
        '<html><head><title>qs docs</title></head><body>',
        '<main>',
        '<h1>qs docs</h1>',
        '<p>Supplemental website docs.</p>',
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

describe('remote package source discovery', () => {
  it('discovers immutable published sources for a fixed package version and reuses the manifest cache', async () => {
    await withStubbedQsPages(async () => {
      const sources = await discoverSourcesFromTarget(QS_TARGET);
      const listed = await listSourcesFromTarget(QS_TARGET);
      const changelog = await getSourceContentFromTarget(QS_TARGET, 'CHANGELOG.md');
      const cachedManifest = await readCached(QS_TARGET.package, QS_TARGET.version, 'sources-manifest.json');
      const cachedReadme = await readCached(QS_TARGET.package, QS_TARGET.version, 'README.md');
      const cachedChangelog = await readCached(QS_TARGET.package, QS_TARGET.version, 'source__CHANGELOG.md');
      const cachedSources = await withBlockedFetch(() => discoverSourcesFromTarget(QS_TARGET));

      assert.ok(sources.some((source) => source.origin === 'README.md' && source.sourceKind === 'readme'));
      assert.ok(sources.some((source) => source.origin === 'CHANGELOG.md' && source.sourceKind === 'top_level_doc'));
      assert.ok(sources.some((source) => source.origin === 'website/ljharb.github.io/qs' && source.sourceKind === 'website_doc'));
      assert.deepEqual(cachedSources.map((source) => source.origin), sources.map((source) => source.origin));
      assert.ok(listed.sources.some((source) => source.origin === 'README.md'));
      assert.ok(listed.sources.some((source) => source.origin === 'CHANGELOG.md'));
      assert.equal(listed.debug.targetMode, 'npm');
      assert.equal(listed.debug.freshness, 'immutable_published_version');
      assert.equal(listed.debug.cacheEnabled, true);
      assert.ok(typeof listed.debug.cachePaths.manifest === 'string');
      assert.ok(typeof listed.debug.cachePaths.searchIndex === 'string');
      assert.ok(cachedManifest !== null);
      assert.ok(cachedReadme !== null);
      assert.ok(cachedChangelog !== null);
      assert.ok(/changelog/i.test(changelog));
    });
  });

  it('searches across real README content for a fixed package version and reuses the search cache', async () => {
    const response = await searchDocsWithTarget(ZOD_TARGET, 'discriminated unions', 5);
    const cachedIndex = await readCached(ZOD_TARGET.package, ZOD_TARGET.version, 'search-index.json');
    const cachedResponse = await withBlockedFetch(() => searchDocsWithTarget(ZOD_TARGET, 'discriminated unions', 5));

    assert.equal(response.package, 'zod');
    assert.equal(response.version, '3.23.8');
    assert.ok(response.results.length > 0);
    assert.ok(response.results.some((result) => result.origin === 'README.md'));
    assert.ok(response.results.some((result) => result.topicId.startsWith('README.md')));
    assert.ok(cachedIndex !== null);
    assert.deepEqual(cachedResponse.results, response.results);
    assert.equal(response.debug, undefined);
    assert.equal(cachedResponse.debug, undefined);
  });

  it('reads exact-version remote non-readme markdown files through discovered sources', async () => {
    await withStubbedQsPages(async () => {
      const content = await getSourceContentFromTarget(QS_TARGET, 'README.md');

      assert.ok(content.length > 0);
      assert.ok(/qs/i.test(content));
    });
  });
});
