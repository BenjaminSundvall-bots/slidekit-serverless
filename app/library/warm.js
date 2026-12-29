// warm.js: the editor made ready before the click (2026-12-29). When the pointer rests on a presentation, when one is
// selected or reached with the keys, or a finger touches it, what the editor will ask for first is asked for now (the
// presentation, the looks, the fonts: app/server/serve.js keeps such an answer for five seconds, X-Warm), and what
// this page knows of the presentation is handed over for the editor's first frame (editor/first.js): its title, its
// size, the picture of its first slide and the list's first rows. Nothing is written by any of it, and nothing is
// asked for where the browser is told to save data. This file listens on the whole page; no other file knows of it.
(() => {
  if (typeof window.SLIDE_BASE !== "string") return; // (the answers are kept by the browser's own server)
  if (navigator.connection && navigator.connection.saveData) return;
  const HAND = "slide-deck-handover", REST = 80, AGAIN = 3000, ROWS = 12;
  const q = encodeURIComponent;
  const ask = (path) => fetch(path, { cache: "no-store", headers: { "X-Warm": "1" } });
  const asked = new Map(); // a presentation's id or name → when it was asked for, and what the editor is handed
  let code = 0;

  // The editor's own files (the worker fetches what it has not yet), and what every opening asks for.
  function warmCode() {
    if (Date.now() - code < AGAIN) return;
    code = Date.now();
    if (navigator.serviceWorker && navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage("slide-deck:warm");
    ask("/api/looks").catch(() => {});
    ask("/api/fonts").catch(() => {});
  }
  const hand = (talk) => {
    const kept = asked.get(talk);
    if (!kept || !kept.over) return;
    try { sessionStorage.setItem(HAND, JSON.stringify({ ...kept.over, t: Date.now() })); } catch (error) { /* no storage: the editor draws its frame without */ }
  };
  // What the editor is handed: the list's first rows as its outline has them (a slide: its picture, hidden or not; a
  // section: its name and what it holds). A picture's number is the slide's place among those shown.
  function handOver(talk, deck) {
    let i = 0, shown = 0;
    const picture = (hidden) => (hidden ? "" : `/thumbnails/${q(deck.name)}/${shown}.png`);
    const level = (items) => {
      const out = [];
      for (const item of items || []) {
        if (i >= ROWS) break;
        if (item && Array.isArray(item.items)) { out.push(["c", String(item.chapter || ""), level(item.items)]); continue; }
        const hidden = !!((deck.slides[i] || {}).hidden || (item && item.hidden));
        i += 1;
        if (!hidden) shown += 1;
        out.push(["s", picture(hidden), hidden ? 1 : 0]);
      }
      return out;
    };
    const list = level(deck.outline), size = deck.reveal || {}, first = deck.slides[0];
    return { from: "library", id: talk, name: deck.name, title: deck.title || "", count: deck.slides.length, w: Number(size.width) || 1280, h: Number(size.height) || 720, at: 0,
      pic: first && !first.hidden ? `/thumbnails/${q(deck.name)}/1.png` : "", list };
  }
  function warm(talk, plain) {
    warmCode();
    const kept = asked.get(talk);
    if (kept && Date.now() - kept.at < AGAIN) { if (plain) hand(talk); return; }
    const mine = { at: Date.now(), over: kept ? kept.over : null };
    asked.set(talk, mine);
    ask(`/api/deck/${q(talk)}?edit=1&editor=1`).then((answer) => (answer.ok ? answer.json() : null)).then((deck) => {
      if (!deck || !Array.isArray(deck.slides)) return;
      mine.over = handOver(talk, deck);
      // (Handed over as soon as it is known: an opening from the ⋯ menu or with Enter finds it too. Only for an opening
      // at the presentation's start: a link to one of its slides opens there.)
      if (plain && asked.get(talk) === mine) hand(talk);
    }).catch(() => {});
  }

  // What under the pointer, the focus or the finger opens the editor: a link to it, or the thing of the list that holds one.
  function target(node) {
    if (!node || !node.closest) return null;
    if (node.closest("#new, #fab")) return { code: true };
    const link = node.closest('a[href*="editor/?talk="]') || (node.closest(".pickable") || { querySelector: () => null }).querySelector('a[href*="editor/?talk="]');
    if (!link) return null;
    let params = null;
    try { params = new URL(link.href).searchParams; } catch (error) { return null; }
    return params.get("talk") ? { talk: params.get("talk"), plain: !params.has("slide"), key: link.getAttribute("href") } : null;
  }
  const go = (found) => { if (found.code) warmCode(); else warm(found.talk, found.plain); };
  let resting = null, over = "";
  document.addEventListener("pointerover", (event) => {
    if (event.pointerType === "touch") return;
    const found = target(event.target), key = found ? found.key || "new" : "";
    if (key === over) return;
    over = key;
    clearTimeout(resting);
    if (found) resting = setTimeout(() => go(found), REST);
  }, { passive: true });
  for (const kind of ["focusin", "pointerdown", "touchstart"]) {
    document.addEventListener(kind, (event) => { const found = target(event.target); if (found) go(found); }, { passive: true, capture: true });
  }
})();
