import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import type { SearchChunk } from '../types.js';
import { detectConstraints, detectDeprecations, detectFindings, detectPerformanceNotes, detectSecurityNotes, detectTraps } from './detectors.js';

const CHUNK: SearchChunk = {
  chunkId: 'chunk-1',
  sourceId: 'readme',
  sourceKind: 'readme',
  sourceTitle: 'README.md',
  origin: 'README.md',
  title: 'Usage',
  path: 'Usage',
  startLine: 10,
  endLine: 18,
  content: [
    'Warning: do not call this twice.',
    'This operation is expensive on the hot path.',
    'The old API is deprecated; use createClient instead.',
    'This only works after setup and requires a token.',
    'Authentication requires a token and sanitize untrusted input to avoid XSS.',
  ].join('\n'),
};

describe('detectTraps', () => {
  it('finds explicit warning and do-not cues with source locations', () => {
    const hits = detectTraps(CHUNK);

    assert.deepEqual(hits.map((hit) => hit.detector), ['trap.warning', 'trap.do_not', 'trap.avoid']);
    assert.deepEqual(hits.map((hit) => hit.startLine), [10, 10, 14]);
    assert.equal(hits[0]?.kind, 'traps');
    assert.equal(hits[0]?.origin, 'README.md');
  });

  it('does not treat non-guidance do-not phrasing as a trap', () => {
    const hits = detectTraps({
      ...CHUNK,
      chunkId: 'chunk-1b',
      content: 'These methods do not change the inferred type.',
    });

    assert.deepEqual(hits, []);
  });

  it('does not treat ordinary limitation prose as a trap without warning framing', () => {
    const hits = detectTraps({
      ...CHUNK,
      chunkId: 'chunk-1c',
      content: 'These libraries have certain design limitations that affect ergonomics.',
    });

    assert.deepEqual(hits, []);
  });

  it('skips code-like warning literals and fenced code blocks', () => {
    const hits = detectTraps({
      ...CHUNK,
      chunkId: 'chunk-1e',
      content: [
        "'class:warning': true,",
        '```ts',
        'Warning: do not call this twice.',
        '```',
      ].join('\n'),
    });

    assert.deepEqual(hits, []);
  });

  it('finds operational-risk wording directly', () => {
    const hits = detectTraps({
      ...CHUNK,
      chunkId: 'chunk-1f',
      path: 'Warnings/Async',
      content: 'Browser propagation is less robust and may fail when another library modifies Promise.prototype globally.',
    });

    assert.deepEqual(hits.map((hit) => hit.detector), ['trap.operational_risk']);
  });

  it('does not treat positive race-condition mitigation phrasing as a trap', () => {
    const hits = detectTraps({
      ...CHUNK,
      chunkId: 'chunk-1i',
      path: 'Usage',
      content: 'The resource automatically handles race conditions and prevents stale updates.',
    });

    assert.deepEqual(hits, []);
  });
});

describe('detectPerformanceNotes', () => {
  it('finds performance-sensitive cues', () => {
    const hits = detectPerformanceNotes(CHUNK);

    assert.deepEqual(hits.map((hit) => hit.detector), ['performance.expensive', 'performance.hot_path']);
    assert.deepEqual(hits.map((hit) => hit.startLine), [11, 11]);
    assert.equal(hits[0]?.kind, 'performance');
  });
});

describe('detectDeprecations', () => {
  it('finds deprecation and replacement guidance', () => {
    const hits = detectDeprecations(CHUNK);

    assert.deepEqual(hits.map((hit) => hit.detector), ['deprecation.deprecated', 'deprecation.use_instead']);
    assert.deepEqual(hits.map((hit) => hit.startLine), [12, 12]);
    assert.equal(hits[0]?.kind, 'deprecations');
  });

  it('does not treat generic use-instead guidance as a deprecation by itself', () => {
    const hits = detectDeprecations({
      ...CHUNK,
      chunkId: 'chunk-1d',
      content: 'You must use ctx.addIssue() instead of returning a boolean value.',
    });

    assert.deepEqual(hits, []);
  });

  it('does not treat ordinary removal semantics as a deprecation', () => {
    const hits = detectDeprecations({
      ...CHUNK,
      chunkId: 'chunk-1g',
      content: 'The cache entry is removed when dependencies change, and the deleted key is removed from the map.',
    });

    assert.deepEqual(hits, []);
  });

  it('finds explicit removal notices', () => {
    const hits = detectDeprecations({
      ...CHUNK,
      chunkId: 'chunk-1h',
      content: 'This API was removed in v2.0; use createClient instead.',
    });

    assert.deepEqual(hits.map((hit) => hit.detector), ['deprecation.use_instead', 'deprecation.removed']);
  });
});

describe('detectConstraints', () => {
  it('finds support and precondition constraints', () => {
    const hits = detectConstraints(CHUNK);

    assert.deepEqual(hits.map((hit) => hit.detector), ['constraint.requires', 'constraint.only_works', 'constraint.after_setup', 'constraint.requires']);
    assert.deepEqual(hits.map((hit) => hit.startLine), [13, 13, 13, 14]);
    assert.equal(hits[0]?.kind, 'constraints');
  });
});

describe('detectSecurityNotes', () => {
  it('finds security-sensitive guidance', () => {
    const hits = detectSecurityNotes(CHUNK);

    assert.deepEqual(hits.map((hit) => hit.detector), ['security.token', 'security.authentication', 'security.token', 'security.injection', 'security.sanitize']);
    assert.deepEqual(hits.map((hit) => hit.startLine), [13, 14, 14, 14, 14]);
    assert.equal(hits[0]?.kind, 'security');
  });
});

describe('detectFindings', () => {
  it('returns all detector hits in stable line-first order', () => {
    const hits = detectFindings(CHUNK);

    assert.deepEqual(hits.map((hit) => hit.detector), [
      'trap.do_not',
      'trap.warning',
      'performance.expensive',
      'performance.hot_path',
      'deprecation.deprecated',
      'deprecation.use_instead',
      'constraint.after_setup',
      'constraint.only_works',
      'constraint.requires',
      'security.token',
      'constraint.requires',
      'security.authentication',
      'security.injection',
      'security.sanitize',
      'security.token',
      'trap.avoid',
    ]);
  });

  it('returns no hits for neutral prose', () => {
    const hits = detectFindings({
      ...CHUNK,
      chunkId: 'chunk-2',
      content: 'Install the package and start the server.',
    });

    assert.deepEqual(hits, []);
  });
});
