// The editor screen. The slide being edited lives here as an inert parsed document (the
// "model"); the sandboxed frame only displays it and reports what the user did.
import { h, debounce, toast, saveFile, uid, store, askText, askConfirm } from './util.js';
import { fs } from './fs.js';
import * as P from './projects.js';
import { compileSlide, parseSlide, fillInit, isHttpUrl } from './compile.js';
import { exportDeck, compileDeckSlide } from './exporter.js';
import { openSourceEditor } from './source-editor.js';
import * as GH from './github.js';
import { openSyncDialog, autoBackupOn } from './github-ui.js';

function toHex(c) {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+))?/.exec(c || '');
  if (!m) return { hex: '#000000', none: true };
  const hex = '#' + [1, 2, 3].map((i) => Math.round(+m[i]).toString(16).padStart(2, '0')).join('');
  return { hex, none: m[4] !== undefined && parseFloat(m[4]) === 0 };
}

async function acquireLock(name) {
  try {
    if (!navigator.locks) return () => {};
    return await new Promise((resolve, reject) => {
      navigator.locks.request(name, { ifAvailable: true }, (lock) => {
        if (!lock) { resolve(null); return undefined; }
        return new Promise((release) => resolve(release));
      }).catch(reject);
    });
  } catch { return () => {}; }
}

export async function openEditor(app, pid, onExit) {
  const project = await P.getProject(pid);
  if (!project) { onExit(); return null; }
  const releaseLock = await acquireLock('deck-' + pid);
  if (!releaseLock) {
    toast('This deck is already open in another tab.', 'error');
    onExit();
    return null;
  }

  let deck = await P.loadDeck(pid);
  const S = {
    sid: null, model: null, eid: 0, undo: [], redo: [], sel: null, mode: 'edit',
    deckState: {}, dirty: false, pendingSelect: null, ticket: 0, closed: false,
  };
  const thumbUrls = new Map();
  const cleanup = [];

  // ---------- layout ----------
  const frame = h('iframe', { class: 'stage-frame', title: 'Slide' });
  frame.setAttribute('sandbox', 'allow-scripts');
  let shown = frame;
  const holder = h('div', { class: 'stage-holder' }, frame);
  const stage = h('div', { class: 'stage' }, holder);
  const strip = h('div', { class: 'strip' });
  const panel = h('div', { class: 'panel' });
  const chip = h('button', { class: 'chip', title: 'GitHub sync', onclick: openSync }, 'Local only');
  const undoBtn = h('button', { title: 'Undo (Ctrl+Z)', onclick: undo }, '↶');
  const redoBtn = h('button', { title: 'Redo (Ctrl+Shift+Z)', onclick: redo }, '↷');
  const modeBtn = h('button', { title: 'Switch between editing and running the slide code', onclick: toggleMode }, '▶ Run');
  const imageInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const insertBtns = [
    h('button', { onclick: () => insertHtml('<h2 style="position: absolute; left: 80px; top: 80px; width: 800px;">Heading</h2>') }, 'Heading'),
    h('button', { onclick: () => insertHtml('<p style="position: absolute; left: 80px; top: 200px; width: 600px;">Double-click to edit this text</p>') }, 'Text'),
    h('button', { onclick: () => pickImage().then((src) => src && insertHtml(`<img src="${src.path}" alt="" style="position: absolute; left: 400px; top: 200px; width: ${src.width}px;">`)) }, 'Image'),
    h('button', { onclick: () => insertHtml('<div style="position: absolute; left: 440px; top: 260px; width: 400px; height: 200px; background-color: #38bdf8; border-radius: 16px;"></div>') }, 'Shape'),
    h('button', { title: 'A block driven by its own script', onclick: () => insertHtml(CODE_WIDGET) }, 'Code'),
  ];

  app.replaceChildren(h('div', { class: 'editor' },
    h('div', { class: 'topbar' },
      h('button', { class: 'ghost', onclick: onExit, title: 'Back to projects' }, '←'),
      h('strong', { class: 'title' }, deck.title || project.name),
      h('span', { class: 'sep' }), ...insertBtns,
      h('span', { class: 'sep' }), undoBtn, redoBtn, modeBtn,
      h('button', { onclick: openSource }, 'Source'),
      h('span', { class: 'grow' }),
      chip,
      h('button', { onclick: present }, 'Present'),
      h('button', { class: 'primary', onclick: doExport }, 'Export')),
    h('div', { class: 'side' },
      h('div', { class: 'strip-tools' },
        h('button', { title: 'New slide', onclick: () => addSlide(P.blankSlide()) }, '+'),
        h('button', { title: 'New slide showing a web page', onclick: addEmbed }, '🌐'),
        h('button', { title: 'Duplicate slide', onclick: dupSlide }, '⧉'),
        h('button', { title: 'Move up', onclick: () => moveSlide(-1) }, '↑'),
        h('button', { title: 'Move down', onclick: () => moveSlide(1) }, '↓'),
        h('button', { title: 'Delete slide', onclick: delSlide }, '🗑')),
      strip),
    stage, panel, imageInput));

  function fit() {
    const s = Math.min((stage.clientWidth - 32) / deck.width, (stage.clientHeight - 32) / deck.height);
    holder.style.width = deck.width + 'px';
    holder.style.height = deck.height + 'px';
    holder.style.transform = `scale(${Math.max(0.05, s)}) translate(-50%,-50%)`;
  }
  const ro = new ResizeObserver(fit);
  ro.observe(stage);
  cleanup.push(() => ro.disconnect());

  // ---------- model ----------
  const mEl = (eid) => S.model.querySelector(`[data-eid="${eid}"]`);
  const postEd = (m) => frame.contentWindow && frame.contentWindow.postMessage({ __ed: 1, ...m }, '*');

  function assignEids() {
    const seen = new Set();
    for (const el of [S.model.body, ...S.model.body.querySelectorAll('*')]) {
      const id = el.getAttribute('data-eid');
      if (!id || seen.has(id)) el.setAttribute('data-eid', String(++S.eid));
      seen.add(el.getAttribute('data-eid'));
    }
  }

  function serialize() {
    const clone = S.model.documentElement.cloneNode(true);
    clone.querySelectorAll('[data-eid]').forEach((e) => e.removeAttribute('data-eid'));
    return '<!doctype html>\n' + clone.outerHTML + '\n';
  }

  async function render() {
    const mine = ++S.ticket;
    const out = await compileSlide(pid, S.sid, S.model, { mode: S.mode, width: deck.width, height: deck.height });
    if (mine !== S.ticket || S.closed) return;
    let next = frame;
    if (out.embed) {
      const url = new URL(out.embed);
      if (url.origin === location.origin) next = h('div', { class: 'stage-msg' }, 'This address cannot be embedded.');
      else {
        next = h('iframe', { class: 'stage-frame', title: 'Embedded page', referrerPolicy: 'no-referrer' });
        next.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups');
        next.src = url.href;
      }
    } else {
      frame.srcdoc = fillInit(out.html, {
        state: S.deckState, index: deck.slides.indexOf(S.sid), count: deck.slides.length, id: S.sid,
      });
    }
    if (next !== shown) { holder.replaceChildren(next); shown = next; }
  }

  const saveSoon = debounce(() => saveNow(), 400);
  async function saveNow() {
    saveSoon.cancel();
    if (!S.dirty || !S.sid) return;
    S.dirty = false;
    await P.writeSlide(pid, S.sid, serialize());
  }

  function markDirty() {
    S.dirty = true;
    saveSoon();
    thumbSoon(S.sid);
    undoBtn.disabled = !S.undo.length;
    redoBtn.disabled = !S.redo.length;
  }

  function commit(fn, { rerender = true } = {}) {
    S.undo.push(S.model.documentElement.outerHTML);
    if (S.undo.length > 100) S.undo.shift();
    S.redo = [];
    fn();
    assignEids();
    markDirty();
    if (rerender) {
      if (S.pendingSelect == null && S.sel) S.pendingSelect = S.sel.eid;
      render();
    }
  }

  function restore(html) {
    S.model = parseSlide('<!doctype html>' + html);
    S.eid = Math.max(S.eid, ...[...S.model.querySelectorAll('[data-eid]')].map((e) => +e.getAttribute('data-eid') || 0));
    assignEids();
    if (S.sel) S.pendingSelect = S.sel.eid;
    S.sel = null;
    buildPanel();
    markDirty();
    render();
  }
  function undo() {
    if (!S.undo.length || S.mode !== 'edit') return;
    S.redo.push(S.model.documentElement.outerHTML);
    restore(S.undo.pop());
  }
  function redo() {
    if (!S.redo.length || S.mode !== 'edit') return;
    S.undo.push(S.model.documentElement.outerHTML);
    restore(S.redo.pop());
  }

  function setModelStyle(eid, props) {
    const el = mEl(eid);
    if (!el) return;
    for (const [k, v] of Object.entries(props)) {
      if (v) el.style.setProperty(k, v); else el.style.removeProperty(k);
    }
    if (!el.getAttribute('style')) el.removeAttribute('style');
  }

  // Applies a style change to the selected element: instantly in the frame, and (when
  // final) to the model with an undo step.
  function applyStyle(props, final = true) {
    if (!S.sel) return;
    const eid = S.sel.eid;
    postEd({ type: 'setStyle', eid, props });
    if (final) commit(() => setModelStyle(eid, props), { rerender: false });
  }

  function insertHtml(html) {
    if (S.mode !== 'edit' || isEmbedSlide()) { toast('Switch to Edit on a normal slide to insert things.'); return; }
    let el;
    S.sel = null;
    commit(() => {
      const t = S.model.createElement('template');
      t.innerHTML = html.trim();
      el = t.content.firstElementChild;
      S.model.body.append(el, '\n');
    });
    S.pendingSelect = el.getAttribute('data-eid');
  }

  function removeEl(eid) {
    S.sel = null;
    commit(() => { const el = mEl(eid); el && el.remove(); });
    buildPanel();
  }

  function dupEl(eid) {
    let copy;
    S.sel = null;
    commit(() => {
      const el = mEl(eid);
      if (!el) return;
      copy = el.cloneNode(true);
      [copy, ...copy.querySelectorAll('[data-eid]')].forEach((e) => e.removeAttribute('data-eid'));
      if (copy.style.left) copy.style.left = parseFloat(copy.style.left) + 24 + 'px';
      if (copy.style.top) copy.style.top = parseFloat(copy.style.top) + 24 + 'px';
      el.after(copy);
    });
    if (copy) S.pendingSelect = copy.getAttribute('data-eid');
  }

  // Text edited in the frame comes back as HTML. The frame's copy has inlined assets and
  // no scripts, so anything of that kind is taken from the model instead.
  function applyEditedHtml(eid, html) {
    const el = mEl(eid);
    if (!el) return;
    if (el.querySelector('script')) { toast('This block contains code. Edit it in the HTML box instead.'); render(); return; }
    const old = new Map([...el.querySelectorAll('[data-eid]')].map((e) => [e.getAttribute('data-eid'), e]));
    const t = S.model.createElement('template');
    t.innerHTML = html;
    for (const n of t.content.querySelectorAll('[data-eid]')) {
      const o = old.get(n.getAttribute('data-eid'));
      if (!o) continue;
      for (const a of ['src', 'poster', 'style']) {
        if (o.hasAttribute(a) && (n.getAttribute(a) || '').includes('data:')) n.setAttribute(a, o.getAttribute(a));
      }
    }
    S.pendingSelect = eid;
    commit(() => el.replaceChildren(t.content));
  }

  // ---------- frame messages ----------
  function onMessage(e) {
    const m = e.data;
    if (e.source !== frame.contentWindow || shown !== frame || !m) return;
    if (m.__ed === 1 && S.mode === 'edit') {
      if (m.type === 'ready') {
        if (S.pendingSelect != null) postEd({ type: 'select', eid: S.pendingSelect });
        S.pendingSelect = null;
      } else if (m.type === 'select') { S.sel = m.info; buildPanel(); }
      else if (m.type === 'style') commit(() => setModelStyle(m.eid, m.props), { rerender: false });
      else if (m.type === 'html') applyEditedHtml(m.eid, m.html);
      else if (m.type === 'delete') removeEl(m.eid);
      else if (m.type === 'duplicate') dupEl(m.eid);
      else if (m.type === 'undo') undo();
      else if (m.type === 'redo') redo();
    } else if (m.__deck === 1 && S.mode === 'run') {
      if (m.type === 'state') S.deckState[m.key] = m.value;
      else if (m.type === 'nav') navigate(m.to);
      else if (m.type === 'key') {
        if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(m.key)) navigate('next');
        else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(m.key)) navigate('prev');
      }
    }
  }
  window.addEventListener('message', onMessage);
  cleanup.push(() => window.removeEventListener('message', onMessage));

  function navigate(to) {
    let i = deck.slides.indexOf(S.sid);
    if (to === 'next') i++; else if (to === 'prev') i--;
    else if (typeof to === 'number') i = to - 1;
    else if (typeof to === 'string') i = deck.slides.indexOf(to);
    if (i >= 0 && i < deck.slides.length && deck.slides[i] !== S.sid) openSlide(deck.slides[i]);
  }

  function onKey(e) {
    if (document.querySelector('dialog[open], .sp-root') || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && key === 'y') { e.preventDefault(); redo(); }
    else if (mod && key === 's') { e.preventDefault(); saveNow().then(() => toast('Saved on this device')); }
  }
  window.addEventListener('keydown', onKey);
  cleanup.push(() => window.removeEventListener('keydown', onKey));

  // ---------- slides ----------
  const isEmbedSlide = () => !!S.model && isHttpUrl(S.model.querySelector('meta[name="slide-embed"]')?.getAttribute('content'));

  async function openSlide(sid) {
    await saveNow();
    S.sid = sid;
    S.model = parseSlide(await P.readSlide(pid, sid));
    S.model.querySelectorAll('[data-eid]').forEach((e) => e.removeAttribute('data-eid'));
    assignEids();
    S.undo = [];
    S.redo = [];
    S.sel = null;
    S.pendingSelect = null;
    undoBtn.disabled = redoBtn.disabled = true;
    renderStrip();
    buildPanel();
    await render();
  }

  function renderStrip() {
    strip.replaceChildren(...deck.slides.map((sid, i) => {
      const img = h('img', { alt: '' });
      if (thumbUrls.has(sid)) img.src = thumbUrls.get(sid);
      return h('button', { class: 'thumb' + (sid === S.sid ? ' active' : ''), 'data-sid': sid, onclick: () => openSlide(sid) },
        h('span', { class: 'n' }, String(i + 1)), img);
    }));
    strip.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }

  async function addSlide(html) {
    await saveNow();
    const sid = await P.addSlide(pid, deck, deck.slides.indexOf(S.sid) + 1, html);
    await openSlide(sid);
    queueThumb(sid);
  }
  async function addEmbed() {
    const url = await askText('Web page slide', { label: 'Address of the web page to show as a slide', value: 'https://', ok: 'Add' });
    if (!url) return;
    if (!isHttpUrl(url)) { toast('The address must start with http:// or https://', 'error'); return; }
    addSlide(P.embedSlide(url));
  }
  async function dupSlide() {
    await saveNow();
    const sid = await P.duplicateSlide(pid, deck, S.sid);
    await refreshThumb(sid);
    await openSlide(sid);
  }
  async function delSlide() {
    if (deck.slides.length < 2) { toast('A deck needs at least one slide.'); return; }
    if (!(await askConfirm('Delete this slide?', 'Delete'))) return;
    const sid = S.sid, i = deck.slides.indexOf(sid);
    S.dirty = false;
    await P.deleteSlide(pid, deck, sid);
    await openSlide(deck.slides[Math.min(i, deck.slides.length - 1)]);
  }
  async function moveSlide(d) {
    const i = deck.slides.indexOf(S.sid), j = i + d;
    if (j < 0 || j >= deck.slides.length) return;
    [deck.slides[i], deck.slides[j]] = [deck.slides[j], deck.slides[i]];
    await P.saveDeck(pid, deck);
    renderStrip();
  }

  // ---------- thumbnails ----------
  async function refreshThumb(sid) {
    try {
      const bytes = await fs.read(`${P.slideDir(pid, sid)}/thumb.jpg`);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      if (thumbUrls.has(sid)) URL.revokeObjectURL(thumbUrls.get(sid));
      thumbUrls.set(sid, url);
      const img = strip.querySelector(`[data-sid="${sid}"] img`);
      if (img) img.src = url;
      return true;
    } catch { return false; }
  }

  function captureInFrame(html) {
    return new Promise((resolve) => {
      const f = h('iframe', { class: 'capture-frame' });
      f.setAttribute('sandbox', 'allow-scripts');
      f.style.width = deck.width + 'px';
      f.style.height = deck.height + 'px';
      const done = (bytes) => {
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        f.remove();
        resolve(bytes);
      };
      const onMsg = (e) => {
        const m = e.data;
        if (e.source !== f.contentWindow || !m || m.__deck !== 1 || m.type !== 'captured') return;
        if (m.error) console.warn('Thumbnail failed:', m.error);
        done(m.buf ? new Uint8Array(m.buf) : null);
      };
      const timer = setTimeout(() => done(null), 8000);
      window.addEventListener('message', onMsg);
      f.srcdoc = html;
      document.body.append(f);
    });
  }

  async function embedThumb(url) {
    const c = h('canvas', { width: 320, height: Math.round(320 * deck.height / deck.width) });
    const g = c.getContext('2d');
    g.fillStyle = '#1f2937';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#cbd5e1';
    g.font = '16px system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText(new URL(url).hostname, c.width / 2, c.height / 2 + 5, c.width - 20);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
    return new Uint8Array(await blob.arrayBuffer());
  }

  async function makeThumb(sid) {
    if (S.closed || !deck.slides.includes(sid)) return;
    if (sid === S.sid) await saveNow();
    const doc = parseSlide(await P.readSlide(pid, sid));
    const out = await compileSlide(pid, sid, doc, { mode: 'capture', width: deck.width, height: deck.height });
    const bytes = out.embed
      ? await embedThumb(out.embed)
      : await captureInFrame(fillInit(out.html, {
        state: {}, index: deck.slides.indexOf(sid), count: deck.slides.length, id: sid, thumbWidth: 320,
      }));
    if (!bytes || S.closed) return;
    await fs.write(`${P.slideDir(pid, sid)}/thumb.jpg`, bytes);
    await refreshThumb(sid);
  }

  let thumbChain = Promise.resolve();
  const thumbPending = new Set();
  const queueThumb = (sid) => { thumbChain = thumbChain.then(() => makeThumb(sid)).catch((e) => console.warn(e)); return thumbChain; };
  const flushThumbs = debounce(() => { for (const sid of thumbPending) queueThumb(sid); thumbPending.clear(); }, 1200);
  const thumbSoon = (sid) => { thumbPending.add(sid); flushThumbs(); };

  // ---------- properties panel ----------
  const field = (label, ...controls) => h('label', { class: 'f' }, h('span', null, label), ...controls);
  const num = (label, value, onChange, attrs = {}) =>
    field(label, h('input', { type: 'number', value, ...attrs, onchange: (e) => onChange(e.target.value) }));
  const color = (label, css, prop) => {
    const { hex, none } = toHex(css);
    return field(label,
      h('input', {
        type: 'color', value: hex, class: none ? 'none' : '',
        oninput: (e) => applyStyle({ [prop]: e.target.value }, false),
        onchange: (e) => applyStyle({ [prop]: e.target.value }),
      }),
      h('button', { class: 'ghost small', title: 'Clear', onclick: (e) => { e.preventDefault(); applyStyle({ [prop]: '' }); } }, '✕'));
  };

  function buildPanel() {
    if (!S.model) return;
    if (S.mode === 'run') {
      panel.replaceChildren(h('h3', null, 'Running'),
        h('p', { class: 'hint' }, 'The slide\'s code is live and you can interact with it. Switch back to Edit to change the slide.'),
        h('p', { class: 'hint' }, 'Shared values: ' + (JSON.stringify(S.deckState) || '{}')),
        h('button', { onclick: () => { S.deckState = {}; render(); buildPanel(); } }, 'Reset shared values'));
      return;
    }
    const i = S.sel;
    if (!i) {
      const body = S.model.body;
      const embed = S.model.querySelector('meta[name="slide-embed"]');
      panel.replaceChildren(
        h('h3', null, 'Deck'),
        field('Title', h('input', {
          value: deck.title || '',
          onchange: async (e) => {
            deck.title = e.target.value;
            await P.saveDeck(pid, deck);
            await P.updateProject(pid, { name: deck.title });
            app.querySelector('.title').textContent = deck.title;
          },
        })),
        h('p', { class: 'hint' }, `${deck.width} × ${deck.height} · ${deck.slides.length} slides`),
        h('h3', null, 'Slide'),
        embed
          ? field('Web page', h('input', {
            value: embed.getAttribute('content'),
            onchange: (e) => {
              if (!isHttpUrl(e.target.value)) { toast('The address must start with http:// or https://', 'error'); return; }
              commit(() => {
                embed.setAttribute('content', e.target.value);
                S.model.querySelector('iframe')?.setAttribute('src', e.target.value);
              });
            },
          }))
          : field('Background',
            h('input', {
              type: 'color', value: toHex(body.style.backgroundColor).hex,
              onchange: (e) => commit(() => { body.style.backgroundColor = e.target.value; }),
            }),
            h('button', {
              class: 'ghost small', title: 'Use the theme background',
              onclick: () => commit(() => { body.style.removeProperty('background-color'); if (!body.getAttribute('style')) body.removeAttribute('style'); }),
            }, '✕')),
        h('p', { class: 'hint' }, 'Click an element to select it (Alt-click for a nested one). Drag to move, use the handles to resize, double-click to edit text. Delete removes, Ctrl+D duplicates, arrows nudge.'));
      return;
    }

    const el = mEl(i.eid);
    const htmlBox = h('textarea', { class: 'code', spellcheck: false, rows: 8 });
    if (el) {
      const c = el.cloneNode(true);
      [c, ...c.querySelectorAll('[data-eid]')].forEach((e) => e.removeAttribute('data-eid'));
      htmlBox.value = c.outerHTML;
    }
    const bold = parseInt(i.fontWeight, 10) >= 600;
    panel.replaceChildren(...[
      h('h3', null, `<${i.tag}>`),
      i.abs
        ? h('div', { class: 'grid2' },
          num('X', i.x, (v) => applyStyle({ left: v + 'px' })), num('Y', i.y, (v) => applyStyle({ top: v + 'px' })),
          num('W', i.w, (v) => applyStyle({ width: v + 'px' })), num('H', i.h, (v) => applyStyle({ height: v ? v + 'px' : '' })))
        : h('button', {
          title: 'Take this element out of the text flow so it can be dragged',
          onclick: () => applyStyle({ position: 'absolute', left: i.x + 'px', top: i.y + 'px', width: i.w + 'px', margin: '0' }),
        }, 'Make movable'),
      h('h3', null, 'Text'),
      /^(img|canvas|iframe|video|audio|svg|hr)$/.test(i.tag) ? null
        : h('button', { onclick: () => { frame.focus(); postEd({ type: 'edit', eid: i.eid }); } }, 'Edit text'),
      h('div', { class: 'grid2' },
        num('Size', parseFloat(i.fontSize), (v) => applyStyle({ 'font-size': v ? v + 'px' : '' }), { min: 1 }),
        color('Colour', i.color, 'color')),
      h('div', { class: 'row' },
        h('button', { class: bold ? 'on' : '', onclick: () => { applyStyle({ 'font-weight': bold ? '400' : '700' }); S.sel.fontWeight = bold ? '400' : '700'; buildPanel(); } }, 'B'),
        h('button', { class: i.fontStyle === 'italic' ? 'on' : '', onclick: () => { const v = i.fontStyle === 'italic' ? 'normal' : 'italic'; applyStyle({ 'font-style': v }); S.sel.fontStyle = v; buildPanel(); } }, 'I'),
        ...['left', 'center', 'right'].map((a) => h('button', {
          class: i.textAlign === a || (a === 'left' && i.textAlign === 'start') ? 'on' : '',
          onclick: () => { applyStyle({ 'text-align': a }); S.sel.textAlign = a; buildPanel(); },
        }, { left: '⇤', center: '↔', right: '⇥' }[a]))),
      h('h3', null, 'Appearance'),
      h('div', { class: 'grid2' },
        color('Fill', i.backgroundColor, 'background-color'),
        num('Radius', parseFloat(i.borderRadius) || 0, (v) => applyStyle({ 'border-radius': +v ? v + 'px' : '' }), { min: 0 })),
      field('Opacity', h('input', {
        type: 'range', min: 0, max: 1, step: 0.05, value: i.opacity,
        oninput: (e) => applyStyle({ opacity: e.target.value }, false),
        onchange: (e) => applyStyle({ opacity: e.target.value === '1' ? '' : e.target.value }),
      })),
      i.tag === 'img' ? h('button', {
        onclick: () => pickImage().then((src) => src && commit(() => mEl(i.eid)?.setAttribute('src', src.path))),
      }, 'Replace image') : null,
      h('h3', null, 'Arrange'),
      h('div', { class: 'row' },
        h('button', { onclick: () => commit(() => { const e = mEl(i.eid); e && e.parentNode.append(e); }) }, 'To front'),
        h('button', { onclick: () => commit(() => { const e = mEl(i.eid); e && e.parentNode.prepend(e); }) }, 'To back'),
        h('button', { onclick: () => dupEl(i.eid) }, 'Duplicate'),
        h('button', { class: 'danger', onclick: () => removeEl(i.eid) }, 'Delete')),
      h('h3', null, 'HTML'),
      htmlBox,
      h('button', {
        onclick: () => {
          const t = S.model.createElement('template');
          t.innerHTML = htmlBox.value.trim();
          if (!t.content.firstElementChild) { toast('Nothing to apply', 'error'); return; }
          const first = t.content.firstElementChild;
          S.sel = null;
          commit(() => mEl(i.eid)?.replaceWith(t.content));
          S.pendingSelect = first.getAttribute('data-eid');
        },
      }, 'Apply HTML')].filter(Boolean));
  }

  // ---------- images ----------
  function pickImage() {
    return new Promise((resolve) => {
      imageInput.value = '';
      imageInput.onchange = async () => {
        const file = imageInput.files[0];
        if (!file) { resolve(null); return; }
        try { resolve(await storeImage(file)); } catch (e) { toast(e.message, 'error'); resolve(null); }
      };
      imageInput.click();
    });
  }

  // Saves an image into the slide's assets folder, shrinking very large photos first.
  async function storeImage(file) {
    let bytes = new Uint8Array(await file.arrayBuffer());
    let name = file.name.replace(/[^\w.-]+/g, '-').toLowerCase() || 'image';
    let width = 480;
    if (/^image\/(png|jpeg|webp)$/.test(file.type)) {
      const bmp = await createImageBitmap(file);
      const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
      width = Math.min(480, bmp.width);
      if (scale < 1) {
        const c = h('canvas', { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const blob = await new Promise((ok) => c.toBlob(ok, type, 0.85));
        bytes = new Uint8Array(await blob.arrayBuffer());
        if (type === 'image/jpeg') name = name.replace(/\.\w+$/, '') + '.jpg';
      }
    }
    const dir = `${P.slideDir(pid, S.sid)}/assets`;
    if (await fs.exists(`${dir}/${name}`)) name = uid(4) + '-' + name;
    await fs.write(`${dir}/${name}`, bytes);
    return { path: `assets/${name}`, width };
  }

  // ---------- top bar actions ----------
  function toggleMode() {
    S.mode = S.mode === 'edit' ? 'run' : 'edit';
    modeBtn.textContent = S.mode === 'edit' ? '▶ Run' : '✎ Edit';
    modeBtn.classList.toggle('on', S.mode === 'run');
    S.sel = null;
    buildPanel();
    render();
  }

  async function present() {
    await saveNow();
    const root = document.body.appendChild(h('div'));
    const player = window.SlidePlayer(root, {
      ids: deck.slides, width: deck.width, height: deck.height, start: deck.slides.indexOf(S.sid),
      getSlide: (i) => compileDeckSlide(pid, deck, i),
      onExit: () => { player.destroy(); root.remove(); },
    });
  }

  async function doExport() {
    await saveNow();
    try {
      const blob = await exportDeck(pid, deck);
      const name = (deck.title || 'presentation').replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'presentation';
      if (await saveFile(name + '.html', blob)) toast(`Exported ${(blob.size / 1024).toFixed(0)} KB`);
    } catch (e) { console.error(e); toast('Export failed: ' + e.message, 'error'); }
  }

  function openSource() {
    openSourceEditor([
      { kind: 'slide', label: 'slide.html (this slide)', lang: 'html', get: serialize },
      { kind: 'theme', label: 'theme.css (all slides)', lang: 'css', path: `${P.root(pid)}/theme.css` },
      { kind: 'deck', label: 'deck.json', lang: 'json', path: `${P.root(pid)}/deck.json` },
    ], async (file, text) => {
      if (file.kind === 'slide') {
        S.sel = null;
        commit(() => { S.model = parseSlide(text); });
        buildPanel();
      } else {
        await fs.write(file.path, text);
        if (file.kind === 'deck') await reloadFromDisk();
        else { await render(); deck.slides.forEach(thumbSoon); }
      }
    });
  }

  // changed: paths that were just replaced by a pull, so stale thumbnails can be redrawn.
  async function reloadFromDisk(changed = []) {
    S.dirty = false;
    deck = await P.loadDeck(pid);
    const themeChanged = changed.some((p) => !p.startsWith('slides/'));
    for (const sid of deck.slides) {
      const touched = changed.some((p) => p.startsWith(`slides/${sid}/`));
      const gotThumb = changed.includes(`slides/${sid}/thumb.jpg`);
      if (!(await refreshThumb(sid)) || ((themeChanged || touched) && !gotThumb)) queueThumb(sid);
    }
    fit();
    await openSlide(deck.slides.includes(S.sid) ? S.sid : deck.slides[0]);
  }

  // ---------- GitHub ----------
  function openSync() {
    openSyncDialog(pid, { beforeSync: saveNow, afterPull: reloadFromDisk, onChanged: () => refreshSync() });
  }

  let backupTimer = 0;
  const backupDelay = () => +store.get('backup-delay') || 30000;
  async function refreshSync() {
    if (S.closed) return;
    try {
      const st = await GH.status(pid);
      if (!st) { chip.textContent = 'Local only'; chip.className = 'chip'; return; }
      const backedUp = st.count && st.sync.backupKey;
      chip.textContent = st.count ? `${st.count} unsaved change${st.count > 1 ? 's' : ''}` : 'Saved to GitHub';
      chip.className = 'chip ' + (st.count ? 'warn' : 'ok');
      clearTimeout(backupTimer);
      if (st.count && st.sync.commit && autoBackupOn() && GH.getToken() && navigator.onLine) {
        backupTimer = setTimeout(async () => {
          try {
            await saveNow();
            const r = await GH.backup(pid);
            if (!r.skipped) chip.textContent += ' · backed up';
          } catch (e) { console.warn('Backup failed', e); chip.textContent += ' · backup failed'; }
        }, backupDelay());
      }
      if (backedUp) chip.title = 'Last backup: ' + new Date(st.sync.backupAt).toLocaleString();
    } catch (e) { console.warn(e); }
  }
  const syncSoon = debounce(refreshSync, 1500);
  cleanup.push(fs.onChange((path) => { if (path.startsWith(P.root(pid) + '/')) syncSoon(); }));

  // ---------- lifecycle ----------
  async function teardown() {
    await saveNow();
    S.closed = true;
    clearTimeout(backupTimer);
    syncSoon.cancel();
    flushThumbs.cancel();
    cleanup.forEach((fn) => fn());
    thumbUrls.forEach((u) => URL.revokeObjectURL(u));
    releaseLock();
  }
  const onHide = () => { if (document.visibilityState === 'hidden') saveNow(); };
  document.addEventListener('visibilitychange', onHide);
  cleanup.push(() => document.removeEventListener('visibilitychange', onHide));

  if (!deck.slides.length) {
    await P.addSlide(pid, deck, 0, P.blankSlide());
  }
  fit();
  await openSlide(deck.slides[0]);
  for (const sid of deck.slides) if (!(await refreshThumb(sid))) queueThumb(sid);
  refreshSync();
  return teardown;
}

const CODE_WIDGET = `<div style="position: absolute; left: 400px; top: 220px; width: 480px; height: 280px;">
<canvas width="480" height="280" style="width: 100%; height: 100%;"></canvas>
<script>
(() => {
  const canvas = document.currentScript.previousElementSibling;
  const c = canvas.getContext('2d');
  let x = 60, y = 60, dx = 3, dy = 2;
  (function frame() {
    c.fillStyle = '#1e293b';
    c.fillRect(0, 0, 480, 280);
    c.fillStyle = '#38bdf8';
    c.beginPath();
    c.arc(x, y, 24, 0, 7);
    c.fill();
    if (x < 24 || x > 456) dx = -dx;
    if (y < 24 || y > 256) dy = -dy;
    x += dx;
    y += dy;
    requestAnimationFrame(frame);
  })();
})();
</script>
</div>`;
