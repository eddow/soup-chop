import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { extractExamples } from './extractExamples.js';

const MARKDOWN = [
  '# Intro',
  '',
  '```ts',
  'const root = true;',
  '```',
  '',
  '## Usage',
  '',
  'Some prose.',
  '',
  '```js',
  'createClient();',
  '```',
  '',
  '```',
  'plain example',
  '```',
].join('\n');

describe('extractExamples', () => {
  it('extracts fenced examples from the whole document', () => {
    const examples = extractExamples(MARKDOWN, 'README.md', 'README.md');

    assert.equal(examples.length, 3);
    assert.equal(examples[0]?.language, 'ts');
    assert.equal(examples[1]?.language, 'js');
    assert.equal(examples[2]?.language, null);
    assert.equal(examples[1]?.topicId, 'README.md');
  });

  it('extracts only the examples inside a specific section', () => {
    const examples = extractExamples(MARKDOWN, 'Intro/Usage', 'README.md');

    assert.equal(examples.length, 2);
    assert.deepEqual(examples.map((example) => example.code), ['createClient();', 'plain example']);
    assert.ok(examples.every((example) => example.path === 'Intro/Usage'));
    assert.ok(examples.every((example) => example.topicId === 'README.md#Intro/Usage'));
  });
});
