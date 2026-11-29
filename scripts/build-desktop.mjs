import 'dotenv/config';
import { execSync } from 'child_process';
import { build } from 'esbuild';
import fs from 'fs';
import path from 'path';

const root = process.cwd();
const outDir = path.resolve(root, 'dist-electron');

fs.mkdirSync(outDir, { recursive: true });

console.log('1/3 Building frontend bundle (Vite)...');
execSync('npx vite build', { stdio: 'inherit', cwd: root });

const defineEnv = {};
if (process.env.VENDOR_LICENSE_SECRET && process.env.VENDOR_LICENSE_SECRET.trim()) {
  defineEnv['process.env.VENDOR_LICENSE_SECRET'] = JSON.stringify(process.env.VENDOR_LICENSE_SECRET.trim());
}

console.log('2/3 Bundling local Express + SQLite server...');
await build({
  entryPoints: [path.resolve(root, 'server.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: path.resolve(outDir, 'server.cjs'),
  external: ['better-sqlite3', 'vite', 'electron'],
  define: defineEnv,
  sourcemap: false,
});

console.log('3/3 Bundling Electron desktop shell...');
await build({
  entryPoints: [path.resolve(root, 'electron/main.ts')],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  outfile: path.resolve(outDir, 'main.cjs'),
  external: ['electron', './server.cjs'],
  sourcemap: false,
});

console.log('Desktop bundle ready in dist/ and dist-electron/.');
