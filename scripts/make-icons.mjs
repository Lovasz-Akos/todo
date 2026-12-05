// Rasterises public/icons/icon.svg's shapes into the PNG sizes the manifest needs, without image dependencies.
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x0f, 0x76, 0x6e];
const FG = [0xff, 0xff, 0xff];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const roundRect = (x, y, half, r) => {
  const qx = Math.abs(x) - half + r, qy = Math.abs(y) - half + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const segment = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};

// Coordinates are in the SVG's 512 space, centred on 256.
function shapes(x, y, maskable) {
  const s = maskable ? 0.78 : 1;
  const ux = (x - 256) / s + 256, uy = (y - 256) / s + 256;
  const bg = maskable ? -1 : roundRect(x - 256, y - 256, 256, 112);
  const ring = Math.abs(Math.hypot(ux - 256, uy - 256) - 150) - 18;
  const check = Math.min(segment(ux, uy, 184, 262, 234, 312), segment(ux, uy, 234, 312, 332, 202)) - 20;
  return { bg, fg: Math.min(ring, check) * s };
}

function render(size, maskable) {
  const scale = 512 / size;
  return png(size, (px, py) => {
    const x = (px + 0.5) * scale, y = (py + 0.5) * scale;
    const { bg, fg } = shapes(x, y, maskable);
    const aBg = Math.max(0, Math.min(1, 0.5 - bg / scale));
    const aFg = Math.max(0, Math.min(1, 0.5 - fg / scale));
    const c = BG.map((v, i) => Math.round(v + (FG[i] - v) * aFg));
    return [...c, Math.round(255 * aBg)];
  });
}

const out = new URL('../public/icons/', import.meta.url);
writeFileSync(new URL('icon-192.png', out), render(192, false));
writeFileSync(new URL('icon-512.png', out), render(512, false));
writeFileSync(new URL('icon-maskable-512.png', out), render(512, true));
console.log('icons written');
