// Injected into every slide. Gives slide code a small shared "notebook" and navigation:
//   deck.get(key)  deck.set(key, value)  deck.all()  deck.onChange(fn)
//   deck.next()  deck.prev()  deck.goTo(slideNumberOrId)
//   deck.index  deck.count  deck.id
(() => {
  const init = typeof window.__DECK_INIT__ === 'object' && window.__DECK_INIT__ ? window.__DECK_INIT__ : {};
  const state = Object.assign({}, init.state);
  const subs = new Set();
  const send = (m) => parent.postMessage(Object.assign({ __deck: 1 }, m), '*');
  const fire = (key) => subs.forEach((fn) => { try { fn(key, state[key]); } catch (e) { console.error(e); } });

  window.deck = {
    index: init.index || 0,
    count: init.count || 1,
    id: init.id || '',
    get: (key) => state[key],
    all: () => Object.assign({}, state),
    set(key, value) { state[key] = value; send({ type: 'state', key, value }); fire(key); },
    onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
    next: () => send({ type: 'nav', to: 'next' }),
    prev: () => send({ type: 'nav', to: 'prev' }),
    goTo: (to) => send({ type: 'nav', to }),
  };

  addEventListener('message', (e) => {
    const m = e.data;
    if (e.source !== parent || !m || m.__deck !== 1) return;
    if (m.type === 'state') { state[m.key] = m.value; fire(m.key); }
  });

  // Forward navigation keys to the player when the slide itself has keyboard focus.
  const KEYS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', ' ', 'Home', 'End', 'Escape', 'f', 'F'];
  addEventListener('keydown', (e) => {
    if (window.__DECK_MODE__ === 'edit') return;
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !KEYS.includes(e.key)) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (t && /^(BUTTON|A)$/.test(t.tagName) && e.key === ' ') return;
    send({ type: 'key', key: e.key });
  });
})();
