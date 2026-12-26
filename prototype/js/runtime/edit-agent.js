// Injected in 'edit' mode. Runs inside the sandboxed slide frame and handles selection,
// dragging, resizing and in-place text editing, then reports each finished change to the
// editor, which owns the real document.
(() => {
  const post = (m) => parent.postMessage(Object.assign({ __ed: 1 }, m), '*');
  let sel = null, editing = null, editStart = '', act = null, lastTap = { el: null, at: 0 };

  const host = document.createElement('div');
  host.id = '__ed';
  host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647';
  const sh = host.attachShadow({ mode: 'open' });
  sh.innerHTML = '<style>'
    + '.hov,.box{position:fixed;box-sizing:border-box;pointer-events:none;display:none}'
    + '.hov{border:1px dashed #60a5fa}.box{border:2px solid #3b82f6}'
    + '.h{position:absolute;width:16px;height:16px;margin:-9px;background:#fff;border:2px solid #3b82f6;border-radius:50%;box-sizing:border-box;pointer-events:auto;touch-action:none}'
    + '[data-h=nw]{left:0;top:0;cursor:nwse-resize}[data-h=ne]{left:100%;top:0;cursor:nesw-resize}'
    + '[data-h=sw]{left:0;top:100%;cursor:nesw-resize}[data-h=se]{left:100%;top:100%;cursor:nwse-resize}'
    + '[data-h=e]{left:100%;top:50%;cursor:ew-resize}[data-h=s]{left:50%;top:100%;cursor:ns-resize}'
    + '</style><div class="hov"></div><div class="box">'
    + ['nw', 'ne', 'sw', 'se', 'e', 's'].map((k) => '<div class="h" data-h="' + k + '"></div>').join('') + '</div>';
  const box = sh.querySelector('.box'), hov = sh.querySelector('.hov');

  const byEid = (id) => document.querySelector('[data-eid="' + id + '"]');
  const num = (v, fallback) => { const n = parseFloat(v); return isNaN(n) ? fallback : n; };

  function put(node, el) {
    if (!el || !el.isConnected) { node.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    node.style.cssText = 'display:block;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
  }

  function info(el) {
    const cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return {
      eid: el.dataset.eid, tag: el.tagName.toLowerCase(),
      abs: cs.position === 'absolute' || cs.position === 'fixed',
      x: Math.round(num(cs.left, r.left)), y: Math.round(num(cs.top, r.top)),
      w: Math.round(r.width), h: Math.round(r.height),
      color: cs.color, backgroundColor: cs.backgroundColor, fontSize: cs.fontSize, fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle, textAlign: cs.textAlign, opacity: cs.opacity, borderRadius: cs.borderTopLeftRadius,
      src: el.getAttribute('src'),
    };
  }

  function select(el) {
    sel = el || null;
    put(box, sel);
    post({ type: 'select', info: sel ? info(sel) : null });
  }

  // Normal click picks the top-level block; with Alt/Ctrl/Cmd it picks the exact element.
  function pick(t, deep) {
    if (!(t instanceof Element) || host.contains(t)) return null;
    let el = t.closest('[data-eid]');
    if (!el || el === document.body || el === document.documentElement) return null;
    if (deep) return el;
    if (sel && sel.contains(el)) return sel;
    while (el.parentElement && el.parentElement !== document.body) el = el.parentElement;
    return el.hasAttribute('data-eid') ? el : null;
  }

  function startAct(e, kind, hnd) {
    const cs = getComputedStyle(sel);
    const abs = cs.position === 'absolute' || cs.position === 'fixed';
    if (kind === 'move' && !abs) return;
    const w = num(cs.width, sel.offsetWidth), h = num(cs.height, sel.offsetHeight);
    act = {
      kind, hnd, abs, moved: false, x: e.clientX, y: e.clientY,
      l: num(cs.left, sel.offsetLeft), t: num(cs.top, sel.offsetTop), w, h,
      ratio: sel.tagName === 'IMG' && w ? h / w : 0,
    };
    try { document.documentElement.setPointerCapture(e.pointerId); } catch (err) { /* fine */ }
  }

  function startEdit() {
    if (!sel || /^(IMG|IFRAME|VIDEO|AUDIO|CANVAS|SVG|HR)$/i.test(sel.tagName)) return;
    if (sel.querySelector('canvas,iframe,video')) return;
    editing = sel;
    editStart = sel.innerHTML;
    sel.setAttribute('contenteditable', 'true');
    sel.focus();
    getSelection().selectAllChildren(sel);
    hov.style.display = 'none';
  }

  function endEdit() {
    if (!editing) return;
    const el = editing;
    editing = null;
    el.removeAttribute('contenteditable');
    getSelection().removeAllRanges();
    put(box, sel);
    if (el.innerHTML !== editStart) post({ type: 'html', eid: el.dataset.eid, html: el.innerHTML });
  }

  const px = (v) => Math.round(v) + 'px';
  const report = () => {
    const props = {};
    for (const k of ['left', 'top', 'width', 'height']) if (sel.style[k]) props[k] = sel.style[k];
    post({ type: 'style', eid: sel.dataset.eid, props });
    post({ type: 'select', info: info(sel) });
  };

  document.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const first = e.composedPath()[0];
    if (editing) { if (editing.contains(e.target)) return; endEdit(); }
    if (first && first.dataset && first.dataset.h && sel) { e.preventDefault(); startAct(e, 'resize', first.dataset.h); return; }
    const el = pick(e.target, e.altKey || e.ctrlKey || e.metaKey);
    // Double tap, for touch screens where no dblclick event arrives.
    const now = Date.now();
    if (el && el === lastTap.el && now - lastTap.at < 350 && e.pointerType !== 'mouse') {
      lastTap = { el: null, at: 0 };
      if (el !== sel) select(el);
      startEdit();
      return;
    }
    lastTap = { el, at: now };
    if (el !== sel) select(el);
    if (el) startAct(e, 'move');
  }, true);

  document.addEventListener('pointermove', (e) => {
    if (!act) {
      if (!editing) put(hov, pick(e.target, e.altKey || e.ctrlKey || e.metaKey));
      return;
    }
    const dx = e.clientX - act.x, dy = e.clientY - act.y;
    if (!act.moved && Math.hypot(dx, dy) < 3) return;
    act.moved = true;
    hov.style.display = 'none';
    const s = sel.style;
    if (act.kind === 'move') {
      s.left = px(act.l + dx);
      s.top = px(act.t + dy);
    } else {
      const k = act.hnd;
      let l = act.l, t = act.t, w = act.w, h = act.h;
      if (k.includes('e')) w += dx;
      if (k.includes('s')) h += dy;
      if (k.includes('w')) w -= dx;
      if (k.includes('n')) h -= dy;
      w = Math.max(10, w);
      h = Math.max(10, h);
      if (act.ratio && k.length === 2) h = w * act.ratio;
      if (k.includes('w')) l = act.l + (act.w - w);
      if (k.includes('n')) t = act.t + (act.h - h);
      if (k !== 's') s.width = px(w);
      if (k !== 'e' && !(act.ratio && k.length === 2 && !sel.style.height)) s.height = px(h);
      if (act.abs && k.includes('w')) s.left = px(l);
      if (act.abs && k.includes('n')) s.top = px(t);
    }
    put(box, sel);
  }, true);

  const endAct = () => {
    if (!act) return;
    const moved = act.moved;
    act = null;
    if (moved && sel) report();
  };
  document.addEventListener('pointerup', endAct, true);
  document.addEventListener('pointercancel', endAct, true);

  document.addEventListener('dblclick', () => { if (!editing && sel) startEdit(); }, true);
  document.addEventListener('focusout', (e) => { if (editing && e.target === editing) endEdit(); }, true);
  addEventListener('blur', endEdit);

  document.addEventListener('keydown', (e) => {
    if (editing) {
      if (e.key === 'Escape') { e.preventDefault(); endEdit(); }
      return;
    }
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); post({ type: e.shiftKey ? 'redo' : 'undo' }); return; }
    if (mod && key === 'y') { e.preventDefault(); post({ type: 'redo' }); return; }
    if (!sel) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); post({ type: 'delete', eid: sel.dataset.eid }); }
    else if (mod && key === 'd') { e.preventDefault(); post({ type: 'duplicate', eid: sel.dataset.eid }); }
    else if (e.key === 'Escape') select(null);
    else if (e.key === 'Enter') { e.preventDefault(); startEdit(); }
    else if (e.key.startsWith('Arrow')) {
      const cs = getComputedStyle(sel);
      if (cs.position !== 'absolute' && cs.position !== 'fixed') return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      sel.style.left = px(num(cs.left, sel.offsetLeft) + d[0]);
      sel.style.top = px(num(cs.top, sel.offsetTop) + d[1]);
      put(box, sel);
      report();
    }
  }, true);

  // The slide is being edited, not used: links, forms and native drags stay inert.
  document.addEventListener('click', (e) => { if (!editing) e.preventDefault(); }, true);
  document.addEventListener('submit', (e) => e.preventDefault(), true);
  document.addEventListener('dragstart', (e) => e.preventDefault(), true);

  addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== parent || !m || m.__ed !== 1) return;
    if (m.type === 'select') select(m.eid != null ? byEid(m.eid) : null);
    else if (m.type === 'edit') { const el = byEid(m.eid); if (el) { if (el !== sel) select(el); window.focus(); startEdit(); } }
    else if (m.type === 'setStyle') {
      const el = byEid(m.eid);
      if (!el) return;
      for (const k in m.props) {
        if (m.props[k]) el.style.setProperty(k, m.props[k]); else el.style.removeProperty(k);
      }
      put(box, sel);
    }
  });

  const mount = () => { document.documentElement.appendChild(host); post({ type: 'ready' }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
