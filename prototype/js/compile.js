// Turns one slide into a single self-contained HTML document: stylesheets, scripts and
// assets are inlined, and the small runtime is injected. The editor, "Present" and the
// exported file all show slides produced by this one function.
import { fs } from './fs.js';
import { root } from './projects.js';
import { mimeOf, bytesToDataUrl, bytesToBase64 } from './util.js';

// Placeholder that whoever displays the slide replaces with { state, index, count, id }.
export const INIT_TOKEN = '"__DECK_INIT_7f3a__"';
export const fillInit = (html, init) =>
  html.replace(INIT_TOKEN, () => JSON.stringify(init).replace(/</g, '\\u003c'));

const EDIT_CSS = `
html{cursor:default;touch-action:none}
*{-webkit-user-select:none!important;user-select:none!important}
[contenteditable="true"],[contenteditable="true"] *{-webkit-user-select:text!important;user-select:text!important;cursor:text}
[contenteditable="true"]{outline:none}
iframe,video,audio{pointer-events:none!important}
canvas{outline:1px dashed rgba(128,128,128,.7)}
*,*::before,*::after{animation-play-state:paused!important}`;

let runtime = null;
export async function loadRuntime() {
  if (!runtime) {
    const get = (p) => fetch(new URL(p, import.meta.url)).then((r) => r.text());
    const [api, capture, edit] = await Promise.all(
      [get('./runtime/deck-api.js'), get('./runtime/capture.js'), get('./runtime/edit-agent.js')]);
    runtime = { api, capture, edit };
  }
  return runtime;
}

const assetCache = new Map();
fs.onChange(() => assetCache.clear());

const isRelative = (u) => !!u && !/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u.trim());
export const isHttpUrl = (u) => /^https?:\/\//i.test(u || '');
const dirname = (p) => p.split('/').slice(0, -1).join('/');

// Resolves a relative URL against a directory inside the project; never escapes the project.
function resolvePath(baseDir, rel) {
  rel = rel.trim().split('#')[0].split('?')[0];
  try { rel = decodeURIComponent(rel); } catch { /* keep as is */ }
  const parts = rel.startsWith('/') ? [] : baseDir.split('/').filter(Boolean);
  for (const seg of rel.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') parts.pop(); else parts.push(seg);
  }
  return parts.join('/');
}

async function readBytes(pid, path) {
  try { return await fs.read(`${root(pid)}/${path}`); } catch { return null; }
}
async function readText(pid, path) {
  const b = await readBytes(pid, path);
  return b && new TextDecoder().decode(b);
}

function assetDataUrl(pid, path) {
  const key = `${pid}:${path}`;
  if (!assetCache.has(key)) {
    assetCache.set(key, readBytes(pid, path).then((b) => b && bytesToDataUrl(b, mimeOf(path))));
  }
  return assetCache.get(key);
}

async function replaceAsync(str, re, fn) {
  const jobs = [];
  str.replace(re, (...m) => { jobs.push(fn(...m)); return ''; });
  const out = await Promise.all(jobs);
  return str.replace(re, () => out.shift());
}

// Rewrites relative url(...) and @import references in CSS to data URLs.
async function inlineCss(pid, css, dir, depth = 0) {
  css = css.replace(/@import\s+(?:"([^"]+)"|'([^']+)')/g, (_, a, b) => `@import url("${a || b}")`);
  return replaceAsync(css, /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]+))\s*\)/g, async (all, a, b, c) => {
    const ref = a ?? b ?? c;
    if (!isRelative(ref)) return all;
    const path = resolvePath(dir, ref);
    if (/\.css$/i.test(path) && depth < 4) {
      const nested = await readText(pid, path);
      if (nested == null) return all;
      const done = await inlineCss(pid, nested, dirname(path), depth + 1);
      return `url("data:text/css;base64,${bytesToBase64(new TextEncoder().encode(done))}")`;
    }
    const url = await assetDataUrl(pid, path);
    return url ? `url("${url}")` : all;
  });
}

// doc: a parsed slide document (it is cloned, never modified).
// mode: 'edit' (slide scripts removed, editing agent added), 'run', or 'capture' (run, then take a thumbnail).
// Returns { html } or, for a whole-slide web embed, { embed: url }.
export async function compileSlide(pid, sid, doc, { mode = 'run', width = 1280, height = 720 } = {}) {
  const embed = doc.querySelector('meta[name="slide-embed"]')?.getAttribute('content');
  if (embed && isHttpUrl(embed)) return { embed };

  const rt = await loadRuntime();
  const dir = `slides/${sid}`;
  doc = doc.cloneNode(true);

  for (const link of [...doc.querySelectorAll('link[rel~="stylesheet"][href]')]) {
    const href = link.getAttribute('href');
    if (!isRelative(href)) continue;
    const path = resolvePath(dir, href);
    const css = await readText(pid, path);
    if (css == null) continue;
    const style = doc.createElement('style');
    style.setAttribute('data-from', href);
    style.textContent = await inlineCss(pid, css, dirname(path));
    link.replaceWith(style);
  }
  for (const style of doc.querySelectorAll('style:not([data-from])')) {
    style.textContent = await inlineCss(pid, style.textContent, dir);
  }
  for (const el of doc.querySelectorAll('[style*="url("]')) {
    el.setAttribute('style', await inlineCss(pid, el.getAttribute('style'), dir));
  }
  for (const el of doc.querySelectorAll('img[src],video[src],audio[src],source[src],video[poster]')) {
    for (const attr of ['src', 'poster']) {
      const v = el.getAttribute(attr);
      if (!isRelative(v)) continue;
      const url = await assetDataUrl(pid, resolvePath(dir, v));
      if (url) el.setAttribute(attr, url);
    }
  }

  if (mode === 'edit') {
    doc.querySelectorAll('script').forEach((s) => s.remove());
    for (const el of doc.querySelectorAll('*')) {
      for (const a of [...el.attributes]) if (/^on/i.test(a.name)) el.removeAttribute(a.name);
    }
  } else {
    for (const s of doc.querySelectorAll('script[src]')) {
      const src = s.getAttribute('src');
      if (!isRelative(src)) continue;
      const code = await readText(pid, resolvePath(dir, src));
      if (code == null) continue;
      s.removeAttribute('src');
      s.textContent = code.replace(/<\/script/gi, '<\\/script');
    }
  }

  const head = doc.head || doc.documentElement.insertBefore(doc.createElement('head'), doc.documentElement.firstChild);
  const base = doc.createElement('style');
  base.setAttribute('data-rt', '');
  base.textContent = `html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}` + (mode === 'edit' ? EDIT_CSS : '');
  head.prepend(base);
  const script = doc.createElement('script');
  script.setAttribute('data-rt', '');
  script.textContent = `window.__DECK_INIT__=${INIT_TOKEN};window.__DECK_MODE__=${JSON.stringify(mode)};\n`
    + rt.api + '\n' + (mode === 'capture' ? rt.capture + '\n' : '') + (mode === 'edit' ? rt.edit + '\n' : '');
  head.prepend(script);

  return { html: '<!doctype html>\n' + doc.documentElement.outerHTML };
}

export const parseSlide = (html) => new DOMParser().parseFromString(html, 'text/html');
