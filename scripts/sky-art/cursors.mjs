// Draws the game's mouse cursors: a brass arrow in the Sky Islands' wood and brass, and the same
// arrow lit, with a sparkle, for anything that can be clicked. Each is drawn as SVG and written as
// PNG at 32 pixels and at 64 for high-density screens, into frontend/src/assets/ui/cursor/. The
// arrow's tip is at (3, 2), the hotspot frontend/src/styles/variables.css gives.
// node scripts/sky-art/cursors.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, '../../frontend/src/assets/ui/cursor');

const ARROW = 'M3.4 2.4 L3.4 24.6 L9.3 19.3 L13.4 28.4 L17.9 26.4 L13.9 17.4 L21.8 17.4 Z';

/** The arrow: a soft shadow, a dark outline round a brass body lit from the top left, and a
 *  highlight down its long edge. `lit` brightens it and adds the sparkle. */
const svg = (lit) => `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <defs>
    <linearGradient id="brass" x1="3" y1="2" x2="17" y2="28" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="${lit ? '#ffffff' : '#fff1c2'}"/>
      <stop offset="0.35" stop-color="${lit ? '#ffe892' : '#ffcf55'}"/>
      <stop offset="0.72" stop-color="${lit ? '#ffb92e' : '#e39a22'}"/>
      <stop offset="1" stop-color="${lit ? '#d0801c' : '#a35c17'}"/>
    </linearGradient>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.9"/></filter>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.4"/></filter>
  </defs>
  <path d="${ARROW}" transform="translate(1.3 1.7)" fill="#000" opacity="0.4" filter="url(#soft)"/>
  ${lit ? `<path d="${ARROW}" fill="none" stroke="#ffd35a" stroke-width="3.6" stroke-linejoin="round" opacity="0.6" filter="url(#glow)"/>` : ''}
  <path d="${ARROW}" fill="url(#brass)" stroke="#2b1606" stroke-width="2" stroke-linejoin="round"/>
  <path d="M5.3 6.6 L5.3 20.2" stroke="#fffbea" stroke-width="1.3" stroke-linecap="round" opacity="0.85"/>
  ${
      lit
          ? `<path d="M24.5 3.5 Q25.1 7.4 29 8 Q25.1 8.6 24.5 12.5 Q23.9 8.6 20 8 Q23.9 7.4 24.5 3.5 Z" fill="#fffdf2" stroke="#e9a227" stroke-width="0.7"/>
  <circle cx="24.5" cy="8" r="1" fill="#ffd35a"/>`
          : ''
  }
</svg>`;

fs.mkdirSync(OUT, { recursive: true });
for (const [name, lit] of [
    ['arrow', false],
    ['pointer', true],
]) {
    for (const [suffix, size] of [
        ['', 32],
        ['@2x', 64],
    ]) {
        const file = path.join(OUT, `${name}${suffix}.png`);
        await sharp(Buffer.from(svg(lit)), { density: (72 * size) / 32 })
            .resize(size, size)
            .png({ compressionLevel: 9 })
            .toFile(file);
        console.log(`${path.relative(process.cwd(), file)}: ${fs.statSync(file).size} bytes`);
    }
}
