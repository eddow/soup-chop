import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { selectPackageDocPaths, selectTopLevelDocPaths } from './discoverSources.js';
import { buildSearchIndex, deserializeSearchIndex, readCachedSearchIndex, searchExampleIndex, searchIndex, serializeSearchIndex, tokenize, writeCachedSearchIndex } from './searchDocs.js';
import type { SearchChunk } from './types.js';

const CHUNKS: SearchChunk[] = [
  {
    chunkId: '1',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    title: 'State Tracking',
    path: 'Guides/State Tracking',
    startLine: 10,
    endLine: 24,
    content: [
      'Track state changes with subscribers and state snapshots.',
      '',
      '```ts',
      'trackStateChanges();',
      '```',
    ].join('\n'),
  },
  {
    chunkId: '2',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    title: 'Rendering',
    path: 'Guides/Rendering',
    startLine: 21,
    endLine: 30,
    content: 'Render UI output after state transitions.',
  },
  {
    chunkId: '3',
    sourceId: 'faq',
    sourceKind: 'package_doc',
    sourceTitle: 'faq.md',
    origin: 'docs/faq.md',
    title: 'FAQ',
    path: 'FAQ',
    startLine: 1,
    endLine: 5,
    content: 'State appears here once, but not as a focused guide.',
  },
];

describe('tokenize', () => {
  it('normalizes case, punctuation, and stopwords', () => {
    assert.deepEqual(tokenize('How do I Track state-changes?'), ['do', 'i', 'track', 'state', 'chang']);
  });

  it('stems related English word forms to the same root', () => {
    assert.deepEqual(tokenize('initialize initialization initialized'), ['initi', 'initi', 'initi']);
  });
});

describe('selectPackageDocPaths', () => {
  it('keeps markdown files from doc and docs trees only', () => {
    assert.deepEqual(selectPackageDocPaths([
      '/docs/guide.md',
      'docs/nested/faq.MD',
      'doc/api.md',
      'README.md',
      'examples/demo.md',
      'docs/image.png',
      'doc/api.md',
    ]), ['doc/api.md', 'docs/guide.md', 'docs/nested/faq.MD']);
  });
});

describe('selectTopLevelDocPaths', () => {
  it('keeps only allowlisted top-level markdown docs', () => {
    assert.deepEqual(selectTopLevelDocPaths([
      'API.md',
      'faq.MD',
      'CHANGELOG.md',
      'README.md',
      'docs/guide.md',
      'examples/FAQ.md',
      'notes.txt',
    ]), ['API.md', 'CHANGELOG.md', 'faq.MD']);
  });
});

describe('searchIndex', () => {
  it('prefers title and path matches over weaker body-only matches', () => {
    const results = searchIndex(buildSearchIndex(CHUNKS), 'track state changes', 3);
    assert.equal(results[0]?.path, 'Guides/State Tracking');
    assert.equal(results[0]?.origin, 'README.md');
    assert.equal(results[0]?.topicId, 'README.md#Guides/State Tracking');
    assert.equal(results[0]?.hasExamples, true);
    assert.equal(results[0]?.exampleCount, 1);
    assert.deepEqual(results[0]?.exampleLanguages, ['ts']);
    assert.ok(results[0].score >= results[1].score);
  });

  it('returns stable ordering for equal scores', () => {
    const equalChunks: SearchChunk[] = [
      {
        chunkId: 'a',
        sourceId: 'a',
        sourceKind: 'package_doc',
        sourceTitle: 'a.md',
        origin: 'docs/a.md',
        title: 'Alpha',
        path: 'Alpha',
        startLine: 1,
        endLine: 2,
        content: 'Widget reference',
      },
      {
        chunkId: 'b',
        sourceId: 'b',
        sourceKind: 'package_doc',
        sourceTitle: 'b.md',
        origin: 'docs/b.md',
        title: 'Beta',
        path: 'Beta',
        startLine: 1,
        endLine: 2,
        content: 'Widget reference',
      },
    ];

    const results = searchIndex(buildSearchIndex(equalChunks), 'widget', 2);
    assert.deepEqual(results.map((result) => result.origin), ['docs/a.md', 'docs/b.md']);
  });

  it('prefers higher-authority website discovery provenance for equal-relevance results', () => {
    const equalWebsiteChunks: SearchChunk[] = [
      {
        chunkId: 'a',
        sourceId: 'a',
        sourceKind: 'website_doc',
        sourceTitle: 'API',
        origin: 'website/docs.example.dev/api',
        title: 'Button',
        path: 'Components/Button',
        startLine: 1,
        endLine: 2,
        content: 'Install the button component.',
        discoveryMethod: 'derived_pages',
      },
      {
        chunkId: 'b',
        sourceId: 'b',
        sourceKind: 'website_doc',
        sourceTitle: 'API',
        origin: 'website/ui.example.dev/docs/button',
        title: 'Button',
        path: 'Components/Button',
        startLine: 1,
        endLine: 2,
        content: 'Install the button component.',
        discoveryMethod: 'readme_link',
      },
    ];

    const results = searchIndex(buildSearchIndex(equalWebsiteChunks), 'button component', 2);
    assert.deepEqual(results.map((result) => result.origin), ['website/ui.example.dev/docs/button', 'website/docs.example.dev/api']);
  });

  it('returns an empty result set for stopword-only queries', () => {
    assert.deepEqual(searchIndex(buildSearchIndex(CHUNKS), 'the and of', 5), []);
  });

  it('returns section-centered example search results with attached examples', () => {
    const results = searchExampleIndex(buildSearchIndex(CHUNKS), 'track state changes', 3);

    assert.equal(results.length, 1);
    assert.equal(results[0]?.path, 'Guides/State Tracking');
    assert.equal(results[0]?.exampleCount, 1);
    assert.deepEqual(results[0]?.exampleLanguages, ['ts']);
    assert.equal(results[0]?.examples[0]?.code, 'trackStateChanges();');
    assert.equal(results[0]?.examples[0]?.topicId, 'README.md#Guides/State Tracking');
  });
});

describe('search index cache', () => {
  it('round-trips a serialized search index', () => {
    const index = buildSearchIndex(CHUNKS);
    const restored = deserializeSearchIndex(serializeSearchIndex(index));

    assert.ok(restored !== null);
    assert.deepEqual(searchIndex(restored, 'track state changes', 3), searchIndex(index, 'track state changes', 3));
  });

  it('writes and reads an exact-version cached search index', async () => {
    const pkg = '__search_docs_cache_test__';
    const version = '1.0.0';
    const index = buildSearchIndex(CHUNKS);

    await writeCachedSearchIndex(pkg, version, index);
    const restored = await readCachedSearchIndex(pkg, version);

    assert.ok(restored !== null);
    assert.deepEqual(searchIndex(restored, 'widget', 2), searchIndex(index, 'widget', 2));
  });
});
