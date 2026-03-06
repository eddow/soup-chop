import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { compareSemver, compareTocs, extractChangelogRange } from './compareVersions.js';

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

const CHANGELOG = [
  '# Changelog',
  '## 2.1.0',
  '- Added createClient.',
  '## [2.0.1] - 2024-02-01',
  '- Fixed token validation.',
  '## v2.0.0',
  '- Breaking auth flow changes.',
  '## 1.9.0',
  '- Previous release.',
].join('\n');

describe('compareSemver', () => {
  it('orders normal releases and prereleases correctly', () => {
    assert.ok(compareSemver('2.0.0', '2.0.0-beta.1') > 0);
    assert.ok(compareSemver('2.0.1', '2.0.0') > 0);
    assert.equal(compareSemver('2.0.0', '2.0.0'), 0);
  });
});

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

describe('extractChangelogRange', () => {
  it('keeps entries where old < version <= new', () => {
    const entries = extractChangelogRange(CHANGELOG, '2.0.0', '2.1.0');

    assert.deepEqual(entries.map((entry) => entry.version), ['2.1.0', '2.0.1']);
    assert.ok(entries[0]?.content.includes('Added createClient.'));
    assert.ok(entries[1]?.content.includes('Fixed token validation.'));
  });

  it('ignores non-exact version bounds', () => {
    assert.deepEqual(extractChangelogRange(CHANGELOG, 'latest', '2.1.0'), []);
  });
});
