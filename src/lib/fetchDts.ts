import { readCached, writeCache } from './cache.js';
import { posix, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { isExactVersion } from './isExactVersion.js';
import type { RemotePackageTarget, ResolvedPackageTarget } from './packageTarget.js';

const UNPKG_BASE = 'https://unpkg.com';

const EXPORT_FROM_RE_SOURCE = '^export\\s+(?:\\*|\\{[^}]*\\})\\s+from\\s+[\'\"]([^\'\"]+)[\'\"]';
const IMPORT_STAR_RE_SOURCE = '^import\\s+\\*\\s+as\\s+\\w+\\s+from\\s+[\'\"]([^\'\"]+)[\'\"]';

function createSpecifierRegexes(): RegExp[] {
  return [
    new RegExp(EXPORT_FROM_RE_SOURCE, 'gm'),
    new RegExp(IMPORT_STAR_RE_SOURCE, 'gm'),
  ];
}

async function fetchText(url: string, cacheKey: [string, string, string] | null): Promise<string> {
  if (cacheKey) {
    const cached = await readCached(...cacheKey);
    if (cached !== null) return cached;
  }

  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText} — ${url}`);

  const content = await res.text();
  if (cacheKey) {
    await writeCache(...cacheKey, content);
  }
  return content;
}

async function readPackageJsonFromTarget(target: ResolvedPackageTarget): Promise<Record<string, unknown>> {
  if (target.mode === 'npm') {
    const cacheVersion = isExactVersion(target.version) ? target.version : null;
    const pkgJsonUrl = `${UNPKG_BASE}/${target.package}@${target.version}/package.json`;
    const raw = await fetchText(pkgJsonUrl, cacheVersion ? [target.package, cacheVersion, 'package.json'] : null);
    return JSON.parse(raw) as Record<string, unknown>;
  }

  const raw = await readFile(resolve(target.packageRoot, 'package.json'), 'utf-8');
  const meta = JSON.parse(raw) as Record<string, unknown>;
  return meta;
}

async function resolveTypesPath(target: ResolvedPackageTarget): Promise<string> {
  const meta = await readPackageJsonFromTarget(target);
  const typesField = (meta['types'] ?? meta['typings']) as string | undefined;
  if (!typesField) throw new Error(`Package ${target.package}@${target.version} does not declare a "types" or "typings" field`);

  return typesField.startsWith('./') ? typesField.slice(2) : typesField;
}

export function resolveRelativePath(currentFile: string, specifier: string): string {
  const dir = posix.dirname(currentFile);
  return posix.normalize(posix.join(dir, specifier));
}

export function normalizeToDts(path: string): string {
  if (path.endsWith('.d.ts'))  return path;
  if (path.endsWith('.d.cts')) return path;
  if (path.endsWith('.d.mts')) return path;
  if (path.endsWith('.cjs'))   return path.slice(0, -4) + '.d.cts';
  if (path.endsWith('.mjs'))   return path.slice(0, -4) + '.d.mts';
  if (path.endsWith('.js'))    return path.slice(0, -3) + '.d.ts';
  if (path.endsWith('.ts'))    return path;
  if (path.endsWith('.cts'))   return path;
  if (path.endsWith('.mts'))   return path;
  return path + '.d.ts';
}

export function candidateDtsPaths(filePath: string): string[] {
  const normalized = normalizeToDts(filePath);
  const candidates = [normalized];
  if (!/\.(?:d\.ts|d\.cts|d\.mts|ts|cts|mts)$/.test(filePath) && !/\.(?:js|cjs|mjs)$/.test(filePath)) {
    candidates.push(posix.join(filePath, 'index.d.ts'));
    candidates.push(posix.join(filePath, 'index.d.cts'));
    candidates.push(posix.join(filePath, 'index.d.mts'));
  }
  return [...new Set(candidates)];
}

async function collectDts(
  target: ResolvedPackageTarget,
  cacheVersion: string | null,
  filePath: string,
  visited: Set<string>,
  chunks: string[],
): Promise<void> {
  let resolvedPath: string | null = null;
  let content: string | null = null;

  for (const candidate of candidateDtsPaths(filePath)) {
    if (visited.has(candidate)) return;

    try {
      content = target.mode === 'npm'
        ? await fetchText(
            `${UNPKG_BASE}/${target.package}@${target.version}/${candidate}`,
            cacheVersion ? [target.package, cacheVersion, `dts__${candidate.replace(/\//g, '__')}`] : null,
          )
        : await readFile(resolve(target.packageRoot, candidate), 'utf-8');
      resolvedPath = candidate;
      break;
    } catch {
      continue;
    }
  }

  if (!resolvedPath || content === null) return;
  visited.add(resolvedPath);

  chunks.push(content);

  const specifiers = new Set<string>();
  for (const re of createSpecifierRegexes()) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      const spec = m[1];
      if (spec.startsWith('.')) specifiers.add(spec);
    }
  }

  await Promise.all(
    [...specifiers].map((spec) => {
      const resolved = resolveRelativePath(resolvedPath, spec);
      return collectDts(target, cacheVersion, resolved, visited, chunks);
    }),
  );
}

export async function fetchDtsFromTarget(target: ResolvedPackageTarget): Promise<string> {
  const typesPath = await resolveTypesPath(target);
  const cacheVersion = target.mode === 'npm' && isExactVersion(target.version) ? target.version : null;
  const visited = new Set<string>();
  const chunks: string[] = [];
  await collectDts(target, cacheVersion, typesPath, visited, chunks);
  return chunks.join('\n');
}

export async function fetchDts(pkg: string, version: string): Promise<string> {
  return fetchDtsFromTarget({ mode: 'npm', package: pkg, version });
}
