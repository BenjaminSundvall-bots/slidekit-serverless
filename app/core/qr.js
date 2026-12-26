// qr.js: a QR code of a short text, drawn as an SVG (window.SlideQR). Written here so that nothing is downloaded:
// byte mode (the text as UTF-8), error correction level M, the smallest version (1 to 40) that holds the text
// (2331 bytes at most), the mask with the lowest penalty. ISO/IEC 18004; no DOM but in svg().
// Loaded on first use by core/other-device.js (the GitHub token's "Use on another device").
window.SlideQR = (() => {
  // Level M, by version (index 0 unused): error correction bytes in each block, and how many blocks.
  const ECC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

  /** The modules of a version that carry data or error correction (the rest are the fixed patterns). */
  const rawModules = (version) => {
    let n = (16 * version + 128) * version + 64;
    if (version >= 2) { const a = Math.floor(version / 7) + 2; n -= (25 * a - 10) * a - 55; if (version >= 7) n -= 36; }
    return n;
  };
  /** The bytes of data a version holds at level M. */
  const dataBytes = (version) => Math.floor(rawModules(version) / 8) - ECC[version] * BLOCKS[version];

  // ---------------------------------------------------------------- Reed–Solomon over GF(256), polynomial 0x11D
  const times = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
  const divisor = (degree) => {
    const out = new Array(degree).fill(0); out[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
      for (let j = 0; j < degree; j++) { out[j] = times(out[j], root); if (j + 1 < degree) out[j] ^= out[j + 1]; }
      root = times(root, 2);
    }
    return out;
  };
  const remainder = (data, by) => {
    const out = by.map(() => 0);
    for (const b of data) { const factor = b ^ out.shift(); out.push(0); by.forEach((c, i) => { out[i] ^= times(c, factor); }); }
    return out;
  };

  // ---------------------------------------------------------------- the bytes of the code
  /** The text's bytes as the code's data bytes of that version: mode, length, the bytes, the end, the padding. */
  const dataOf = (bytes, version) => {
    const bits = [], put = (value, n) => { for (let i = n - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
    put(4, 4); put(bytes.length, version < 10 ? 8 : 16);
    for (const b of bytes) put(b, 8);
    const room = dataBytes(version) * 8;
    put(0, Math.min(4, room - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (let pad = 0xec; bits.length < room; pad ^= 0xec ^ 0x11) put(pad, 8);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) out.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
    return out;
  };
  /** The data bytes cut into blocks, each with its error correction, and the blocks woven together. */
  const woven = (data, version) => {
    const blocks = BLOCKS[version], ecc = ECC[version], raw = Math.floor(rawModules(version) / 8);
    const short = blocks - raw % blocks, length = Math.floor(raw / blocks), by = divisor(ecc), made = [];
    for (let i = 0, k = 0; i < blocks; i++) {
      const part = data.slice(k, k + length - ecc + (i < short ? 0 : 1));
      k += part.length;
      const check = remainder(part, by);
      if (i < short) part.push(0);
      made.push(part.concat(check));
    }
    const out = [];
    for (let i = 0; i < made[0].length; i++) made.forEach((block, j) => { if (i !== length - ecc || j >= short) out.push(block[i]); });
    return out;
  };

  // ---------------------------------------------------------------- the square
  const MASKS = [(x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2,
    (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2];

  /** The square of that version with the code's bytes in it and one mask: {size, dark: rows of 0 and 1}. */
  const square = (codewords, version, mask) => {
    const size = version * 4 + 17;
    const dark = Array.from({ length: size }, () => new Array(size).fill(0)), fixed = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, on) => { if (x < 0 || y < 0 || x >= size || y >= size) return; dark[y][x] = on ? 1 : 0; fixed[y][x] = true; };
    // The timing lines, the three corner squares with their white edge, the small squares.
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
    }
    const at = [];
    if (version > 1) {
      const n = Math.floor(version / 7) + 2, step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (n * 2 - 2)) * 2;
      for (let pos = size - 7; at.length < n - 1; pos -= step) at.unshift(pos);
      at.unshift(6);
    }
    at.forEach((cx, i) => at.forEach((cy, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === at.length - 1) || (i === at.length - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    // The format (level M is 0, and the mask), written twice; the version, twice, from version 7.
    let rem = mask;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const format = ((mask << 10) | rem) ^ 0x5412, bit = (value, i) => ((value >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) set(8, i, bit(format, i));
    set(8, 7, bit(format, 6)); set(8, 8, bit(format, 7)); set(7, 8, bit(format, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(format, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(format, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(format, i));
    set(8, size - 8, true);
    if (version >= 7) {
      let more = version;
      for (let i = 0; i < 12; i++) more = (more << 1) ^ ((more >>> 11) * 0x1f25);
      const said = (version << 12) | more;
      for (let i = 0; i < 18; i++) { const a = size - 11 + i % 3, b = Math.floor(i / 3); set(a, b, bit(said, i)); set(b, a, bit(said, i)); }
    }
    // The bytes, in the zigzag from the bottom right, two columns at a time; the mask over them.
    let i = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
        const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
        if (fixed[y][x]) continue;
        const on = i < codewords.length * 8 && bit(codewords[i >>> 3], 7 - (i & 7));
        i++;
        dark[y][x] = (on ? 1 : 0) ^ (MASKS[mask](x, y) === 0 ? 1 : 0);
      }
    }
    return { size, dark };
  };

  /** How hard a square is to read (the standard's four rules): the mask with the lowest is used. */
  const penalty = ({ size, dark }) => {
    let total = 0, count = 0;
    const lines = [...dark, ...dark.map((_, x) => dark.map((row) => row[x]))];
    for (const line of lines) {
      for (let i = 0, run = 1; i < size; i++, run++) {
        if (i + 1 < size && line[i + 1] === line[i]) continue;
        if (run >= 5) total += run - 2;
        run = 0;
      }
      const text = line.join("");
      for (let i = text.indexOf("1011101"); i >= 0; i = text.indexOf("1011101", i + 1)) {
        const before = text.slice(Math.max(0, i - 4), i), after = text.slice(i + 7, i + 11);
        if ((i < 4 || before === "0000") && !before.includes("1")) total += 40;
        else if ((i + 11 > size || after === "0000") && !after.includes("1")) total += 40;
      }
    }
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      count += dark[y][x];
      if (x + 1 < size && y + 1 < size && dark[y][x] === dark[y][x + 1] && dark[y][x] === dark[y + 1][x] && dark[y][x] === dark[y + 1][x + 1]) total += 3;
    }
    return total + Math.max(0, Math.ceil(Math.abs(count * 20 - size * size * 10) / (size * size)) - 1) * 10;
  };

  /** The code of a text: {version, mask, size, dark: rows of 0 and 1}; null when the text is too long for a code.
   *  `mask` (0 to 7) takes that mask instead of the best one. */
  function make(text, mask = null) {
    const bytes = [...new TextEncoder().encode(String(text))];
    let version = 1;
    while (version <= 40 && bytes.length + (version < 10 ? 2 : 3) > dataBytes(version)) version++;
    if (version > 40) return null;
    const codewords = woven(dataOf(bytes, version), version);
    let best = null;
    for (const m of mask === null ? [0, 1, 2, 3, 4, 5, 6, 7] : [mask]) {
      const one = square(codewords, version, m), cost = penalty(one);
      if (!best || cost < best.cost) best = { version, mask: m, cost, ...one };
    }
    return best;
  }

  /** The code as an <svg> element (class "qr"): the dark modules in the text colour it is given (currentColor), on
   *  a ground of its own with the four modules of quiet all round that a reader needs. null when the text is too long. */
  function svg(text) {
    const code = make(text);
    if (!code) return null;
    const NS = "http://www.w3.org/2000/svg", quiet = 4, side = code.size + 2 * quiet;
    let d = "";
    code.dark.forEach((row, y) => {
      for (let x = 0; x < code.size; x++) {
        if (!row[x]) continue;
        let n = 1;
        while (x + n < code.size && row[x + n]) n++;
        d += `M${x + quiet} ${y + quiet}h${n}v1h-${n}z`;
        x += n;
      }
    });
    const el = document.createElementNS(NS, "svg");
    el.setAttribute("viewBox", `0 0 ${side} ${side}`);
    el.setAttribute("class", "qr");
    el.setAttribute("role", "img");
    el.setAttribute("shape-rendering", "crispEdges");
    const ground = document.createElementNS(NS, "rect");
    ground.setAttribute("width", side); ground.setAttribute("height", side); ground.setAttribute("class", "qr-ground");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d); path.setAttribute("fill", "currentColor");
    el.append(ground, path);
    return el;
  }

  return { make, svg };
})();
