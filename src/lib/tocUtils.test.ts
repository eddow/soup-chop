import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { buildDocumentTocEntries, buildPackageTocEntries, buildTopicId, parseTopicId, resolveTopicSelection } from './tocUtils.js';
import type { SearchSource } from './types.js';

const README = [
  '# Introduction',
  'Intro content.',
  '',
  '## Installation',
  'Install content.',
].join('\n');

const FAQ = [
  '# FAQ',
  'Top-level FAQ.',
  '',
  '## Errors',
  'Error handling details.',
].join('\n');

const HEADINGLESS = [
  'Just prose.',
  '',
  'Still the same document.',
].join('\n');

const SOURCES: SearchSource[] = [
  {
    sourceId: 'readme',
    sourceKind: 'readme',
    origin: 'README.md',
    title: 'README.md',
    content: README,
  },
  {
    sourceId: 'faq',
    sourceKind: 'package_doc',
    origin: 'docs/faq.md',
    title: 'faq.md',
    content: FAQ,
  },
  {
    sourceId: 'api',
    sourceKind: 'top_level_doc',
    origin: 'API.md',
    title: 'API.md',
    content: HEADINGLESS,
  },
];

describe('buildTopicId', () => {
  it('keeps document roots as the origin and sections as origin-prefixed ids', () => {
    assert.equal(buildTopicId('README.md'), 'README.md');
    assert.equal(buildTopicId('README.md', 'Introduction/Installation'), 'README.md#Introduction/Installation');
    assert.equal(buildTopicId('docs/faq.md', 'docs/faq.md'), 'docs/faq.md');
  });
});

describe('parseTopicId', () => {
  it('parses section and document topic ids', () => {
    assert.deepEqual(parseTopicId('README.md#Introduction'), {
      origin: 'README.md',
      path: 'Introduction',
      topicId: 'README.md#Introduction',
    });
    assert.deepEqual(parseTopicId('docs/faq.md'), {
      origin: 'docs/faq.md',
      path: 'docs/faq.md',
      topicId: 'docs/faq.md',
    });
  });
});

describe('resolveTopicSelection', () => {
  it('resolves path plus optional origin and accepts topic_id alone', () => {
    assert.deepEqual(resolveTopicSelection('Introduction', undefined, undefined), {
      origin: 'README.md',
      path: 'Introduction',
      topicId: 'README.md#Introduction',
    });
    assert.deepEqual(resolveTopicSelection(undefined, undefined, 'docs/faq.md#FAQ/Errors'), {
      origin: 'docs/faq.md',
      path: 'FAQ/Errors',
      topicId: 'docs/faq.md#FAQ/Errors',
    });
  });

  it('allows origin-only resolution for whole-document retrieval', () => {
    assert.deepEqual(resolveTopicSelection(undefined, 'CHANGELOG.md', undefined), {
      origin: 'CHANGELOG.md',
      path: 'CHANGELOG.md',
      topicId: 'CHANGELOG.md',
    });
  });
});

describe('buildDocumentTocEntries', () => {
  it('adds origin and topic ids to headed documents', () => {
    assert.deepEqual(buildDocumentTocEntries(FAQ, 'docs/faq.md'), [
      {
        depth: 1,
        title: 'FAQ',
        path: 'FAQ',
        startLine: 1,
        endLine: 3,
        origin: 'docs/faq.md',
        topicId: 'docs/faq.md#FAQ',
      },
      {
        depth: 2,
        title: 'Errors',
        path: 'FAQ/Errors',
        startLine: 4,
        endLine: 5,
        origin: 'docs/faq.md',
        topicId: 'docs/faq.md#FAQ/Errors',
      },
    ]);
  });

  it('returns a document-root entry for headingless markdown', () => {
    assert.deepEqual(buildDocumentTocEntries(HEADINGLESS, 'docs/faq.md', 'faq.md'), [
      {
        depth: 0,
        title: 'faq.md',
        path: 'docs/faq.md',
        startLine: 1,
        endLine: 3,
        origin: 'docs/faq.md',
        topicId: 'docs/faq.md',
      },
    ]);
  });
});

describe('buildPackageTocEntries', () => {
  it('creates file-root entries and nests document headings beneath them', () => {
    assert.deepEqual(buildPackageTocEntries(SOURCES), [
      {
        depth: 0,
        title: 'README.md',
        path: 'README.md',
        startLine: 1,
        endLine: 5,
        origin: 'README.md',
        topicId: 'README.md',
      },
      {
        depth: 1,
        title: 'Introduction',
        path: 'Introduction',
        startLine: 1,
        endLine: 3,
        origin: 'README.md',
        topicId: 'README.md#Introduction',
      },
      {
        depth: 2,
        title: 'Installation',
        path: 'Introduction/Installation',
        startLine: 4,
        endLine: 5,
        origin: 'README.md',
        topicId: 'README.md#Introduction/Installation',
      },
      {
        depth: 2,
        title: 'Installation',
        path: 'Installation',
        startLine: 4,
        endLine: 5,
        origin: 'README.md',
        topicId: 'README.md#Installation',
      },
      {
        depth: 0,
        title: 'faq.md',
        path: 'docs/faq.md',
        startLine: 1,
        endLine: 5,
        origin: 'docs/faq.md',
        topicId: 'docs/faq.md',
      },
      {
        depth: 1,
        title: 'FAQ',
        path: 'FAQ',
        startLine: 1,
        endLine: 3,
        origin: 'docs/faq.md',
        topicId: 'docs/faq.md#FAQ',
      },
      {
        depth: 2,
        title: 'Errors',
        path: 'FAQ/Errors',
        startLine: 4,
        endLine: 5,
        origin: 'docs/faq.md',
        topicId: 'docs/faq.md#FAQ/Errors',
      },
      {
        depth: 0,
        title: 'API.md',
        path: 'API.md',
        startLine: 1,
        endLine: 3,
        origin: 'API.md',
        topicId: 'API.md',
      },
    ]);
  });
});
