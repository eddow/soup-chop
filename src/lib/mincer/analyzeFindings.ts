import { discoverSources } from '../discoverSources.js';
import { extractMarkdownChunks } from '../extractChunks.js';
import { isExactVersion } from '../isExactVersion.js';
import { readCachedFindings, writeCachedFindings } from './cache.js';
import { extractFindings } from './extractFindings.js';
import { rankFindings } from './rankFindings.js';
import type { Finding, FindingKind, MincerResponse } from './types.js';

export function selectFindingsByKind(findings: Finding[], kind: FindingKind): Finding[] {
  return findings.filter((finding) => finding.kind === kind);
}

export async function analyzeFindings(pkg: string, version: string): Promise<Finding[]> {
  const canCache = isExactVersion(version);
  if (canCache) {
    const cached = await readCachedFindings(pkg, version);
    if (cached !== null) {
      return cached;
    }
  }

  const sources = await discoverSources(pkg, version);
  const chunks = sources.flatMap((source) => extractMarkdownChunks(source));
  const findings = rankFindings(extractFindings(pkg, version, chunks));

  if (canCache) {
    await writeCachedFindings(pkg, version, findings);
  }

  return findings;
}

export async function analyzeFindingsByKind(pkg: string, version: string, kind: FindingKind, limit = 10): Promise<MincerResponse> {
  const findings = await analyzeFindings(pkg, version);
  return {
    package: pkg,
    version,
    kind,
    findings: selectFindingsByKind(findings, kind).slice(0, Math.max(1, limit)),
  };
}
