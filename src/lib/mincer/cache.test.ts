import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { selectFindingsByKind } from './analyzeFindings.js';
import { deserializeMincerCache, readCachedFindings, serializeMincerCache, writeCachedFindings } from './cache.js';
import type { Finding } from './types.js';

const FINDINGS: Finding[] = [
  {
    package: 'demo',
    version: '1.0.0',
    kind: 'traps',
    severity: 'warning',
    confidence: 'high',
    title: 'Potential trap or caveat',
    summary: 'Warning: do not call this twice.',
    evidence: [{
      sourceId: 'readme',
      sourceKind: 'readme',
      sourceTitle: 'README.md',
      origin: 'README.md',
      path: 'Usage',
      startLine: 10,
      endLine: 10,
      snippet: 'Warning: do not call this twice.',
      detectors: ['trap.do_not', 'trap.warning'],
    }],
  },
  {
    package: 'demo',
    version: '1.0.0',
    kind: 'constraints',
    severity: 'info',
    confidence: 'medium',
    title: 'Operational constraint',
    summary: 'Requires setup first.',
    evidence: [{
      sourceId: 'guide',
      sourceKind: 'package_doc',
      sourceTitle: 'guide.md',
      origin: 'docs/guide.md',
      path: 'Setup',
      startLine: 4,
      endLine: 4,
      snippet: 'Requires setup first.',
      detectors: ['constraint.requires'],
    }],
  },
  {
    package: 'demo',
    version: '1.0.0',
    kind: 'deprecations',
    severity: 'warning',
    confidence: 'high',
    title: 'Deprecation or replacement guidance',
    summary: 'This API is deprecated; use createClient instead.',
    evidence: [{
      sourceId: 'migration',
      sourceKind: 'package_doc',
      sourceTitle: 'migration.md',
      origin: 'docs/migration.md',
      path: 'Migration',
      startLine: 8,
      endLine: 8,
      snippet: 'This API is deprecated; use createClient instead.',
      detectors: ['deprecation.deprecated', 'deprecation.use_instead'],
    }],
  },
  {
    package: 'demo',
    version: '1.0.0',
    kind: 'performance',
    severity: 'warning',
    confidence: 'high',
    title: 'Performance-sensitive behavior',
    summary: 'This operation is expensive on the hot path.',
    evidence: [{
      sourceId: 'perf',
      sourceKind: 'package_doc',
      sourceTitle: 'performance.md',
      origin: 'docs/performance.md',
      path: 'Performance',
      startLine: 12,
      endLine: 12,
      snippet: 'This operation is expensive on the hot path.',
      detectors: ['performance.expensive', 'performance.hot_path'],
    }],
  },
];

describe('mincer cache', () => {
  it('round-trips serialized findings', () => {
    const restored = deserializeMincerCache(serializeMincerCache(FINDINGS));

    assert.deepEqual(restored, FINDINGS);
  });

  it('invalidates mismatched schema versions', () => {
    const restored = deserializeMincerCache(JSON.stringify({ version: 999, findings: FINDINGS }));

    assert.equal(restored, null);
  });

  it('writes and reads exact-version cached findings', async () => {
    const pkg = '__mincer_cache_test__';
    const version = '1.0.0';

    await writeCachedFindings(pkg, version, FINDINGS);
    const restored = await readCachedFindings(pkg, version);

    assert.deepEqual(restored, FINDINGS);
  });
});

describe('selectFindingsByKind', () => {
  it('filters findings for the requested public tool kind', () => {
    assert.deepEqual(selectFindingsByKind(FINDINGS, 'traps'), [FINDINGS[0]]);
  });

  it('filters deprecation findings for the new public tool wrapper', () => {
    assert.deepEqual(selectFindingsByKind(FINDINGS, 'deprecations'), [FINDINGS[2]]);
  });

  it('filters constraint findings for the public tool wrapper', () => {
    assert.deepEqual(selectFindingsByKind(FINDINGS, 'constraints'), [FINDINGS[1]]);
  });

  it('filters performance findings for the public tool wrapper', () => {
    assert.deepEqual(selectFindingsByKind(FINDINGS, 'performance'), [FINDINGS[3]]);
  });
});
