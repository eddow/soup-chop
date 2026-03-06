import type { SearchChunk } from '../types.js';
import { getProfile, listProfiles } from './profiles.js';
import type { DetectorHit, FindingKind } from './types.js';

function isFenceLine(line: string): boolean {
  return /^\s*(?:```|~~~)/.test(line);
}

function isCodeLikeLine(trimmed: string): boolean {
  return /^['"`][^'"`]+['"`]\s*:/.test(trimmed)
    || /^(?:export|import|const|let|var|function|class|interface|type)\b/.test(trimmed)
    || /=>/.test(trimmed)
    || /^[A-Za-z_$][\w$]*\s*:\s*(?:true|false|null|undefined|['"`[{\d-])/.test(trimmed);
}

function collectRuleHits(chunk: SearchChunk, kind: FindingKind): DetectorHit[] {
  const { rules } = getProfile(kind);
  let insideCodeFence = false;
  return chunk.content
    .split('\n')
    .flatMap((line, index) => {
      if (isFenceLine(line)) {
        insideCodeFence = !insideCodeFence;
        return [];
      }

      const trimmed = line.trim();
      if (insideCodeFence || trimmed.length === 0 || isCodeLikeLine(trimmed)) {
        return [];
      }

      return rules
        .filter((rule) => rule.pattern.test(line))
        .map((rule) => ({
          detector: rule.detector,
          kind: rule.kind,
          severity: rule.severity,
          confidence: rule.confidence,
          title: rule.title,
          sourceId: chunk.sourceId,
          sourceKind: chunk.sourceKind,
          sourceTitle: chunk.sourceTitle,
          origin: chunk.origin,
          path: chunk.path,
          startLine: chunk.startLine + index,
          endLine: chunk.startLine + index,
          snippet: trimmed,
        } satisfies DetectorHit));
    });
}

export function detectTraps(chunk: SearchChunk): DetectorHit[] {
  return collectRuleHits(chunk, 'traps');
}

export function detectPerformanceNotes(chunk: SearchChunk): DetectorHit[] {
  return collectRuleHits(chunk, 'performance');
}

export function detectDeprecations(chunk: SearchChunk): DetectorHit[] {
  return collectRuleHits(chunk, 'deprecations');
}

export function detectConstraints(chunk: SearchChunk): DetectorHit[] {
  return collectRuleHits(chunk, 'constraints');
}

export function detectSecurityNotes(chunk: SearchChunk): DetectorHit[] {
  return collectRuleHits(chunk, 'security');
}

export function detectFindingsByKind(chunk: SearchChunk, kind: FindingKind): DetectorHit[] {
  return collectRuleHits(chunk, kind).sort((left, right) => {
    if (left.startLine !== right.startLine) {
      return left.startLine - right.startLine;
    }
    return left.detector.localeCompare(right.detector);
  });
}

export function detectFindings(chunk: SearchChunk): DetectorHit[] {
  return listProfiles().flatMap((profile) => detectFindingsByKind(chunk, profile.kind)).sort((left, right) => {
    if (left.startLine !== right.startLine) {
      return left.startLine - right.startLine;
    }
    if (left.kind !== right.kind) {
      return left.kind.localeCompare(right.kind);
    }
    return left.detector.localeCompare(right.detector);
  });
}
