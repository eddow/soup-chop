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

async function withStubbedBrokenWebsiteDocs<T>(callback: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

    if (url === 'https://unpkg.com/test-remote-docs-broken@1.0.0/README.md') {
      return new Response([
        '# Broken website docs package',
        '',
        '[documentation](https://broken-docs.example.test)',
      ].join('\n'), {
        status: 200,
        headers: { 'content-type': 'text/markdown; charset=utf-8' },
      });
    }

    if (url === 'https://unpkg.com/test-remote-docs-broken@1.0.0/package.json') {
      return new Response(JSON.stringify({
        name: 'test-remote-docs-broken',
        version: '1.0.0',
        repository: { url: 'https://github.com/acme/test-remote-docs-broken' },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (url === 'https://unpkg.com/test-remote-docs-broken@1.0.0/doc/?meta' || url === 'https://unpkg.com/test-remote-docs-broken@1.0.0/docs/?meta') {
      return new Response(JSON.stringify({ files: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (url === 'https://unpkg.com/test-remote-docs-broken@1.0.0/?meta') {
      return new Response(JSON.stringify({ files: [{ path: '/README.md' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (url === 'https://broken-docs.example.test/' || url === 'https://broken-docs.example.test') {
      return new Response('plain text only', {
        status: 200,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }

    if (url === 'https://github.com/acme/test-remote-docs-broken/wiki') {
      return new Response('wiki unavailable', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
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

async function withStubbedMultiWebsiteDocs<T>(callback: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

    if (url === 'https://unpkg.com/test-remote-docs-multi@1.0.0/README.md') {
      return new Response([
        '# Multi website docs package',
        '',
        '[documentation](https://docs.example.dev)',
      ].join('\n'), {
        status: 200,
        headers: { 'content-type': 'text/markdown; charset=utf-8' },
      });
    }

    if (url === 'https://unpkg.com/test-remote-docs-multi@1.0.0/package.json') {
      return new Response(JSON.stringify({
        name: 'test-remote-docs-multi',
        version: '1.0.0',
        repository: { url: 'https://github.com/acme/test-remote-docs-multi' },
      }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (url === 'https://unpkg.com/test-remote-docs-multi@1.0.0/doc/?meta' || url === 'https://unpkg.com/test-remote-docs-multi@1.0.0/docs/?meta') {
      return new Response(JSON.stringify({ files: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (url === 'https://unpkg.com/test-remote-docs-multi@1.0.0/?meta') {
      return new Response(JSON.stringify({ files: [{ path: '/README.md' }] }), {
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }

    if (url === 'https://docs.example.dev/' || url === 'https://docs.example.dev') {
      return new Response([
        '<html><body>',
        '<main>',
        '<h1>Docs</h1>',
        '<p>This documentation page contains enough useful content to pass probing.</p>',
        '<a href="/docs/guide">Guide</a>',
        '<a href="/docs/shared">Shared</a>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url === 'https://docs.example.dev/docs/guide') {
      return new Response([
        '<html><head><title>Guide</title></head><body>',
        '<main>',
        '<h1>Guide</h1>',
        '<p>Primary docs guide.</p>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url === 'https://docs.example.dev/docs/shared') {
      return new Response([
        '<html><head><title>Shared</title></head><body>',
        '<main>',
        '<h1>Shared</h1>',
        '<p>Duplicate docs content.</p>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url === 'https://acme.github.io/test-remote-docs-multi/' || url === 'https://acme.github.io/test-remote-docs-multi') {
      return new Response([
        '<html><body>',
        '<main>',
        '<h1>Legacy Docs</h1>',
        '<p>This fallback site also has enough content to pass probing.</p>',
        '<a href="/test-remote-docs-multi/guide">Guide</a>',
        '<a href="/test-remote-docs-multi/shared">Shared</a>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url === 'https://acme.github.io/test-remote-docs-multi/guide') {
      return new Response([
        '<html><head><title>Legacy Guide</title></head><body>',
        '<main>',
        '<h1>Legacy Guide</h1>',
        '<p>Fallback docs guide.</p>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url === 'https://acme.github.io/test-remote-docs-multi/shared') {
      return new Response([
        '<html><head><title>Legacy Shared</title></head><body>',
        '<main>',
        '<h1>Shared</h1>',
        '<p>Duplicate docs content.</p>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }

    if (url === 'https://github.com/acme/test-remote-docs-multi/wiki') {
      return new Response('wiki unavailable', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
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
      assert.ok(sources.some((source) => source.origin.startsWith('website/') && source.sourceKind === 'website_doc'));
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

  it('falls back to README sources when inferred website docs are not HTML', async () => {
    await withStubbedBrokenWebsiteDocs(async () => {
      const target = {
        mode: 'npm' as const,
        package: 'test-remote-docs-broken',
        version: '1.0.0',
      };

      const sources = await discoverSourcesFromTarget(target);

      assert.deepEqual(sources.map((source) => source.origin), ['README.md']);
      assert.equal(sources[0]?.sourceKind, 'readme');
    });
  });

  it('prefers README-linked docs over derived Pages and preserves discovery provenance', async () => {
    await withStubbedMultiWebsiteDocs(async () => {
      const target = {
        mode: 'npm' as const,
        package: 'test-remote-docs-multi',
        version: '1.0.0',
      };

      const sources = await discoverSourcesFromTarget(target);

      assert.ok(sources.some((source) => source.origin === 'website/docs.example.dev/docs/guide' && source.discoveryMethod === 'readme_link'));
      assert.ok(sources.some((source) => source.origin === 'website/acme.github.io/test-remote-docs-multi/guide' && source.discoveryMethod === 'derived_pages'));
    });
  });

  it('deduplicates equivalent pages across multiple crawled websites', async () => {
    await withStubbedMultiWebsiteDocs(async () => {
      const target = {
        mode: 'npm' as const,
        package: 'test-remote-docs-multi',
        version: '1.0.0',
      };

      const sources = await discoverSourcesFromTarget(target);
      const sharedSources = sources.filter((source) => /\/shared$/.test(source.origin));

      assert.equal(sharedSources.length, 1);
      assert.equal(sharedSources[0]?.origin, 'website/docs.example.dev/docs/shared');
      assert.equal(sharedSources[0]?.discoveryMethod, 'readme_link');
    });
  });

  it('reads exact-version remote non-readme markdown files through discovered sources', async () => {
    await withStubbedQsPages(async () => {
      const content = await getSourceContentFromTarget(QS_TARGET, 'README.md');

      assert.ok(content.length > 0);
      assert.ok(/qs/i.test(content));
    });
  });
});
