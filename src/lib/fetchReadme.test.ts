import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { fetchReadme } from './fetchReadme.js';

describe('fetchReadme', () => {
  it('fetches a known package README', async () => {
    const content = await fetchReadme('zod', '3.23.8');
    assert.ok(content.length > 0, 'README should not be empty');
    assert.ok(content.includes('#'), 'README should contain markdown headings');
  });

  it('returns cached content on second call (near-instant)', async () => {
    await fetchReadme('zod', '3.23.8');

    const start = Date.now();
    const content = await fetchReadme('zod', '3.23.8');
    const elapsed = Date.now() - start;

    assert.ok(content.length > 0);
    assert.ok(elapsed < 50, `Cache read should be near-instant, took ${elapsed}ms`);
  });

  it('throws a descriptive error for a non-existent package', async () => {
    await assert.rejects(
      () => fetchReadme('this-package-definitely-does-not-exist-xyz', '0.0.0'),
      (err: Error) => {
        assert.ok(err.message.includes('Failed to fetch'), `Unexpected message: ${err.message}`);
        return true;
      },
    );
  });
});
