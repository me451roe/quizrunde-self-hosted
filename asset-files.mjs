import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { imageType } from './media.mjs';

export function loadAssets(brandFile) {
  const types = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  };
  const directory = fileURLToPath(new URL('public/', import.meta.url));
  const assets = {};
  for (const entry of readdirSync(directory, { recursive: true, withFileTypes: true })) {
    const type = types[extname(entry.name)];
    if (!entry.isFile() || !type) continue;
    const path = join(entry.parentPath, entry.name);
    assets['/' + path.slice(directory.length)] = { type, body: readFileSync(path) };
  }
  if (brandFile) {
    const body = readFileSync(brandFile);
    const type = imageType(body) || (extname(brandFile).toLowerCase() === '.svg' ? 'image/svg+xml' : null);
    if (!type || body.byteLength > 2 * 1024 * 1024) throw new Error('Configured logo must be SVG, PNG, JPEG or WebP under 2 MB.');
    assets['/branding/logo'] = { type, body };
  }
  return assets;
}
