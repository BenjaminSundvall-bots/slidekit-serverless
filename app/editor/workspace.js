// workspace.js: the frame of the editor page (/editor/?talk=<name>), where ./run and the
// library page open a talk. Only that page loads this file (main.js fetches it): a talk that
// is only shown or presented, a thumbnail and an exported file never do.
//
// The page is the slide editor (editor.js), always on, with around it: the outline of the talk
// at the left (outline.js), the panel for Script and Code at the right, and in the bar at the
// top the way back to the library and Present, which turns this tab into the speaker view.
// Opened as /editor/?slide=<path>, the page works on one slide of the library by itself:
// the same editor, with no outline to change and nothing to present.
(() => {
  const core = window.SlideCore;
  const view = window.SlideDeck;
  const deck = view.deck;
  const lone = !deck.name; // one slide of the library, opened by itself
  const Reveal = window.Reveal;
  const AT = "slide-deck-at:" + (deck.name || "/" + deck.lone);
  const ui = {};
  let api = null;     // editor.js's own helpers: el, ask, settle, post, toast

  const stored = (key, fallback) => { try { return JSON.parse(sessionStorage.getItem(key)) ?? fallback; } catch (error) { return fallback; } };
  const store = (key, value) => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch (error) { /* no storage: the page still works */ } };
  const el = core.h; // (leaves out what is not there: a mark a slide does not have, say)
  const button = (label, tip, run, className) => { const b = el("button", { type: "button", title: tip || "", className: className || "" }, label); b.addEventListener("click", run); return b; };

  // The slide's box: as large as the room beside the list and under the bar allows, in the
  // slide's own proportions, so that what is around it is the desk and not more slide.
  //
  // The room at the right holds one thing at a time (panel.js): a side panel, the chat, or the
  // Code panel (code.js; slide and code edited at once), which takes a share of the room beside
  // the list unless its edge was dragged; that width is remembered in this browser, and whether it
  // was open is the preference editor.code.open. Under the slide is the strip of
  // speaker notes (manuscript.js), unless folded.
  // In the Handout focus the handout document takes the room beside the list (manuscript.js).
  const PANEL = "slide-deck-panel";
  const panel = (() => { try { return JSON.parse(localStorage.getItem(PANEL)) || {}; } catch (error) { return {}; } })();
  const keep = () => { try { localStorage.setItem(PANEL, JSON.stringify(panel)); } catch (error) { /* not remembered, then */ } };
  let started = false;
  const tabNow = () => (document.documentElement.classList.contains("coding") ? "code" : document.documentElement.classList.contains("chatting") ? "chat" : "");
  // The Code view is a panel beside the slide, opened from the rail (Code) as the others are, one
  // thing beside the slide at a time (Benjamin, 2026-12-03; it was under the slide before). Its width
  // is the preference editor.split.beside until its edge is dragged, then remembered in this browser.
  // (The code-below arrangement is kept in the CSS but no longer chosen.)
  // The bar, the row of tools and the list are drawn at ui.scale (workspace.css): the list's width
  // and where the work begins grow with it.
  const scale = () => Number(core.pref("ui.scale", 1)) || 1;
  // The room decides the arrangement, not the device (5c): below 1000 px (at ui.scale 1) the list of
  // slides is a drawer over the page, opened from the bar; below 600 px wide, or under 520 px high,
  // the editor is in its phone layout (ws-phone, phone.css): the same parts, placed for a small screen; the Code
  // view and the side panels are sheets under the slide or in the column beside it.
  const drawer = () => innerWidth < 1000 * scale();
  const phone = () => innerWidth < 600 || innerHeight < 520;
  const LIST = () => (drawer() ? 0 : 200 * scale());
  // The bar (title and menus, 64 px) and the row of tools (40 px); taller where a finger taps (workspace.css: --ws-top).
  // (A phone's bar is one row of 52 px, and its row of tools is at the bottom, under the thumb: phone.css.)
  // (A phone held upright, under 600 px wide: its row of tools is under the bar, 48 px, and nothing but the strip of slides
  // is at the bottom. On its side the row stays at the bottom.)
  const upright = () => innerWidth < 600;
  // A phone's sizes, px, in one place: fit() reckons with them and says them to phone.css (--ph-bar, --ph-tools), which
  // names no number of its own for them. bar: the bar's one row; tools: the row of tools where it stands under the bar
  // (upright, and in the column beside the slide); strip: the strip of slides; column: the least room beside a slide of
  // the screen's whole height for the bar, the tools and the notes to stand there (ph-beside); sheet: the least height
  // under the slide for the notes or a panel (ph-stacked).
  const PHONE = { bar: 52, tools: 48, strip: 72, column: 230, sheet: 110 };
  // (A phone on its side, where the slide at the screen's whole height leaves 230 px beside it: the bar, the row of
  // tools and the speaker notes are all in that column, and the slide has every pixel of the height: html.ph-beside.)
  const beside = () => { try { return phone() && !upright() && innerWidth - (Math.ceil((innerHeight - 8) * view.config.width / view.config.height) + 8) >= PHONE.column; } catch (e) { return false; } };
  const TOP = () => (phone() ? (upright() ? PHONE.bar + PHONE.tools : beside() ? 0 : PHONE.bar) : matchMedia("(any-pointer: coarse)").matches ? 116 : 104) * scale();
  // The side panel's rail at the right and the status bar at the bottom; neither on a phone.
  const RAIL = () => (phone() ? 0 : 68 * scale()); // (the rail's width: layout.css .sp-rail, workspace.css --ws-rail)
  // (On a phone the foot is the row of tools, 52 px and what the screen's own edge takes: measured, as phone.css draws it.)
  const FOOT = () => (phone() ? upright() || beside() ? 0 : Math.round((document.querySelector(".edit-context") || document.body).getBoundingClientRect().height) || 52 * scale() : (matchMedia("(any-pointer: coarse)").matches ? 44 : 24) * scale()); // (by touch its buttons are 44 px, as every control)
  const orientation = () => "side";
  // The row straight over the slide (Benjamin's mockup, 2026-12-09): the header's edge button on its left (footer.js, 20 px),
  // the slide's name centred (editor.js, placeName), its id on the right; 20 px at ui.scale. None on a phone.
  const ROW = () => (phone() ? 0 : Math.round(20 * scale()));
  function fit() {
    const stage = document.querySelector("body > .reveal"), root = document.documentElement;
    if (root.classList.contains("ws-drawer") !== drawer()) { root.classList.toggle("ws-drawer", drawer()); if (!drawer()) root.classList.remove("ws-list-open"); }
    if (root.classList.contains("ws-phone") !== phone()) {
      root.classList.toggle("ws-phone", phone());
    }
    const tab = tabNow(), room = innerWidth - LIST() - RAIL();
    // The Code view and the chat are apart (Benjamin, 2026-12-02): the code under the slide (the
    // default) leaves the room beside it to the chat or the side panel; beside it, it takes that room.
    const coding = root.classList.contains("coding"), chatting = root.classList.contains("chatting");
    const below = coding && orientation() === "below";
    if (root.classList.contains("code-below") !== below) root.classList.toggle("code-below", below);
    // (Where a panel beside the slide would leave it too little room, the panel takes the whole width over it.)
    // The side panel (panel.js: Themes, Layout…) and the chat are 300 px beside the slide (cohesion audit 12: one width).
    const paneled = root.classList.contains("paneling") || root.classList.contains("slide-versions") || root.classList.contains("commenting"); // (this slide's versions and the Comments panel: panels too)
    // A phone (phone.css): the slide at the top, as wide as the screen, and what is left under it for the speaker notes,
    // the strip of slides and a side panel, which opens there as a sheet with the slide still in view (`stacked`); on its
    // side, the slide at the left as tall as the room and the notes or a panel in the column beside it.
    const small = phone(), strip = small && !lone ? Math.round(PHONE.strip * scale()) : 0;
    const wideK = (innerWidth - 8) / view.config.width, roomTall = innerHeight - TOP() - FOOT() - 8;
    const stacked = small && roomTall - view.config.height * wideK >= PHONE.sheet + strip;
    const side = stacked || beside() ? 0 : paneled ? (room < 700 && !small ? room : Math.min(room, 300 * scale()))
      : chatting && !(coding && !below) ? (room < 700 ? room : 300 * scale())
      : coding && !below ? (small ? Math.min(room, 300 * scale()) : room < 760 ? room : Math.round(Math.max(280, Math.min(room - 240, room * (panel.share || core.pref("editor.split.beside", 0.36)))))) : 0;
    // (On a short screen, a phone on its side, the notes take at most a quarter of the height: the slide comes first.)
    const under = small ? 0 : root.classList.contains("noting") ? Math.min(window.SlideManuscript.notesHeight(), innerHeight < 520 ? Math.round(innerHeight * 0.25) : Infinity)
      : root.classList.contains("notes-folded") ? 30 : 0;
    const top = TOP() + ROW(); // the bar and the row of tools under it, and the row over the slide (its header button, name and id)
    const tall = innerHeight - top - under - FOOT();
    root.style.setProperty("--ws-rail", RAIL() + "px");
    root.style.setProperty("--ws-foot", FOOT() + "px");
    // Below: the code takes a share of the height (its slim header included), the slide the rest.
    const code = below ? Math.round(Math.max(120, Math.min(tall - 180, tall * (panel.below || 0.3)))) : 0;
    root.style.setProperty("--ws-panel", side + "px");
    root.style.setProperty("--ws-notes", under + "px");
    root.style.setProperty("--ws-code", code + "px");
    if (ui.tabs) {
      ui.tabs.hidden = ui.divider.hidden = !coding;
      const here = deck.slides[view.here()];
      ui.file.textContent = coding && here ? `slides/${here.file}` : "";
      ui.divider.title = below ? "Drag to resize the code" : "Drag to make the code wider or narrower";
    }
    // (Under the slide stands its Footer row, as the Header row stands over it: `low` keeps air between that row and
    // the speaker notes or the status bar, at every interface size. It costs the slide 14 px of height at most.)
    const low = phone() ? 0 : Math.round(14 * scale());
    const pad = phone() ? 4 : side || code ? 10 : 16, x = LIST(), y = top;
    let w = room - side - 2 * pad, h = tall - code - 2 * pad - low;
    const k = Math.max(0.1, Math.min(w / view.config.width, h / view.config.height));
    // (A phone's slide is not centred in the room: its room is cut to the slide's own size, at the top or at the left,
    // and what is left is said to phone.css: --ph-rest, where the notes and a sheet begin, and --ph-strip.)
    if (small) {
      if (stacked) h = Math.min(h, Math.ceil(view.config.height * k)); else if (!side) w = Math.min(w, Math.ceil(view.config.width * k));
      const rest = stacked ? y + h + 2 * pad : innerWidth - (w + 2 * pad) >= 200 ? w + 2 * pad : innerWidth;
      root.style.setProperty("--ph-rest", rest + "px");
      root.style.setProperty("--ph-strip", (stacked ? strip : 0) + "px");
      root.style.setProperty("--ws-top", TOP() + "px");
      root.style.setProperty("--ph-bar", PHONE.bar + "px");
      root.style.setProperty("--ph-tools", PHONE.tools + "px");
    } else if (root.style.getPropertyValue("--ph-rest")) for (const name of ["--ph-rest", "--ph-strip", "--ws-top", "--ph-bar", "--ph-tools"]) root.style.removeProperty(name);
    if (root.classList.contains("ph-beside") !== (small && !stacked && beside())) root.classList.toggle("ph-beside", small && !stacked && beside());
    if (root.classList.contains("ph-top") !== (small && upright())) root.classList.toggle("ph-top", small && upright());
    if (root.classList.contains("ph-stacked") !== stacked) root.classList.toggle("ph-stacked", stacked);
    if (root.classList.contains("ph-side") !== (small && !stacked)) root.classList.toggle("ph-side", small && !stacked);
    // Zoomed (zoom.js): the stage is larger or smaller than Fit, moved about, and clipped to the room.
    const z = { ...(window.SlideZoom ? window.SlideZoom.place({ x: x + pad, y: y + pad, w, h }, k, view.config.width, view.config.height)
      : { left: x + pad + (w - Math.floor(view.config.width * k)) / 2, top: y + pad + (h - Math.floor(view.config.height * k)) / 2, width: Math.floor(view.config.width * k), height: Math.floor(view.config.height * k) }) };
    const roomW = small && !stacked && !side ? w + 2 * pad : room - side, roomH = stacked ? h + 2 * pad : tall - code;
    if (window.SlideZoom) window.SlideZoom.setRoom({ x, y, w: roomW, h: roomH });
    const zoomed = window.SlideZoom && window.SlideZoom.zoomed();
    // A slide's name of several lines (editor.js, nameExtra; Benjamin, 2026-12-10): the row grows by them and the slide
    // moves down as much, its size kept, into the room under it (to the notes' or the status bar's edge); what that room
    // lacks, the row takes from the space over it. Only where the room is too short for both is the slide made smaller,
    // by what is still missing, its bottom where it would be. (Zoomed, the slide is not moved for it: see below.)
    const extra = !zoomed && !phone() && window.SlideEditor && window.SlideEditor.nameExtra ? window.SlideEditor.nameExtra(z.width) : 0;
    if (extra > 0) {
      const below = Math.max(0, Math.floor(y + roomH - low - 2 - (z.top + z.height))), above = Math.max(0, Math.floor(z.top - ROW() - 1 - TOP()));
      const down = Math.min(extra, below), short = Math.max(0, extra - down - above);
      z.top += down;
      if (short > 0) {
        const height = z.height - short, width = Math.floor(z.width * height / z.height);
        z.left += (z.width - width) / 2;
        Object.assign(z, { top: z.top + short, width, height });
      }
      if (window.SlideZoom && window.SlideZoom.placed) window.SlideZoom.placed(z); // (zoom.js reckons the pointer's point from where the slide is)
    }
    // (To the room itself, not the slide: an inset below 0 reaches past the slide, so what sticks out of it shows (edge.js).)
    const clip = zoomed ? `inset(${y - z.top}px ${z.left + z.width - x - roomW}px ${z.top + z.height - y - roomH}px ${x - z.left}px)` : "";
    Object.assign(stage.style, { left: z.left + "px", top: z.top + "px", width: z.width + "px", height: z.height + "px", right: "auto", bottom: "auto", clipPath: clip });
    // The name's band directly over the slide's top edge, at every zoom where that edge is in view (Benjamin, 2026-12-10:
    // it follows the slide as panes open and close). Only with the edge scrolled out of view is it pinned to the room's
    // top, one line as wide as the room. Zoomed, the slide stays where the zoom put it: the band spans the part of it in
    // view, and a long name grows upward only where the space over the slide holds it (else one line, its tooltip the rest).
    // (By the slide as drawn, not the stage: reveal.js rounds its scale to hundredths and centres the slide in the stage, so
    // the two differ by up to a few pixels; the Header button goes by the slide drawn too, footer.js.)
    if (window.SlideEditor && window.SlideEditor.placeName) {
      const cw = view.config.width, ch = view.config.height, s = Math.round(Math.min(z.width / cw, z.height / ch) * 100) / 100;
      const d = { left: z.left + (z.width - cw * s) / 2, top: z.top + (z.height - ch * s) / 2, width: cw * s };
      let at;
      if (zoomed && d.top < y) at = { left: x + pad, top: TOP(), width: w, height: ROW(), pinned: true, room: true };
      else {
        let left = d.left, width = d.width, lift = extra, want = extra;
        if (zoomed) {
          left = Math.max(d.left, x); width = Math.min(d.left + d.width, x + roomW) - left;
          want = !phone() && window.SlideEditor.nameExtra ? window.SlideEditor.nameExtra(width) : 0;
          lift = want <= d.top - ROW() - 1 - TOP() ? want : 0;
        }
        at = { left, top: Math.max(TOP(), d.top - ROW() - lift - 1), width, height: ROW() + lift, extra: lift, want, pinned: lift < want };
      }
      window.SlideEditor.placeName(at);
    }
    if (ui.tabs && started) core.choose("editor.code.open", tab === "code"); // (the Code panel as it was left: a preference)
    Reveal.layout();
  }
  // ---------------------------------------------------------------- find and replace
  // In the text of this presentation's slides and their speaker notes (as PowerPoint and Google
  // Slides search slides and notes), never in the markup. A hit goes to its slide; Replace all
  // writes each slide that has one (a quick save each; a linked slide changes everywhere it is used).
  const textNodes = (root) => {
    const out = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement || !node.parentElement.closest("script, style, aside.lecture-notes")) out.push(node);
    }
    return out;
  };
  const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Find next and Replace one (review item 16, as PowerPoint and Google Slides): Enter (or Find next) goes
  // to the next match from the slide on show, Shift+Enter to the one before; the match is marked on its
  // slide (the Highlight API, nothing in the page's text), or said to be in the speaker notes. Replace
  // changes that one match (one quick save, one Ctrl+Z) and goes on to the next.
  const MARK = "ws-find";
  function findDialog(replacing, given = {}) {
    document.querySelectorAll(".ws-find").forEach((old) => old.remove());
    const find = el("input", { type: "search", placeholder: "Find", className: "ws-search" });
    const swap = el("input", { type: "text", placeholder: "Replace with", className: "ws-search" });
    const kase = el("input", { type: "checkbox" });
    const found = el("div", { className: "ws-found" });
    const where = el("p", { className: "ws-where", role: "status" });
    let cur = -1, linkedOk = false;
    const unmark = () => { if (window.CSS && CSS.highlights) CSS.highlights.delete(MARK); };
    const close = () => { unmark(); dialog.remove(); };
    const pattern = () => (find.value ? new RegExp(escaped(find.value), kase.checked ? "g" : "gi") : null);
    const hits = () => {
      const re = pattern();
      if (!re) return [];
      return deck.slides.map((slide, i) => {
        const text = textNodes(window.SlideSource.parse(slide.text || "")).map((node) => node.data).join(" ").replace(/\s+/g, " ");
        const n = (text.match(re) || []).length;
        const at = text.search(re);
        return n ? { i, n, file: slide.file, linked: !!(slide.shared && (slide.shared.users || []).length), snippet: text.slice(Math.max(0, at - 30), at + find.value.length + 40) } : null;
      }).filter(Boolean);
    };
    // Every match one by one, in the presentation's order (a slide shown at several places once, at its
    // first): its text node among the slide's, where in it, and whether it is in the speaker notes.
    const matches = () => {
      const re = pattern(), out = [], seen = new Set();
      if (!re) return out;
      deck.slides.forEach((slide, i) => {
        if (seen.has(slide.file)) return;
        seen.add(slide.file);
        let shown = 0;
        textNodes(window.SlideSource.parse(slide.text || "")).forEach((node, n) => {
          const notes = !!node.parentElement && !!node.parentElement.closest("aside");
          for (const m of node.data.matchAll(re)) {
            out.push({ i, file: slide.file, n, at: m.index, len: m[0].length, notes, k: notes ? -1 : shown, linked: !!(slide.shared && (slide.shared.users || []).length) });
            if (!notes) shown += 1;
          }
        });
      });
      return out;
    };
    // The k-th match on the slide as drawn, marked (its live text, the editor's own things left out).
    function mark(m) {
      unmark();
      if (m.notes || !(window.CSS && CSS.highlights && window.Highlight)) return;
      const live = view.slide(m.i), re = pattern();
      if (!live || !re) return;
      const walker = document.createTreeWalker(live, NodeFilter.SHOW_TEXT);
      let k = 0;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const p = node.parentElement;
        if (!p || p.closest("aside, script, style, .edit-ui, mjx-container, .MathJax, .katex")) continue;
        for (const hit of node.data.matchAll(re)) {
          if (k === m.k) {
            const range = document.createRange();
            range.setStart(node, hit.index);
            range.setEnd(node, hit.index + hit[0].length);
            CSS.highlights.set(MARK, new Highlight(range));
            const box = range.getBoundingClientRect();
            if (window.SlideZoom && window.SlideZoom.zoomed() && window.SlideZoom.show) window.SlideZoom.show(box);
            return;
          }
          k += 1;
        }
      }
    }
    function say(list) {
      if (!find.value) { where.textContent = ""; return; }
      if (!list.length) { where.textContent = "No match."; return; }
      if (cur < 0) { where.textContent = `${list.length} match${list.length > 1 ? "es" : ""}.`; return; }
      const m = list[cur];
      where.textContent = `Match ${cur + 1} of ${list.length}, slide ${m.i + 1}${m.notes ? ", in its speaker notes" : ""}.`;
    }
    // The next match (d = 1) or the one before (d = -1); from the slide on show when none is current yet.
    function step(d) {
      const list = matches();
      if (!list.length) { cur = -1; say(list); unmark(); return; }
      if (cur < 0 || cur >= list.length) {
        const here = view.here();
        cur = d > 0 ? list.findIndex((m) => m.i >= here) : list.map((m) => m.i <= here).lastIndexOf(true);
        if (cur < 0) cur = d > 0 ? 0 : list.length - 1;
      } else cur = (cur + d + list.length) % list.length;
      const m = list[cur];
      if (view.here() !== m.i) view.go(m.i);
      requestAnimationFrame(() => mark(m));
      say(list);
    }
    async function replaceOne() {
      let list = matches();
      if (cur < 0 || cur >= list.length) { step(1); return; }
      const m = list[cur];
      if (!(await api.settle())) return;
      if (m.linked && !linkedOk) {
        const sure = await api.ask("This slide is linked", ["Also in other presentations: the change shows there too."], [["cancel", "Cancel"], ["go", "Replace"]], "cancel");
        if (sure !== "go") return;
        linkedOk = true;
      }
      const slide = deck.slides[m.i];
      const tree = document.createElement("template");
      tree.innerHTML = slide.text;
      const node = textNodes(tree.content)[m.n];
      if (!node) return;
      node.data = node.data.slice(0, m.at) + swap.value + node.data.slice(m.at + m.len);
      let answer;
      try { answer = await core.post("/api/save-slide", { deck: deck.name, file: slide.file, text: tree.innerHTML, was: slide.text, all: true }); } catch (error) { api.toast(`Not replaced in ${slide.file}: ${error.message}`, true); return; }
      window.SlideOutline.remember({ kind: "files", files: [{ file: answer.file || slide.file, before: slide.text, after: typeof answer.text === "string" ? answer.text : tree.innerHTML }],
        note: `replaced “${find.value}” with “${swap.value}” on slide ${m.i + 1}` });
      // The page drawn again (it closes the dialog), then the dialog as it was, on the next match: the same place
      // in the list, one further when what was put in matches too.
      const again = { find: find.value, swap: swap.value, kase: kase.checked, linkedOk, next: cur + ((swap.value.match(pattern()) || []).length) };
      await window.SlideOutline.refresh(m.i, "Replaced 1.");
      findDialog(true, again);
    }
    const look = () => {
      found.textContent = "";
      cur = -1;
      unmark();
      const list = hits();
      say(matches());
      if (!find.value) return;
      if (!list.length) { found.append(el("p", {}, "Not found in this presentation.")); return; }
      found.append(el("p", { className: "ws-found-said" }, `${list.reduce((s, h) => s + h.n, 0)} found on ${list.length} slide${list.length > 1 ? "s" : ""}.`));
      for (const hit of list) {
        // (A flat row: the slide's number and title, then the words around the match; the file on hover. Cohesion audit 26.)
        const slide = deck.slides[hit.i];
        const row = button("", `Go to slide ${hit.i + 1} (${hit.file}${hit.linked ? ", linked" : ""})`, () => { view.go(hit.i); }, "ws-hit");
        row.append(el("span", { className: "ws-hit-head" }, el("i", {}, String(hit.i + 1)), el("b", {}, core.slideTitle(slide.text)), hit.n > 1 ? el("small", {}, `${hit.n}×`) : null),
          el("span", { className: "ws-hit-text" }, "…" + hit.snippet + "…"));
        found.append(row);
      }
    };
    async function replaceAll() {
      const list = hits();
      if (!list.length) return;
      if (!(await api.settle())) return;
      const linked = list.filter((h) => h.linked).length;
      if (linked) {
        const sure = await api.ask("Some of these slides are linked", [`${linked} of the ${list.length} slides are also in other presentations: the change shows there too.`],
          [["cancel", "Cancel"], ["go", "Replace everywhere"]], "cancel");
        if (sure !== "go") return;
      }
      let changed = 0;
      const files = new Set(), undo = [];
      for (const hit of list) {
        if (files.has(hit.file)) continue; // a slide shown at several places is one file
        files.add(hit.file);
        const slide = deck.slides[hit.i];
        const tree = document.createElement("template");
        tree.innerHTML = slide.text;
        for (const node of textNodes(tree.content)) node.data = node.data.replace(pattern(), swap.value);
        try {
          const answer = await core.post("/api/save-slide", { deck: deck.name, file: slide.file, text: tree.innerHTML, was: slide.text, all: true });
          undo.push({ file: answer.file || slide.file, before: slide.text, after: typeof answer.text === "string" ? answer.text : tree.innerHTML });
          changed += 1;
        } catch (error) { api.toast(`Not replaced in ${slide.file}: ${error.message}`, true); }
      }
      // One Ctrl+Z takes it all back (outline.js keeps it with the list's changes).
      if (undo.length) window.SlideOutline.remember({ kind: "files", files: undo, note: `replaced “${find.value}” with “${swap.value}” in ${changed} slide${changed === 1 ? "" : "s"}` });
      close();
      await window.SlideOutline.refresh(view.here(), `Replaced in ${changed} slide${changed === 1 ? "" : "s"}.`);
    }
    // A small box at the top right over the slide, as Google Slides' (cohesion audit 26; it was a big
    // dialog over a dimmed page): the slide stays in sight and in reach while the matches are gone through.
    const shut = button("×", "Close (Esc)", close, "sp-close ws-find-close");
    shut.setAttribute("aria-label", "Close");
    const dialog = el("div", { className: "edit-ui ws-ui ws-find", role: "dialog", ariaLabel: "Find and replace" },
      el("div", { className: "sp-head ws-find-head" }, el("h3", {}, replacing ? "Find and replace" : "Find"), shut),
      el("div", { className: "ws-find-body" },
        find, swap,
        el("div", { className: "ws-find-row" }, el("label", { className: "ws-small" }, kase, " Match case"), where),
        el("div", { className: "ws-find-acts" },
          button("Find next", "Next match (Enter); Shift+Enter: the one before", () => step(1), "ws-find-next"),
          button("Replace", "Replace this match and go to the next", replaceOne, "ws-replace-one"),
          button("Replace all", "Replace every match in this presentation", replaceAll, "ws-replace-all")),
        found));
    dialog.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") close();
      else if (event.key === "Enter" && event.target === find) { event.preventDefault(); step(event.shiftKey ? -1 : 1); }
      else if (event.key === "Enter" && event.target === swap) { event.preventDefault(); replaceOne(); }
    });
    let timer;
    for (const input of [find, kase]) input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(look, 120); });
    const chosenText = String(getSelection() || "").trim();
    if (given.find !== undefined) { find.value = given.find; swap.value = given.swap || ""; kase.checked = !!given.kase; linkedOk = !!given.linkedOk; } else if (chosenText && chosenText.length < 80) find.value = chosenText;
    document.body.append(dialog);
    (replacing && find.value ? swap : find).focus();
    look();
    if (given.next !== undefined) {
      const list = matches();
      if (list.length) { cur = Math.min(given.next, list.length) - 1; step(1); } else say(list);
    }
  }
  window.SlideFind = { open: (replacing) => findDialog(replacing) };

  function tabs() {
    // The Code panel's slim header: its name, the file, ×.
    delete panel.orient; // (Beside/Below, chosen by hand before 2026-12-03: the code is always beside now)
    const title = el("span", { className: "ws-code-title", title: `The slide's HTML (${core.keys.label("editor.code")})` }, "Code");
    title.dataset.tab = "code";
    ui.tabs = el("div", { className: "edit-ui ws-ui ws-tabs ws-code-head", hidden: true }, title,
      // The code's file, said small in the header (as an editor's tab names its file).
      ui.file = el("span", { className: "ws-tab-file" }),
      el("span", { className: "edit-gap" }),
      button("✕", "Close the code", () => api.toggleCode(), "ws-code-close"));
    ui.divider = el("div", { className: "edit-ui ws-ui ws-divider", hidden: true, title: "Drag to make the panel wider or narrower" });
    ui.divider.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      ui.divider.setPointerCapture(event.pointerId);
      const below = document.documentElement.classList.contains("code-below");
      const move = (now) => {
        if (below) {
          const top = TOP();
          const under = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ws-notes")) || 0;
          const tall = innerHeight - top - under - FOOT();
          panel.below = Math.max(0.2, Math.min(0.8, (innerHeight - FOOT() - under - now.clientY) / tall));
        } else panel.share = Math.max(0.2, Math.min(0.75, (innerWidth - RAIL() - now.clientX) / (innerWidth - LIST() - RAIL())));
        fit();
      };
      const up = () => { ui.divider.removeEventListener("pointermove", move); ui.divider.removeEventListener("pointerup", up); keep(); };
      ui.divider.addEventListener("pointermove", move);
      ui.divider.addEventListener("pointerup", up);
    });
    document.body.append(ui.tabs, ui.divider);
  }

  // ---------------------------------------------------------------- presenting
  //
  // Present opens the talk in a window of its own, for the audience, and lays the viewer's
  // cockpit (/presentations/<name>/?present, viewer/) over this one in a frame: this tab becomes
  // the speaker view. Nothing of the viewer is loaded here; the editor learns on the
  // presenter channel which slide the talk is on and when it has ended, and then comes back on
  // the slide where the talk stopped, with a toast: how long it ran, and Resume from that slide.
  // Hidden slides are not in the talk that is shown.
  let speaking = null;
  // The presentation always shows what is on screen: a change not saved yet (typing in progress,
  // the debounced save still waiting) is saved before the viewer loads, which reads the files.
  // With saving by hand (editor.autosave off) it is the usual question; Cancel presents nothing.
  // The window, frame and full screen are still asked for in the click's own instant (a browser
  // refuses them later); only their address is set once the save is done.
  const saveFirst = () => Promise.resolve(api.settle()).catch(() => false);
  const askFirst = () => core.pref("editor.autosave", true) === false && window.SlideEditor.state().on;
  // The toast after presenting; `resume` starts it again at the slide, the clock going on.
  const ended = (n, seconds, resume) => api.toast(core.presented(n, seconds, () => { document.querySelector(".edit-toast").hidden = true; resume(); }), false, 8000);
  // ---- Presenting starts at once (2026-12-29: docs/DECISIONS.md)
  // Its first slide's picture is shown in the click's own instant, where the viewer will draw the slide (black around
  // it, with reveal.js's margin; reveal.js rounds its scale to hundredths, so the slide may then be up to half a percent larger), until the viewer says it has drawn it. A slide
  // whose picture is not drawn yet shows black. `n`: the slide's place among those shown, from 0.
  const margin = () => {
    if (getComputedStyle(document.documentElement).getPropertyValue("--deck-frame").trim() === "1") return 0; // (a theme with a frame fills the window: deck.js)
    const m = deck.reveal && "margin" in deck.reveal ? Number(deck.reveal.margin) : 0.04;
    return m >= 0 && m < 0.5 ? m : 0.04;
  };
  // (Fetched once and shown from memory: asked for when Present is about to be pressed (makeReady), so the click has
  // it at hand, else in the click; kept for 20 seconds.)
  const pictures = new Map();
  function pictureOf(n) {
    let kept = pictures.get(n);
    if (!kept || Date.now() - kept.at > 20000) {
      if (kept) kept.url.then((url) => url && URL.revokeObjectURL(url));
      kept = { at: Date.now(), url: fetch(core.urls.thumb(deck.name, n + 1), { cache: "no-store" }).then((answer) => (answer.status === 200 ? answer.blob() : null))
        .then((blob) => (blob && blob.size ? URL.createObjectURL(blob) : ""), () => "") };
      pictures.set(n, kept);
    }
    return kept.url;
  }
  function standIn(n, into) {
    const image = into.ownerDocument.createElement("img");
    image.alt = "";
    Object.assign(image.style, { position: "absolute", left: margin() * 50 + "%", top: margin() * 50 + "%", width: (1 - margin()) * 100 + "%", height: (1 - margin()) * 100 + "%", objectFit: "contain", visibility: "hidden" });
    pictureOf(n).then((url) => { if (!url) { image.remove(); return; } image.onload = () => { image.style.visibility = ""; }; image.onerror = () => image.remove(); image.src = url; });
    into.append(image);
    return image;
  }
  // Made ready before the click. Where the browser's own server answers (hosted), what the viewer will ask for is asked
  // for when the pointer rests on Present or a finger touches it, and kept there for five seconds (serve.js, X-Warm);
  // and for "on this screen only" the viewer itself is loaded out of sight, at the slide it would start on, so the click
  // only has to show it. One at most; it takes no keys and plays nothing (`&warm`: theme/deck.js). It is thrown away
  // after 20 seconds, when this page is put away, and never shown when the slide is another one or the files have
  // changed since it was made (X-Files, asked again before it is shown).
  const hosted = typeof window.SLIDE_BASE === "string";
  const KEEP = 20000;
  let made = null; // {box, frame, from, files, ready, timer}
  const filesNow = () => fetch("/api/server", { cache: "no-store" }).then((answer) => answer.headers.get("X-Files"), () => null);
  const singleBox = () => {
    const frame = el("iframe", { className: "edit-ui ws-ui ws-presenter ws-single", title: "The presentation, on this screen only" });
    frame.allow = "fullscreen";
    return el("div", { className: "edit-ui ws-ui ws-single-box" }, frame);
  };
  // (After 20 seconds unused it goes; with the preference to keep it ready, below, it stays while this page is in view.)
  const expire = () => { if (made && keepReady && keepsReady() && !document.hidden) made.timer = setTimeout(expire, KEEP); else dropReady(); };
  function dropReady() {
    if (!made) return;
    clearTimeout(made.timer);
    made.box.remove();
    made = null;
  }
  // The viewer made ahead for a start at `from`, taken out of waiting: the caller shows it. None when it is for another slide.
  function takeReady(from) {
    if (!made) return null;
    const kept = made;
    if (kept.from !== from) { dropReady(); return null; }
    clearTimeout(kept.timer);
    made = null;
    return kept;
  }
  // (A slide with a film, a sound or a page in it is never made ahead: nothing may play out of sight.)
  const quiet = (slide) => !!slide && !/<(video|audio|iframe|embed|object)\b|data-autoplay|data-events|youtu/i.test(slide.text || "");
  const startOf = (fromStart) => { const shown = deck.slides.map((s, i) => i).filter((i) => !deck.slides[i].hidden); return { shown, from: fromStart ? 0 : Math.max(0, shown.findIndex((i) => i >= view.here())) }; };
  const asks = (mode) => (mode === "single" ? [`/api/deck/${encodeURIComponent(deck.name)}`]
    : [`/api/deck/${encodeURIComponent(deck.name)}`, `/api/deck/${encodeURIComponent(deck.name)}?edit=1`, `/api/talk/${encodeURIComponent(deck.name)}`, `/api/talk/${encodeURIComponent(deck.name)}?all=1`, "/api/presentations"]);
  let warmedAt = 0;
  // `mode`: "cockpit" or "single"; `fromStart` as the button would start it; `frame`: also load the viewer out of sight.
  async function makeReady(mode, fromStart, frame) {
    if (!hosted || lone || speaking || document.hidden || document.querySelector(".ws-single-box:not(.ws-waiting)") || (mode !== "single" && mode !== "cockpit")) return;
    if (navigator.connection && navigator.connection.saveData) return;
    const now = window.SlideEditor.state();
    if (now.dirty || now.typing) return; // (it will be saved first, and what is made now would be of the files before)
    const { shown, from } = startOf(fromStart);
    if (!shown.length) return;
    pictureOf(from);
    if (Date.now() - warmedAt > 3000) { warmedAt = Date.now(); for (const path of asks(mode)) fetch(path, { cache: "no-store", headers: { "X-Warm": "1" } }).catch(() => {}); }
    if (!frame || mode !== "single" || !quiet(deck.slides[shown[from]])) return;
    if (made && made.from === from) {
      // (The one there is kept longer, unless the files have changed since it was made.)
      const kept = made;
      clearTimeout(kept.timer);
      kept.timer = setTimeout(expire, KEEP);
      if (kept.files === await filesNow() || made !== kept) return;
    }
    dropReady();
    const mine = made = { box: singleBox(), from, files: null, ready: false, timer: setTimeout(expire, KEEP) };
    mine.frame = mine.box.firstChild;
    mine.box.classList.add("ws-waiting");
    mine.box.inert = true;
    mine.files = await filesNow();
    if (made !== mine) return;
    if (mine.files === null) { dropReady(); return; }
    aim(mine.frame, core.urls.single(deck.name, from).replace("?single", "?single&warm"));
    document.body.append(mine.box);
  }
  window.addEventListener("message", (event) => {
    if (!made || !window.SlideSanitize.fromOurs(event, [made.frame.contentWindow])) return;
    try { const data = JSON.parse(event.data); if (data && data.namespace === "deck-single" && data.kind === "ready") made.ready = true; } catch (error) { /* not ours */ }
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden) dropReady(); });
  // The preference presenter.keep_ready (off unless chosen; never on a phone): once the presentation was shown on this
  // screen, the viewer is made ready again a second after each change is saved, while this page is in view.
  let keepReady = null, keeping = null;
  const keepsReady = () => !phone() && core.pref("presenter.keep_ready", false) === true;
  function keptReady(fromStart) {
    if (!keepsReady() || !window.PerformanceObserver) return;
    keepReady = { fromStart };
    const again = () => { clearTimeout(keeping); keeping = setTimeout(async () => { if (!keepsReady() || document.hidden) return; if (made && made.files !== await filesNow()) dropReady(); if (!made) makeReady("single", keepReady.fromStart, true); }, 1000); };
    if (!keepReady.watch) {
      // (Whatever this page asks of the server may have been a save: looked at a second after the last of them.)
      keepReady.watch = new PerformanceObserver((list) => { if (list.getEntries().some((entry) => /\/api\/(?!server|preferences\/version)/.test(entry.name))) again(); });
      keepReady.watch.observe({ type: "resource" });
      document.addEventListener("visibilitychange", () => { if (!document.hidden) again(); });
    }
    again();
  }
  // `again`: {at: the slide's place among all slides, clock: the seconds already run}, from Resume.
  // The browser's Back while presenting comes back to the editor: one step in its history while a presentation is
  // shown over this page (Benjamin, 2026-12-31: Back from the Presenter view "went back to the library, not the
  // editor"). Kept across a switch between Slides and Presenter; taken away when the presentation ends another way.
  // (A frame in the page is sent to its address without a step of its own, or Back would go back in the frame.)
  const aim = (frame, url) => { try { if (frame.isConnected && frame.contentWindow) { frame.contentWindow.location.replace(url); return; } } catch (error) { /* set below */ } frame.src = url; };
  let staged = false, onBack = null;
  window.addEventListener("popstate", () => { if (!staged) return; staged = false; const back = onBack; onBack = null; if (back) setTimeout(back, 30); });  // (after the step's own address has been read: the slide on show is gone to last)
  const stageIn = (back) => { onBack = back; if (!staged) { staged = true; try { history.pushState({ presenting: true }, ""); } catch (error) { staged = false; } } };
  // (`at`: the slide to be at afterwards. The step gone back to carries the slide the editor was at before; said again.)
  const stageOut = (at) => { if (!staged) return; staged = false; onBack = null;
    window.addEventListener("popstate", () => setTimeout(() => { if (at >= 0) view.go(at); }, 0), { once: true });
    history.back(); };
  // `quiet`: no audience window is opened (the bar's switch from Slides or Read: Benjamin, 2026-12-30, "It should only
  // open when pressing the audience view button"); the Presenter view's own button opens one.
  function presentNow(fromStart, again, quiet) {
    if (lone) { api.toast("Open a presentation that shows this slide to present."); return; }
    if (speaking) { try { if (speaking.win) speaking.win.focus(); } catch (error) { /* it is gone; the watch below ends the presentation */ } return; }
    const shown = deck.slides.map((s, i) => i).filter((i) => !deck.slides[i].hidden);
    if (!shown.length) { api.toast("Every slide is hidden: nothing to present.", true); return; }
    const from = again ? Math.max(0, shown.filter((i) => i <= again.at).length - 1) : fromStart ? 0 : Math.max(0, shown.findIndex((i) => i >= view.here()));
    // (A hidden slide shown for that run is found by its file: it has no number of its own.)
    const more = again ? `&clock=${again.clock}` + (shown.includes(again.at) || !deck.slides[again.at] ? "" : "&slide=" + encodeURIComponent(deck.slides[again.at].file)) : "";
    // Opened in the same instant as the click or key, or the browser takes it for an unasked-for pop-up.
    // It starts empty; its address is set once what is on screen is saved.
    const win = quiet ? null : window.open("", "slide-deck-audience", "popup,width=1280,height=760");
    if (!win && !quiet) {
      api.toast("The browser blocked the presentation window. Allow pop-ups for this page, then press Present again.", true);
      return;
    }
    const frame = el("iframe", { className: "edit-ui ws-ui ws-presenter", title: "Presenter view" });
    // Told apart in a meeting app's share list: this window is the presenter view's now, the other the audience's.
    const name = document.title;
    try { if (win) win.document.title = "Audience View: " + name; } catch (error) { /* its page sets it */ }
    dropReady();
    document.title = "Presenter View: " + name;
    const pipe = core.channel(deck.name);
    // `single`: the Presenter view's switch to Slides: the presentation goes on, on this screen, where it was.
    function end(place, single) {
      if (!speaking) return;
      const at = place === undefined ? speaking.at : place; // the talk's place among all slides, hidden ones too
      let ran = null; // where the presenter view stopped, and its clock
      try { ran = frame.contentWindow.SlidePresenter.state(); } catch (error) { /* it never started */ }
      clearInterval(speaking.watch);
      pipe.close();
      speaking = null;
      if (!(single && at >= 0)) stageOut(at);
      try { if (win) win.close(); } catch (error) { /* already closed */ }
      frame.remove();
      document.documentElement.classList.remove("presenting");
      document.title = document.title.replace(/^Presenter View: /, "");
      if (at >= 0) view.go(at);
      ui.list.focus();
      if (single && at >= 0) singleNow(false, false, { at, clock: ran ? ran.clock : 0 });
      else if (ran && ran.n) ended(ran.n, ran.clock, () => presentNow(false, { at, clock: ran.clock }));
    }
    pipe.hear((data) => {
      if (!speaking) return;
      if (data.kind === "at") speaking.at = typeof data.full === "number" ? data.full : shown[data.n - 1]; // (this run may show other slides than the presentation: full is the place among all)
      else if (data.kind === "end") end(undefined, !!data.single);
      // The Audience button closes that window and the presentation goes on: the presenter view has it from here, and
      // says "end" if the next one it opens is closed by hand.
      else if (data.kind === "close") clearInterval(speaking.watch);
    });
    stageIn(() => end());
    speaking = { win, frame, at: again ? again.at : shown[from], end, gone: false, watch: win ? setInterval(() => { if (win.closed && speaking.gone) end(); else speaking.gone = win.closed; }, 500) : 0 }; // (seen closed twice: the button's "close" has come by then)
    frame.addEventListener("load", () => { try { frame.contentWindow.focus(); } catch (error) { /* it keeps the keys it gets */ } });
    saveFirst().then((saved) => {
      if (!speaking || speaking.win !== win) return;
      if (!saved) { end(-1); return; } // Cancel, or a save that failed (it said so): the editor stays where it is
      // (&pic: the window's own page shows the slide's picture, with this margin, until it has drawn the slide: viewer.js.
      // An empty window is replaced by its page within a frame or two, too soon for a picture put into it here.)
      if (win) win.location.replace(core.urls.audience(deck.name, from).replace("?audience", "?audience&pic=" + margin()));
      frame.src = core.urls.presenter(deck.name, from, true, more);
      document.body.append(frame);
      document.documentElement.classList.add("presenting");
    });
  }

  // Present on this screen only: the viewer (?single) laid over this tab, full screen, no speaker
  // view and no second window. Leaving full screen (Esc), or Esc where full screen was refused,
  // brings the editor back on the slide where the talk stopped.
  function singleNow(fromStart, asked, again) {
    if (lone || speaking || document.querySelector(".ws-single-box:not(.ws-waiting)")) return;
    // Saving by hand asks its question first, on the editor (full screen is then refused: the
    // presentation is shown over the page, Esc leaves); saving by itself saves while it opens.
    const now = window.SlideEditor.state();
    if (!asked && askFirst() && (now.dirty || now.typing)) { saveFirst().then((saved) => { if (saved) singleNow(fromStart, true, again); }); return; }
    const shown = deck.slides.map((s, i) => i).filter((i) => !deck.slides[i].hidden);
    if (!shown.length) { api.toast("Every slide is hidden: nothing to present.", true); return; }
    const from = again ? Math.max(0, shown.indexOf(again.at)) : fromStart ? 0 : Math.max(0, shown.findIndex((i) => i >= view.here()));
    const began = Date.now() - (again ? again.clock * 1000 : 0);
    // The viewer in its box, the slide's picture over it until the viewer has drawn the slide. Made ahead for this
    // slide (makeReady): that one, shown once the files are known to be as they were when it was made; else loaded now.
    const kept = again ? (dropReady(), null) : takeReady(from);
    const box = kept ? kept.box : singleBox(), frame = box.firstChild;
    const picture = el("div", { className: "ws-single-pic" });
    picture.setAttribute("aria-hidden", "true");
    standIn(from, picture);
    box.append(picture);
    box.classList.remove("ws-waiting");
    box.inert = false;
    let drawn = !!(kept && kept.ready), cleared = false;
    const show = () => { if (!drawn || !cleared || !picture.isConnected) return; picture.remove(); try { frame.contentWindow.focus(); } catch (error) { /* it keeps the keys it gets */ } };
    saveFirst().then(async (saved) => {
      if (!frame.isConnected) return;
      if (!saved) { leave(); return; }
      if (kept && window.SlideEditor.state().dirty === false && kept.files !== null && kept.files === await filesNow()) {
        if (!frame.isConnected) return;
        cleared = true;
        frame.contentWindow.postMessage(JSON.stringify({ namespace: "deck-single", kind: "go" }), location.origin);
        show();
        return;
      }
      drawn = false; cleared = true;
      aim(frame, core.urls.single(deck.name, from));
    });
    let went = false;
    // `to`: the bar's switch to the Presenter view (the place it was at): the editor's own takes over, no "ended".
    const leave = (to) => {
      if (!frame.isConnected) return;
      let at = to === undefined ? -1 : to;
      try { if (to === undefined) at = shown[frame.contentWindow.Reveal.getIndices().h]; } catch (error) { /* not drawn yet */ }
      box.remove();
      if (to === undefined) stageOut(at);
      document.removeEventListener("fullscreenchange", changed);
      window.removeEventListener("message", heard);
      document.documentElement.classList.remove("presenting");
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      if (at >= 0) view.go(at);
      ui.list.focus();
      const clock = Math.floor((Date.now() - began) / 1000);
      if (to !== undefined) { presentNow(false, { at, clock }, true); return; }
      if (at >= 0) ended(shown.indexOf(at) + 1, clock, () => singleNow(false, false, { at, clock }));
      keptReady(fromStart);
    };
    // Leaving full screen (Esc, F11) does not end the presentation: it stays, over the page, and the bar's full screen
    // button takes it back. Edit (E) in the bar is the way back to the editor. (2026-12-30; before, Esc ended it.)
    const changed = () => { if (document.fullscreenElement) went = true; };
    const heard = (event) => {
      if (!window.SlideSanitize.fromOurs(event, [frame.contentWindow])) return;
      let data = null;
      try { data = JSON.parse(event.data); } catch (error) { return; }
      if (data && data.namespace === "deck-single" && data.kind === "leave") leave();
      else if (data && data.namespace === "deck-single" && data.kind === "ready") { drawn = true; show(); }
    };
    stageIn(() => leave());
    document.addEventListener("fullscreenchange", changed);
    window.addEventListener("message", heard);
    if (!box.isConnected) document.body.append(box); // (one made ahead is there already, unless the click came before it was)
    document.documentElement.classList.add("presenting");
    // Asked for in the same instant as the click or key, or the browser refuses it.
    if (box.requestFullscreen) box.requestFullscreen().catch(() => { /* refused: shown over the page; Edit (E) leaves */ });
    frame.addEventListener("load", () => {
      // The bar's switch to the Presenter view (from Slides, or from Read opened there): the editor's own Presenter view
      // takes over, at that slide. Left in this box, its audience window would end full screen, which here means "leave".
      let where = null;
      try { where = frame.contentWindow.location; } catch (error) { /* another page */ }
      if (where && /[?&]present\b/.test(where.search)) { leave(shown[Number((/^#\/(\d+)/.exec(where.hash) || [])[1]) || 0]); return; }
      try { frame.contentWindow.focus(); } catch (error) { /* it keeps the keys it gets */ }
    });
  }
  // Study mode in a new tab, at the slide being worked on.
  function studyNow() {
    if (lone) return;
    const url = core.urls.handout(deck.name, (deck.slides[view.here()] || {}).file);
    const tab = window.open("", "_blank");
    if (!tab) { window.open(url, "_blank"); return; }
    saveFirst().then((saved) => { if (saved) tab.location.replace(url); else tab.close(); });
  }

  async function start() {
    api = window.SlideEditor.internal;
    const remembered = core.pref("editor.code.open", false) === true ? "code" : "";
    fit();
    window.addEventListener("resize", fit);
    new MutationObserver(fit).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    ui.list = window.SlideOutline.start({ api, view, el, button, stored, store, AT });
    document.body.append(ui.list);
    // A slide by itself: the side bar says where it is shown and adds it to a presentation (alone.js).
    if (lone && window.SlideAlone) window.SlideAlone.start({ api, view, el, button, list: ui.list });
    Reveal.layout();

    // Back on the slide that was being worked on before the page loaded again.
    const came = stored(AT, null);
    try { sessionStorage.removeItem(AT); } catch (error) { /* no storage */ }
    // (When the page is simply loaded again, the address does not always still name the slide: the place is kept here too.)
    const again = (performance.getEntriesByType("navigation")[0] || {}).type === "reload" ? stored(AT + ":last", null) : null;
    // E in a talk that is only shown comes here with &slide=<its file>: that slide is the one to work on.
    const wanted = lone ? "" : new URLSearchParams(location.search).get("slide");
    // (&at=<n>: that place of the slide, when the talk shows it more than once; editor/uses.js opens places so.)
    const atPlace = Number(new URLSearchParams(location.search).get("at")) - 1;
    const named = !wanted ? -1 : deck.slides[atPlace] && deck.slides[atPlace].file === wanted ? atPlace : deck.slides.findIndex((s) => s.file === wanted);
    if (wanted) history.replaceState(null, "", core.urls.editor(deck.name) + location.hash);
    // (After a change that needed the page loaded again, the slide to show is named by its path.)
    const kept = came && came.slide ? deck.slides.findIndex((s) => s.file === came.slide) : -1;
    const back = named >= 0 ? named : kept >= 0 ? kept : came ? came.at : again;
    if (back !== null && back >= 0 && back < deck.slides.length && back !== view.here()) view.go(back);
    store(AT + ":last", view.here());
    await window.SlideEditor.toggle();
    // (Said once the editor is built: its toast is made when it first opens, editor.js build.)
    // What the library's id index repaired lately (a slide folder copied by hand, a merge): said once in this browser.
    try {
      const seen = JSON.parse(localStorage.getItem("slide-deck-notices") || "[]");
      const fresh = (view.deck.notices || []).filter((n) => !seen.includes(n.at + n.text));
      if (fresh.length) {
        api.toast(fresh.map((n) => n.text).join(" "));
        localStorage.setItem("slide-deck-notices", JSON.stringify([...seen, ...fresh.map((n) => n.at + n.text)].slice(-50)));
      }
    } catch (error) { /* no storage: nothing said */ }
    // A library of a format this tool does not change (format/SPEC.md §1): said each time a presentation opens; every save is refused by the server with the same words.
    if (view.deck.readonly_said) api.toast(view.deck.readonly_said.charAt(0).toUpperCase() + view.deck.readonly_said.slice(1) + ".", false, 12000);

    // The bar at the top: the way back and the talk's name at the left, Present at the right.
    const bar = document.querySelector(".edit-bar");
    // Present is a split button, as Google Slides' "Slideshow ▾" and PowerPoint's Slide Show are:
    // the main part always does the same thing, from the start: the slides on this screen, full screen
    // (2026-12-30; the Presenter view if the preference presenter.default_mode says "cockpit"; it never turns
    // into what was used last, which would surprise right before a talk), and the ▾ lists every way to open
    // the talk, each with its key. The viewer's own bar switches between Slides, Presenter view and Read.
    const DEFAULT = () => { const mode = core.pref("presenter.default_mode", "single"); return mode === "study" ? "read" : ["cockpit", "read"].includes(mode) ? mode : "single"; };
    const MODES = { single: "Present on this screen", cockpit: "Presenter view", read: "Read" };
    const openAs = (mode, fromStart) => (mode === "single" ? singleNow(fromStart) : mode === "read" ? studyNow() : presentNow(fromStart));
    const present = button("▶ Present", "", () => openAs(DEFAULT(), true), "edit-done ws-present");
    const sayMain = () => { present.title = `${MODES[DEFAULT()]} (${core.keys.label("editor.present")})`; };
    sayMain();
    core.onPrefs(sayMain);
    // (The main button's key stands beside the entry it opens.)
    const mainKey = (mode) => (DEFAULT() === mode ? core.keys.label("editor.present") : "");
    const first = button("▾", "More ways to present", (event) => window.SlideToolbar.openMenu(event.currentTarget, [
      { id: "present-single-start", icon: "slide", label: "On this screen", keys: mainKey("single"), run: () => singleNow(true) },
      { id: "present-single", icon: "end", label: "On this screen, from this slide", keys: core.keys.label("editor.present-single"), run: () => singleNow(false) },
      { id: "present-cockpit", icon: "play", label: "Presenter view", keys: mainKey("cockpit"), run: () => presentNow(true) },
      { id: "present-cockpit-here", icon: "end", label: "Presenter view, from this slide", keys: core.keys.label("editor.present-here"), run: () => presentNow(false) },
      { id: "present-study", icon: "handout", label: "Read", keys: core.keys.label("editor.read"), run: () => studyNow() },
      "-",
      { id: "present-export", icon: "share", label: "Export…", keys: core.keys.label("editor.export"), run: () => openExport() },
    ]), "ws-here ws-present-more");
    first.setAttribute("aria-label", "More ways to present");
    first.setAttribute("aria-haspopup", "menu");
    // Before the click (makeReady above): the pointer resting on Present, the keys reaching it, a finger on it. Under
    // the pointer or a finger the viewer itself is loaded too; ▾ and its entries ask only for what both ways need.
    {
      let resting = null;
      const mode = () => (DEFAULT() === "cockpit" ? "cockpit" : "single");
      present.addEventListener("pointerenter", (event) => { if (event.pointerType !== "touch") resting = setTimeout(() => makeReady(mode(), true, true), 80); });
      present.addEventListener("pointerleave", () => clearTimeout(resting));
      present.addEventListener("touchstart", () => makeReady(mode(), true, true), { passive: true });
      present.addEventListener("focus", () => makeReady(mode(), true, false));
      for (const kind of ["pointerenter", "focus", "touchstart"]) first.addEventListener(kind, () => makeReady(mode(), true, false), { passive: true });
      document.addEventListener("pointerover", (event) => {
        const entry = event.target.closest && event.target.closest('[data-tool^="present"]');
        if (entry && !/study|read|export/.test(entry.dataset.tool)) makeReady(/single/.test(entry.dataset.tool) ? "single" : "cockpit", false, false);
      }, { passive: true });
      // (For the keys, F5 with nothing under the pointer: the viewer's own files are in the browser's keeping a few
      // seconds after the editor opened, when it has nothing else to do.)
      if (hosted && navigator.serviceWorker && navigator.serviceWorker.controller) setTimeout(() => (window.requestIdleCallback || setTimeout)(() => navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage("slide-deck:warm")), 3000);
    }
    // Present and its ▾ as one button: the accent's diagonal gradient laid across both (--ws-split, their width
    // together, workspace.css), not one on each; side by side only (a phone's bar may part them).
    const split = () => {
      const a = present.getBoundingClientRect(), b = first.getBoundingClientRect();
      const joined = Math.abs(b.left - a.right) <= 2 && Math.abs(b.top - a.top) <= 2;
      for (const part of [present, first]) {
        if (joined) part.style.setProperty("--ws-split", `${Math.round(b.right - a.left)}px`); else part.style.removeProperty("--ws-split");
      }
    };
    if (window.ResizeObserver) { const watch = new ResizeObserver(split); watch.observe(present); watch.observe(first); }
    const talkName = el("span", { className: "ws-talk", title: lone ? `This slide is open by itself, not as part of a presentation: slides/${deck.lone}` : `${deck.title || deck.name} — click to rename` },
      lone ? deck.title || deck.lone : deck.title || deck.name);
    // The familiar layout: the page's mark at the top left (the way back, as
    // Google Slides' logo), the title with its save state beside it, the menu bar under the title.
    // What the menu bar and the side panel ask of the page (menubar.js, panel.js); each looked up when used.
    const host = window.SlideEditor.host;
    const commands = {
      rename: () => startRename(), libraryHistory: () => core.openHistory(), exportNow: () => openExport(), printNow: () => openPrint(), slideSize: () => slideSize(), slideFit: () => window.SlideWorkspace.slideFit && window.SlideWorkspace.slideFit(), preferences: () => cog.click(),
      canUndo: () => host.state().canUndo || !!(window.SlideOutline.lastChange && window.SlideOutline.lastChange()), undo: () => oneUndo(),
      present: () => openAs(DEFAULT(), true), presentHere: () => presentNow(false), single: () => singleNow(false), read: () => studyNow(),
      toggleNotes: () => window.SlideManuscript && window.SlideManuscript.fold(),
      panelShown: () => !!(window.SlidePanel && window.SlidePanel.shown()), panel: (name) => window.SlidePanel && window.SlidePanel.open(name),
      themeNow: () => themeNow(), setTheme: (change) => setTheme(change), drawTheme: (theme) => drawTheme(theme), useThemeAll: () => useThemeAll(), themeFromFile: () => themeFromFile(),
      // Slide → Where is this slide used… (uses.js, when there).
      // View → Layout view (Benjamin, 2026-12-02): the layout overlay and the Code view together,
      // the boxes and the HTML behind them side by side; off again together.
      layoutViewOn: () => !!(window.SlideOverlay && window.SlideOverlay.on() && host.coding),
      layoutView: async () => {
        const on = !commands.layoutViewOn(), was = host.selected;
        if (window.SlideOverlay) window.SlideOverlay.toggle(on);
        if (on && was) { await host.showCode(was); return; } // (opens the code at what is selected, keeping it selected)
        if (host.coding !== on) await host.toggleCode();
      },
      canUses: () => !lone && !!window.SlideUses,
      // (Opened from the status bar's "Used in N", so it stands there and its count follows a change; else under the
      // menu. A slide is named by its file.)
      uses: (anchor) => {
        const shown = document.querySelector(".ws-slide-used");
        if (shown && shown.getClientRects().length) { if (!window.SlideUses.isOpen()) shown.click(); return; }
        window.SlideUses.open(anchor, { deck, view, api, slide: deck.slides[view.here()].file });
      },
    };
    const homeMark = el("a", { className: "ws-back ws-mark", href: lone ? core.urls.library("slides") : core.urls.library(), title: lone ? "Back to the slide library" : "Back to all presentations" },
      core.icons.live(48), el("span", { className: "ws-back-text" }, lone ? "Slides" : "Presentations"));
    homeMark.setAttribute("aria-label", homeMark.title);
    core.icons.hover(homeMark, homeMark.firstChild); // (a slide at rest, the winking face under the pointer)
    const leftZone = bar.querySelector(".tb-left"), rightZone = bar.querySelector(".tb-right");
    const menus = window.SlideMenubar.start({ lone, ws: commands });
    const titleRow = el("div", { className: "ws-title-row" }, talkName, rightZone);
    bar.prepend(homeMark, el("div", { className: "ws-head" }, titleRow, menus));
    // (Its Slide notes goes on the side panel's rail: panel.js.)
    const ours = { handout: leftZone && leftZone.querySelector('[data-tool="slide-notes"]') };
    if (leftZone) leftZone.remove();
    // Where the list of slides is a drawer (a narrow window), this button opens it; a slide chosen, the scrim or Esc closes it.
    if (!lone) {
      const listButton = button("☰", "Slides: choose one, or drag to reorder", () => document.documentElement.classList.toggle("ws-list-open"), "ws-list-button");
      listButton.setAttribute("aria-label", "Slides");
      const scrim = el("div", { className: "ws-scrim" });
      scrim.addEventListener("click", () => document.documentElement.classList.remove("ws-list-open"));
      document.body.append(scrim);
      bar.prepend(listButton);
      document.addEventListener("click", (event) => {
        if (document.documentElement.classList.contains("ws-list-open") && event.target.closest(".ws-row") && !event.target.closest("button")) setTimeout(() => document.documentElement.classList.remove("ws-list-open"), 150);
      });
      document.addEventListener("keydown", (event) => { if (event.key === "Escape" && document.documentElement.classList.contains("ws-list-open")) { event.stopPropagation(); document.documentElement.classList.remove("ws-list-open"); } }, true);
    }

    // Rename in place: a click on the name edits the title; Enter or leaving the box saves it
    // (one entry in the history, merged with quick saves), Esc goes back. The file keeps its
    // name, so nothing that names it breaks: the folder is its id, which stays for good.
    function startRename(event, fresh = false) {  // (`fresh`: a presentation just made, named for the first time)
      const was = deck.title || deck.name;
      const input = el("input", { type: "text", className: "ws-talk-input", value: was, spellcheck: true });
      input.setAttribute("aria-label", "The presentation's title");
      const box = el("span", { className: "ws-talk-edit" }, input);
      talkName.replaceWith(box);
      input.focus();
      input.select();
      let done = false;
      async function finish(save) {
        if (done) return;
        done = true;
        window.removeEventListener("keydown", keys, true);
        box.replaceWith(talkName);
        const title = input.value.trim();
        if (!save || !title || title === was) return;
        try {
          const answer = await core.post("/api/retitle", { deck: deck.name, title });
          deck.title = answer.title;
          talkName.textContent = answer.title;
          talkName.title = `${answer.title} — click to rename`;
          document.title = answer.title;
          if (fresh && !answer.history) {  // (a new one: its name on the title slide, drawn in place, and its theme next)
            await window.SlideOutline.refresh(view.here());
            if (window.SlidePanel) window.SlidePanel.open("themes");
            return;
          }
          api.toast(answer.history ? `Renamed, but no version was recorded: ${answer.history}` : `Renamed to “${answer.title}”. Its folder is still presentations/${deck.name}/.`, Boolean(answer.history));
        } catch (error) { api.toast("Not renamed: " + error.message, true); }
      }
      // (Taken at the window, before the editor's own keys: they blur a box on Esc, which would save it.)
      const keys = (event) => {
        if (event.target !== input) return;
        event.stopPropagation();
        if (event.key === "Enter") { event.preventDefault(); finish(true); } else if (event.key === "Escape") { event.preventDefault(); finish(false); }
      };
      window.addEventListener("keydown", keys, true);
      input.addEventListener("blur", () => finish(true));
    }
    if (!lone) talkName.addEventListener("click", startRename);
    // A presentation just made on the library page (?rename): its name is what is typed first.
    if (!lone && new URLSearchParams(location.search).has("rename")) {
      const address = new URL(location.href);
      address.searchParams.delete("rename");
      history.replaceState(history.state, "", address);
      setTimeout(() => startRename(null, true), 0);
    }

    // The slide on screen, said in the status bar at the bottom (as PowerPoint's): "Slide 4 of 16", the layout, and
    // how many presentations show it (a click lists them, each opening that presentation at this slide). (Where its
    // file is kept is under the slide, with Move to folder…: footer.js place, 2026-12-28.)
    //  at its right, Notes (fold the strip) and Outlines (Shift+F9).
    const info = el("span", { className: "ws-slide-info" });
    const where = el("span", { className: "ws-where" });
    const notesToggle = button("Notes", "Fold or open the speaker notes", () => window.SlideManuscript && window.SlideManuscript.fold(), "ws-status-b ws-notes-toggle");
    const statusEnd = el("span", { className: "ws-status-end" }, notesToggle);
    // − 72% + Fit (zoom.js), as PowerPoint's status bar; Ctrl and the wheel, or a pinch, on the slide.
    if (window.SlideZoom) statusEnd.prepend(window.SlideZoom.start({ relayout: () => fit() }));
    const status = el("footer", { className: "edit-ui ws-ui ws-status" }, where, info, statusEnd);
    status.setAttribute("aria-label", "Status");
    document.body.append(status);
    const markNotes = () => notesToggle.classList.toggle("on", !document.documentElement.classList.contains("notes-folded"));
    new MutationObserver(markNotes).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    markNotes();
    function slideInfo() {
      const slide = deck.slides[view.here()];
      const layoutName = window.SlideEditor.host.layoutNow ? window.SlideEditor.host.layoutNow() : "";
      where.textContent = (lone ? "" : `Slide ${view.here() + 1} of ${deck.slides.length}`) + (layoutName ? `${lone ? "" : " · "}Layout: ${window.SlideEditor.host.layoutLabel(layoutName)}` : "");
      if (!slide || lone) { info.replaceChildren(); if (usedNow) usedNow.remove(); usedNow = null; return; }
      const users = (slide.shared && slide.shared.users) || [];
      const talks = new Set(users.map((u) => u.talk)).size + 1;
      const others = [...new Set(users.map((u) => u.title))];
      // How many presentations show it, as a number with a small mark; hovering says which, a click lists them to jump to.
      // (The panel, editor/uses.js, lists every place and the slide's likely copies.)
      const used = button("", (talks > 1 ? `Used in ${talks} presentations: this one, ${others.join(", ")}.` : "Used only in this presentation.") + " Click for every place.", async (event) => {
        const anchor = event.currentTarget;
        if (window.SlideUses.isOpen()) { window.SlideUses.close(); return; }
        await window.SlideUses.open(anchor, { deck, view, api, slide: slide.file, onChange: async () => {
          try { slide.shared = { ...(slide.shared || {}), users: (await core.get("/api/refs?slide=" + encodeURIComponent(slide.file))).uses.filter((u) => u.talk !== deck.name) }; } catch (error) { /* the count stays */ }
          slideInfo();
        } });
      }, "ws-slide-used" + (talks > 1 ? " shared" : ""));
      used.innerHTML = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="4.5" width="8" height="6" rx="1"/><path d="M5 2.5h8a1 1 0 0 1 1 1v5.5"/></svg>';
      used.append(el("span", { className: "ws-used-words" }, "Used in "), String(talks));
      used.setAttribute("aria-label", used.title);
      info.replaceChildren(used);
      placeUsed(used);
    }
    // The same button on a phone, which has no status bar: first in the row of tools (shown there only while the slide
    // is in other presentations too, phone.css), so that a slide is never changed with no sign that it is shared.
    let usedNow = null;
    function placeUsed(made) {
      if (made && made.isConnected !== undefined && made.nodeType === 1) { if (usedNow && usedNow !== made) usedNow.remove(); usedNow = made; }
      const row = document.querySelector(".edit-context");
      if (!usedNow || !row) return;
      const there = document.documentElement.classList.contains("ws-phone") ? row : info;
      if (usedNow.parentNode !== there && (there === row || info.firstChild)) there.append(usedNow);
    }
    new MutationObserver(() => placeUsed()).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    Reveal.on("slidechanged", () => setTimeout(slideInfo, 0));
    if (window.SlideEditor.internal.onRefresh) window.SlideEditor.internal.onRefresh(slideInfo);
    setTimeout(slideInfo, 0);
    // Export (one button since 2026-12-02): always the dialog (core/export.js), filled with the last
    // settings and its Export button focused, so repeating an export is the key, then Enter.
    const talkRef = () => ({ name: deck.name, id: deck.id, title: deck.title });
    const openExport = async () => { if (await api.settle()) core.exportDialog(talkRef(), api.toast); };
    // Print (Ctrl+P, File → Print…): the same dialog as Print, never the browser printing the editor page (review item 18).
    const openPrint = async () => { if (await api.settle()) core.exportDialog(talkRef(), api.toast, { print: true }); };
    // File → Slide size…: the presentation's size (format SPEC; core.js slideSizes), four choices in plain words and
    // Custom, a width and height of one's own (core.js customSize: its bounds). Every slide keeps its height (720 px)
    // and its text sizes; areas flow into the new width, and what was placed by hand keeps its place (past a narrower
    // edge it is drawn smaller to fit, edge.js says so). Written to the presentation file (one version), then the page
    // drawn again at the new size; choosing the old size again takes it back. A custom size goes the same way: only its
    // name differs ("1080x1920"). The options stand in one grid: a column of names that never wrap, the descriptions
    // in one column beside them (under them where the dialog is narrow: workspace.css).
    const ratioWords = (w, h) => `${core.shapeOf(w, h)}, ${w > h ? "landscape" : w < h ? "portrait" : "square"}`;
    async function slideSize() {
      if (!(await api.settle())) return;
      const now = deck.size || "16:9", drawn = core.slideSize(now), c = core.customSize;
      const choice = (value, name, note, extra) => el("label", { className: "ws-size-choice" + (extra ? " " + extra : "") },
        el("input", { type: "radio", name: "slide-size", value, checked: value === (drawn.own && !core.morePages.some((s) => s.name === now) ? "custom" : now) }),
        el("span", { className: "ws-size-name" }, name), el("span", { className: "ws-size-note" }, note));
      const picks = [...core.slideSizes.map((s) => choice(s.name, s.words, `${s.name === "a4" ? "29.7 × 21 cm (1123 × 794)" : `${s.width} × ${s.height}`}: ${s.note[0].toLowerCase()}${s.note.slice(1)}`)),
        ...core.morePages.map((s) => choice(s.name, s.words, s.note))];
      // Custom: the width and height typed (px), their proportions said as they are typed, and what is wrong with them
      // said beside them in plain words; nothing is changed to fit.
      const [w0, h0] = drawn.own || [drawn.width, drawn.height];
      const field = (name, value) => el("input", { type: "text", inputMode: "numeric", name: "size-" + name, value: String(value), autocomplete: "off", spellcheck: false, "aria-label": name === "w" ? "Width in pixels" : "Height in pixels" });
      const wide = field("w", w0), high = field("h", h0);
      const ratio = el("span", { className: "ws-size-ratio", "aria-live": "polite" });
      const wrong = el("p", { className: "ws-size-wrong", id: "ws-size-wrong", role: "alert", hidden: true });
      const own = el("div", { className: "ws-size-own" },
        el("div", { className: "ws-size-fields" }, el("label", {}, "Width ", wide, " px"), el("span", { "aria-hidden": "true" }, "×"), el("label", {}, "Height ", high, " px"), ratio),
        wrong);
      const custom = choice("custom", "Custom", `${c.least} to ${c.most} px a side`, "ws-size-custom");
      const list = el("div", { className: "ws-size-list", role: "radiogroup", "aria-label": "Slide size" }, ...picks, custom, own);
      const isCustom = () => (list.querySelector("input:checked") || {}).value === "custom";
      // What is wrong with the size typed (the first thing), and on which field; null when it can be used.
      const problem = () => {
        for (const [input, side] of [[wide, "width"], [high, "height"]]) {
          const v = input.value.trim();
          if (!v) return [input, `Type the ${side} in pixels, a whole number such as 1280.`];
          if (!/^\d+$/.test(v)) return [input, `The ${side} is a whole number of pixels, such as 1280.`];
          if (+v < c.least) return [input, `The ${side} must be at least ${c.least} px.`];
          if (+v > c.most) return [input, `The ${side} can be at most ${c.most} px.`];
        }
        const w = +wide.value.trim(), h = +high.value.trim();
        if (w > c.ratio * h) return [wide, `Too wide for its height: make the width ${c.ratio * h} px or less.`];
        if (h > c.ratio * w) return [high, `Too high for its width: make the height ${c.ratio * w} px or less.`];
        return null;
      };
      const judge = () => {
        const bad = isCustom() ? problem() : null;
        for (const input of [wide, high]) {
          input.toggleAttribute("aria-invalid", !!bad && bad[0] === input);
          if (bad && bad[0] === input) input.setAttribute("aria-describedby", wrong.id); else input.removeAttribute("aria-describedby");
        }
        wrong.hidden = !bad;
        wrong.textContent = bad ? bad[1] : "";
        // (the question's own line under it, said when Use this size was pressed: gone once nothing is wrong)
        const asked = list.closest("dialog") && list.closest("dialog").querySelector(".core-ask-error");
        if (asked && !bad) asked.hidden = true;
        const ok = !problem(), w = +wide.value.trim(), h = +high.value.trim(), as = ok ? core.sizeFor(w, h) : null;
        const preset = as && !core.slideSize(as).own ? core.slideSize(as).words : "";
        ratio.textContent = ok && isCustom() ? ratioWords(w, h) + (preset ? `: the same shape as ${preset}, so that size is used` : "") : "";
        return bad;
      };
      // Typing in a field chooses Custom (one click selects).
      for (const input of [wide, high]) {
        input.addEventListener("input", () => { custom.querySelector("input").checked = true; judge(); });
        input.addEventListener("focus", () => { custom.querySelector("input").checked = true; judge(); });
      }
      list.addEventListener("change", judge);
      judge();
      // (the presentation's own slides too, when asked: /api/slides-size, deck-write.js resize_slides)
      const all = el("input", { type: "checkbox", name: "size-all" });
      const answer = await core.ask({ title: "Page size", action: "Use this size", wide: true,
        text: ["Slides keep their own size and are shown whole.", el("div", { className: "ws-size-box" }, list),
          el("label", { className: "ws-size-all" }, all, el("span", {}, "Also resize this presentation's own slides"))],
        check: () => { const bad = judge(); if (bad) { bad[0].focus(); return "The custom size cannot be used yet."; } return null; } });
      const picked = (list.querySelector("input:checked") || {}).value;
      const chosen = picked === "custom" ? core.sizeFor(+wide.value.trim(), +high.value.trim()) : picked;
      if (!answer || !chosen || (chosen === now && !all.checked)) return;
      let also = "";
      try {
        if (chosen !== now) await core.post("/api/settings", { deck: deck.name, set: { size: chosen === "16:9" ? null : chosen } });
        if (all.checked) { const done = await core.post("/api/slides-size", { deck: deck.name }); also = ` ${done.changed === 1 ? "1 slide was" : done.changed + " slides were"} made this size${done.left ? `; ${done.left} that another presentation shows too ${done.left === 1 ? "was" : "were"} left` : ""}.`; }
      } catch (error) { api.toast("The size was not changed: " + error.message, true); return; }
      const words = (core.morePages.find((s) => s.name === chosen) || core.slideSize(chosen)).words;
      store(AT, { at: view.here(), slide: (deck.slides[view.here()] || {}).file, said: `The page is ${words} now.${also || " The slides keep the size they were made at; File → Page size… changes it back."}` });
      location.reload();
    }
    // Slide → Slide size… and the chip over the slide (footer.js): the size this slide was made for (data-size on its
    // section, format SPEC §3, A slide's size) beside this presentation's page. Where their shapes differ the slide is
    // shown whole, as it was made, or, for this place in this presentation only ("fit": "adapt" in the outline),
    // laid out at the page's size; "Make it this page's size" changes the slide itself (one step, Ctrl+Z).
    const fitNow = () => { const section = window.Reveal.getCurrentSlide && window.Reveal.getCurrentSlide(); return section && view.fit ? view.fit(section) : null; };
    const fitSaid = () => {
      const f = fitNow();
      if (!f || !f.differs || lone) return "";
      const page = core.sizeShape(deck.size || "16:9");
      return `${core.sizeShape(f.name)} on ${/^(A|8|11|18)/.test(page) ? "an" : "a"} ${page} page · ${f.whole ? "shown whole" : "adapted"}`;
    };
    async function slideFit() {
      if (lone) { api.toast("A slide open by itself is its own page."); return; }
      const f = fitNow();
      if (!f) return;
      const page = deck.size || "16:9", made = core.sizeSaid(f.name), here = core.sizeSaid(page);
      if (!f.differs) {
        await core.ask({ title: "Slide size", notice: true, action: "Close", text: [`${core.sizeShape(f.name)} slide, ${core.sizeShape(page)} page: it fills the page.`] });
        return;
      }
      // Three cards, each a small drawing and a few words; choosing one does it (Benjamin, 2026-12-30: "You use too
      // much text … Use icons and less text wherever possible": docs/DESIGN-LANGUAGE.md, Words).
      const P = core.slideSize(page), S = core.slideSize(f.name), box = 44;
      const fitIn = (w, h) => { const k = Math.min(box / w, box / h); return [w * k, h * k]; };
      const [pw, ph] = fitIn(P.width, P.height), k = Math.min(pw / S.width, ph / S.height), sw = S.width * k, sh = S.height * k;
      const NS = "http://www.w3.org/2000/svg";
      const draw = (kind) => {
        const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", `0 0 ${box} ${box}`); svg.setAttribute("class", "ws-fit-pic"); svg.setAttribute("aria-hidden", "true");
        const rect = (x, y, w, h, cls) => { const r = document.createElementNS(NS, "rect"); for (const [n, v] of [["x", x], ["y", y], ["width", w], ["height", h], ["rx", 1.5], ["class", cls]]) r.setAttribute(n, v); svg.append(r); };
        const px = (box - pw) / 2, py = (box - ph) / 2;
        rect(px, py, pw, ph, kind === "whole" ? "page" : "page slide");                       // the page (the slide fills it when adapted or made)
        if (kind === "whole") rect((box - sw) / 2, (box - sh) / 2, sw, sh, "slide");          // the slide, whole, in it
        if (kind === "make") rect(px + 3, py + 3, pw - 6, ph - 6, "mark");                     // (the slide itself changes: a second edge)
        return svg;
      };
      const card = (key, label, note, now) => {
        const b = el("button", { type: "button", className: "ws-fit-card" + (now ? " now" : ""), ...(now ? { "aria-current": "true" } : {}) }, draw(key),
          el("span", { className: "ws-fit-label" }, label), el("span", { className: "ws-fit-note" }, note));
        b.addEventListener("click", () => { const real = b.closest("dialog").querySelector(`[data-choice="${key}"]`); if (real) real.click(); });
        return b;
      };
      const answer = await core.ask({ title: "Slide size", className: "ws-fit-ask",
        text: [`${core.sizeShape(f.name)} slide, ${core.sizeShape(page)} page`,
          el("div", { className: "ws-fit-cards" },
            card("whole", "Show whole", "Scaled to fit", f.whole),
            card("adapt", "Adapt", "Here only", !f.whole),
            card("make", "Resize slide", "Everywhere", false))],
        choices: [{ key: "whole", label: "Show whole" }, { key: "adapt", label: "Adapt" }, { key: "make", label: "Resize slide" }] });
      if (answer === "make") {
        if (!(window.SlideEditor.host && window.SlideEditor.host.setSize)) return;
        window.SlideEditor.host.setSize(core.slideSize(page).name === "16:9" && !core.slideSize(page).own ? null : page);
        api.toast(`Slide resized to ${core.sizeShape(page)}. Ctrl+Z undoes it.`);
      } else if ((answer === "whole" || answer === "adapt") && (answer === "whole") !== f.whole) {
        if (!(await api.settle())) return;
        window.SlideOutline.act("fit", view.here(), view.here(), answer);
      }
    }
    window.SlideWorkspace.fitSaid = fitSaid;
    window.SlideWorkspace.slideFit = slideFit;
    const share = window.SlideToolbar.toolButton({ id: "share", name: `Export (${core.keys.label("editor.export")})`, icon: "share", text: "Export", run: openExport });
    document.addEventListener("keydown", (event) => {
      if (core.keys.is(event, "editor.export")) { event.preventDefault(); openExport(); }
      else if (core.keys.is(event, "editor.print")) { event.preventDefault(); event.stopPropagation(); if (!document.querySelector(".ex-dialog")) openPrint(); }
    }, true);
    // Theme: the talk's theme, from the built-in ones and the library's (marked), each shown as a
    // swatch card in its own colours. Light and dark are themes of their own (Generic light,
    // Generic dark). A change is written to the presentation file (one commit) and drawn in place
    // (SlideDeck.retheme): the page stays, with the selection, the scroll, the undo and open panels.
    // (Read at each use: chat.js reads the list again when Claude makes or changes a theme.)
    const looksNow = () => window.SLIDE_LOOKS;
    const themeNow = () => { const t = deck.theme || {}; return !t.name || t.name === "neutral" ? (looksNow() && looksNow().default_theme) || "generic" : t.name; };
    async function setTheme(change) {
      if (!(await api.settle())) return;
      const theme = { ...(deck.theme || {}), ...change };
      delete theme.mode;
      if (change.name && change.name !== themeNow()) delete theme.colour;
      try {
        const before = deck.theme ? JSON.parse(JSON.stringify(deck.theme)) : null;
        await core.post("/api/settings", { deck: deck.name, set: { theme } });
        // One Ctrl+Z puts the theme it had back (outline.js).
        window.SlideOutline.remember({ kind: "theme", theme: before, note: `the change of theme to ${theme.name || themeNow()}` });
        await drawTheme(theme);
        api.toast(`The presentation is in the theme ${labelOfTheme(themeNow())} now.`);
      } catch (error) { api.toast("The theme was not changed: " + error.message, true); }
    }
    const labelOfTheme = (name) => ((looksNow() && looksNow().themes || []).find((t) => t.name === name) || {}).label || name;
    // Tools → Use the presentation's theme on every slide (Benjamin, 2026-12-08): Slide → Use the presentation's theme
    // (slidetext.js themeOnly) on each slide that sets colours, sizes or a background of its own, after a question saying
    // how many; one Ctrl+Z takes it all back (outline.js keeps it, as Replace all's). A presentation still in the theme
    // an import made from its file (one of the library's, used by it alone, named or labelled after it) would go on
    // looking like the file: the question says so, and the Themes panel opens after to choose another.
    function themeFromFile() {
      const name = themeNow(), info = ((looksNow() || {}).themes || []).find((t) => t.name === name) || {};
      return !lone && !info.builtin && (info.used || []).length <= 1 && (info.label === (deck.title || deck.name) || name === deck.name || name.startsWith(deck.name + "-"));
    }
    async function useThemeAll() {
      if (!(await api.settle())) return;
      const changes = [], seen = new Set();
      for (const slide of deck.slides) {
        if (seen.has(slide.file)) continue; // (a slide shown at several places is one file)
        seen.add(slide.file);
        // (Written as Replace all writes a slide: its text as it was but for what was taken out.)
        const tree = document.createElement("template");
        tree.innerHTML = slide.text;
        if (window.SlideSource.themeOnly(tree.content)) changes.push({ slide, text: tree.innerHTML });
      }
      const fromFile = themeFromFile(), label = labelOfTheme(themeNow());
      const another = `Its own theme, ${label}, was made from the imported file: choose another in the Themes panel`;
      const themes = () => { if (fromFile && window.SlidePanel) window.SlidePanel.open("themes"); };
      if (!changes.length) {
        api.toast(fromFile ? "Every slide already takes the presentation's theme. " + another + "." :"Every slide already takes the presentation's theme.", false, fromFile ? 9000 : 0);
        themes();
        return;
      }
      const n = changes.length, linked = changes.filter((c) => c.slide.shared && (c.slide.shared.users || []).length).length;
      const slides = (k) => `${k} slide${k === 1 ? "" : "s"}`;
      const go = await core.ask({ title: "Use the presentation's theme on every slide", action: `Change ${slides(n)}`,
        text: [`${n === seen.size ? (n === 1 ? "The one slide" : `All ${n} slides`) : `${n} of the ${seen.size} slides`} set colours, sizes or a background of their own. These are removed; words, pictures and notes stay. Ctrl+Z takes it back.`,
          ...(linked ? [`${linked === 1 ? "One of them is" : `${linked} of them are`} also in other presentations: the change shows there too.`] : []),
          ...(fromFile ? [another + ", which opens after."] : [])] });
      if (!go) return;
      const undo = [];
      for (const { slide, text } of changes) {
        try {
          const answer = await core.post("/api/save-slide", { deck: deck.name, file: slide.file, text, was: slide.text, all: true });
          undo.push({ file: answer.file || slide.file, before: slide.text, after: typeof answer.text === "string" ? answer.text : text });
        } catch (error) { api.toast(`Not changed: ${slide.file}: ${error.message}`, true); }
      }
      if (undo.length) window.SlideOutline.remember({ kind: "files", files: undo, note: `the presentation's theme used on ${slides(undo.length)}` });
      await window.SlideOutline.refresh(view.here(), `${slides(undo.length)} take${undo.length === 1 ? "s" : ""} the presentation's theme now.`);
      themes();
    }
    // The presentation drawn in another theme without leaving the page; the slide list's pictures and the
    // Themes panel's marks follow. (Loaded again only if the swap fails, which a missing theme would.)
    async function drawTheme(theme) {
      try { await view.retheme(theme); } catch (error) {
        store(AT, { at: view.here(), slide: (deck.slides[view.here()] || {}).file, said: `The presentation is in the theme ${theme.name || themeNow()} now.` });
        location.reload();
        return;
      }
      if (window.SlidePanel && window.SlidePanel.draw) window.SlidePanel.draw();
      fit();
      // (the selection's frame and handles placed again over the slide in its new look)
      const host = window.SlideEditor && window.SlideEditor.host;
      if (host && host.reselect) host.reselect();
    }
    // (Themes are chosen in the side panel's Themes (panel.js), from the row of tools with nothing
    // selected, and from Tools → Themes; Find and replace is Edit → Find, Ctrl+F and Ctrl+H.)
    // Preferences (the cog): colours of the editor itself (never the slide: its theme decides that), fonts, size, keys.
    // It goes in the bar's right corner, after Present.
    const cog = core.prefsButton();
    core.onPrefs(() => fit());
    // Chat (chat.js) opens from the side panel's rail and Tools → Chat, not from the top right (Benjamin, 2026-12-03).
    // History (core/history.js): the library's versions, its upstream and syncing; this slide and presentation are its filters.
    // Its list (this slide's versions, shown in its place, then the presentation's, Show all versions…) is the rail's
    // History panel (panel.js); the top bar has no clock in the editor since 2026-12-03 (Benjamin).
    window.SlideHistoryContext = () => ({ slide: deck.slides[view.here()] ? deck.slides[view.here()].file : "", presentation: lone ? "" : deck.name,
      presentationLabel: lone ? "" : (deck.title || deck.name), versions: host.versions, slidePanel: () => host.toggleHistory() });
    // The top right, as Google Slides': Export (plain: Present is the one highlighted), Present ▾, Preferences.
    // Feedback is quiet beside Export (its word goes in a narrow window); a phone has it in the Help menu.
    const tell = window.SlideTools.get("feedback");
    bar.append(window.SlideToolbar.toolButton({ id: tell.id, name: tell.name, tip: tell.tip, icon: tell.icon, text: "Feedback", run: () => tell.run() }));
    if (!lone) bar.append(share, present, first);
    bar.append(cog);
    // The one Undo (Benjamin, 2026-12-02): the slide's last change or the list's, whichever came last.
    function oneUndo() {
      const list = window.SlideOutline.lastChange ? window.SlideOutline.lastChange() : 0, slideAt = host.changedAt ? host.changedAt() : 0;
      if (list && (list > slideAt || !host.state().canUndo)) window.SlideOutline.undo();
      else { host.travel(-1); host.refresh(); }
    }
    window.SlideWorkspace.undo = oneUndo;
    // For chat.js: the Code view beside the slide takes the chat's room (under it, it does not).
    window.SlideWorkspace.codeBeside = () => document.documentElement.classList.contains("coding") && orientation() === "side";
    document.addEventListener("keydown", (event) => {
      if (speaking || (event.target.closest && event.target.closest(".prefs-pop"))) return;
      // In a small window that is typed in (the TeX, a shape's words) Ctrl+Enter applies; it does not present.
      if (event.target.closest && event.target.closest(".tb-pop") && event.key === "Enter") return;
      // Nor while typing anywhere (a slide's text, the notes, a field): there it goes to the next text box (review item 6).
      if (event.key === "Enter" && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName || ""))) return;
      // F5 from the start in the main button's way, Shift+F5 with the speaker view from this slide; the others by their own keys.
      const which = ["present", "present-here", "present-single", "read"].find((action) => core.keys.is(event, "editor." + action));
      if (!which) return;
      event.preventDefault();
      event.stopPropagation();
      if (which === "present") openAs(DEFAULT(), true);
      else if (which === "present-here") presentNow(false);
      else if (which === "present-single") singleNow(false);
      else studyNow();
    }, true);
    tabs();
    // The layout overlay (overlay.js): outlines of boxes, lines, places and margins, Shift+F9.
    if (window.SlideOverlay) window.SlideOverlay.start();
    // Headers and footers (footer.js): a click on a footer slot edits this presentation's text for it.
    if (window.SlideFooter) window.SlideFooter.start();
    // Comments on the slide's elements (comments.js): markers, the Comments panel, Ctrl+Alt+M.
    if (window.SlideComments) window.SlideComments.start();
    if (window.SlideManuscript) window.SlideManuscript.start();
    if (remembered === "code") await api.toggleCode();
    started = true; // (from here on the Code panel's state is kept; while the page was built it was not yet as it was left)
    if (!lone && window.SlideChat) {
      window.SlideChat.start({ deck, view, api, fit });
    }
    // The side panel and its rail (panel.js); the overlay's button joins the status bar's end.
    if (window.SlidePanel) window.SlidePanel.start({ ws: commands, lone, ours });
    const outlines = document.querySelector(".ov-button");
    if (outlines) statusEnd.append(outlines);

    window.SlideOutline.draw();
    Reveal.on("slidechanged", () => {
      store(AT + ":last", view.here());
      // A slide whose file holds several slides cannot be edited in place; the editor steps aside there and comes back on the next.
      setTimeout(() => { if (!window.SlideEditor.state().on && !document.querySelector(".edit-dialog")) window.SlideEditor.toggle(); }, 0);
    });
    if (came && came.said) api.toast(came.said);
    // The page loaded again after a change made in the list: the keys go on working there.
    if (came) ui.list.focus();
    // A phone's own parts (phone.js): the strip of slides, the on-screen keyboard, a swipe on the slide.
    if (window.SlidePhone) { window.SlidePhone.start(); fit(); }
  }

  window.SlideWorkspace = { start, present: presentNow, fit: () => fit() }; // (fit: editor.js, a slide's name taking more or fewer lines)
})();
