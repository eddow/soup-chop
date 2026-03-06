import { detectFindings } from './detectors.js';
import type { SearchChunk } from '../types.js';
import { getProfile, hasSectionSignal } from './profiles.js';
import type { Confidence, DetectorHit, Evidence, Finding, FindingKind, Severity } from './types.js';

interface FindingDraft {
  confidence: Confidence;
  evidence: Evidence[];
  kind: FindingKind;
  severity: Severity;
  summary: string;
  title: string;
}

const CONFIDENCE_RANK: Record<Confidence, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 3,
  warning: 2,
  info: 1,
};

function mergeTitleFromDetectors(detectors: string[]): string {
  const [first] = detectors;
  if (first === undefined) {
    return 'Documentation finding';
  }
  const prefix = first.split('.', 1)[0];
  if (prefix === 'trap') {
    return getProfile('traps').defaultTitle;
  }
  if (prefix === 'performance') {
    return getProfile('performance').defaultTitle;
  }
  if (prefix === 'deprecation') {
    return getProfile('deprecations').defaultTitle;
  }
  if (prefix === 'constraint') {
    return getProfile('constraints').defaultTitle;
  }
  if (prefix === 'security') {
    return getProfile('security').defaultTitle;
  }
  return 'Documentation finding';
}

function buildSummary(hit: DetectorHit): string {
  return hit.snippet;
}

function compareDetectors(left: string, right: string): number {
  return left.localeCompare(right);
}

function normalizeSnippet(snippet: string): string {
  return snippet.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function promoteConfidence(confidence: Confidence, kind: FindingKind, path: string): Confidence {
  if (!hasSectionSignal(kind, path)) {
    return confidence;
  }
  if (confidence === 'low') {
    return 'medium';
  }
  return 'high';
}

function deriveTitle(kind: FindingKind, fallbackTitle: string, evidence: Evidence[]): string {
  const detectors = [...new Set(evidence.flatMap((item) => item.detectors))].sort(compareDetectors);
  if (detectors.length <= 1) {
    return fallbackTitle;
  }
  return getProfile(kind).defaultTitle;
}

function sortEvidence(evidence: Evidence[]): Evidence[] {
  return [...evidence].sort((left, right) => {
    if (left.origin !== right.origin) {
      return left.origin.localeCompare(right.origin);
    }
    if (left.path !== right.path) {
      return left.path.localeCompare(right.path);
    }
    if (left.startLine !== right.startLine) {
      return left.startLine - right.startLine;
    }
    if (left.endLine !== right.endLine) {
      return left.endLine - right.endLine;
    }
    return left.detectors.join(',').localeCompare(right.detectors.join(','));
  });
}

function mergeEvidence(existing: Evidence[], hit: DetectorHit): Evidence[] {
  const match = existing.find((item) => item.origin === hit.origin && item.path === hit.path && item.startLine === hit.startLine && item.endLine === hit.endLine && item.snippet === hit.snippet);
  if (match === undefined) {
    return sortEvidence([
      ...existing,
      {
        sourceId: hit.sourceId,
        sourceKind: hit.sourceKind,
        sourceTitle: hit.sourceTitle,
        origin: hit.origin,
        path: hit.path,
        startLine: hit.startLine,
        endLine: hit.endLine,
        snippet: hit.snippet,
        detectors: [hit.detector],
      },
    ]);
  }

  match.detectors = [...new Set([...match.detectors, hit.detector])].sort(compareDetectors);
  return sortEvidence(existing);
}

function isSameFindingWindow(left: DetectorHit, right: DetectorHit): boolean {
  if (left.kind !== right.kind || left.origin !== right.origin || left.path !== right.path) {
    return false;
  }

  const profile = getProfile(left.kind);
  const distance = Math.abs(left.startLine - right.startLine);
  if (distance === 0) {
    return true;
  }
  if (distance > profile.mergeWindowLines) {
    return false;
  }
  if (normalizeSnippet(left.snippet) === normalizeSnippet(right.snippet)) {
    return true;
  }
  return left.kind === 'deprecations';
}

function selectHigherSeverity(left: Severity, right: Severity): Severity {
  return SEVERITY_RANK[left] >= SEVERITY_RANK[right] ? left : right;
}

function selectHigherConfidence(left: Confidence, right: Confidence): Confidence {
  return CONFIDENCE_RANK[left] >= CONFIDENCE_RANK[right] ? left : right;
}

function normalizeHits(hits: DetectorHit[]): FindingDraft[] {
  const sortedHits = [...hits].sort((left, right) => {
    if (left.origin !== right.origin) {
      return left.origin.localeCompare(right.origin);
    }
    if (left.path !== right.path) {
      return left.path.localeCompare(right.path);
    }
    if (left.startLine !== right.startLine) {
      return left.startLine - right.startLine;
    }
    if (left.kind !== right.kind) {
      return left.kind.localeCompare(right.kind);
    }
    return left.detector.localeCompare(right.detector);
  });

  const drafts: Array<{ anchor: DetectorHit; finding: FindingDraft }> = [];
  for (const hit of sortedHits) {
    const existing = drafts.find((draft) => isSameFindingWindow(draft.anchor, hit));
    if (existing === undefined) {
      drafts.push({
        anchor: hit,
        finding: {
          confidence: promoteConfidence(hit.confidence, hit.kind, hit.path),
          evidence: [{
            sourceId: hit.sourceId,
            sourceKind: hit.sourceKind,
            sourceTitle: hit.sourceTitle,
            origin: hit.origin,
            path: hit.path,
            startLine: hit.startLine,
            endLine: hit.endLine,
            snippet: hit.snippet,
            detectors: [hit.detector],
          }],
          kind: hit.kind,
          severity: hit.severity,
          summary: buildSummary(hit),
          title: deriveTitle(hit.kind, hit.title, [{
            sourceId: hit.sourceId,
            sourceKind: hit.sourceKind,
            sourceTitle: hit.sourceTitle,
            origin: hit.origin,
            path: hit.path,
            startLine: hit.startLine,
            endLine: hit.endLine,
            snippet: hit.snippet,
            detectors: [hit.detector],
          }]),
        },
      });
      continue;
    }

    existing.finding.severity = selectHigherSeverity(existing.finding.severity, hit.severity);
    existing.finding.confidence = selectHigherConfidence(existing.finding.confidence, promoteConfidence(hit.confidence, hit.kind, hit.path));
    existing.finding.evidence = mergeEvidence(existing.finding.evidence, hit);
    const mergedDetectors = existing.finding.evidence.flatMap((item) => item.detectors).sort(compareDetectors);
    existing.finding.title = mergedDetectors.length <= 1
      ? hit.title
      : mergeTitleFromDetectors(mergedDetectors);
  }

  return drafts.map((draft) => ({
    ...draft.finding,
    evidence: sortEvidence(draft.finding.evidence),
  }));
}

export function extractFindingsFromHits(pkg: string, version: string, hits: DetectorHit[]): Finding[] {
  return normalizeHits(hits).map((finding) => ({
    package: pkg,
    version,
    kind: finding.kind,
    severity: finding.severity,
    confidence: finding.confidence,
    title: finding.title,
    summary: finding.summary,
    evidence: finding.evidence,
  }));
}

export function extractFindings(pkg: string, version: string, chunks: SearchChunk[]): Finding[] {
  return extractFindingsFromHits(
    pkg,
    version,
    chunks.flatMap((chunk) => detectFindings(chunk)),
  );
}
