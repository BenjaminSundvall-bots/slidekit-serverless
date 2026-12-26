// fittext.js: Fit text, for a group (Benjamin, 2026-12-03). Resizing a group never changes its
// type size by itself; this button does, when asked: every text in the group is made as large or as
// small as lets all of it fit, each text in its own box and all of it inside the group, with their
// sizes kept in proportion to one another. One step to undo. The row's Group tools call fit(host).
(() => {
  // The group's texts: its text boxes, lists and headings (in groups inside it too), not what is inside them.
  function textsOf(host, group) {
    const out = [];
    const walk = (el) => {
      for (const kid of el.children) {
        if (host.isGroup(kid)) walk(kid);
        else if (host.fits(kid) && kid.textContent.trim() && host.liveOf(kid)) out.push(kid);
      }
    };
    walk(group);
    return out;
  }

  function fit(host) {
    const group = host.selected;
    if (!group || !host.isGroup(group) || !host.liveOf(group) || host.whenPictures(fit, [host])) return;
    const texts = textsOf(host, group);
    if (!texts.length) { host.toast("There is no text in this group to fit."); return; }
    const live = texts.map((el) => host.liveOf(el));
    const base = live.map((el) => parseFloat(getComputedStyle(el).fontSize) || 16);
    const box = host.liveOf(group);
    const was = live.map((el) => el.style.fontSize);
    const fitsAt = (f) => {
      live.forEach((el, k) => { el.style.fontSize = (base[k] * f).toFixed(2) + "px"; });
      const g = box.getBoundingClientRect();
      return live.every((el) => {
        const r = el.getBoundingClientRect();
        const own = el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
        return own && r.right <= g.right + 1 && r.bottom <= g.bottom + 1 && r.left >= g.left - 1 && r.top >= g.top - 1;
      });
    };
    // The largest factor at which it all fits, between a fifth and five times the size now.
    let low = 0.2, high = 5;
    if (!fitsAt(low)) { live.forEach((el, k) => { el.style.fontSize = was[k]; }); host.toast("The text does not fit in this group even at a fifth of its size: make the group larger first.", true); return; }
    if (fitsAt(high)) low = high;
    else for (let i = 0; i < 16; i++) { const mid = (low + high) / 2; if (fitsAt(mid)) low = mid; else high = mid; }
    live.forEach((el, k) => { el.style.fontSize = was[k]; });
    if (Math.abs(low - 1) < 0.02) { host.toast("The text fits this group already."); return; }
    texts.forEach((el, k) => host.setStyle(el, { "font-size": Math.max(6, Math.round(base[k] * low)) + "px" }));
    host.commit();
    host.reselect();
    host.toast(`The group's text is ${Math.round(low * 100)}% of the size it was, to fit the group. ${window.SlideCore.keys.label("editor.undo")} takes it back.`);
  }

  window.SlideFitText = { fit };
})();
