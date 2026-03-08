import { builtinModules } from 'node:module';
import { nodeResolve } from '@rollup/plugin-node-resolve';
import typescript from 'rollup-plugin-typescript2';
import dts from 'rollup-plugin-dts';
import packageJson from './package.json' with { type: 'json' };

const external = [
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
  ...Object.keys(packageJson.dependencies ?? {}),
];

const tsOverride = {
  compilerOptions: {
    module: 'ESNext',
    moduleResolution: 'Bundler',
    declaration: false,
    declarationMap: false,
  },
  include: ['src/lib'],
  exclude: ['src/lib/**/*.test.ts'],
};

const tsPlugin = typescript({
  tsconfig: './tsconfig.json',
  tsconfigOverride: tsOverride,
});

/** @type {import('rollup').RollupOptions[]} */
export default [
  {
    input: 'src/lib/index.ts',
    external,
    plugins: [nodeResolve({ extensions: ['.ts'] }), tsPlugin],
    output: [
      { file: 'dist/lib/index.js', format: 'esm', sourcemap: true },
      { file: 'dist/lib/index.cjs', format: 'cjs', sourcemap: true },
    ],
  },
  {
    input: 'src/lib/index.ts',
    external,
    plugins: [dts({ tsconfig: './tsconfig.lib.json' })],
    output: { file: 'dist/lib/index.d.ts', format: 'esm' },
  },
];
