import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

// Vite hashes its output. Generate the worker only once those filenames exist.
const root = new URL('../web/dist/', import.meta.url);
const template = await readFile(new URL('../web/worker.js', import.meta.url), 'utf8');
const files = ['index.html', 'manifest.webmanifest'];
const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root)));
for (const icon of manifest.icons) files.push(icon.src.replace(/^\//, ''));
for (const name of (await readdir(new URL('assets/', root))).sort()) {
  if (/\.(js|css|svg|woff2|png|webp)$/.test(name)) files.push('assets/' + name);
}
const assets = [...new Set(files)];
const hash = createHash('sha256').update(template);
for (const file of assets) hash.update(file).update(await readFile(new URL(file, root)));
const worker = template.replace('__VERSION__', hash.digest('hex').slice(0, 16))
  .replace('__ASSETS__', JSON.stringify(assets.map(file => '/' + file)));
await writeFile(new URL('sw.js', root), worker);
