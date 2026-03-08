import { describeCorpusDebug, discoverSourcesFromTarget } from '../discoverSources.js';
import type { DiscoverSourcesOptions } from '../discoverSources.js';
import { extractMarkdownChunks } from '../extractChunks.js';
import { isExactVersion } from '../isExactVersion.js';
import type { PackageTargetInput, ResolvedPackageTarget } from '../packageTarget.js';
import { resolvePackageTarget } from '../packageTarget.js';
import { readCachedFindings, writeCachedFindings } from './cache.js';
import { extractFindings } from './extractFindings.js';
import { rankFindings } from './rankFindings.js';
import type { Finding, FindingKind, MincerResponse } from './types.js';

export function selectFindingsByKind(findings: Finding[], kind: FindingKind): Finding[] {
  return findings.filter((finding) => finding.kind === kind);
}

export async function analyzeFindingsFromTarget(target: ResolvedPackageTarget, options: DiscoverSourcesOptions = {}): Promise<Finding[]> {
  const canCache = target.mode === 'npm' && isExactVersion(target.version);
  if (canCache && options.docsUrl === undefined) {
    const cached = await readCachedFindings(target.package, target.version);
    if (cached !== null) {
      return cached;
    }
  }

  const sources = await discoverSourcesFromTarget(target, options);
  const chunks = sources.flatMap((source) => extractMarkdownChunks(source));
  const findings = rankFindings(extractFindings(target.package, target.version, chunks));

  if (canCache && options.docsUrl === undefined) {
    await writeCachedFindings(target.package, target.version, findings);
  }

  return findings;
}

export async function analyzeFindingsWithTarget(input: PackageTargetInput): Promise<Finding[]> {
  return analyzeFindingsFromTarget(await resolvePackageTarget(input), { docsUrl: input.docs_url });
}

export async function analyzeFindings(pkg: string, version: string): Promise<Finding[]> {
  return analyzeFindingsFromTarget({ mode: 'npm', package: pkg, version });
}

export async function analyzeFindingsByKindFromTarget(target: ResolvedPackageTarget, kind: FindingKind, limit = 10, options: DiscoverSourcesOptions = {}): Promise<MincerResponse> {
  const findings = await analyzeFindingsFromTarget(target, options);
  const debug = target.mode === 'local'
    ? (() => discoverSourcesFromTarget(target, options).then((sources) => describeCorpusDebug(target, sources)))()
    : undefined;
  return {
    package: target.package,
    version: target.version,
    kind,
    findings: selectFindingsByKind(findings, kind).slice(0, Math.max(1, limit)),
    debug: debug === undefined ? undefined : await debug,
  };
}

export async function analyzeFindingsByKindWithTarget(input: PackageTargetInput, kind: FindingKind, limit = 10): Promise<MincerResponse> {
  return analyzeFindingsByKindFromTarget(await resolvePackageTarget(input), kind, limit, { docsUrl: input.docs_url });
}

export async function analyzeFindingsByKind(pkg: string, version: string, kind: FindingKind, limit = 10): Promise<MincerResponse> {
  return analyzeFindingsByKindFromTarget({ mode: 'npm', package: pkg, version }, kind, limit);
}
