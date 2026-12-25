import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dist = fileURLToPath(new URL('../web/dist/', import.meta.url));

async function readBuiltFile(name) {
  try {
    return await readFile(path.join(dist, name));
  } catch (error) {
    if (error.code === 'ENOENT') {
      assert.fail(`Missing built PWA file: web/dist/${name}`);
    }
    throw error;
  }
}

test('built index links the web app manifest', async () => {
  const html = (await readBuiltFile('index.html')).toString('utf8');
  assert.match(html, /<link\b[^>]*rel=["']manifest["'][^>]*href=["'](?:\.?\/)?manifest\.webmanifest["']/i);
});

test('manifest is installable and declares correctly sized 192 and 512 PNG icons', async () => {
  const manifest = JSON.parse((await readBuiltFile('manifest.webmanifest')).toString('utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');

  const icons = manifest.icons ?? [];
  for (const size of [192, 512]) {
    const icon = icons.find(entry => entry.sizes?.split(/\s+/).includes(`${size}x${size}`));
    assert.ok(icon, `manifest must declare a ${size}x${size} icon`);
    assert.match(icon.type ?? '', /^image\/png$/i, `${size} icon must be PNG`);
    assert.ok(icon.src, `${size} icon must have a source`);
    const filename = new URL(icon.src, 'https://krikbuzz.invalid/').pathname.replace(/^\//, '');
    const bytes = await readBuiltFile(filename);
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a', `${icon.src} must be a PNG`);
    assert.equal(bytes.readUInt32BE(16), size, `${icon.src} width`);
    assert.equal(bytes.readUInt32BE(20), size, `${icon.src} height`);
  }
});

test('service worker precaches generated assets and manifest, excluding API routes', async () => {
  const sw = (await readBuiltFile('sw.js')).toString('utf8');
  const assets = await readdir(path.join(dist, 'assets'));
  const kinds = [
    ['JavaScript', /\.js$/i],
    ['CSS', /\.css$/i],
    ['font', /\.(?:woff2?|ttf|otf|eot)$/i],
    ['SVG', /\.svg$/i],
    ['WebP', /\.webp$/i]
  ];

  for (const [kind, extension] of kinds) {
    const generated = assets.filter(name => extension.test(name));
    assert.ok(generated.length, `expected a generated ${kind} asset in web/dist/assets`);
    for (const asset of generated) {
      assert.ok(sw.includes(`/assets/${asset}`), `service worker must include /assets/${asset}`);
    }
  }

  assert.ok(sw.includes('/manifest.webmanifest'), 'service worker must include /manifest.webmanifest');
  assert.doesNotMatch(sw, /\/api\/(?:matches|auth)(?:[/'"`?]|\b)/i);
});
