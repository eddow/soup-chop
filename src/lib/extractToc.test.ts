import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { extractToc } from './extractToc.js';

describe('extractToc', () => {
  it('returns empty array for empty document', () => {
    assert.deepEqual(extractToc(''), []);
  });

  it('returns empty array for document with no headings', () => {
    assert.deepEqual(extractToc('Just some text.\nMore text.'), []);
  });

  it('extracts a single top-level heading', () => {
    const md = '# Hello World\n\nSome content.';
    const toc = extractToc(md);

    assert.equal(toc.length, 1);
    assert.equal(toc[0].depth, 1);
    assert.equal(toc[0].title, 'Hello World');
    assert.equal(toc[0].path, 'Hello World');
    assert.equal(toc[0].startLine, 1);
    assert.equal(toc[0].endLine, 3);
  });

  it('builds hierarchical slash-delimited paths', () => {
    const md = ['# Root', '## Child A', '### Grandchild', '## Child B'].join('\n');
    const toc = extractToc(md);

    assert.equal(toc[0].path, 'Root');
    assert.equal(toc[1].path, 'Root/Child A');
    assert.equal(toc[2].path, 'Root/Child A/Grandchild');
    assert.equal(toc[3].path, 'Root/Child B');
  });

  it('computes correct line ranges for adjacent headings', () => {
    const md = ['# First', 'Content A', '# Second', 'Content B'].join('\n');
    const toc = extractToc(md);

    assert.equal(toc[0].startLine, 1);
    assert.equal(toc[0].endLine, 2);
    assert.equal(toc[1].startLine, 3);
    assert.equal(toc[1].endLine, 4);
  });

  it('handles all heading depths 1-6', () => {
    const md = ['# H1', '## H2', '### H3', '#### H4', '##### H5', '###### H6'].join('\n');
    const toc = extractToc(md);

    assert.equal(toc.length, 6);
    for (let i = 0; i < 6; i++) {
      assert.equal(toc[i].depth, i + 1);
    }
  });

  it('resets ancestor stack correctly on depth decrease', () => {
    const md = ['# A', '## A.1', '### A.1.1', '## A.2'].join('\n');
    const toc = extractToc(md);

    assert.equal(toc[3].path, 'A/A.2');
  });

  it('keeps inline code and links in heading text', () => {
    const md = ['# Root', '## API `parse` [guide](https://example.com)'].join('\n');
    const toc = extractToc(md);

    assert.equal(toc[1].title, 'API parse guide');
    assert.equal(toc[1].path, 'Root/API parse guide');
  });
});
