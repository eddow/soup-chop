import { build } from 'esbuild';
import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { builtinModules } from 'node:module';
import process from 'node:process';
import packageJson from './package.json' with { type: 'json' };

const watch = process.argv.includes('--watch');
const external = [
  ...builtinModules,
  ...builtinModules.map((name) => `node:${name}`),
  ...Object.keys(packageJson.dependencies ?? {}),
];

rmSync('dist/index.js', { force: true });
mkdirSync('dist', { recursive: true });

const buildOptions = {
  bundle: true,
  define: {
    SOUP_CHOP_VERSION: JSON.stringify(packageJson.version),
  },
  entryPoints: ['src/index.ts'],
  external,
  format: 'esm',
  logLevel: 'info',
  outfile: 'dist/index.js',
  platform: 'node',
  sourcemap: false,
  target: 'node20',
  treeShaking: true,
};

if (watch) {
  const { context } = await import('esbuild');
  const ctx = await context(buildOptions);
  await ctx.watch();
  process.stderr.write('Watching bundled executable build...\n');
  await new Promise(() => undefined);
} else {
  await build(buildOptions);
}

chmodSync('dist/index.js', 0o755);
