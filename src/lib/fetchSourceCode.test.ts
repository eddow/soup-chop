import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import {
  createSourceFetcher,
  discoverSourceCodeFetcher,
  type CreateSourceFetcherOptions,
  type SourceCodeFetcher,
} from './fetchSourceCode.js';

// Mock fetch implementation for testing
function createMockFetch(responses: Map<string, { status: number; body: string }>): typeof fetch {
  return async (input: string | Request | URL) => {
    const url = input.toString();
    const response = responses.get(url);
    if (response) {
      return new Response(response.body, {
        status: response.status,
        statusText: response.status === 200 ? 'OK' : 'Error',
      });
    }
    return new Response('Not Found', { status: 404, statusText: 'Not Found' });
  };
}

describe('createSourceFetcher', () => {
  describe('local fetcher', () => {
    it('throws if localPath is not provided', () => {
      assert.throws(() => {
        createSourceFetcher({ type: 'local' } as CreateSourceFetcherOptions);
      }, /localPath required/);
    });
  });

  describe('unpkg fetcher', () => {
    it('throws if target is not npm mode', () => {
      assert.throws(() => {
        createSourceFetcher({
          type: 'unpkg',
          target: { mode: 'local', package: 'test', version: '1.0.0', packageRoot: '/tmp' },
        } as CreateSourceFetcherOptions);
      }, /npm target required/);
    });
  });

  describe('github fetcher', () => {
    it('throws if repoUrl is not provided', () => {
      assert.throws(() => {
        createSourceFetcher({ type: 'github' } as CreateSourceFetcherOptions);
      }, /repoUrl required/);
    });

    it('parses github.com URLs correctly', async () => {
      const mockResponses = new Map([
        ['https://api.github.com/repos/owner/repo/git/trees/HEAD?recursive=1', {
          status: 200,
          body: JSON.stringify({
            tree: [
              { path: 'src/index.ts', type: 'blob' },
              { path: 'src/utils.ts', type: 'blob' },
              { path: 'README.md', type: 'blob' },
            ],
          }),
        }],
        ['https://raw.githubusercontent.com/owner/repo/HEAD/src/index.ts', {
          status: 200,
          body: 'export function hello() { return "world"; }',
        }],
        ['https://raw.githubusercontent.com/owner/repo/HEAD/src/utils.ts', {
          status: 200,
          body: 'export const PI = 3.14;',
        }],
      ]);

      const fetcher = createSourceFetcher({
        type: 'github',
        repoUrl: 'https://github.com/owner/repo',
        fetchImpl: createMockFetch(mockResponses),
      });

      const files = await fetcher.fetchAll();
      assert.equal(files.length, 2);
      assert.ok(files.some(f => f.path === 'src/index.ts'));
      assert.ok(files.some(f => f.path === 'src/utils.ts'));
      assert.ok(files.every(f => f.source === 'github'));
    });

    it('handles API errors gracefully', async () => {
      const mockResponses = new Map([
        ['https://api.github.com/repos/owner/repo/git/trees/HEAD?recursive=1', {
          status: 403,
          body: 'API rate limit exceeded',
        }],
        ['https://api.github.com/repos/owner/repo/git/trees/HEAD', {
          status: 403,
          body: 'API rate limit exceeded',
        }],
      ]);

      const fetcher = createSourceFetcher({
        type: 'github',
        repoUrl: 'https://github.com/owner/repo',
        fetchImpl: createMockFetch(mockResponses),
      });

      await assert.rejects(async () => {
        await fetcher.listTsFiles();
      }, /GitHub API error/);
    });
  });

  describe('gitlab fetcher', () => {
    it('throws if repoUrl is not provided', () => {
      assert.throws(() => {
        createSourceFetcher({ type: 'gitlab' } as CreateSourceFetcherOptions);
      }, /repoUrl required/);
    });

    it('parses gitlab.com URLs correctly', async () => {
      const mockResponses = new Map([
        ['https://gitlab.com/api/v4/projects/owner%2Frepo/repository/tree?recursive=true&per_page=100&ref=HEAD', {
          status: 200,
          body: JSON.stringify([
            { path: 'src/index.ts', type: 'blob' },
            { path: 'src/lib.ts', type: 'blob' },
            { path: 'package.json', type: 'blob' },
          ]),
        }],
        ['https://gitlab.com/api/v4/projects/owner%2Frepo/repository/files/src%2Findex.ts/raw?ref=HEAD', {
          status: 200,
          body: 'export class MyClass {}',
        }],
        ['https://gitlab.com/api/v4/projects/owner%2Frepo/repository/files/src%2Flib.ts/raw?ref=HEAD', {
          status: 200,
          body: 'export const VERSION = "1.0.0";',
        }],
      ]);

      const fetcher = createSourceFetcher({
        type: 'gitlab',
        repoUrl: 'https://gitlab.com/owner/repo',
        fetchImpl: createMockFetch(mockResponses),
      });

      const files = await fetcher.fetchAll();
      assert.equal(files.length, 2);
      assert.ok(files.some(f => f.path === 'src/index.ts'));
      assert.ok(files.some(f => f.path === 'src/lib.ts'));
      assert.ok(files.every(f => f.source === 'gitlab'));
    });
  });
});

describe('discoverSourceCodeFetcher', () => {
  it('returns null when no sources are available', async () => {
    const target = { mode: 'npm' as const, package: 'unknown-pkg', version: '1.0.0' };
    const packageJson = {};
    
    const fetcher = await discoverSourceCodeFetcher(target, packageJson, { canCache: false });
    assert.equal(fetcher, null);
  });

  it('prefers unpkg for npm targets by default', async () => {
    const mockResponses = new Map([
      ['https://unpkg.com/express@4.18.0/?meta', {
        status: 200,
        body: JSON.stringify({
          files: [
            { path: '/index.ts' },
            { path: '/lib/application.ts' },
          ],
        }),
      }],
      ['https://unpkg.com/express@4.18.0/index.ts', {
        status: 200,
        body: 'export class Express {}',
      }],
      ['https://unpkg.com/express@4.18.0/lib/application.ts', {
        status: 200,
        body: 'export class Application {}',
      }],
    ]);

    const target = { mode: 'npm' as const, package: 'express', version: '4.18.0' };
    const packageJson = { repository: 'https://github.com/expressjs/express' };
    
    const fetcher = await discoverSourceCodeFetcher(target, packageJson, {
      canCache: false,
      fetchImpl: createMockFetch(mockResponses),
    });
    
    assert.notEqual(fetcher, null);
    const files = await fetcher!.fetchAll();
    assert.ok(files.length > 0);
    assert.ok(files.every(f => f.source === 'unpkg'));
  });

  it('falls back to git sources when unpkg fails', async () => {
    const mockResponses = new Map([
      // UNPKG fails
      ['https://unpkg.com/some-pkg@1.0.0/?meta', {
        status: 404,
        body: 'Not found',
      }],
      // GitHub works
      ['https://api.github.com/repos/owner/some-pkg/git/trees/HEAD?recursive=1', {
        status: 200,
        body: JSON.stringify({
          tree: [
            { path: 'src/index.ts', type: 'blob' },
          ],
        }),
      }],
      ['https://raw.githubusercontent.com/owner/some-pkg/HEAD/src/index.ts', {
        status: 200,
        body: 'export const foo = 42;',
      }],
    ]);

    const target = { mode: 'npm' as const, package: 'some-pkg', version: '1.0.0' };
    const packageJson = { repository: 'https://github.com/owner/some-pkg' };
    
    const fetcher = await discoverSourceCodeFetcher(target, packageJson, {
      canCache: false,
      fetchImpl: createMockFetch(mockResponses),
    });
    
    assert.notEqual(fetcher, null);
    const files = await fetcher!.fetchAll();
    assert.ok(files.length > 0);
    assert.ok(files.every(f => f.source === 'github'));
  });

  it('prefers git sources when preferGit is true', async () => {
    const mockResponses = new Map([
      // GitHub works
      ['https://api.github.com/repos/owner/express/git/trees/HEAD?recursive=1', {
        status: 200,
        body: JSON.stringify({
          tree: [
            { path: 'src/index.ts', type: 'blob' },
          ],
        }),
      }],
      ['https://raw.githubusercontent.com/owner/express/HEAD/src/index.ts', {
        status: 200,
        body: 'export class Express {}',
      }],
    ]);

    const target = { mode: 'npm' as const, package: 'express', version: '4.18.0' };
    const packageJson = { repository: 'https://github.com/owner/express' };
    
    const fetcher = await discoverSourceCodeFetcher(target, packageJson, {
      canCache: false,
      preferGit: true,
      fetchImpl: createMockFetch(mockResponses),
    });
    
    assert.notEqual(fetcher, null);
    const files = await fetcher!.fetchAll();
    assert.ok(files.length > 0);
    assert.ok(files.every(f => f.source === 'github'));
  });

  it('handles local targets', async () => {
    // This test would need a real local directory with .ts files
    // Skipping for now as it requires filesystem setup
  });
});
