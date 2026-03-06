import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { compareTocs } from './compareVersions.js';

const V1 = [
  '# Introduction',
  '## Installation',
  '## Usage',
  '### Basic',
  '## API',
].join('\n');

const V2 = [
  '# Introduction',
  '## Installation',
  '## Usage',
  '### Basic',
  '### Advanced',
  '## Migration',
].join('\n');

describe('compareTocs', () => {
  it('detects added sections', () => {
    const diff = compareTocs(V1, V2);
    const addedPaths = diff.added.map((e) => e.path);
    assert.ok(addedPaths.includes('Introduction/Usage/Advanced'));
    assert.ok(addedPaths.includes('Introduction/Migration'));
  });

  it('detects removed sections', () => {
    const diff = compareTocs(V1, V2);
    const removedPaths = diff.removed.map((e) => e.path);
    assert.ok(removedPaths.includes('Introduction/API'));
  });

  it('detects unchanged sections', () => {
    const diff = compareTocs(V1, V2);
    const unchangedPaths = diff.unchanged.map((e) => e.path);
    assert.ok(unchangedPaths.includes('Introduction'));
    assert.ok(unchangedPaths.includes('Introduction/Installation'));
    assert.ok(unchangedPaths.includes('Introduction/Usage'));
    assert.ok(unchangedPaths.includes('Introduction/Usage/Basic'));
  });

  it('returns all added when old doc is empty', () => {
    const diff = compareTocs('', V1);
    assert.equal(diff.removed.length, 0);
    assert.equal(diff.unchanged.length, 0);
    assert.equal(diff.added.length, 5);
  });

  it('returns all removed when new doc is empty', () => {
    const diff = compareTocs(V1, '');
    assert.equal(diff.added.length, 0);
    assert.equal(diff.unchanged.length, 0);
    assert.equal(diff.removed.length, 5);
  });

  it('returns all unchanged when docs are identical', () => {
    const diff = compareTocs(V1, V1);
    assert.equal(diff.added.length, 0);
    assert.equal(diff.removed.length, 0);
    assert.equal(diff.unchanged.length, 5);
  });
});
