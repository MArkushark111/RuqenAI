import { build } from 'esbuild';
import './dependencies.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('.', import.meta.url));
execFileSync(process.execPath, ['../node_modules/typescript/bin/tsc', '-p', 'tsconfig.json'], {
  cwd: folder,
  stdio: 'inherit',
});
// Bundle the React 19 reconciler separately from the legacy Ink dependencies.
// Reuse the compiled CLI modules so the whole process has one session manager.
await build({
  absWorkingDir: folder,
  entryPoints: ['index.tsx'],
  outfile: '../dist/opentui.js',
  platform: 'node',
  format: 'esm',
  target: 'node26',
  bundle: true,
  jsx: 'automatic',
  jsxImportSource: '@opentui/react',
  external: ['@opentui/core', 'string-width'],
  define: { 'process.env.NODE_ENV': '"production"', 'process.env.DEV': '"false"' },
  banner: {
    js: "import {createRequire as makeRequire} from 'node:module'; const require = makeRequire(import.meta.url);",
  },
  plugins: [
    {
      name: 'shared-cli',
      setup(build) {
        build.onResolve({ filter: /^\.\.\/src\// }, (args) => ({
          path: args.path.replace('../src/', './'),
          external: true,
        }));
      },
    },
  ],
});
