import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "..", "server", "public", "icons");
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size, paint) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = paint(x, y, size);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function paint(x, y, size) {
  const nx = (x + 0.5) / size;
  const ny = (y + 0.5) / size;
  const bg = [17, 24, 39];
  const mark = [255, 255, 255];
  const accent = [37, 99, 235];

  const r = 0.22;
  const dx = Math.abs(nx - 0.5);
  const dy = Math.abs(ny - 0.5);
  const inside =
    dx < 0.5 - r || dy < 0.5 - r || (dx - (0.5 - r)) ** 2 + (dy - (0.5 - r)) ** 2 < r * r;
  if (!inside) return [0, 0, 0, 0];

  let cr = bg[0];
  let cg = bg[1];
  let cb = bg[2];

  const stem = nx > 0.30 && nx < 0.40 && ny > 0.26 && ny < 0.74;
  const upper = nx > 0.38 && nx < 0.70 && Math.abs((ny - 0.50) + (nx - 0.40) * 0.85) < 0.055 && ny < 0.52;
  const lower = nx > 0.38 && nx < 0.70 && Math.abs((ny - 0.50) - (nx - 0.40) * 0.85) < 0.055 && ny > 0.48;
  if (stem || upper || lower) {
    cr = mark[0];
    cg = mark[1];
    cb = mark[2];
  }
  if ((nx - 0.74) ** 2 + (ny - 0.72) ** 2 < 0.028 ** 2) {
    cr = accent[0];
    cg = accent[1];
    cb = accent[2];
  }
  return [cr, cg, cb, 255];
}

for (const size of [32, 180, 192, 512]) {
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png(size, paint));
}
fs.writeFileSync(path.join(outDir, "apple-touch-icon.png"), png(180, paint));
console.log("Wrote icons to", outDir);
