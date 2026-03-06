import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { getConstraints } from './getConstraints.js';
import { getDeprecations } from './getDeprecations.js';
import { getPerformanceNotes } from './getPerformanceNotes.js';
import { getSecurityNotes } from './getSecurityNotes.js';
import { getTraps } from './getTraps.js';

describe('mincer integration', () => {
  it('keeps zod trap output focused on real caveats instead of the old comparison false positive', async () => {
    const result = await getTraps('zod', '3.23.8', 10);

    assert.equal(result.kind, 'traps');
    assert.ok(result.findings.length > 0);
    assert.ok(result.findings.some((finding) => finding.evidence.some((evidence) => /Schema methods\/\.parse|Objects\/\.deepPartial|Guides and concepts\/Type inference/.test(evidence.path))));
    assert.ok(result.findings.every((finding) => finding.evidence.every((evidence) => evidence.path !== 'Comparison')));
  });

  it('keeps mutts trap output focused on operational risks rather than code literals or positive race-condition mitigation', async () => {
    const result = await getTraps('mutts', '1.0.12', 10);

    assert.equal(result.kind, 'traps');
    assert.ok(result.findings.length > 0);
    assert.ok(result.findings.some((finding) => finding.evidence.some((evidence) => /not thread-safe|less robust|may fail|monkey-patching/i.test(evidence.snippet))));
    assert.ok(result.findings.every((finding) => finding.evidence.every((evidence) => evidence.snippet !== "'class:warning': true,")));
    assert.ok(result.findings.every((finding) => finding.evidence.every((evidence) => !/handles race conditions/i.test(evidence.snippet))));
  });

  it('surfaces mutts constraint findings from real package docs', async () => {
    const result = await getConstraints('mutts', '1.0.12', 10);

    assert.equal(result.kind, 'constraints');
    assert.ok(result.findings.some((finding) => finding.evidence.some((evidence) => /not supported|Requires ES6\+ environments with Proxy support/i.test(evidence.snippet))));
  });

  it('keeps mutts deprecation findings at warning severity', async () => {
    const result = await getDeprecations('mutts', '1.0.12', 10);

    assert.equal(result.kind, 'deprecations');
    assert.ok(result.findings.length > 0);
    assert.ok(result.findings.every((finding) => finding.severity === 'warning'));
  });

  it('surfaces mutts performance findings from real package docs', async () => {
    const result = await getPerformanceNotes('mutts', '1.0.12', 10);

    assert.equal(result.kind, 'performance');
    assert.ok(result.findings.some((finding) => finding.evidence.some((evidence) => /O\(n\)|expensive/i.test(evidence.snippet))));
  });

  it('surfaces security findings from real package docs', async () => {
    const result = await getSecurityNotes('mutts', '1.0.12', 10);

    assert.equal(result.kind, 'security');
    assert.ok(result.findings.length > 0);
    assert.ok(result.findings.some((finding) => finding.evidence.some((evidence) => evidence.detectors.some((detector) => detector.startsWith('security.')))));
  });
});
