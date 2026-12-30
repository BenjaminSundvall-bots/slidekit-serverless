// A small reader of QR codes for qr-check.mjs, written apart from the app's writer (app/core/qr.js) so that a code
// the tool draws is held against the standard and not against itself: a screenshot of an upright code on a plain
// ground → the modules → the format (level, mask) → the data bytes → the text (byte mode, UTF-8). It corrects no
// errors: a clean drawing needs none, and a wrong module then shows as a wrong text.
//   const text = await decode(page, pngBuffer)   (the page only turns the PNG into pixels; null when it is no code)

// Error correction bytes per block and the number of blocks, by level (L, M, Q, H as the format names them: 1, 0, 3, 2)
// and version: the standard's table (ISO/IEC 18004, table 9).
const ECC = { 1: [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  0: [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  3: [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  2: [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30] };
const BLOCKS = { 1: [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  0: [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  3: [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  2: [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81] };
const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => x * y % 2 + x * y % 3 === 0, (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];

/** The text of a code given as its modules (rows of 0 and 1, 1 dark), or null. */
export function read(dark) {
  const size = dark.length, version = (size - 17) / 4;
  if (!Number.isInteger(version) || version < 1 || version > 40) return null;
  // the format: 15 bits beside the top left corner, 5 of them the level and the mask
  const at = (x, y) => dark[y][x];
  let bits = 0;
  for (let i = 0; i <= 5; i++) bits |= at(8, i) << i;
  bits |= at(8, 7) << 6 | at(8, 8) << 7 | at(7, 8) << 8;
  for (let i = 9; i < 15; i++) bits |= at(14 - i, 8) << i;
  const format = (bits ^ 0x5412) >> 10, level = format >> 3, mask = MASKS[format & 7];
  // the modules that are fixed patterns
  const fixed = dark.map((row) => row.map(() => false)), fix = (x, y, w, h) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (j >= 0 && j < size && i >= 0 && i < size) fixed[j][i] = true; };
  fix(0, 0, 9, 9); fix(size - 8, 0, 8, 9); fix(0, size - 8, 9, 8); fix(6, 0, 1, size); fix(0, 6, size, 1);
  if (version > 1) {
    const n = Math.floor(version / 7) + 2, step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2, places = [6];
    for (let p = size - 7; places.length < n; p -= step) places.splice(1, 0, p);
    for (const cy of places) for (const cx of places) if (!((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6))) fix(cx - 2, cy - 2, 5, 5);
  }
  if (version >= 7) { fix(size - 11, 0, 3, 6); fix(0, size - 11, 6, 3); }
  // the bytes, read up and down in columns of two from the right, the mask taken off
  const raw = [];
  let byte = 0, got = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
      if (fixed[y][x]) continue;
      byte = byte << 1 | (dark[y][x] ^ (mask(x, y) ? 1 : 0)); got++;
      if (got === 8) { raw.push(byte); byte = 0; got = 0; }
    }
  }
  // the blocks taken apart: the data bytes only, in their order
  const blocks = BLOCKS[level][version], ecc = ECC[level][version], short = blocks - raw.length % blocks, length = Math.floor(raw.length / blocks) - ecc;
  const parts = Array.from({ length: blocks }, () => []);
  let k = 0;
  for (let i = 0; i <= length; i++) for (let b = 0; b < blocks; b++) if (i < length || b >= short) parts[b].push(raw[k++]);
  const data = parts.flat();
  // byte mode: 0100, the length (8 bits to version 9, then 16), the bytes
  let pos = 0;
  const take = (n) => { let v = 0; for (let i = 0; i < n; i++, pos++) v = v << 1 | (data[pos >> 3] >> (7 - (pos & 7)) & 1); return v; };
  if (take(4) !== 4) return null;
  const count = take(version < 10 ? 8 : 16), bytes = [];
  if (count > data.length) return null;
  for (let i = 0; i < count; i++) bytes.push(take(8));
  try { return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes)); } catch (e) { return null; }
}

/** The modules of a picture of one upright code: {w, h, grey: one number a pixel} → rows of 0 and 1, or null. */
export function modules({ w, h, grey }) {
  let low = 255, high = 0;
  for (const g of grey) { if (g < low) low = g; if (g > high) high = g; }
  if (high - low < 60) return null;
  const mid = (low + high) / 2, darkAt = new Uint8Array(w * h);
  for (let i = 0; i < darkAt.length; i++) darkAt[i] = grey[i] < mid ? 1 : 0;
  // (what is dark and touches the picture's edge is the ground behind a rounded plate, not the code: taken away)
  const todo = [];
  for (let x = 0; x < w; x++) todo.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) todo.push(y * w, y * w + w - 1);
  while (todo.length) { const i = todo.pop(); if (!darkAt[i]) continue; darkAt[i] = 0; const x = i % w; if (x > 0) todo.push(i - 1); if (x < w - 1) todo.push(i + 1); if (i >= w) todo.push(i - w); if (i < w * (h - 1)) todo.push(i + w); }
  const is = (x, y) => darkAt[y * w + x] === 1;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (is(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  // the corner square's top edge is seven modules of dark
  let run = 0; const row = Math.min(y1, y0 + Math.max(1, Math.round((y1 - y0) / 400)));
  while (x0 + run <= x1 && is(x0 + run, row)) run++;
  // The number of modules a side: near what the run says, and the one whose timing lines (row and column 6, dark
  // and light in turn) come out right; a small drawing's run is a pixel or two off.
  const guess = (x1 - x0 + 1) / (run / 7), grid = (size) => { const sx = (x1 - x0 + 1) / size, sy = (y1 - y0 + 1) / size;
    return Array.from({ length: size }, (_, j) => Array.from({ length: size }, (_, i) => is(Math.min(x1, Math.floor(x0 + (i + 0.5) * sx)), Math.min(y1, Math.floor(y0 + (j + 0.5) * sy))) ? 1 : 0)); };
  let best = null;
  for (let size = 21; size <= 177; size += 4) {
    if (Math.abs(size - guess) > 14) continue;
    const m = grid(size); let right = 0;
    for (let k = 8; k < size - 8; k++) right += (m[6][k] === (k % 2 ? 0 : 1)) + (m[k][6] === (k % 2 ? 0 : 1));
    const score = right / (2 * (size - 16));
    if (!best || score > best.score) best = { score, m };
  }
  return best && best.score > 0.95 ? best.m : null;
}

/** The text of the code in a PNG (a Buffer); `page` is any open page, used to read the picture's pixels. */
export async function decode(page, png) {
  const picture = await page.evaluate(async (b64) => {
    const image = new Image(); image.src = "data:image/png;base64," + b64; await image.decode();
    const c = document.createElement("canvas"); c.width = image.naturalWidth; c.height = image.naturalHeight;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(image, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, grey = new Array(c.width * c.height);
    for (let i = 0; i < grey.length; i++) grey[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
    return { w: c.width, h: c.height, grey };
  }, png.toString("base64"));
  const dark = modules(picture);
  return dark ? read(dark) : null;
}
