// Generates the PWA icon set in public/icons/ from favicon.svg.
// Usage: node scripts/generate-icons.mjs   (needs `sharp`, already installed via @xenova/transformers)
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'public/icons');
mkdirSync(out, { recursive: true });

const svg = readFileSync(resolve(root, 'favicon.svg'), 'utf8');
const defs = svg.match(/<defs>[\s\S]*?<\/defs>/)[0];
// Everything after the rounded tile <rect> is the glyph (spark + open book).
const glyph = svg.slice(svg.indexOf('<!-- Spark')).replace('</svg>', '');

// Maskable: full-bleed background, glyph shrunk into the central ~66% safe zone.
const maskable = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${defs}
<rect width="100" height="100" fill="url(#bg)"/>
<g transform="translate(50 50) scale(0.66) translate(-50 -42)">${glyph}</g></svg>`;

const jobs = [
  ['icon-192.png', svg, 192],
  ['icon-512.png', svg, 512],
  ['apple-touch-icon.png', maskable, 180], // iOS rounds/masks itself; needs an opaque square
  ['maskable-192.png', maskable, 192],
  ['maskable-512.png', maskable, 512],
];
for (const [name, source, size] of jobs) {
  await sharp(Buffer.from(source), { density: 384 }).resize(size, size).png({ compressionLevel: 9 }).toFile(resolve(out, name));
  console.log('wrote', name, `${size}x${size}`);
}
