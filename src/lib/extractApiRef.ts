export interface ApiEntry {
  name: string;
  kinds: ApiKind[];
}

export type ApiKind = 'function' | 'class' | 'interface' | 'type' | 'const' | 'enum';

export interface ApiRef {
  package: string;
  version: string;
  entries: ApiEntry[];
}

const PATTERNS: { kind: ApiKind; re: RegExp }[] = [
  { kind: 'function',  re: /^export\s+(?:declare\s+)?function\s+(\w+)[^;{]*/gm },
  { kind: 'class',     re: /^export\s+(?:declare\s+)?(?:abstract\s+)?class\s+(\w+)[^{]*/gm },
  { kind: 'interface', re: /^export\s+(?:declare\s+)?interface\s+(\w+)[^{]*/gm },
  { kind: 'type',      re: /^export\s+(?:declare\s+)?type\s+(\w+)\s*(?:<[^=]*>)?\s*=[^;]*/gm },
  { kind: 'const',     re: /^export\s+(?:declare\s+)?const\s+(\w+)\s*:[^;]*/gm },
  { kind: 'enum',      re: /^export\s+(?:declare\s+)?(?:const\s+)?enum\s+(\w+)/gm },
];

export function extractApiRef(dts: string, pkg: string, version: string): ApiRef {
  const grouped = new Map<string, Set<ApiKind>>();

  for (const { kind, re } of PATTERNS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(dts)) !== null) {
      const name = m[1];
      const kinds = grouped.get(name) ?? new Set<ApiKind>();
      kinds.add(kind);
      grouped.set(name, kinds);
    }
  }

  const entries: ApiEntry[] = [...grouped.entries()].map(([name, kinds]) => ({
    name,
    kinds: [...kinds].sort(),
  }));

  entries.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  return { package: pkg, version, entries };
}

function collectMatches(dts: string, pattern: RegExp): string[] {
  pattern.lastIndex = 0;
  const matches: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(dts)) !== null) {
    matches.push(match[0].trim());
  }
  return matches;
}

function blockPattern(prefix: string, name: string): RegExp {
  return new RegExp(`^export\\s+(?:declare\\s+)?${prefix}\\s+${name}(?:[^\\n{]*)\\{[\\s\\S]*?^\\}`, 'gm');
}

function linePattern(prefix: string, name: string): RegExp {
  return new RegExp(`^export\\s+(?:declare\\s+)?${prefix}\\s+${name}[^;]*;`, 'gm');
}

export function extractDeclaration(dts: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const declarations = [
    ...collectMatches(dts, blockPattern('(?:abstract\\s+)?class', escaped)),
    ...collectMatches(dts, blockPattern('interface', escaped)),
    ...collectMatches(dts, blockPattern('(?:const\\s+)?enum', escaped)),
    ...collectMatches(dts, linePattern('function', escaped)),
    ...collectMatches(dts, linePattern('type', escaped)),
    ...collectMatches(dts, linePattern('const', escaped)),
  ];

  const unique = [...new Set(declarations)];
  if (unique.length === 0) {
    throw new Error(`Declaration not found: "${name}"`);
  }

  return unique.join('\n\n');
}
