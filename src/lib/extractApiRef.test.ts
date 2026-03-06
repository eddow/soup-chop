import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { extractApiRef, extractDeclaration } from './extractApiRef.js';

const FIXTURE = `
export declare function parse(input: string): unknown;
export declare function parseAsync(input: string): Promise<unknown>;
export declare class ZodSchema<T> {
  parse(data: unknown): T;
}
export declare interface ParseOptions {
  strict: boolean;
}
export declare type ZodTypeAny = ZodSchema<unknown>;
export declare const version: string;
export declare enum ErrorCode {
  InvalidType = "invalid_type",
}
export declare const DualThing: string;
export declare type DualThing = string;
`.trim();

describe('extractApiRef', () => {
  it('extracts functions', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const names = ref.entries.filter((e) => e.kinds.includes('function')).map((e) => e.name);
    assert.ok(names.includes('parse'));
    assert.ok(names.includes('parseAsync'));
  });

  it('extracts classes', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const names = ref.entries.filter((e) => e.kinds.includes('class')).map((e) => e.name);
    assert.ok(names.includes('ZodSchema'));
  });

  it('extracts interfaces', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const names = ref.entries.filter((e) => e.kinds.includes('interface')).map((e) => e.name);
    assert.ok(names.includes('ParseOptions'));
  });

  it('extracts type aliases', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const names = ref.entries.filter((e) => e.kinds.includes('type')).map((e) => e.name);
    assert.ok(names.includes('ZodTypeAny'));
  });

  it('extracts consts', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const names = ref.entries.filter((e) => e.kinds.includes('const')).map((e) => e.name);
    assert.ok(names.includes('version'));
  });

  it('extracts enums', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const names = ref.entries.filter((e) => e.kinds.includes('enum')).map((e) => e.name);
    assert.ok(names.includes('ErrorCode'));
  });

  it('groups multiple kinds under the same identifier name', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const dual = ref.entries.find((e) => e.name === 'DualThing');
    assert.deepEqual(dual?.kinds, ['const', 'type']);
  });

  it('returns empty entries for empty dts', () => {
    const ref = extractApiRef('', 'pkg', '1.0.0');
    assert.equal(ref.entries.length, 0);
  });

  it('deduplicates repeated declarations into one grouped entry', () => {
    const dts = 'export declare function foo(): void;\nexport declare function foo(): string;';
    const ref = extractApiRef(dts, 'pkg', '1.0.0');
    const foos = ref.entries.filter((e) => e.name === 'foo');
    assert.equal(foos.length, 1);
    assert.deepEqual(foos[0].kinds, ['function']);
  });

  it('sorts entries case-insensitively by name', () => {
    const ref = extractApiRef(FIXTURE, 'zod', '3.23.8');
    const names = ref.entries.map((e) => e.name);
    const sorted = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    assert.deepEqual(names, sorted);
  });
});

describe('extractDeclaration', () => {
  it('returns a function declaration', () => {
    const declaration = extractDeclaration(FIXTURE, 'parse');
    assert.ok(declaration.includes('export declare function parse(input: string): unknown;'));
  });

  it('returns a block declaration for interfaces', () => {
    const declaration = extractDeclaration(FIXTURE, 'ParseOptions');
    assert.ok(declaration.includes('export declare interface ParseOptions'));
    assert.ok(declaration.includes('strict: boolean;'));
  });

  it('returns both runtime and type declarations for dual identifiers', () => {
    const declaration = extractDeclaration(FIXTURE, 'DualThing');
    assert.ok(declaration.includes('export declare const DualThing: string;'));
    assert.ok(declaration.includes('export declare type DualThing = string;'));
  });

  it('throws when declaration is missing', () => {
    assert.throws(() => extractDeclaration(FIXTURE, 'MissingThing'));
  });
});
