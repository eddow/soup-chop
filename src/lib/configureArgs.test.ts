import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { parseConfigureArgs } from './configureArgs.js';

const supportedClientIds = ['windsurf', 'cursor', 'vscode-copilot', 'firebase-studio'];

describe('parseConfigureArgs', () => {
  it('parses scope and output mode flags', () => {
    assert.deepEqual(parseConfigureArgs(['cursor', '--project', '--dry-run'], supportedClientIds), {
      client: 'cursor',
      scope: 'project',
      localBuild: false,
      outputMode: 'dry-run',
    });
  });

  it('defaults to write mode when no output flag is given', () => {
    assert.deepEqual(parseConfigureArgs(['cursor'], supportedClientIds), {
      client: 'cursor',
      scope: undefined,
      localBuild: false,
      outputMode: 'write',
    });
  });

  it('parses local-build with other compatible flags', () => {
    assert.deepEqual(parseConfigureArgs(['cursor', '--project', '--local-build', '--print'], supportedClientIds), {
      client: 'cursor',
      scope: 'project',
      localBuild: true,
      outputMode: 'print',
    });
  });

  it('rejects conflicting scope flags', () => {
    assert.throws(
      () => parseConfigureArgs(['cursor', '--project', '--global'], supportedClientIds),
      /Choose only one configure scope/
    );
  });

  it('rejects conflicting output mode flags', () => {
    assert.throws(
      () => parseConfigureArgs(['cursor', '--dry-run', '--print'], supportedClientIds),
      /Choose only one configure output mode/
    );
  });

  it('rejects unknown flags', () => {
    assert.throws(
      () => parseConfigureArgs(['cursor', '--json'], supportedClientIds),
      /Unknown configure option/
    );
  });
});
