export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k != null && k !== false));
  return el;
}

export function debounce(fn, ms) {
  let t = 0;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}

export const uid = (n = 6) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');

export function bytesToBase64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64) {
  const s = atob(b64.replace(/\s/g, ''));
  const u8 = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
  css: 'text/css', js: 'text/javascript', json: 'application/json', html: 'text/html', txt: 'text/plain',
};
export const mimeOf = (path) => MIME[path.split('.').pop().toLowerCase()] || 'application/octet-stream';

export const bytesToDataUrl = (u8, mime) => `data:${mime};base64,${bytesToBase64(u8)}`;

export const escapeHtml = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function toast(msg, kind = '') {
  let box = document.getElementById('toasts');
  if (!box) box = document.body.appendChild(h('div', { id: 'toasts' }));
  const t = box.appendChild(h('div', { class: 'toast ' + kind }, msg));
  setTimeout(() => t.remove(), kind === 'error' ? 7000 : 3000);
}

// Modal dialog. Returns { dlg, close }.
export function openDialog(title, body, { wide = false, onClose } = {}) {
  const dlg = h('dialog', { class: wide ? 'wide' : '' },
    h('header', null, h('h2', null, title), h('button', { class: 'ghost', onclick: () => dlg.close(), title: 'Close' }, '✕')),
    h('div', { class: 'dlg-body' }, body));
  dlg.addEventListener('close', () => { dlg.remove(); onClose && onClose(); });
  document.body.append(dlg);
  dlg.showModal();
  return { dlg, close: () => dlg.close() };
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const n = i++; out[n] = await fn(items[n], n); }
  }));
  return out;
}

// Small settings (token, device id). Falls back to memory where localStorage is blocked.
const memory = {};
export const store = {
  get(k) { try { const v = localStorage.getItem(k); return v == null ? (memory[k] ?? null) : v; } catch { return memory[k] ?? null; } },
  set(k, v) { memory[k] = String(v); try { localStorage.setItem(k, v); } catch { /* blocked */ } },
  del(k) { delete memory[k]; try { localStorage.removeItem(k); } catch { /* blocked */ } },
};

// In-page replacements for prompt() and confirm(), which some viewers do not allow.
export function askText(title, { label = '', value = '', placeholder = '', ok = 'OK' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', { value, placeholder });
    const form = h('form', {
      onsubmit: (e) => { e.preventDefault(); result = input.value.trim() || null; d.close(); },
    },
    label ? h('p', { class: 'hint' }, label) : null, input,
    h('div', { class: 'row end' },
      h('button', { type: 'button', onclick: () => d.close() }, 'Cancel'),
      h('button', { type: 'submit', class: 'primary' }, ok)));
    const d = openDialog(title, form, { onClose: () => resolve(result) });
    input.focus();
    input.select();
  });
}

export function askConfirm(message, ok = 'OK') {
  return new Promise((resolve) => {
    let result = false;
    const d = openDialog('Please confirm', h('div', null, h('p', null, message),
      h('div', { class: 'row end' },
        h('button', { onclick: () => d.close() }, 'Cancel'),
        h('button', { class: 'primary', onclick: () => { result = true; d.close(); } }, ok))),
    { onClose: () => resolve(result) });
  });
}

// Hands a generated file to the user. Inside a Claude artifact, downloads go through the
// platform's "downloads" capability; everywhere else it is an ordinary browser download.
export async function saveFile(name, blob) {
  let cap = null;
  try {
    if (window.claude && window.claude.use) {
      cap = await Promise.race([window.claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 5000))]);
    }
  } catch { cap = null; }
  if (cap) {
    try { await cap.save({ filename: name, data: blob }); return true; } catch (e) {
      if (e && e.code === 'declined') return false;
      throw new Error((e && e.message) || 'The file could not be saved here');
    }
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}
