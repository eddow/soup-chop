import type { RemotePackageTarget, ResolvedPackageTarget } from './packageTarget.js';

export interface SourceFile {
  path: string;
  content: string;
  source: 'local' | 'unpkg' | 'github' | 'gitlab';
}

export interface SourceCodeFetcher {
  listTsFiles(): Promise<string[]>;
  fetchFile(path: string): Promise<string>;
  fetchAll(): Promise<SourceFile[]>;
}

// Local filesystem fetcher
class LocalSourceFetcher implements SourceCodeFetcher {
  constructor(private packageRoot: string) {}

  async listTsFiles(): Promise<string[]> {
    const { readdir } = await import('node:fs/promises');
    const { resolve, relative, posix } = await import('node:path');
    
    const EXCLUDES = new Set(['.git', '.windsurf', 'coverage', 'dist', 'dist-test', 'node_modules', 'sandbox']);
    const files: string[] = [];
    
    const visit = async (directory: string): Promise<void> => {
      const entries = await readdir(directory, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (EXCLUDES.has(entry.name)) continue;
          await visit(resolve(directory, entry.name));
        } else if (entry.isFile() && this.isTsSource(entry.name)) {
          const fullPath = resolve(directory, entry.name);
          const relativePath = posix.normalize(relative(this.packageRoot, fullPath));
          files.push(relativePath);
        }
      }
    };
    
    await visit(this.packageRoot);
    return files.sort();
  }

  private isTsSource(name: string): boolean {
    return /\.(?:ts|tsx|mts|cts)$/i.test(name)
      && !/\.d\.(?:ts|mts|cts)$/i.test(name)
      && !/\.(?:test|spec)\.(?:ts|tsx|mts|cts)$/i.test(name);
  }

  async fetchFile(path: string): Promise<string> {
    const { readFile } = await import('node:fs/promises');
    const { resolve } = await import('node:path');
    return readFile(resolve(this.packageRoot, path), 'utf-8');
  }

  async fetchAll(): Promise<SourceFile[]> {
    const paths = await this.listTsFiles();
    const contents = await Promise.all(paths.map(p => this.fetchFile(p)));
    return paths.map((path, i) => ({
      path,
      content: contents[i]!,
      source: 'local' as const,
    }));
  }
}

// UNPKG fetcher for npm packages
class UnpkgSourceFetcher implements SourceCodeFetcher {
  private baseUrl: string;
  private fileList: string[] | null = null;
  
  constructor(
    private target: RemotePackageTarget,
    private canCache: boolean,
    private fetchImpl: typeof fetch = fetch
  ) {
    this.baseUrl = `https://unpkg.com/${target.package}@${target.version}`;
  }

  async listTsFiles(): Promise<string[]> {
    if (this.fileList !== null) return this.fileList;
    
    const metaUrl = `${this.baseUrl}/?meta`;
    const response = await this.fetchImpl(metaUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch UNPKG meta: ${response.status} ${response.statusText}`);
    }
    
    const meta = await response.json() as { files?: Array<{ path: string }> };
    this.fileList = (meta.files ?? [])
      .map(f => f.path.replace(/^\//, ''))
      .filter(p => this.isTsSource(p))
      .sort();
    
    return this.fileList;
  }

  private isTsSource(path: string): boolean {
    return /\.(?:ts|tsx|mts|cts)$/i.test(path)
      && !/\.d\.(?:ts|mts|cts)$/i.test(path)
      && !/\.(?:test|spec)\.(?:ts|tsx|mts|cts)$/i.test(path)
      && !path.includes('__tests__/')
      && !path.includes('/test/')
      && !path.includes('/tests/')
      && !path.includes('/node_modules/');
  }

  async fetchFile(path: string): Promise<string> {
    const url = `${this.baseUrl}/${path}`;
    const response = await this.fetchImpl(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }
    return response.text();
  }

  async fetchAll(): Promise<SourceFile[]> {
    const paths = await this.listTsFiles();
    if (paths.length === 0 || paths.length > 500) {
      return [];
    }
    const batchSize = 10;
    const files: SourceFile[] = [];
    
    for (let i = 0; i < paths.length; i += batchSize) {
      const batch = paths.slice(i, i + batchSize);
      const contents = await Promise.all(batch.map(p => this.fetchFile(p)));
      files.push(...batch.map((path, j) => ({
        path,
        content: contents[j]!,
        source: 'unpkg' as const,
      })));
    }
    
    return files;
  }
}

// GitHub source fetcher via raw API
class GitHubSourceFetcher implements SourceCodeFetcher {
  private baseUrl: string;
  private apiUrl: string;
  
  constructor(
    repoUrl: string,
    private ref: string | undefined,
    private fetchImpl: typeof fetch = fetch
  ) {
    const { owner, repo } = this.parseGitHubUrl(repoUrl);
    const resolvedRef = ref ?? 'HEAD';
    this.baseUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${resolvedRef}`;
    this.apiUrl = `https://api.github.com/repos/${owner}/${repo}`;
  }

  private parseGitHubUrl(url: string): { owner: string; repo: string } {
    const patterns = [
      /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?(?:\/tree\/[^/]+)?(?:\/blob\/[^/]+)?$/,
      /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?$/,
    ];
    
    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) {
        return { owner: match[1]!, repo: match[2]! };
      }
    }
    throw new Error(`Invalid GitHub URL: ${url}`);
  }

  async listTsFiles(): Promise<string[]> {
    const treeUrl = `${this.apiUrl}/git/trees/${this.ref ?? 'HEAD'}?recursive=1`;
    const response = await this.fetchImpl(treeUrl, {
      headers: {
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'soup-chop',
      },
    });
    
    if (!response.ok) {
      return this.listTsFilesShallow();
    }
    
    const data = await response.json() as { tree: Array<{ path: string; type: string }> };
    return data.tree
      .filter(entry => entry.type === 'blob' && this.isTsSource(entry.path))
      .map(entry => entry.path)
      .sort();
  }

  private async listTsFilesShallow(): Promise<string[]> {
    const treeUrl = `${this.apiUrl}/git/trees/${this.ref ?? 'HEAD'}`;
    const response = await this.fetchImpl(treeUrl, {
      headers: {
        'Accept': 'application/vnd.github.v3+json',
        'User-Agent': 'soup-chop',
      },
    });
    
    if (!response.ok) {
      throw new Error(`GitHub API error: ${response.status} ${response.statusText}`);
    }
    
    const data = await response.json() as { tree: Array<{ path: string; type: string }> };
    return data.tree
      .filter(entry => entry.type === 'blob' && this.isTsSource(entry.path))
      .map(entry => entry.path);
  }

  private isTsSource(path: string): boolean {
    return /\.(?:ts|tsx|mts|cts)$/i.test(path)
      && !/\.d\.(?:ts|mts|cts)$/i.test(path)
      && !/\.(?:test|spec)\.(?:ts|tsx|mts|cts)$/i.test(path)
      && !path.includes('__tests__/')
      && !path.includes('/test/')
      && !path.includes('/tests/')
      && !path.includes('/node_modules/');
  }

  async fetchFile(path: string): Promise<string> {
    const url = `${this.baseUrl}/${path}`;
    const response = await this.fetchImpl(url, {
      headers: { 'User-Agent': 'soup-chop' },
    });
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }
    return response.text();
  }

  async fetchAll(): Promise<SourceFile[]> {
    const paths = await this.listTsFiles();
    if (paths.length === 0 || paths.length > 500) {
      return [];
    }
    
    const batchSize = 10;
    const files: SourceFile[] = [];
    
    for (let i = 0; i < paths.length; i += batchSize) {
      const batch = paths.slice(i, i + batchSize);
      const contents = await Promise.all(batch.map(p => this.fetchFile(p)));
      files.push(...batch.map((path, j) => ({
        path,
        content: contents[j]!,
        source: 'github' as const,
      })));
    }
    
    return files;
  }
}

// GitLab source fetcher via API
class GitLabSourceFetcher implements SourceCodeFetcher {
  private apiUrl: string;
  private project: string;
  private resolvedRef: string;
  
  constructor(
    repoUrl: string,
    ref: string | undefined,
    private fetchImpl: typeof fetch = fetch
  ) {
    const { project } = this.parseGitLabUrl(repoUrl);
    this.project = encodeURIComponent(project);
    this.resolvedRef = ref ?? 'HEAD';
    this.apiUrl = `https://gitlab.com/api/v4/projects/${this.project}`;
  }

  private parseGitLabUrl(url: string): { project: string } {
    const match = url.match(/gitlab\.com[/:](.+?)(?:\.git)?$/);
    if (!match) {
      throw new Error(`Invalid GitLab URL: ${url}`);
    }
    return { project: match[1]! };
  }

  async listTsFiles(): Promise<string[]> {
    const treeUrl = `${this.apiUrl}/repository/tree?recursive=true&per_page=100&ref=${this.resolvedRef}`;
    const response = await this.fetchImpl(treeUrl);
    
    if (!response.ok) {
      throw new Error(`GitLab API error: ${response.status} ${response.statusText}`);
    }
    
    const data = await response.json() as Array<{ path: string; type: string }>;
    return data
      .filter(entry => entry.type === 'blob' && this.isTsSource(entry.path))
      .map(entry => entry.path)
      .sort();
  }

  private isTsSource(path: string): boolean {
    return /\.(?:ts|tsx|mts|cts)$/i.test(path)
      && !/\.d\.(?:ts|mts|cts)$/i.test(path)
      && !/\.(?:test|spec)\.(?:ts|tsx|mts|cts)$/i.test(path)
      && !path.includes('__tests__/')
      && !path.includes('/test/')
      && !path.includes('/tests/')
      && !path.includes('/node_modules/');
  }

  async fetchFile(path: string): Promise<string> {
    const url = `${this.apiUrl}/repository/files/${encodeURIComponent(path)}/raw?ref=${this.resolvedRef}`;
    const response = await this.fetchImpl(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }
    return response.text();
  }

  async fetchAll(): Promise<SourceFile[]> {
    const paths = await this.listTsFiles();
    if (paths.length === 0 || paths.length > 500) {
      return [];
    }
    
    const batchSize = 10;
    const files: SourceFile[] = [];
    
    for (let i = 0; i < paths.length; i += batchSize) {
      const batch = paths.slice(i, i + batchSize);
      const contents = await Promise.all(batch.map(p => this.fetchFile(p)));
      files.push(...batch.map((path, j) => ({
        path,
        content: contents[j]!,
        source: 'gitlab' as const,
      })));
    }
    
    return files;
  }
}

// Factory to create appropriate fetcher
export interface CreateSourceFetcherOptions {
  type: 'local' | 'unpkg' | 'github' | 'gitlab';
  target?: ResolvedPackageTarget;
  localPath?: string;
  repoUrl?: string;
  ref?: string;
  canCache?: boolean;
  fetchImpl?: typeof fetch;
}

export function createSourceFetcher(options: CreateSourceFetcherOptions): SourceCodeFetcher {
  const fetchImpl = options.fetchImpl ?? fetch;
  
  switch (options.type) {
    case 'local': {
      if (!options.localPath) throw new Error('localPath required for local fetcher');
      return new LocalSourceFetcher(options.localPath);
    }
    case 'unpkg': {
      if (!options.target || options.target.mode !== 'npm') {
        throw new Error('npm target required for unpkg fetcher');
      }
      return new UnpkgSourceFetcher(options.target, options.canCache ?? false, fetchImpl);
    }
    case 'github': {
      if (!options.repoUrl) throw new Error('repoUrl required for GitHub fetcher');
      return new GitHubSourceFetcher(options.repoUrl, options.ref, fetchImpl);
    }
    case 'gitlab': {
      if (!options.repoUrl) throw new Error('repoUrl required for GitLab fetcher');
      return new GitLabSourceFetcher(options.repoUrl, options.ref, fetchImpl);
    }
    default:
      throw new Error(`Unsupported source type: ${options.type}`);
  }
}

// Try to discover the best source for a target
export async function discoverSourceCodeFetcher(
  target: ResolvedPackageTarget,
  packageJson: { repository?: unknown },
  options?: { canCache?: boolean; fetchImpl?: typeof fetch; preferGit?: boolean }
): Promise<SourceCodeFetcher | null> {
  const { canCache = false, fetchImpl = fetch, preferGit = false } = options ?? {};
  
  // Extract repository URL
  const repoUrl = extractRepositoryUrl(packageJson.repository);
  
  // Priority order depends on preference
  const sources: Array<{ type: 'local' | 'unpkg' | 'github' | 'gitlab'; details: Partial<CreateSourceFetcherOptions> }> = [];
  
  if (target.mode === 'npm') {
    if (preferGit && repoUrl) {
      // Prefer git sources
      if (repoUrl.includes('github.com')) {
        sources.push({ type: 'github', details: { repoUrl } });
      } else if (repoUrl.includes('gitlab.com')) {
        sources.push({ type: 'gitlab', details: { repoUrl } });
      }
      sources.push({ type: 'unpkg', details: { target, canCache } });
    } else {
      // Default: prefer unpkg (faster, more reliable)
      sources.push({ type: 'unpkg', details: { target, canCache } });
      if (repoUrl) {
        if (repoUrl.includes('github.com')) {
          sources.push({ type: 'github', details: { repoUrl } });
        } else if (repoUrl.includes('gitlab.com')) {
          sources.push({ type: 'gitlab', details: { repoUrl } });
        }
      }
    }
  } else if (target.mode === 'local') {
    sources.push({ type: 'local', details: { localPath: target.packageRoot } });
    if (repoUrl) {
      if (repoUrl.includes('github.com')) {
        sources.push({ type: 'github', details: { repoUrl } });
      } else if (repoUrl.includes('gitlab.com')) {
        sources.push({ type: 'gitlab', details: { repoUrl } });
      }
    }
  }
  
  // Try each source until one works
  for (const source of sources) {
    try {
      const fetcher = createSourceFetcher({
        type: source.type,
        fetchImpl,
        ...source.details,
      } as CreateSourceFetcherOptions);
      
      // Test by listing files
      const files = await fetcher.listTsFiles();
      if (files.length > 0) {
        return fetcher;
      }
    } catch {
      // Continue to next source
    }
  }
  
  return null;
}

function extractRepositoryUrl(repository: unknown): string | null {
  if (typeof repository === 'string' && repository.trim()) {
    return repository.trim();
  }
  if (typeof repository === 'object' && repository && 'url' in repository && typeof repository.url === 'string') {
    return repository.url.trim();
  }
  return null;
}
