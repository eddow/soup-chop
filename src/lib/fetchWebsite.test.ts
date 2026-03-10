import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { getExamplesWithTarget } from './extractExamples.js';
import { collectDocsCandidates, crawlDocsSite, detectDocsUrl, detectDocsUrls, detectPagesUrl, probeDocsCandidate, probeDocsCandidates, convertHtmlToMarkdown, isLikelySpaShell } from './fetchWebsite.js';
import { discoverSourcesFromTarget } from './discoverSources.js';
import { searchDocsWithTarget } from './searchDocs.js';

async function createTempDir(prefix: string): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

async function createWebsiteAwarePackage(root: string): Promise<void> {
  await mkdir(resolve(root, 'dist-types'), { recursive: true });
  await writeFile(
    resolve(root, 'package.json'),
    JSON.stringify({ name: '@acme/website-docs', version: '1.0.0', types: 'dist-types/index.d.ts' }, null, 2),
    'utf-8',
  );
  await writeFile(
    resolve(root, 'README.md'),
    [
      '# Website Docs',
      '',
      'See the [documentation](https://docs.example.dev).',
    ].join('\n'),
    'utf-8',
  );
  await writeFile(resolve(root, 'dist-types', 'index.d.ts'), 'export interface WebsiteDocsRoot { ok: boolean; }\n', 'utf-8');
}

function htmlResponse(html: string): Response {
  return new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8' },
    status: 200,
  });
}

async function withMockFetch<T>(routes: Record<string, string>, callback: () => Promise<T>): Promise<T> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const key = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
    const html = routes[key];
    if (html === undefined) {
      return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    }
    return htmlResponse(html);
  }) as typeof fetch;

  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

describe('detectDocsUrl', () => {
  it('prefers documentation links over registry and repository links', () => {
    const readme = [
      '# Package',
      '',
      '[npm](https://www.npmjs.com/package/example)',
      '[github](https://github.com/acme/example)',
      '[documentation](https://docs.example.dev)',
    ].join('\n');

    assert.equal(detectDocsUrl(readme), 'https://docs.example.dev/');
  });
});

describe('detectDocsUrls', () => {
  it('returns all positively-scored README docs candidates in score order', () => {
    const readme = [
      '# Package',
      '',
      '[documentation](https://docs.example.dev)',
      '[API reference](https://reference.example.dev/api)',
      '[github](https://github.com/acme/example)',
    ].join('\n');

    assert.deepEqual(detectDocsUrls(readme), [
      { url: 'https://reference.example.dev/api', discoveryMethod: 'readme_link', score: 11 },
      { url: 'https://docs.example.dev/', discoveryMethod: 'readme_link', score: 9 },
    ]);
  });
});

describe('detectPagesUrl', () => {
  it('uses homepage when it already points to Pages', () => {
    assert.equal(
      detectPagesUrl({ homepage: 'https://acme.github.io/widget/' }),
      'https://acme.github.io/widget/',
    );
  });

  it('derives Pages URL from repository metadata', () => {
    assert.equal(
      detectPagesUrl({ repository: { url: 'https://github.com/acme/widget.git' } }),
      'https://acme.github.io/widget/',
    );
  });
});

describe('collectDocsCandidates', () => {
  it('prefers explicit docs URLs, then README links, then derived Pages URLs', () => {
    const readme = [
      '# Package',
      '',
      '[documentation](https://docs.example.dev)',
    ].join('\n');

    assert.deepEqual(collectDocsCandidates(
      { repository: { url: 'https://github.com/acme/widget.git' } },
      readme,
      'https://manual.example.dev/docs',
    ), [
      { url: 'https://manual.example.dev/docs', discoveryMethod: 'explicit', score: 100 },
      { url: 'https://docs.example.dev/', discoveryMethod: 'readme_link', score: 9 },
      { url: 'https://acme.github.io/widget/', discoveryMethod: 'derived_pages', score: 1 },
    ]);
  });

  it('deduplicates identical candidates and keeps the strongest provenance', () => {
    const readme = [
      '# Package',
      '',
      '[documentation](https://docs.example.dev)',
    ].join('\n');

    assert.deepEqual(collectDocsCandidates(
      { homepage: 'https://docs.example.dev' },
      readme,
      'https://docs.example.dev',
    ), [
      { url: 'https://docs.example.dev/', discoveryMethod: 'explicit', score: 100 },
    ]);
  });

  it('keeps README-link provenance over same-URL homepage candidates', () => {
    const readme = [
      '# Package',
      '',
      '[documentation](https://docs.example.dev)',
    ].join('\n');

    assert.deepEqual(collectDocsCandidates(
      { homepage: 'https://docs.example.dev' },
      readme,
    ), [
      { url: 'https://docs.example.dev/', discoveryMethod: 'readme_link', score: 9 },
    ]);
  });

  it('includes homepage when it looks like a docs site and is not Pages-hosted', () => {
    assert.deepEqual(collectDocsCandidates(
      { homepage: 'https://ui.example.dev/docs' },
      '# Package',
    ), [
      { url: 'https://ui.example.dev/docs', discoveryMethod: 'homepage', score: 10 },
    ]);
  });
});

describe('probeDocsCandidate', () => {
  it('keeps reachable HTML docs candidates and boosts them when docs links are present', async () => {
    const routes: Record<string, string> = {
      'https://docs.example.dev/': [
        '<html><body>',
        '<main>',
        '<h1>Docs</h1>',
        '<p>This documentation page contains enough useful content to pass the markdown richness threshold.</p>',
        '<a href="/docs/guide">Guide</a>',
        '</main>',
        '</body></html>',
      ].join(''),
    };

    const probed = await withMockFetch(routes, () => probeDocsCandidate({
      url: 'https://docs.example.dev/',
      discoveryMethod: 'readme_link',
      score: 9,
    }));

    assert.deepEqual(probed, {
      url: 'https://docs.example.dev/',
      discoveryMethod: 'readme_link',
      score: 13,
    });
  });

  it('uses the final response URL after redirects when probing candidates', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const key = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
      if (key !== 'https://docs.example.dev/') {
        return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
      }
      return new Response([
        '<html><body>',
        '<main>',
        '<h1>Docs</h1>',
        '<p>This documentation page contains enough useful content to pass the markdown richness threshold.</p>',
        '<a href="/docs/guide">Guide</a>',
        '</main>',
        '</body></html>',
      ].join(''), {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }) as typeof fetch;

    try {
      const probed = await probeDocsCandidate({
        url: 'https://docs.example.dev/',
        discoveryMethod: 'readme_link',
        score: 9,
      }, {
        fetchImpl: async (input: string | URL | Request, init?: RequestInit) => {
          const response = await globalThis.fetch(input, init);
          const redirected = new Response(await response.text(), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          });
          Object.defineProperty(redirected, 'url', { value: 'https://docs.example.dev/docs/', configurable: true });
          return redirected;
        },
      });

      assert.deepEqual(probed, {
        url: 'https://docs.example.dev/docs',
        discoveryMethod: 'readme_link',
        score: 13,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('drops candidates whose entry page is not HTML', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('plain text only', {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })) as typeof fetch;

    try {
      const probed = await probeDocsCandidate({
        url: 'https://docs.example.dev/',
        discoveryMethod: 'readme_link',
        score: 9,
      });

      assert.equal(probed, null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('drops SPA-shell candidates when no structured routes are discoverable', async () => {
    const routes: Record<string, string> = {
      'https://docs.example.dev/': '<html><body><div id="app"></div><script src="/main.js"></script></body></html>',
    };

    const probed = await withMockFetch(routes, () => probeDocsCandidate({
      url: 'https://docs.example.dev/',
      discoveryMethod: 'readme_link',
      score: 9,
    }));

    assert.equal(probed, null);
  });

  it('keeps SPA-shell candidates when structured routes are discoverable', async () => {
    const routes: Record<string, string> = {
      'https://docs.example.dev/': [
        '<html><head><meta name="generator" content="VitePress"></head><body>',
        '<div id="app"></div>',
        '<script src="/main.js"></script>',
        '</body></html>',
      ].join(''),
      'https://docs.example.dev/hashmap.json': JSON.stringify({
        '/guide/intro': 'Guide Intro',
      }),
    };

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request) => {
      const key = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
      const body = routes[key];
      if (body === undefined) {
        return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
      }
      return key.endsWith('hashmap.json')
        ? new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } })
        : htmlResponse(body);
    }) as typeof fetch;

    try {
      const probed = await probeDocsCandidate({
        url: 'https://docs.example.dev/',
        discoveryMethod: 'readme_link',
        score: 9,
      });

      assert.deepEqual(probed, {
        url: 'https://docs.example.dev/',
        discoveryMethod: 'readme_link',
        score: 15,
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('probeDocsCandidates', () => {
  it('filters invalid candidates and returns the remaining candidates in score order', async () => {
    const routes: Record<string, string> = {
      'https://docs.example.dev/': [
        '<html><body>',
        '<main>',
        '<h1>Docs</h1>',
        '<p>This documentation page contains enough useful content to pass the markdown richness threshold.</p>',
        '<a href="/docs/guide">Guide</a>',
        '</main>',
        '</body></html>',
      ].join(''),
    };

    const probed = await withMockFetch(routes, () => probeDocsCandidates([
      { url: 'https://fallback.example.dev/', discoveryMethod: 'derived_pages', score: 1 },
      { url: 'https://docs.example.dev/', discoveryMethod: 'readme_link', score: 9 },
    ]));

    assert.deepEqual(probed, [
      { url: 'https://docs.example.dev/', discoveryMethod: 'readme_link', score: 13 },
    ]);
  });
});

describe('crawlDocsSite', () => {
  it('uses the final response URL after redirects when deriving scope and origins', async () => {
    const fetchImpl: typeof fetch = (async (input: string | URL | Request) => {
      const key = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

      if (key === 'https://docs.example.dev/') {
        return new Response([
          '<html><body>',
          '<main>',
          '<h1>Docs Home</h1>',
          '<p>This documentation page contains enough useful content to pass the markdown richness threshold.</p>',
          '<a href="/docs/guide">Guide</a>',
          '</main>',
          '</body></html>',
        ].join(''), {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }

      if (key === 'https://docs.example.dev/docs/guide') {
        return new Response([
          '<html><head><title>Guide</title></head><body>',
          '<main>',
          '<h1>Guide</h1>',
          '<p>Redirected docs guide page.</p>',
          '</main>',
          '</body></html>',
        ].join(''), {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }

      return new Response('not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    }) as typeof fetch;

    const redirectedFetchImpl: typeof fetch = async (input: string | URL | Request, init?: RequestInit) => {
      const key = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
      const response = await fetchImpl(input, init);
      if (key === 'https://docs.example.dev/') {
        const redirected = new Response(await response.text(), {
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
        });
        Object.defineProperty(redirected, 'url', { value: 'https://docs.example.dev/docs/', configurable: true });
        return redirected;
      }
      return response;
    };

    const sources = await crawlDocsSite('https://docs.example.dev/', { fetchImpl: redirectedFetchImpl });

    assert.deepEqual(sources.map((source) => source.origin), [
      'website/docs.example.dev/docs',
      'website/docs.example.dev/docs/guide',
    ]);
    assert.ok(sources.some((source) => source.origin === 'website/docs.example.dev/docs/guide'));
  });
});

describe('convertHtmlToMarkdown', () => {
  it('converts primary content while dropping navigation noise', () => {
    const html = [
      '<html><body>',
      '<nav><a href="/docs/guide">Guide</a></nav>',
      '<main>',
      '<h1>Guide</h1>',
      '<p>Hello <strong>world</strong>.</p>',
      '<pre><code class="language-ts">createGuide();</code></pre>',
      '</main>',
      '</body></html>',
    ].join('');

    const markdown = convertHtmlToMarkdown(html);
    assert.ok(markdown.includes('# Guide'));
    assert.ok(markdown.includes('Hello **world**.'));
    assert.ok(markdown.includes('```'));
    assert.ok(!markdown.includes('nav'));
  });
});

describe('isLikelySpaShell', () => {
  it('detects minimal app-shell html', () => {
    const html = '<html><body><div id="app"></div><script src="/main.js"></script></body></html>';
    assert.equal(isLikelySpaShell(html), true);
  });

  it('does not flag content-rich documents', () => {
    const html = [
      '<html><body><main>',
      '<h1>Guide</h1>',
      '<p>This page has enough real content to not be considered an SPA shell.</p>',
      '<p>It keeps going with several words and explanations.</p>',
      '<p>More content here so the markdown length crosses the threshold.</p>',
      '</main></body></html>',
    ].join('');
    assert.equal(isLikelySpaShell(html), false);
  });
});

describe('crawlDocsSite', () => {
  it('crawls same-origin docs pages within a bounded docs scope', async () => {
    const routes: Record<string, string> = {
      'https://docs.example.dev/': [
        '<html><body>',
        '<main>',
        '<a href="/docs/guide">Guide</a>',
        '<a href="/docs/api">API</a>',
        '<a href="/blog">Blog</a>',
        '</main>',
        '</body></html>',
      ].join(''),
      'https://docs.example.dev/docs/guide': [
        '<html><head><title>Guide | Example</title></head><body>',
        '<main>',
        '<h1>Guide</h1>',
        '<p>Start here.</p>',
        '<a href="/docs/api">API</a>',
        '</main>',
        '</body></html>',
      ].join(''),
      'https://docs.example.dev/docs/api': [
        '<html><head><title>API | Example</title></head><body>',
        '<main>',
        '<h1>API</h1>',
        '<p>Call <code>createGuide</code>.</p>',
        '</main>',
        '</body></html>',
      ].join(''),
    };

    const sources = await withMockFetch(routes, () => crawlDocsSite('https://docs.example.dev/'));

    assert.deepEqual(sources.map((source) => source.origin), [
      'website/docs.example.dev/docs/guide',
      'website/docs.example.dev/docs/api',
    ]);
    assert.ok(sources[0]?.content.includes('# Guide'));
    assert.ok(sources[1]?.content.includes('# API'));
  });

  it('prefers structured VitePress route discovery when a hashmap is available', async () => {
    const routes: Record<string, string> = {
      'https://docs.example.dev/': [
        '<html><head><meta name="generator" content="VitePress"></head><body>',
        '<main><h1>Docs</h1></main>',
        '</body></html>',
      ].join(''),
      'https://docs.example.dev/hashmap.json': JSON.stringify({
        '/guide/intro': 'Guide Intro',
        '/guide/api': 'Guide API',
      }),
      'https://docs.example.dev/guide/intro': [
        '<html><head><title>Intro</title></head><body>',
        '<main><h1>Intro</h1><p>Start here.</p></main>',
        '</body></html>',
      ].join(''),
      'https://docs.example.dev/guide/api': [
        '<html><head><title>API</title></head><body>',
        '<main><h1>API</h1><p>Reference docs.</p></main>',
        '</body></html>',
      ].join(''),
    };

    const sources = await withMockFetch(routes, () => crawlDocsSite('https://docs.example.dev/'));

    assert.deepEqual(sources.map((source) => source.origin), [
      'website/docs.example.dev/guide/api',
      'website/docs.example.dev/guide/intro',
    ]);
  });
});

describe('website docs integration', () => {
  it('discovers, searches, and extracts examples from website_doc sources for local packages', async () => {
    const packageRoot = await createTempDir('soup-chop-website-docs-');
    await createWebsiteAwarePackage(packageRoot);

    const routes: Record<string, string> = {
      'https://docs.example.dev/': [
        '<html><body>',
        '<main>',
        '<a href="/docs/guide">Guide</a>',
        '</main>',
        '</body></html>',
      ].join(''),
      'https://docs.example.dev/docs/guide': [
        '<html><head><title>Guide | Example</title></head><body>',
        '<main>',
        '<h1>Guide</h1>',
        '<p>Track state changes from the website docs.</p>',
        '<pre><code class="language-ts">trackWebsiteDocs();</code></pre>',
        '</main>',
        '</body></html>',
      ].join(''),
    };

    await withMockFetch(routes, async () => {
      const target = { mode: 'local' as const, package: '@acme/website-docs', version: '1.0.0', packageRoot };
      const sources = await discoverSourcesFromTarget(target);
      const search = await searchDocsWithTarget({ local_path: packageRoot }, 'website docs track state', 5);
      const websiteResult = search.results.find((result) => result.sourceKind === 'website_doc');
      const examples = await getExamplesWithTarget({ local_path: packageRoot }, undefined, websiteResult?.origin, websiteResult?.topicId);

      assert.ok(sources.some((source) => source.sourceKind === 'website_doc'));
      assert.equal(websiteResult?.origin, 'website/docs.example.dev/docs/guide');
      assert.equal(examples.examples[0]?.code, 'trackWebsiteDocs();');
      assert.equal(examples.origin, 'website/docs.example.dev/docs/guide');
    });
  });
});
