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
});

describe('sliceLines', () => {
  it('slices the correct line range (1-indexed)', () => {
    const md = 'line1\nline2\nline3\nline4';
    const entry = { depth: 1, title: 'x', path: 'x', startLine: 2, endLine: 3 };
    assert.equal(sliceLines(md, entry), 'line2\nline3');
  });
});
