import { extractToc } from './extractToc.js';
import { sliceLines } from './getTopic.js';
import { isExactVersion } from './isExactVersion.js';
import type { TocEntry } from './types.js';

export interface TocDiff {
  added: TocEntry[];
  removed: TocEntry[];
  unchanged: TocEntry[];
}

export interface ChangelogEntry {
  content: string;
  endLine: number;
  path: string;
  startLine: number;
  title: string;
  version: string;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

function parseSemver(version: string): ParsedSemver | null {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (match === null) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] === undefined ? [] : match[4].split('.'),
  };
}

function compareIdentifier(left: string, right: string): number {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) {
    return Number(left) - Number(right);
  }
  if (leftNumeric) {
    return -1;
  }
  if (rightNumeric) {
    return 1;
  }
  return left.localeCompare(right);
}

export function compareSemver(left: string, right: string): number {
  const parsedLeft = parseSemver(left);
  const parsedRight = parseSemver(right);
  if (parsedLeft === null || parsedRight === null) {
    return left.localeCompare(right, undefined, { numeric: true });
  }
  if (parsedLeft.major !== parsedRight.major) {
    return parsedLeft.major - parsedRight.major;
  }
  if (parsedLeft.minor !== parsedRight.minor) {
    return parsedLeft.minor - parsedRight.minor;
  }
  if (parsedLeft.patch !== parsedRight.patch) {
    return parsedLeft.patch - parsedRight.patch;
  }
  if (parsedLeft.prerelease.length === 0 && parsedRight.prerelease.length === 0) {
    return 0;
  }
  if (parsedLeft.prerelease.length === 0) {
    return 1;
  }
  if (parsedRight.prerelease.length === 0) {
    return -1;
  }
  const length = Math.max(parsedLeft.prerelease.length, parsedRight.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const leftIdentifier = parsedLeft.prerelease[index];
    const rightIdentifier = parsedRight.prerelease[index];
    if (leftIdentifier === undefined) {
      return -1;
    }
    if (rightIdentifier === undefined) {
      return 1;
    }
    const comparison = compareIdentifier(leftIdentifier, rightIdentifier);
    if (comparison !== 0) {
      return comparison;
    }
  }
  return 0;
}

function extractVersionFromHeading(title: string): string | null {
  const match = title.match(/(?:^|[^0-9A-Za-z])v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)(?:$|[^0-9A-Za-z])/);
  return match?.[1] ?? null;
}

export function extractChangelogRange(markdown: string, vOld: string, vNew: string): ChangelogEntry[] {
  if (!isExactVersion(vOld) || !isExactVersion(vNew)) {
    return [];
  }

  return extractToc(markdown)
    .map((entry) => {
      const version = extractVersionFromHeading(entry.title);
      if (version === null) {
        return null;
      }
      if (compareSemver(version, vOld) <= 0 || compareSemver(version, vNew) > 0) {
        return null;
      }
      return {
        content: sliceLines(markdown, entry),
        endLine: entry.endLine,
        path: entry.path,
        startLine: entry.startLine,
        title: entry.title,
        version,
      } satisfies ChangelogEntry;
    })
    .filter((entry): entry is ChangelogEntry => entry !== null);
}

export function compareTocs(oldMd: string, newMd: string): TocDiff {
  const oldEntries = extractToc(oldMd);
  const newEntries = extractToc(newMd);

  const oldPaths = new Set(oldEntries.map((e) => e.path));
  const newPaths = new Set(newEntries.map((e) => e.path));

  return {
    added:     newEntries.filter((e) => !oldPaths.has(e.path)),
    removed:   oldEntries.filter((e) => !newPaths.has(e.path)),
    unchanged: newEntries.filter((e) =>  oldPaths.has(e.path)),
  };
}
