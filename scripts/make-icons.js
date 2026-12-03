#!/usr/bin/env node
// =====================================================
// Sinh icon PWA (PNG) không cần thư viện ngoài
// Dùng: node scripts/make-icons.js
// =====================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// ---------- CRC32 cho PNG ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter: none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }

  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------- Hình học ----------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** khoảng cách có dấu tới hình chữ nhật bo góc (âm = bên trong) */
function rrect(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  const ax = Math.max(dx, 0);
  const ay = Math.max(dy, 0);
  return Math.sqrt(ax * ax + ay * ay) + Math.min(Math.max(dx, dy), 0) - r;
}

/** Hình micro: thân, cung, chân, đế */
function inMic(x, y) {
  if (rrect(x, y, 0, -0.16, 0.145, 0.27, 0.145) <= 0) return true; // thân
  const d = Math.hypot(x, y - 0.02);
  if (d >= 0.255 && d <= 0.325 && y > 0.02) return true;           // cung
  if (Math.abs(x) <= 0.032 && y >= 0.30 && y <= 0.44) return true; // chân
  if (rrect(x, y, 0, 0.46, 0.14, 0.03, 0.03) <= 0) return true;    // đế
  return false;
}

/** bo góc nền icon */
function inBackground(x, y) {
  return rrect(x, y, 0, 0, 0.94, 0.94, 0.22) <= 0;
}

function makeIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 3; // supersampling 3x3

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let mic = 0;
      let bg = 0;

      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 2 - 1;
          const y = ((py + (sy + 0.5) / SS) / size) * 2 - 1;
          if (inBackground(x, y)) bg++;
          if (inMic(x, y)) mic++;
        }
      }

      const total = SS * SS;
      const bgA = bg / total;
      const micA = mic / total;

      // gradient chéo #667eea → #764ba2
      const t = clamp(((px / size) + (py / size)) / 2, 0, 1);
      let r = lerp(0x66, 0x76, t);
      let g = lerp(0x7e, 0x4b, t);
      let b = lerp(0xea, 0xa2, t);

      // micro màu trắng
      r = lerp(r, 255, micA);
      g = lerp(g, 255, micA);
      b = lerp(b, 255, micA);

      const i = (py * size + px) * 4;
      buf[i] = Math.round(r);
      buf[i + 1] = Math.round(g);
      buf[i + 2] = Math.round(b);
      buf[i + 3] = Math.round(255 * bgA);
    }
  }

  return encodePNG(size, size, buf);
}

const outDir = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(outDir, { recursive: true });

for (const size of [192, 512]) {
  const file = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(file, makeIcon(size));
  console.log(`✅ ${path.relative(process.cwd(), file)} (${size}x${size})`);
}
