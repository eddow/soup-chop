import { readdir, readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';

const IGNORED_WORKSPACE_DIRS = new Set(['.git', '.windsurf', 'dist', 'dist-test', 'node_modules', 'sandbox']);

interface PackageJsonLike {
  name?: unknown;
  version?: unknown;
}

export interface PackageTargetInput {
  docs_url?: string;
  package?: string;
  version?: string;
  local_path?: string;
  workspace_path?: string;
}

export interface RemotePackageTarget {
  mode: 'npm';
  package: string;
  version: string;
}

export interface LocalPackageTarget {
  mode: 'local';
  package: string;
  version: string;
  packageRoot: string;
  workspaceRoot?: string;
}

export type ResolvedPackageTarget = RemotePackageTarget | LocalPackageTarget;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizePackageRoot(path: string): string {
  const resolved = resolve(path);
  return basename(resolved) === 'package.json' ? dirname(resolved) : resolved;
}

async function readPackageJson(packageRoot: string): Promise<PackageJsonLike> {
  const raw = await readFile(resolve(packageRoot, 'package.json'), 'utf-8');
  return JSON.parse(raw) as PackageJsonLike;
}

async function readLocalPackageTarget(packageRoot: string, input: PackageTargetInput, workspaceRoot?: string): Promise<LocalPackageTarget> {
  const metadata = await readPackageJson(packageRoot);
  const packageName = isNonEmptyString(metadata.name) ? metadata.name : input.package ?? basename(packageRoot);
  const version = isNonEmptyString(metadata.version) ? metadata.version : 'local';

  if (isNonEmptyString(input.package) && input.package !== packageName) {
    throw new Error(`Local package at ${packageRoot} is named "${packageName}", not "${input.package}"`);
  }

  if (isNonEmptyString(input.version) && input.version !== version) {
    throw new Error(`Local package ${packageName} has version "${version}", not "${input.version}"`);
  }

  return {
    mode: 'local',
    package: packageName,
    version,
    packageRoot,
    ...(workspaceRoot === undefined ? {} : { workspaceRoot }),
  };
}

async function collectWorkspacePackageRoots(workspaceRoot: string, requestedPackage: string): Promise<string[]> {
  const matches: string[] = [];

  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    const packageJson = entries.find((entry) => entry.isFile() && entry.name === 'package.json');
    if (packageJson) {
      try {
        const metadata = await readPackageJson(directory);
        if (metadata.name === requestedPackage) {
          matches.push(directory);
        }
      } catch {
      }
    }

    await Promise.all(entries.map(async (entry) => {
      if (!entry.isDirectory()) {
        return;
      }
      if (IGNORED_WORKSPACE_DIRS.has(entry.name)) {
        return;
      }
      await visit(resolve(directory, entry.name));
    }));
  }

  await visit(workspaceRoot);
  matches.sort((left, right) => left.localeCompare(right));
  return matches;
}

export function isLocalPackageTarget(target: ResolvedPackageTarget): target is LocalPackageTarget {
  return target.mode === 'local';
}

export async function resolvePackageTarget(input: PackageTargetInput): Promise<ResolvedPackageTarget> {
  const hasLocalPath = isNonEmptyString(input.local_path);
  const hasWorkspacePath = isNonEmptyString(input.workspace_path);
  const hasPackage = isNonEmptyString(input.package);
  const hasVersion = isNonEmptyString(input.version);

  if (hasLocalPath && hasWorkspacePath) {
    throw new Error('Use either "local_path" or "workspace_path", not both');
  }

  if (hasLocalPath) {
    return readLocalPackageTarget(normalizePackageRoot(input.local_path!), input);
  }

  if (hasWorkspacePath) {
    if (!hasPackage) {
      throw new Error('"package" is required when using "workspace_path"');
    }
    const workspaceRoot = resolve(input.workspace_path!);
    const matches = await collectWorkspacePackageRoots(workspaceRoot, input.package!);
    if (matches.length === 0) {
      throw new Error(`Could not find package "${input.package}" under workspace ${workspaceRoot}`);
    }
    if (matches.length > 1) {
      throw new Error(`Found multiple workspace packages named "${input.package}": ${matches.join(', ')}`);
    }
    return readLocalPackageTarget(matches[0], input, workspaceRoot);
  }

  if (!hasPackage || !hasVersion) {
    throw new Error('Remote package usage requires both "package" and "version"');
  }

  return {
    mode: 'npm',
    package: input.package!,
    version: input.version!,
  };
}
