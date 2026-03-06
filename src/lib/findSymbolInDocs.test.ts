import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { findSymbolInChunks } from './findSymbolInDocs.js';
import type { SearchChunk } from './types.js';

const CHUNKS: SearchChunk[] = [
  {
    chunkId: '1',
    sourceId: 'readme',
    sourceKind: 'readme',
    sourceTitle: 'README.md',
    origin: 'README.md',
    title: 'createClient',
    path: 'API/createClient',
    startLine: 10,
    endLine: 20,
    content: 'Use createClient to initialize the SDK.',
  },
  {
    chunkId: '2',
    sourceId: 'guide',
    sourceKind: 'package_doc',
    sourceTitle: 'guide.md',
    origin: 'docs/guide.md',
    title: 'Usage',
    path: 'Usage',
    startLine: 30,
    endLine: 40,
    content: 'The createClient helper accepts a token.',
  },
  {
    chunkId: '3',
    sourceId: 'guide',
    sourceKind: 'package_doc',
    sourceTitle: 'guide.md',
    origin: 'docs/guide.md',
    title: 'Unrelated',
    path: 'Unrelated',
    startLine: 50,
    endLine: 60,
    content: 'createClientFactory is a different identifier and should not match the base helper name here.',
  },
];

describe('findSymbolInChunks', () => {
  it('prefers title and path matches over body-only matches', () => {
    const results = findSymbolInChunks(CHUNKS, 'createClient', 5);

    assert.equal(results[0]?.path, 'API/createClient');
    assert.equal(results[0]?.topicId, 'README.md#API/createClient');
    assert.ok((results[0]?.score ?? 0) > (results[1]?.score ?? 0));
  });

  it('respects identifier boundaries for symbol-like names', () => {
    const results = findSymbolInChunks(CHUNKS, 'createClient', 5);

    assert.deepEqual(results.map((result) => result.path), ['API/createClient', 'Usage']);
  });
});
