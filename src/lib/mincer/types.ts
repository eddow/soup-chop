import type { CorpusDebugMetadata, SearchSourceKind } from '../types.js';

export type FindingKind = 'traps' | 'performance' | 'deprecations' | 'constraints' | 'security';

export type Severity = 'critical' | 'warning' | 'info';

export type Confidence = 'high' | 'medium' | 'low';

export interface Evidence {
  sourceId: string;
  sourceKind: SearchSourceKind;
  sourceTitle: string;
  origin: string;
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
  detectors: string[];
}

export interface Finding {
  package: string;
  version: string;
  kind: FindingKind;
  severity: Severity;
  confidence: Confidence;
  title: string;
  summary: string;
  evidence: Evidence[];
}

export interface DetectorHit {
  detector: string;
  kind: FindingKind;
  severity: Severity;
  confidence: Confidence;
  title: string;
  sourceId: string;
  sourceKind: SearchSourceKind;
  sourceTitle: string;
  origin: string;
  path: string;
  startLine: number;
  endLine: number;
  snippet: string;
}

export interface MincerResponse {
  package: string;
  version: string;
  kind: FindingKind;
  findings: Finding[];
  debug?: CorpusDebugMetadata;
}
