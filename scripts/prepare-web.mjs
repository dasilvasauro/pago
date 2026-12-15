import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const out = resolve(root, 'www');

if (existsSync(out)) {
  rmSync(out, { recursive: true, force: true });
}
mkdirSync(out, { recursive: true });

const entries = [
  'index.html',
  'manifest.webmanifest',
  'css',
  'js',
  'icons',
];

for (const entry of entries) {
  const src = resolve(root, entry);
  if (!existsSync(src)) {
    throw new Error(`Missing required PWA asset: ${entry}`);
  }
  cpSync(src, resolve(out, entry), { recursive: true });
}

console.log('Prepared www/ from Pago PWA static files.');
