'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MEDIA_DIR = path.resolve(__dirname, '..', 'media');

function buildCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}
const CRC_TABLE = buildCrcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(tag, data) {
  const tagBuf = Buffer.from(tag, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([tagBuf, data])), 0);
  return Buffer.concat([lenBuf, tagBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function inShield(nx, ny) {
  if (ny < 0.14 || ny > 0.86) return false;
  if (ny <= 0.50) return Math.abs(nx - 0.5) <= 0.30;
  const t = (ny - 0.50) / 0.36;
  return Math.abs(nx - 0.5) <= 0.30 * (1 - t * 0.94);
}

function renderIconPng(size = 128) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
      if (Math.hypot(dx, dy) > radius) {
        rgba[idx + 3] = 0;
        continue;
      }
      const nx = x / size;
      const ny = y / size;

      let r = Math.round(15 + ny * 14);
      let g = Math.round(23 + ny * 16);
      let b = Math.round(42 + ny * 22);

      if (inShield(nx, ny)) {
        // Split crimson-left / emerald-right security shield
        if (nx < 0.5) {
          r = 225; g = 29; b = 72;
        } else {
          r = 16; g = 185; b = 129;
        }
        // Horizontal rule lines across shield center
        const bar1 = nx >= 0.32 && nx <= 0.68 && ny >= 0.33 && ny <= 0.39;
        const bar2 = nx >= 0.32 && nx <= 0.62 && ny >= 0.46 && ny <= 0.52;
        const bar3 = nx >= 0.36 && nx <= 0.58 && ny >= 0.59 && ny <= 0.65;
        if (bar1 || bar2 || bar3) {
          r = 248; g = 250; b = 252;
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }
  return encodePng(size, size, rgba);
}

fs.mkdirSync(MEDIA_DIR, { recursive: true });
const outPath = path.join(MEDIA_DIR, 'icon.png');
fs.writeFileSync(outPath, renderIconPng(128));
console.log(`Generated ${outPath}`);
