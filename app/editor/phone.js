// phone.js: what the editor adds on a phone (html.ws-phone, workspace.js; drawn by phone.css). Loaded with the editor and
// idle on a wider window: everything here is shown by phone.css only.
//   the strip of slides: a row of small pictures over the row of tools, the slide on show marked, a tap goes to one,
//     "+" at its end makes a new slide after the one on show; the drawer (☰) stays for reordering and chapters. A
//     picture is the slide's own copy (SlideDeck.copyOf, as the list's), made when it comes into view.
//   a swipe left or right on the slide goes to the next or the one before, when nothing is selected or being typed (a finger does
//     not drag things on a phone, workspace.js, so the gesture is free).
//   the on-screen keyboard: what it covers is said to phone.css (--ph-keys, html.ph-keys), which lifts the rows of
//     tools, the notes' and a sheet's foot over it.
//   html.ph-float while the tools of what is selected are shown (toolbar.js's floating toolbar, docked by phone.css).
window.SlidePhone = (() => {
  const root = document.documentElement;
  const PIC = 76; // a picture's width in the strip, px (phone.css .ph-pic)
  let view = null, deck = null, strip = null, add = null, items = [], drawnFor = "", seen = null, timer = 0;
  const on = () => root.classList.contains("ws-phone");
  const h = (tag, props, ...kids) => window.SlideCore.h(tag, props, ...kids);

  // ---------------------------------------------------------------- the strip of slides
  const hiddenAt = (i) => { const row = document.querySelector(`.ws-list .ws-row[data-i="${i}"]`); return !!row && row.classList.contains("hidden"); };
  function picture(item) {
    const section = view.slide(item.i), box = item.el.firstChild;
    if (!section) return;
    const copy = h("div", { className: "reveal ws-thumb" });
    copy.style.width = PIC + "px";
    copy.append(view.copyOf(section, PIC));
    // (As the list's pictures, outline.js: a copy is not the slide of that file, nor the slide on show, and holds no editor's helper.)
    copy.querySelectorAll("[data-file]").forEach((one) => one.removeAttribute("data-file"));
    copy.querySelectorAll(".edit-standin, .edit-slot, .edit-box").forEach((helper) => helper.remove());
    copy.querySelectorAll("[contenteditable]").forEach((one) => one.removeAttribute("contenteditable"));
    copy.querySelectorAll("section").forEach((one) => one.classList.remove("present"));
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    box.replaceChildren(copy);
    item.drawn = true;
  }
  function mark() {
    const here = view.here();
    items.forEach((item) => {
      item.el.classList.toggle("current", item.i === here);
      item.el.classList.toggle("hidden", hiddenAt(item.i));
      if (item.i === here) item.el.setAttribute("aria-current", "true"); else item.el.removeAttribute("aria-current");
    });
    const now = items[here];
    if (now && strip.clientWidth) strip.scrollTo({ left: now.el.offsetLeft - (strip.clientWidth - now.el.offsetWidth) / 2, behavior: "auto" });
    more(strip);
  }
  // Drawn anew when the slides are other slides or in another order; else only the slide on show's picture (it is the
  // one worked on) and the marks.
  function draw() {
    if (!strip || !on()) return;
    const order = deck.slides.map((slide) => slide.file).join("\n");
    if (order !== drawnFor) {
      drawnFor = order;
      if (seen) seen.disconnect();
      seen = new IntersectionObserver((entries) => entries.forEach((entry) => {
        const item = items[Number(entry.target.dataset.i)];
        if (entry.isIntersecting && item && !item.drawn) picture(item);
      }), { root: strip, rootMargin: "0px 240px" });
      root.style.setProperty("--ph-pic-h", Math.round(PIC * view.config.height / view.config.width) + "px");
      items = deck.slides.map((slide, i) => {
        const item = h("button", { type: "button", className: "ph-slide", title: `Slide ${i + 1}` }, h("span", { className: "ph-pic" }), String(i + 1));
        item.dataset.i = i;
        item.setAttribute("aria-label", `Slide ${i + 1} of ${deck.slides.length}`);
        return { i, el: item, drawn: false };
      });
      strip.replaceChildren(...items.map((item) => item.el), add);
      items.forEach((item) => seen.observe(item.el));
    } else {
      const now = items[view.here()];
      if (now && now.drawn) picture(now);
    }
    mark();
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(draw, 120); };

  // A row that scrolls sideways and has more to its right: its end fades (phone.css .ph-more).
  function more(row) { if (row) row.classList.toggle("ph-more", row.scrollLeft + row.clientWidth < row.scrollWidth - 4); }
  function rows() { for (const row of [strip, document.querySelector(".edit-context"), document.querySelector(".edit-float")]) more(row); }

  // ---------------------------------------------------------------- the on-screen keyboard, and the docked tools
  // Most browsers lay the keyboard over the page and only the part seen shrinks (visualViewport); one that makes the
  // window itself shorter needs nothing lifted (workspace.js lays the page out again), only the strip put away.
  let tallest = 0, wideWas = 0;
  function keyboard() {
    const vv = window.visualViewport, typing = (() => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName)); })();
    if (innerWidth !== wideWas) { wideWas = innerWidth; tallest = 0; }
    tallest = Math.max(tallest, innerHeight);
    const covered = on() && vv && Math.abs(vv.scale - 1) < 0.01 ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
    const up = covered > 120 || (on() && typing && innerHeight < tallest - 120);
    root.style.setProperty("--ph-keys", (covered > 120 ? covered : 0) + "px");
    if (root.classList.contains("ph-keys") !== up) root.classList.toggle("ph-keys", up);
  }
  function docked() {
    const bar = document.querySelector(".edit-float"), shown = on() && !!bar && !bar.hidden;
    if (root.classList.contains("ph-float") !== shown) root.classList.toggle("ph-float", shown);
    rows();
  }

  // ---------------------------------------------------------------- a swipe on the slide
  function swipes(stage) {
    let from = null;
    stage.addEventListener("touchstart", (event) => {
      const editor = window.SlideEditor && window.SlideEditor.host;
      from = on() && event.touches.length === 1 && !(editor && (editor.editing || editor.selected)) && !(window.SlideZoom && window.SlideZoom.zoomed())
        && !(window.visualViewport && window.visualViewport.scale > 1.01) ? { x: event.touches[0].clientX, y: event.touches[0].clientY, t: event.timeStamp } : null;
    }, { passive: true });
    stage.addEventListener("touchmove", (event) => { if (event.touches.length > 1) from = null; }, { passive: true });
    stage.addEventListener("touchend", (event) => {
      const start = from, touch = event.changedTouches[0];
      from = null;
      if (!start || !touch || event.touches.length) return;
      // (A finger moving a thing sideways is not a swipe: only with nothing selected, before and after.)
      const editor = window.SlideEditor && window.SlideEditor.host;
      if (editor && (editor.selected || editor.editing)) return;
      const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
      if (Math.abs(dx) < 64 || Math.abs(dx) < 2.5 * Math.abs(dy) || event.timeStamp - start.t > 600) return;
      const to = view.here() + (dx < 0 ? 1 : -1);
      if (to >= 0 && to < deck.slides.length) view.go(to);
    }, { passive: true });
  }

  function start() {
    view = window.SlideDeck;
    deck = view.deck;
    const stage = document.querySelector("body > .reveal");
    if (deck.name) {
      strip = h("nav", { className: "edit-ui ws-ui ph-strip" });
      strip.setAttribute("aria-label", "Slides");
      add = h("button", { type: "button", className: "ph-add", title: "New slide after this one" }, "+");
      add.setAttribute("aria-label", "New slide");
      add.addEventListener("click", () => window.SlideOutline.newSlide(undefined, true));
      strip.addEventListener("click", (event) => {
        const item = event.target.closest(".ph-slide");
        if (item) view.go(Number(item.dataset.i));
      });
      strip.addEventListener("scroll", () => more(strip), { passive: true });
      document.body.append(strip);
      window.Reveal.on("slidechanged", (event) => {
        // (The slide left was the one worked on: its picture is brought up to date.)
        const left = event.previousSlide && items.find((item) => item.drawn && view.slide(item.i) === event.previousSlide);
        if (left && on()) picture(left);
        later();
      });
      // The list of slides is drawn again after every change of the outline, and the picture of the slide on show after
      // every change to it (outline.js): the strip follows the list.
      const list = document.querySelector(".ws-list .ws-scroll");
      if (list) new MutationObserver(later).observe(list, { childList: true, subtree: true });
      if (stage) swipes(stage);
    }
    new MutationObserver(() => { docked(); if (on() && strip && !drawnFor) later(); }).observe(root, { attributes: true, attributeFilter: ["class"] });
    // (The floating toolbar is made when first needed, toolbar.js: found when it joins the page, then watched.)
    const watch = (bar) => { bar.addEventListener("scroll", () => more(bar), { passive: true }); new MutationObserver(docked).observe(bar, { attributes: true, attributeFilter: ["hidden"], childList: true }); };
    const had = document.querySelector(".edit-float");
    if (had) watch(had);
    else {
      const wait = new MutationObserver(() => { const bar = document.querySelector(".edit-float"); if (bar) { wait.disconnect(); watch(bar); docked(); } });
      wait.observe(document.body, { childList: true });
    }
    for (const row of [document.querySelector(".edit-context")]) if (row) { row.addEventListener("scroll", () => more(row), { passive: true }); new MutationObserver(() => more(row)).observe(row, { childList: true, subtree: true }); }
    if (window.visualViewport) { window.visualViewport.addEventListener("resize", keyboard); window.visualViewport.addEventListener("scroll", keyboard); }
    window.addEventListener("resize", () => { keyboard(); rows(); });
    document.addEventListener("focusin", keyboard);
    document.addEventListener("focusout", () => setTimeout(keyboard, 0));
    keyboard();
    docked();
    later();
  }
  return { start };
})();
