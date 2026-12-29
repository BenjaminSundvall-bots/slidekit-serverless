// tools/qr.js: a QR code's tools and Insert → QR code… (2026-12-29; format/SPEC.md §3, QR codes). A QR code is a thing of
// its own, <div class="el el-qr"><figure class="qr" data-qr="…">: the figure says what the code holds and keeps its
// drawing, an <svg> of one light plate and one path of the dark modules, in colours of its own. The drawing is made
// here and only here (core/qr.js, loaded when the form first opens), when a code is inserted or its address or a
// colour changes; the viewer, Read and every export show the figure as it is saved and know nothing of QR codes. A
// slide opened here is never drawn again by itself.
// One form inserts and changes (a second click, Enter, Address… on the floating toolbar, Change address… on the
// right-click menu): the address, the links to this presentation and this slide where it is published
// (meta.public_url, as outline.js's "Copy link to this slide"), the address shown under the code or not, and the code
// as it will be. The words under it are made from the address (no scheme, no last slash, the middle of a long one
// left out) and made again when the address changes: they are not typed.
(() => {
  const host = window.SlideEditor.host, core = window.SlideCore;
  const { T, ok, onSlide } = window.SlideMenubar;
  const DARK = "#000000", LIGHT = "#ffffff", QUIET = 4;
  const SIZE = 150;   // px of the slide: about a fifth of its height, read from the back of a room
  const DENSE = 150;  // characters from which the form says the code gets hard to scan
  const SHOWN = 44;   // the longest address shown whole under the code
  core.load("/editor/qr.css");

  // ---------------------------------------------------------------- colours
  const hexOf = (value) => { const v = String(value || "").trim().toLowerCase(); return /^#[0-9a-f]{6}$/.test(v) ? v : /^#[0-9a-f]{3}$/.test(v) ? "#" + [...v.slice(1)].map((c) => c + c).join("") : ""; };
  const luminance = (c) => { const [r, g, b] = [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16) / 255).map((n) => (n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  /** WCAG's contrast between two colours, 1 to 21. */
  const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const coloursOf = (figure) => ({ dark: hexOf(figure && figure.getAttribute("data-dark")) || DARK, light: hexOf(figure && figure.getAttribute("data-light")) || LIGHT });
  /** What is wrong with a pair of colours for a scanner: "" when fine. */
  const WEAK = "May not scan: too little contrast";
  const weak = ({ dark, light }) => (contrast(dark, light) < 4.5 ? WEAK : "");

  // ---------------------------------------------------------------- the drawing
  /** The dark modules as one path: each run of a row a rectangle, taken down over the rows that have the same run. */
  function pathOf(code) {
    const n = code.size, done = code.dark.map(() => new Array(n).fill(false));
    let d = "";
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!code.dark[y][x] || done[y][x]) continue;
        let w = 1, h = 1;
        while (x + w < n && code.dark[y][x + w] && !done[y][x + w]) w++;
        const whole = (row) => { for (let k = 0; k < w; k++) if (!code.dark[row][x + k] || done[row][x + k]) return false; return !(x && code.dark[row][x - 1] && !done[row][x - 1]) && !(x + w < n && code.dark[row][x + w] && !done[row][x + w]); };
        while (y + h < n && whole(y + h)) h++;
        for (let r = y; r < y + h; r++) for (let k = 0; k < w; k++) done[r][x + k] = true;
        d += `M${x + QUIET} ${y + QUIET}h${w}v${h}h-${w}z`;
        x += w - 1;
      }
    }
    return d;
  }
  /** The address as it is shown under the code. */
  function shownAs(text) {
    const said = text.replace(/^https?:\/\//i, "").replace(/^mailto:|^tel:/i, "").replace(/\/$/, "");
    return said.length > SHOWN ? said.slice(0, SHOWN / 2 - 1) + "…" + said.slice(-(SHOWN / 2 - 1)) : said;
  }
  /** The figure of a code (not yet in the slide): null when the text is more than a code holds. */
  function figureOf({ text, dark = DARK, light = LIGHT, caption = false }) {
    const code = window.SlideQR.make(text);
    if (!code) return null;
    const NS = "http://www.w3.org/2000/svg", side = code.size + 2 * QUIET, make = (name, says) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(says)) e.setAttribute(k, v); return e; };
    const figure = document.createElement("figure");
    figure.className = "qr";
    figure.setAttribute("data-qr", text);
    if (dark !== DARK) figure.setAttribute("data-dark", dark);
    if (light !== LIGHT) figure.setAttribute("data-light", light);
    const svg = make("svg", { viewBox: `0 0 ${side} ${side}`, role: "img", "aria-label": "QR code: " + text, "shape-rendering": "crispEdges" });
    svg.append(make("rect", { width: side, height: side, fill: light }), make("path", { fill: dark, d: pathOf(code) }));
    figure.append(svg);
    if (caption) figure.append(Object.assign(document.createElement("figcaption"), { textContent: shownAs(text) }));
    return figure;
  }
  const said = (figure) => ({ text: figure.getAttribute("data-qr") || "", ...coloursOf(figure), caption: !!figure.querySelector(":scope > figcaption") });
  /** The code in the slide drawn again as `now` says, one step; false (and a word) when it cannot be. */
  function redraw(el, now) {
    const fresh = figureOf(now);
    if (!fresh) { host.toast("That is more than a QR code holds.", true); return false; }
    const made = host.parse(fresh.outerHTML).firstElementChild;
    for (const name of ["data-qr", "data-dark", "data-light"]) { if (made.hasAttribute(name)) el.setAttribute(name, made.getAttribute(name)); else el.removeAttribute(name); }
    el.replaceChildren(...[...made.childNodes]);
    host.commitSelect(el);
    return true;
  }

  // ---------------------------------------------------------------- the form
  // An address typed without its scheme ("www.example.org/talk", "example.org"): the form offers https:// for it.
  const BARE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:[/?#:]\S*)?$/i;
  // What is selected that is an address: the link the text cursor is in, the selected words when they are one, the one
  // link of the selected thing. (Never the clipboard: reading it needs a gesture of its own.)
  function addressAround() {
    const sel = getSelection(), at = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
    const inSlide = at && at.closest(".reveal .slides");
    const link = inSlide && at.closest("a[href]");
    const words = inSlide && sel ? String(sel).trim() : "";
    const links = !link && host.selected ? [...host.selected.querySelectorAll("a[href]")] : [];
    const href = link ? link.getAttribute("href") : /^https?:\/\/\S+$/i.test(words) ? words : links.length === 1 ? links[0].getAttribute("href") : "";
    return href && !href.startsWith("#") ? href : "";
  }
  async function qrForm(el) {
    const start = el ? said(el) : { text: addressAround(), dark: DARK, light: LIGHT, caption: false };
    host.endText();
    if (!window.SlideQR) { try { await core.load("/core/qr.js"); } catch (error) { /* said below */ } }
    if (!window.SlideQR) { host.toast("The QR code drawer could not be loaded: try again in a moment.", true); return; }
    const input = host.el("input", { type: "text", value: start.text, name: "qr-address", placeholder: "https://…", autocomplete: "off", spellcheck: false });
    input.setAttribute("aria-label", "Address");
    const field = host.el("label", { className: "tb-qr-field" }, host.el("span", {}, "Address"), input);
    const button = (label, run, tip) => { const b = host.el("button", { type: "button", className: "button", title: tip || "" }, label); b.addEventListener("click", (event) => { event.preventDefault(); run(); }); return b; };
    const set = (value) => { input.value = value; input.focus(); draw(); };
    // Where the presentation is published, the same addresses "Copy link to this slide" makes.
    const deck = (window.SlideDeck && window.SlideDeck.deck) || {}, slide = (deck.slides || [])[window.Reveal ? window.Reveal.getIndices().h : -1];
    const home = (deck.meta || {}).public_url ? String(deck.meta.public_url).replace(/#.*$/, "") : "";
    const links = home ? host.el("div", { className: "tb-qr-links" }, button("Link to this presentation", () => set(home), home),
      slide && slide.id ? button("Link to this slide", () => set(home + "#" + slide.id), home + "#" + slide.id) : null) : null;
    const scheme = button("Add https://", () => set("https://" + input.value.trim()));
    const note = host.el("p", { className: "tb-qr-note", hidden: true });
    note.setAttribute("role", "status");
    const box = host.el("input", { type: "checkbox", name: "qr-caption", checked: start.caption });
    const caption = host.el("label", { className: "tb-qr-check" }, box, " Show the address under it");
    const code = host.el("div", { className: "tb-qr-code" }), under = host.el("div", { className: "tb-qr-under" });
    const preview = host.el("div", { className: "tb-qr-preview" }, code, under);
    const wrong = (text) => (!text ? "Type the address the code leads to." : !window.SlideQR.make(text) ? "That is more than a QR code holds: about 2,300 characters. Use a shorter address." : "");
    function draw() {
      const text = input.value.trim(), figure = text && figureOf({ ...start, text });
      code.replaceChildren(...(figure ? [figure.firstElementChild] : []));
      code.classList.toggle("empty", !figure);
      under.textContent = figure && box.checked ? shownAs(text) : "";
      const bare = BARE.test(text) && !text.includes("@");
      note.replaceChildren(...(text && !figure ? [wrong(text)]
        : bare ? ["It has no https:// in front, so a phone may take it for plain words. ", scheme]
          : text.length > DENSE ? ["A long address makes a dense code that is hard to scan from the back of a room. A shorter link scans better."] : []));
      note.classList.toggle("bad", !!text && !figure);
      note.hidden = !note.childNodes.length;
    }
    input.addEventListener("input", draw);
    box.addEventListener("change", draw);
    draw();
    const asked = core.ask({ title: el ? "QR code" : "Insert a QR code", action: el ? "Use this address" : "Insert QR code", className: "tb-qr-ask",
      text: ["A phone's camera opens the address. The code is drawn now and kept in the slide.", field, links, note, caption, preview].filter(Boolean),
      check: () => wrong(input.value.trim()) });
    input.focus(); input.select();
    if (!(await asked)) return;
    const now = { ...start, text: input.value.trim(), caption: box.checked };
    if (el) { if (now.text !== start.text || now.caption !== start.caption) redraw(el, now); return; }
    const figure = figureOf(now);
    figure.setAttribute("style", `width:${SIZE}px`);
    host.insert(host.parse(figure.outerHTML).firstElementChild);
  }

  // ---------------------------------------------------------------- its tools
  const mine = (c) => (c.el && c.el.matches("figure.qr") ? c.el : null);
  const only = (c) => (mine(c) ? {} : null);
  // A colour of the code (which: "dark" the modules, "light" the plate), kept as #rrggbb in the drawing: a colour of
  // the theme is taken as it is now. The dark one must stay the darker; with little contrast it is used and said.
  function colour(c, anchor, which) {
    const el = mine(c), now = said(el), roles = which === "dark" ? [["text", "Text"], ["heading", "Heading"], ["accent", "Accent"]] : [["background", "Background"], ["panel", "Panel"]];
    window.SlideToolbar.pickColour(anchor, { title: which === "dark" ? "Code colour" : "Plate colour", now: now[which] === (which === "dark" ? DARK : LIGHT) ? "" : now[which],
      defaultLabel: which === "dark" ? "Black" : "White", roles, tool: "qr-" + which,
      write: (v) => {
        const picked = v === null ? (which === "dark" ? DARK : LIGHT) : hexOf(v) || hexOf(window.SlideColour.roleColour(v));
        if (!picked) return;
        const next = { ...now, [which]: picked };
        if (luminance(next.dark) >= luminance(next.light)) { host.toast("Not changed: scanners need dark squares on a light plate. Choose a colour that keeps the squares darker than the plate.", true); return; }
        if (redraw(el, next) && weak(next)) host.toast(`${WEAK} (${contrast(next.dark, next.light).toFixed(1)} to 1, and 4.5 is the least). Choose a darker code or a lighter plate.`, true);
      } });
  }
  const opens = (text) => /^(?:https?:\/\/|mailto:|tel:)/i.test(text);
  window.SlideTools.type("qr", { size: { w: SIZE, h: SIZE }, open: (c) => { qrForm(c.el); } }); // (a second click, and Enter: its address)
  window.SlideTools.register([
    T("qr-code", "QR code", { icon: "qr", ppt: "QR Code", tip: "QR code…: a code a phone's camera reads, drawn from an address and kept in the slide, sharp at every size",
      state: (c) => ok(onSlide(c)), run: () => qrForm(null) }),
    { id: "qr-address", name: "Change address…", tip: "Change address…: what the code leads to (or click the code again)", icon: "qr", text: "Address…",
      state: only, run: (c) => qrForm(mine(c)) },
    { id: "qr-dark", name: "Code colour", tip: "Code colour: the dark squares. Black scans best", icon: "stroke", type: "colour",
      state: (c) => { const said = mine(c) && weak(coloursOf(mine(c))); return mine(c) ? { value: said || undefined, tip: said ? `Code colour. ${said}: choose a darker code or a lighter plate` : undefined } : null; }, run: (c, b) => colour(c, b, "dark") },
    { id: "qr-light", name: "Plate colour", tip: "Plate colour: the light square the code stands on. White scans best", icon: "fillShape", type: "colour",
      state: only, run: (c, b) => colour(c, b, "light") },
    { id: "qr-caption", name: "Show the address under it", tip: "Show the address under it: for those who cannot scan", icon: "textInShape", type: "toggle",
      state: (c) => (mine(c) ? { on: said(mine(c)).caption } : null), run: (c) => { const el = mine(c), now = said(el); redraw(el, { ...now, caption: !now.caption }); } },
    { id: "qr-open", name: "Open the address", tip: "Open the address in a new tab, to see that it is right", icon: "share",
      state: (c) => (mine(c) ? { enabled: opens(said(mine(c)).text), why: "It is not an address a browser opens" } : null),
      run: (c) => { window.open(said(mine(c)).text, "_blank", "noopener,noreferrer"); } },
  ]);
})();
