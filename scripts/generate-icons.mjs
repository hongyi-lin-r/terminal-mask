import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'src', 'icons');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function drawTerminalIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const setPixel = (x, y, r, g, b, a = 255) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= size || iy < 0 || iy >= size) return;
    const idx = (iy * size + ix) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  };
  const fillRect = (x0, y0, x1, y1, r, g, b) => {
    for (let y = Math.round(y0); y <= Math.round(y1); y += 1) {
      for (let x = Math.round(x0); x <= Math.round(x1); x += 1) {
        setPixel(x, y, r, g, b, 255);
      }
    }
  };

  const radius = Math.max(2, Math.round(size * 0.16));
  const border = Math.max(1, Math.round(size * 0.06));
  const titleBarH = Math.max(3, Math.round(size * 0.22));

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const dy = Math.max(radius - y, 0, y - (size - 1 - radius));
      const dist = Math.hypot(dx, dy);
      if (dist > radius + 0.5) continue;
      const isBorder = dist > radius - border || x < border || x >= size - border || y < border || y >= size - border;
      if (isBorder) setPixel(x, y, 48, 54, 61);
      else if (y < titleBarH) setPixel(x, y, 22, 27, 34);
      else setPixel(x, y, 13, 17, 23);
    }
  }

  for (let x = border; x < size - border; x += 1) setPixel(x, titleBarH, 48, 54, 61);

  if (size >= 32) {
    const dotR = Math.max(1, Math.round(size * 0.035));
    const dotY = Math.round(titleBarH * 0.55);
    const dots = [
      { cx: Math.round(size * 0.18), c: [248, 81, 73] },
      { cx: Math.round(size * 0.28), c: [210, 153, 34] },
      { cx: Math.round(size * 0.38), c: [63, 185, 80] }
    ];
    for (const d of dots) {
      for (let dy = -dotR; dy <= dotR; dy += 1) {
        for (let dx = -dotR; dx <= dotR; dx += 1) {
          if (dx * dx + dy * dy <= dotR * dotR + 0.3) setPixel(d.cx + dx, dotY + dy, d.c[0], d.c[1], d.c[2]);
        }
      }
    }
  }

  const stroke = Math.max(1, Math.round(size * 0.075));
  const cy = Math.round(size * 0.59);
  const chevronLeft = Math.round(size * 0.22);
  const chevronTip = Math.round(size * 0.43);
  const chevronHalfH = Math.round(size * 0.16);
  const steps = Math.max(8, chevronTip - chevronLeft);

  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const x = chevronLeft + (chevronTip - chevronLeft) * t;
    const yTop = cy - chevronHalfH + chevronHalfH * t;
    const yBot = cy + chevronHalfH - chevronHalfH * t;
    fillRect(x - stroke / 2, yTop - stroke / 2, x + stroke / 2, yTop + stroke / 2, 63, 185, 80);
    fillRect(x - stroke / 2, yBot - stroke / 2, x + stroke / 2, yBot + stroke / 2, 63, 185, 80);
  }

  const curX0 = Math.round(size * 0.53);
  const curX1 = Math.round(size * 0.78);
  const curY = cy + chevronHalfH - Math.round(stroke * 0.5);
  fillRect(curX0, curY - stroke / 2, curX1, curY + stroke / 2, 88, 166, 255);

  return encodePNG(size, size, rgba);
}

for (const size of [16, 32, 48, 128]) {
  fs.writeFileSync(path.join(outDir, `icon${size}.png`), drawTerminalIcon(size));
}
console.log('Generated icons in', outDir);
