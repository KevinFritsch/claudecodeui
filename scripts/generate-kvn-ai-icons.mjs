// Regenerates the Kvn AI robot icons in public/ (favicon, logo, PWA icons): node scripts/generate-kvn-ai-icons.mjs
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(`${root}/package.json`);
const sharp = require('sharp');

// The same mark as KvnLogo.tsx in the app's sidebar: a line-drawn robot on a plain tile.
// `rounded` = tile with corners (favicon, logo); full-bleed square for PWA icons,
// which the OS masks itself. `adaptive` = dark tile when the system is light, so the
// browser tab icon stands out on both a dark and a light tab bar.
const robot = (rounded, adaptive = false) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 32 32">
  ${adaptive ? '<style>@media (prefers-color-scheme: light) { .tile { fill: #18181b } .mark { stroke: #fff } }</style>' : ''}
  <rect class="tile" width="32" height="32" rx="${rounded ? 9 : 0}" fill="#f4f4f5"/>
  <g class="mark" stroke="#0b0b0c" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 13h14v9a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2zM16 13V8.5" stroke-width="2.4"/>
    <path d="M13.5 18v1M18.5 18v1" stroke-width="2.6"/>
  </g>
</svg>`;
const out = `${root}/public`;
const roundedSvg = robot(true);
const squareSvg = robot(false);
writeFileSync(`${out}/favicon.svg`, robot(true, true));
writeFileSync(`${out}/logo.svg`, roundedSvg);
writeFileSync(`${out}/icons/icon-template.svg`, squareSvg);

const render = (svg, size, file) => sharp(Buffer.from(svg), { density: 384 }).resize(size, size).png().toFile(file);
for (const size of [72, 96, 128, 144, 152, 192, 384, 512]) {
  await render(squareSvg, size, `${out}/icons/icon-${size}x${size}.png`);
  writeFileSync(`${out}/icons/icon-${size}x${size}.svg`, squareSvg.replace('width="512" height="512"', `width="${size}" height="${size}"`));
}
for (const size of [32, 64, 128, 256, 512]) await render(roundedSvg, size, `${out}/logo-${size}.png`);
await render(roundedSvg, 64, `${out}/favicon.png`);
console.log('icons written');
