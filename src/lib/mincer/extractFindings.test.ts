import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import type { SearchChunk } from '../types.js';
import type { DetectorHit } from './types.js';
import { extractFindings, extractFindingsFromHits } from './extractFindings.js';
import { rankFindings } from './rankFindings.js';

const HITS: DetectorHit[] = [
  {
    detector: 'trap.warning',
    kind: 'traps',
    severity: 'warning',
    confidence: 'high',
    title: 'Warning noted in documentation',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    path: 'Usage',
    startLine: 10,
    endLine: 10,
    snippet: 'Warning: do not call this twice.',
  },
  {
    detector: 'trap.do_not',
    kind: 'traps',
    severity: 'warning',
    confidence: 'high',
    title: 'Explicit do-not guidance detected',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    path: 'Usage',
    startLine: 10,
    endLine: 10,
    snippet: 'Warning: do not call this twice.',
  },
  {
    detector: 'constraint.requires',
    kind: 'constraints',
    severity: 'info',
    confidence: 'high',
    title: 'Required precondition noted',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    path: 'Usage',
    startLine: 13,
    endLine: 13,
    snippet: 'This only works after setup and requires a token.',
  },
  {
    detector: 'constraint.only_works',
    kind: 'constraints',
    severity: 'warning',
    confidence: 'high',
    title: 'Limited support constraint detected',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    path: 'Usage',
    startLine: 13,
    endLine: 13,
    snippet: 'This only works after setup and requires a token.',
  },
  {
    detector: 'deprecation.deprecated',
    kind: 'deprecations',
    severity: 'warning',
    confidence: 'high',
    title: 'Deprecated behavior or API noted',
    sourceId: 'guide',
    sourceKind: 'package_doc',
    sourceTitle: 'guide.md',
    origin: 'docs/guide.md',
    path: 'Migration',
    startLine: 4,
    endLine: 4,
    snippet: 'This API is deprecated.',
  },
];

const CHUNKS: SearchChunk[] = [
  {
    chunkId: '1',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    title: 'Usage',
    path: 'Usage',
    startLine: 10,
    endLine: 13,
    content: [
      'Warning: do not call this twice.',
      'Install normally.',
      'The old API is deprecated.',
      'This only works after setup and requires a token.',
    ].join('\n'),
  },
];

describe('extractFindingsFromHits', () => {
  it('merges duplicate detector hits into one finding with combined detectors', () => {
    const findings = extractFindingsFromHits('demo', '1.0.0', HITS);

    assert.equal(findings.length, 3);
    const trapFinding = findings.find((finding) => finding.kind === 'traps');
    const constraintFinding = findings.find((finding) => finding.kind === 'constraints');

    assert.ok(trapFinding !== undefined);
    assert.deepEqual(trapFinding.evidence[0]?.detectors, ['trap.do_not', 'trap.warning']);
    assert.equal(trapFinding.title, 'Potential trap or caveat');
    assert.ok(constraintFinding !== undefined);
    assert.equal(constraintFinding.severity, 'warning');
  });

  it('promotes confidence for findings inside signaled section paths', () => {
    const findings = extractFindingsFromHits('demo', '1.0.0', [{
      detector: 'trap.important',
      kind: 'traps',
      severity: 'warning',
      confidence: 'medium',
      title: 'Important caveat noted in documentation',
      sourceId: 'readme',
      sourceKind: 'readme',
      sourceTitle: 'README.md',
      origin: 'README.md',
      path: 'Warnings/Usage',
      startLine: 20,
      endLine: 20,
      snippet: 'Important: initialize this once.',
    }]);

    assert.equal(findings[0]?.confidence, 'high');
  });

  it('keeps package and version on every finding', () => {
    const findings = extractFindingsFromHits('demo', '1.0.0', HITS);

    assert.deepEqual(
      findings.map((finding) => [finding.package, finding.version]),
      [['demo', '1.0.0'], ['demo', '1.0.0'], ['demo', '1.0.0']],
    );
  });
});

describe('extractFindings', () => {
  it('detects and normalizes findings from chunks', () => {
    const findings = extractFindings('demo', '1.0.0', CHUNKS);

    assert.deepEqual(findings.map((finding) => finding.kind), ['traps', 'deprecations', 'constraints', 'security']);
  });
});

describe('rankFindings', () => {
  it('sorts by severity, confidence, and source position deterministically', () => {
    const findings = extractFindingsFromHits('demo', '1.0.0', HITS);
    const ranked = rankFindings(findings);

    assert.deepEqual(ranked.map((finding) => finding.kind), ['deprecations', 'traps', 'constraints']);
    assert.deepEqual(ranked.map((finding) => finding.evidence[0]?.origin), ['docs/guide.md', 'README.md', 'README.md']);
  });

  it('returns stable ordering for equal-confidence findings', () => {
    const ranked = rankFindings([
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'constraints',
        severity: 'info',
        confidence: 'medium',
        title: 'Second',
        summary: 'Second',
        evidence: [{
          sourceId: 'b',
          sourceKind: 'package_doc',
          sourceTitle: 'b.md',
          origin: 'docs/b.md',
          path: 'B',
          startLine: 1,
          endLine: 1,
          snippet: 'Second',
          detectors: ['constraint.before'],
        }],
      },
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'constraints',
        severity: 'info',
        confidence: 'medium',
        title: 'First',
        summary: 'First',
        evidence: [{
          sourceId: 'a',
          sourceKind: 'package_doc',
          sourceTitle: 'a.md',
          origin: 'docs/a.md',
          path: 'A',
          startLine: 1,
          endLine: 1,
          snippet: 'First',
          detectors: ['constraint.before'],
        }],
      },
    ]);

    assert.deepEqual(ranked.map((finding) => finding.evidence[0]?.origin), ['docs/a.md', 'docs/b.md']);
  });

  it('prefers findings from signaled section paths over equally strong inline mentions', () => {
    const ranked = rankFindings([
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'traps',
        severity: 'warning',
        confidence: 'high',
        title: 'Inline',
        summary: 'Inline',
        evidence: [{
          sourceId: 'a',
          sourceKind: 'readme',
          sourceTitle: 'README.md',
          origin: 'README.md',
          path: 'Usage',
          startLine: 10,
          endLine: 10,
          snippet: 'Warning: initialize this once.',
          detectors: ['trap.warning'],
        }],
      },
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'traps',
        severity: 'warning',
        confidence: 'high',
        title: 'Section',
        summary: 'Section',
        evidence: [{
          sourceId: 'b',
          sourceKind: 'readme',
          sourceTitle: 'README.md',
          origin: 'README.md',
          path: 'Warnings/Usage',
          startLine: 50,
          endLine: 50,
          snippet: 'Warning: initialize this once.',
          detectors: ['trap.warning'],
        }],
      },
    ]);

    assert.deepEqual(ranked.map((finding) => finding.title), ['Section', 'Inline']);
  });

  it('demotes heading-only findings below substantive findings of equal strength', () => {
    const ranked = rankFindings([
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'traps',
        severity: 'warning',
        confidence: 'high',
        title: 'Heading',
        summary: 'Heading',
        evidence: [{
          sourceId: 'a',
          sourceKind: 'package_doc',
          sourceTitle: 'guide.md',
          origin: 'docs/guide.md',
          path: 'Warnings/Important Notes',
          startLine: 10,
          endLine: 10,
          snippet: '## Important Notes',
          detectors: ['trap.important'],
        }],
      },
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'traps',
        severity: 'warning',
        confidence: 'high',
        title: 'Substantive',
        summary: 'Substantive',
        evidence: [{
          sourceId: 'b',
          sourceKind: 'package_doc',
          sourceTitle: 'guide.md',
          origin: 'docs/guide.md',
          path: 'Warnings/Async',
          startLine: 20,
          endLine: 20,
          snippet: 'Browser propagation is less robust and may fail when another library modifies Promise.prototype globally.',
          detectors: ['trap.warning'],
        }],
      },
    ]);

    assert.deepEqual(ranked.map((finding) => finding.title), ['Substantive', 'Heading']);
  });

  it('boosts operational-risk findings above generic trap cues of equal strength', () => {
    const ranked = rankFindings([
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'traps',
        severity: 'warning',
        confidence: 'high',
        title: 'Generic',
        summary: 'Generic',
        evidence: [{
          sourceId: 'a',
          sourceKind: 'package_doc',
          sourceTitle: 'guide.md',
          origin: 'docs/guide.md',
          path: 'Usage',
          startLine: 10,
          endLine: 10,
          snippet: 'Important: initialize this once.',
          detectors: ['trap.important'],
        }],
      },
      {
        package: 'demo',
        version: '1.0.0',
        kind: 'traps',
        severity: 'warning',
        confidence: 'high',
        title: 'Operational',
        summary: 'Operational',
        evidence: [{
          sourceId: 'b',
          sourceKind: 'package_doc',
          sourceTitle: 'guide.md',
          origin: 'docs/guide.md',
          path: 'Warnings/Async',
          startLine: 20,
          endLine: 20,
          snippet: 'Browser propagation is less robust and may fail when another library modifies Promise.prototype globally.',
          detectors: ['trap.operational_risk'],
        }],
      },
    ]);

    assert.deepEqual(ranked.map((finding) => finding.title), ['Operational', 'Generic']);
  });
});
