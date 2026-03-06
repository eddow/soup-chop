import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { candidateDtsPaths, normalizeToDts, resolveRelativePath } from './fetchDts.js';

describe('normalizeToDts', () => {
  it('passes .d.ts through unchanged', () => {
    assert.equal(normalizeToDts('v4/index.d.ts'), 'v4/index.d.ts');
  });

  it('passes .d.cts through unchanged', () => {
    assert.equal(normalizeToDts('index.d.cts'), 'index.d.cts');
  });

  it('passes .d.mts through unchanged', () => {
    assert.equal(normalizeToDts('index.d.mts'), 'index.d.mts');
  });

  it('converts .js to .d.ts', () => {
    assert.equal(normalizeToDts('v4/external.js'), 'v4/external.d.ts');
  });

  it('converts .cjs to .d.cts', () => {
    assert.equal(normalizeToDts('v4/classic/external.cjs'), 'v4/classic/external.d.cts');
  });

  it('converts .mjs to .d.mts', () => {
    assert.equal(normalizeToDts('v4/classic/external.mjs'), 'v4/classic/external.d.mts');
  });

  it('appends .d.ts when extension-less', () => {
    assert.equal(normalizeToDts('v4/index'), 'v4/index.d.ts');
  });
});

describe('resolveRelativePath', () => {
  it('resolves sibling file', () => {
    assert.equal(resolveRelativePath('index.d.cts', './v4/classic/external.cjs'), 'v4/classic/external.cjs');
  });

  it('resolves from a subdirectory', () => {
    assert.equal(
      resolveRelativePath('v4/classic/index.d.cts', './external.cjs'),
      'v4/classic/external.cjs',
    );
  });

  it('resolves parent directory traversal', () => {
    assert.equal(
      resolveRelativePath('v4/classic/deep/index.d.cts', '../../types.d.ts'),
      'v4/types.d.ts',
    );
  });

  it('does not modify non-relative specifiers', () => {
    assert.equal(resolveRelativePath('index.d.ts', 'some-pkg'), 'some-pkg');
  });
});

describe('candidateDtsPaths', () => {
  it('includes index declaration fallbacks for directory-like specifiers', () => {
    assert.deepEqual(candidateDtsPaths('lib'), ['lib.d.ts', 'lib/index.d.ts', 'lib/index.d.cts', 'lib/index.d.mts']);
  });

  it('does not add index fallbacks for explicit javascript specifiers', () => {
    assert.deepEqual(candidateDtsPaths('v3/external.cjs'), ['v3/external.d.cts']);
  });
});
