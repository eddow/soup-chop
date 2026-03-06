import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { getTopic, sliceLines } from './getTopic.js';

const FIXTURE = [
  '# Introduction',
  'Intro content.',
  '',
  '## Installation',
  'Install content.',
  '',
  '## Usage',
  'Usage content.',
  '',
  '### Advanced',
  'Advanced content.',
].join('\n');

const DOC_FIXTURE = [
  '# FAQ',
  'Top-level FAQ.',
  '',
  '## Errors',
  'Error handling details.',
  '',
  '## Caching',
  'Caching details.',
].join('\n');

const HEADINGLESS_FIXTURE = [
  'Just prose.',
  '',
  'Still the same document.',
].join('\n');

describe('getTopic', () => {
  it('returns content for a top-level section', () => {
    const result = getTopic(FIXTURE, 'Introduction');
    assert.ok(result.includes('# Introduction'));
    assert.ok(result.includes('Intro content.'));
  });

  it('returns content for a nested section', () => {
    const result = getTopic(FIXTURE, 'Introduction/Usage/Advanced');
    assert.ok(result.includes('### Advanced'));
    assert.ok(result.includes('Advanced content.'));
  });

  it('throws with available paths when path not found', () => {
    assert.throws(
      () => getTopic(FIXTURE, 'Nonexistent/Path'),
      (err: Error) => {
        assert.ok(err.message.includes('Topic not found'));
        assert.ok(err.message.includes('Introduction'));
        return true;
      },
    );
  });

  it('does not bleed into the next section', () => {
    const result = getTopic(FIXTURE, 'Introduction/Installation');
    assert.ok(!result.includes('Usage content.'));
  });

  it('extracts a section from a non-readme markdown fixture with the same path logic', () => {
    const result = getTopic(DOC_FIXTURE, 'FAQ/Errors');
    assert.ok(result.includes('## Errors'));
    assert.ok(result.includes('Error handling details.'));
    assert.ok(!result.includes('Caching details.'));
  });

  it('returns the whole document for a headingless markdown fallback path', () => {
    const result = getTopic(HEADINGLESS_FIXTURE, 'docs/faq.md', 'docs/faq.md');
    assert.equal(result, HEADINGLESS_FIXTURE);
  });

  it('returns the whole document for a headed markdown document path', () => {
    const result = getTopic(DOC_FIXTURE, 'docs/faq.md', 'docs/faq.md');
    assert.equal(result, DOC_FIXTURE);
  });

  it('still throws for headingless markdown when the fallback path does not match', () => {
    assert.throws(() => getTopic(HEADINGLESS_FIXTURE, 'docs/other.md', 'docs/faq.md'));
  });
});

describe('sliceLines', () => {
  it('slices the correct line range (1-indexed)', () => {
    const md = 'line1\nline2\nline3\nline4';
    const entry = { depth: 1, title: 'x', path: 'x', startLine: 2, endLine: 3 };
    assert.equal(sliceLines(md, entry), 'line2\nline3');
  });
});
