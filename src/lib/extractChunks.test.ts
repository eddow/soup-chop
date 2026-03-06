import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { extractMarkdownChunks } from './extractChunks.js';
import type { SearchSource } from './types.js';

const README_SOURCE: SearchSource = {
  sourceId: 'readme',
  sourceKind: 'readme',
  origin: 'README.md',
  title: 'README.md',
  content: ['# Intro', 'Hello there.', '', '## Install', 'Use npm install.'].join('\n'),
};

describe('extractMarkdownChunks', () => {
  it('creates one chunk per heading section', () => {
    const chunks = extractMarkdownChunks(README_SOURCE);
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].path, 'Intro');
    assert.equal(chunks[1].path, 'Intro/Install');
    assert.ok(chunks[1].content.includes('Use npm install.'));
  });

  it('falls back to one chunk for markdown without headings', () => {
    const chunks = extractMarkdownChunks({
      sourceId: 'faq',
      sourceKind: 'package_doc',
      origin: 'docs/faq.md',
      title: 'faq.md',
      content: 'Plain prose without headings.',
    });

    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].title, 'faq.md');
    assert.equal(chunks[0].path, 'docs/faq.md');
  });

  it('returns no chunks for empty content', () => {
    assert.deepEqual(extractMarkdownChunks({
      sourceId: 'empty',
      sourceKind: 'package_doc',
      origin: 'docs/empty.md',
      title: 'empty.md',
      content: '   ',
    }), []);
  });
});
