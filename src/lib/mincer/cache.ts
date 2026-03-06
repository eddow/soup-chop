import { readCached, writeCache } from '../cache.js';
import type { Finding } from './types.js';

const MINCER_CACHE_VERSION = 10;

interface SerializedMincerCache {
  findings: Finding[];
  version: number;
}

function mincerCacheFile(): string {
  return 'mincer-findings.json';
}

export function serializeMincerCache(findings: Finding[]): string {
  const serialized: SerializedMincerCache = {
    findings,
    version: MINCER_CACHE_VERSION,
  };

  return JSON.stringify(serialized);
}

export function deserializeMincerCache(raw: string): Finding[] | null {
  let parsed: SerializedMincerCache;
  try {
    parsed = JSON.parse(raw) as SerializedMincerCache;
  } catch {
    return null;
  }

  if (parsed.version !== MINCER_CACHE_VERSION) {
    return null;
  }

  return parsed.findings;
}

export async function readCachedFindings(pkg: string, version: string): Promise<Finding[] | null> {
  const raw = await readCached(pkg, version, mincerCacheFile());
  if (raw === null) {
    return null;
  }
  return deserializeMincerCache(raw);
}

export async function writeCachedFindings(pkg: string, version: string, findings: Finding[]): Promise<void> {
  await writeCache(pkg, version, mincerCacheFile(), serializeMincerCache(findings));
}
