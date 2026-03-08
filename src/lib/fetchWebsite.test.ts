import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { getExamplesWithTarget } from './extractExamples.js';
import { crawlDocsSite, detectDocsUrl, detectPagesUrl, convertHtmlToMarkdown, isLikelySpaShell } from './fetchWebsite.js';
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
