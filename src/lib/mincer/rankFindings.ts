import { hasSectionSignal } from './profiles.js';
import type { Confidence, Finding, Severity } from './types.js';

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

function sectionSignalScore(finding: Finding): number {
  return finding.evidence.some((evidence) => hasSectionSignal(finding.kind, evidence.path)) ? 1 : 0;
}

function isHeadingOnlySnippet(snippet: string): boolean {
  return /^#{1,6}\s+/.test(snippet)
    || /^>\s*\[!(?:WARNING|IMPORTANT)\]\s*$/i.test(snippet)
    || /^\*\*Important Note:?\*\*$/i.test(snippet)
    || /^Important notes? about .+:$/i.test(snippet)
    || /^Important notes?$/i.test(snippet);
}

function headingOnlyScore(finding: Finding): number {
  return finding.evidence.every((evidence) => isHeadingOnlySnippet(evidence.snippet)) ? 1 : 0;
}

function operationalRiskScore(finding: Finding): number {
  return finding.evidence.some((evidence) => evidence.detectors.includes('trap.operational_risk')) ? 1 : 0;
}

export function rankFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((left, right) => {
    if (SEVERITY_RANK[right.severity] !== SEVERITY_RANK[left.severity]) {
      return SEVERITY_RANK[right.severity] - SEVERITY_RANK[left.severity];
    }
    if (CONFIDENCE_RANK[right.confidence] !== CONFIDENCE_RANK[left.confidence]) {
      return CONFIDENCE_RANK[right.confidence] - CONFIDENCE_RANK[left.confidence];
    }
    if (operationalRiskScore(right) !== operationalRiskScore(left)) {
      return operationalRiskScore(right) - operationalRiskScore(left);
    }
    if (headingOnlyScore(left) !== headingOnlyScore(right)) {
      return headingOnlyScore(left) - headingOnlyScore(right);
    }
    if (sectionSignalScore(right) !== sectionSignalScore(left)) {
      return sectionSignalScore(right) - sectionSignalScore(left);
    }
    const leftEvidence = left.evidence[0];
    const rightEvidence = right.evidence[0];
    if (leftEvidence !== undefined && rightEvidence !== undefined) {
      if (leftEvidence.origin !== rightEvidence.origin) {
        return leftEvidence.origin.localeCompare(rightEvidence.origin);
      }
      if (leftEvidence.path !== rightEvidence.path) {
        return leftEvidence.path.localeCompare(rightEvidence.path);
      }
      if (leftEvidence.startLine !== rightEvidence.startLine) {
        return leftEvidence.startLine - rightEvidence.startLine;
      }
    }
    if (left.kind !== right.kind) {
      return left.kind.localeCompare(right.kind);
    }
    return left.title.localeCompare(right.title);
  });
}
