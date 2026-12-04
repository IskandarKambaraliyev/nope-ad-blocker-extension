#!/usr/bin/env node
// Renders the Nope icons (normal + grey "off") as PNGs with no dependencies.
// The mark is a dark rounded square with a white ✕, drawn from signed-distance
// functions in a 128-unit design space (same geometry as design/icon-drafts.html
// #5) and anti-aliased with 8×8 supersampling.
//
// Usage: node scripts/build-icons.mjs

import { writeFile, mkdir } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---- Geometry (128-unit design space) ----------------------------------------
const BOX_MIN = 9; // rounded square spans 9..119
const BOX_SIZE = 110;
const CENTER = 64;
const RADIUS = 32;
const CROSS = [
  [
    [45, 45],
    [83, 83],
  ],
  [
    [83, 45],
    [45, 83],
  ],
];
const CROSS_HALF_WIDTH = 8; // stroke-width 16, round caps
const HAIRLINE = [-3, -1]; // inner highlight band, distance from the edge

/** Signed distance to the rounded square (negative inside). */
function roundedSquareSdf(x, y) {
  const half = BOX_SIZE / 2 - RADIUS;
  const qx = Math.abs(x - CENTER) - half;
  const qy = Math.abs(y - CENTER) - half;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - RADIUS;
}

function distToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

const onCross = (x, y) => CROSS.some(([a, b]) => distToSegment(x, y, a, b) <= CROSS_HALF_WIDTH);

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const PALETTES = {
  icon: { from: hex('#2d2c35'), to: hex('#0c0c10'), hairline: 0.14 },
  off: { from: hex('#a3a9b6'), to: hex('#6b7280'), hairline: 0.18 },
};

// ---- Rasteriser ---------------------------------------------------------------
/** `inset` is the transparent margin, in output pixels, around the square. */
function render(size, paletteName, inset) {
  const pal = PALETTES[paletteName];
  const scale = BOX_SIZE / (size - inset * 2);
  const SS = 8;
  const px = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const ux = BOX_MIN + (x - inset + (sx + 0.5) / SS) * scale;
          const uy = BOX_MIN + (y - inset + (sy + 0.5) / SS) * scale;
          const d = roundedSquareSdf(ux, uy);
          if (d > 0) continue;
          let col;
          if (onCross(ux, uy)) {
            col = [255, 255, 255];
          } else {
            const t = Math.max(0, Math.min(1, (ux - BOX_MIN + (uy - BOX_MIN)) / (2 * BOX_SIZE)));
            col = [0, 1, 2].map((k) => pal.from[k] + (pal.to[k] - pal.from[k]) * t);
            if (d >= HAIRLINE[0] && d <= HAIRLINE[1]) col = col.map((c) => c + (255 - c) * pal.hairline);
          }
          r += col[0];
          g += col[1];
          b += col[2];
          a += 1;
        }
      }
      const i = (y * size + x) * 4;
      if (a) {
        px[i] = Math.round(r / a);
        px[i + 1] = Math.round(g / a);
        px[i + 2] = Math.round(b / a);
        px[i + 3] = Math.round((a / (SS * SS)) * 255);
      }
    }
  }
  return encodePng(size, size, px);
}

// ---- PNG encoder ----------------------------------------------------------------
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- Output ---------------------------------------------------------------------
const OUTPUTS = [
  // [file, size, palette, inset px]
  ['icon-16.png', 16, 'icon', 0.5],
  ['icon-32.png', 32, 'icon', 1],
  ['icon-48.png', 48, 'icon', 3],
  ['icon-128.png', 128, 'icon', 16], // Web Store: 96px artwork + 16px padding
  ['off-16.png', 16, 'off', 0.5],
  ['off-32.png', 32, 'off', 1],
];

await mkdir(path.join(ROOT, 'icons'), { recursive: true });
for (const [file, size, palette, inset] of OUTPUTS) {
  await writeFile(path.join(ROOT, 'icons', file), render(size, palette, inset));
  console.log(`icons/${file}`);
}
