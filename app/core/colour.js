// colour.js: the one colour picker, for everything that takes a colour (Benjamin via RELAY, 2026-12-04; modelled on
// Google Slides' picker). From the top:
//
//   - Default: the theme's colour for that thing (reset), and No fill (or No highlight, No outline) where it makes sense;
//   - THEME: the theme's colours, written as classes or role names so they follow a change of theme; a pen at the
//     right opens the theme's colours in the Themes panel (a built-in theme is copied first, as everywhere);
//   - CUSTOM: this presentation's own colours ("colours" in its file) and ⊕, a picker in the page (a square for
//     saturation and brightness, a hue slider, a hex field, the old and new colour side by side; never the system's
//     dialog, which looks out of place in some browsers): OK adds the colour to Custom and applies it;
//   - the standard grid, ten columns: greys from black to white, bright colours, then their tints and shades.
//
// A check mark stands on the colour the thing has now, as the caller reads it from what is drawn: a theme colour on
// its theme swatch, a colour of one's own on its swatch (Custom first, then the grid), none when the selection has
// several colours or one the picker does not show. The arrows move between swatches, Esc closes (one layer at a time),
// and each pick is handed to the caller once, which makes it one step for Ctrl+Z.
//
//   SlideColour.open(anchor, {
//     title,                         // said to screen readers, and the custom picker's heading
//     value,                         // {kind: "default" | "none" | "role" | "hex", role, hex}, or null for mixed
//     defaultLabel,                  // the Default button's words, or false for none ("Default")
//     noneLabel,                     // "No fill" and the like, or false (false)
//     roles,                         // the THEME row: [[key, label, colour?]], or false; default the theme's roles
//     pen,                           // the THEME row's pen (true when a theme editor is there)
//     customs,                       // the CUSTOM row (true)
//     pick(value),                   // the colour chosen
//     closed(),                      // after it closes (by a pick, Esc or a click elsewhere)
//   })
(() => {
  if (window.SlideColour) return;
  window.SlideCore.load("/core/colour.css");

  // The theme's colour roles, by the names people use (deck.css's custom properties).
  const ROLES = [["text", "Text"], ["heading", "Heading"], ["background", "Background"], ["panel", "Panel"], ["accent", "Accent"],
    ["muted", "Muted"], ["alert", "Alert"], ["ok", "Good"]];
  const FALLBACK = { alert: "#e5484d", ok: "#30a46c" };
  const GREYS = ["#000000", "#434343", "#666666", "#999999", "#b7b7b7", "#cccccc", "#d9d9d9", "#efefef", "#f3f3f3", "#ffffff"];
  const BRIGHT = ["#980000", "#ff0000", "#ff9900", "#ffff00", "#00ff00", "#00ffff", "#4a86e8", "#0000ff", "#9900ff", "#ff00ff"];
  // Tints and shades of the bright row: lighter by 80, 60 and 40 %, darker by 25, 50 and 75 %.
  const STEPS = [["lighter", 0.8], ["lighter", 0.6], ["lighter", 0.4], ["darker", 0.25], ["darker", 0.5], ["darker", 0.75]];
  const STEP_SAID = { lighter: "light", darker: "dark" };

  // ---------------------------------------------------------------- colours as numbers
  // A colour as #rrggbb ("" for none, transparent or anything unreadable).
  function hex(value) {
    const v = String(value || "").trim().toLowerCase();
    let m = v.match(/^#([0-9a-f]{3})$/);
    if (m) return "#" + [...m[1]].map((c) => c + c).join("");
    if (/^#[0-9a-f]{6}$/.test(v)) return v;
    m = v.match(/^rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
    if (!m) return "";
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return "";
    return "#" + m.slice(1, 4).map((n) => Math.min(255, Math.round(Number(n))).toString(16).padStart(2, "0")).join("");
  }
  const rgbOf = (c) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
  const toHex = (rgb) => "#" + rgb.map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("");
  function shade(colour, [way, by]) {
    return toHex(rgbOf(colour).map((n) => (way === "lighter" ? n + (255 - n) * by : n * (1 - by))));
  }
  // Relative luminance (WCAG), for a mark that shows on any swatch.
  const luminance = (c) => { const [r, g, b] = rgbOf(c).map((n) => { n /= 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  function toHsv(c) {
    const [r, g, b] = rgbOf(c).map((n) => n / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let hue = 0;
    if (d) hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(hue * 60 + 360) % 360, max ? d / max : 0, max];
  }
  function fromHsv(hue, s, v) {
    const f = (n) => { const k = (n + hue / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return toHex([f(5), f(3), f(1)].map((n) => n * 255));
  }

  // ---------------------------------------------------------------- this presentation's own colours
  let own = null;
  const deck = () => (window.SlideDeck && window.SlideDeck.deck) || {};
  const customs = () => (own || (Array.isArray(deck().colours) ? deck().colours : [])).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).map((c) => c.toLowerCase());
  // Kept first in the list, at most 20; a slide opened alone keeps them for this visit.
  async function addCustom(colour) {
    const list = [colour, ...customs().filter((c) => c !== colour)].slice(0, 20);
    own = list;
    deck().colours = list;
    if (!deck().name || !window.SlideCore) return;
    try { await window.SlideCore.post("/api/settings", { deck: deck().name, set: { colours: list } }); }
    catch (error) { const host = window.SlideEditor && window.SlideEditor.host; if (host) host.toast("The colour was not kept for this presentation: " + error.message, true); }
  }

  // The theme's colour for a role, as drawn on the slide shown (or the page).
  function roleColour(key) {
    const host = window.SlideEditor && window.SlideEditor.host;
    const at = (host && host.slideShown && host.slideShown()) || document.querySelector(".reveal .slides section.present") || document.documentElement;
    return hex(getComputedStyle(at).getPropertyValue("--" + key)) || FALLBACK[key] || "";
  }

  // ---------------------------------------------------------------- the popup
  const h = window.SlideCore.h;
  let pop = null; // { el, opener, options, swatches }

  function close(how) {
    if (!pop) return;
    const was = pop;
    pop = null;
    was.el.remove();
    document.removeEventListener("pointerdown", away, true);
    window.removeEventListener("resize", place);
    if (how === "escape" && was.opener && was.opener.isConnected && was.opener.focus && !was.options.keepFocus) was.opener.focus({ preventScroll: true });
    if (was.options.closed) was.options.closed(how);
  }
  function away(event) { if (pop && !pop.el.contains(event.target) && !(pop.opener && pop.opener.contains && pop.opener.contains(event.target))) close("outside"); }

  function swatch(colour, label, value, extra) {
    const b = h("button", { type: "button", className: "cp-swatch" + (extra ? " " + extra : ""), title: label });
    b.setAttribute("aria-label", label);
    b.setAttribute("aria-pressed", "false");
    if (colour) { b.style.background = colour; b.dataset.hex = colour; b.classList.toggle("light", luminance(colour) > 0.6); }
    b.value = value;
    b.addEventListener("mousedown", (event) => event.preventDefault()); // (a text being typed in keeps its selection)
    b.addEventListener("click", (event) => { event.stopPropagation(); choose(value); });
    return b;
  }
  function choose(value) {
    if (!pop) return;
    const { pick } = pop.options;
    close("pick");
    if (pick) pick(value);
  }

  function open(anchor, options = {}) {
    if (pop && pop.opener === anchor) { close("toggle"); return; }
    close("again");
    const given = Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined)); // (an option passed as undefined keeps its default)
    const o = { defaultLabel: "Default", noneLabel: false, roles: ROLES, customs: true, ...given };
    if (o.pen === undefined) o.pen = !!(o.roles && window.SlideLooksMode && deck().name);
    const el = h("div", { className: "edit-ui cp-picker" });
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", o.title || "Colour");
    pop = { el, opener: anchor, options: o, anchorBox: anchor && anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : null };
    drawGrid();
    document.body.append(el);
    if (window.SlideCore && window.SlideCore.opened) window.SlideCore.opened(anchor, el); // (its button pressed while open)
    place();
    el.addEventListener("keydown", keys);
    window.addEventListener("resize", place);
    setTimeout(() => document.addEventListener("pointerdown", away, true), 0);
    const first = el.querySelector(".cp-swatch.on, .cp-row-top button, .cp-swatch");
    if (first) first.focus({ preventScroll: true });
  }

  function drawGrid() {
    const { el, options: o } = pop;
    el.classList.remove("cp-custom-mode");
    const marks = [];
    const keep = (b, kind, key) => { marks.push({ b, kind, key }); return b; };
    const top = h("div", { className: "cp-row-top" });
    if (o.defaultLabel) {
      const d = h("button", { type: "button", className: "cp-default" }, h("span", { className: "cp-default-dot" }), o.defaultLabel);
      d.title = "Back to the theme's colour for this";
      d.addEventListener("mousedown", (event) => event.preventDefault());
      d.addEventListener("click", () => choose({ kind: "default" }));
      top.append(keep(d, "default"));
    }
    if (o.noneLabel) {
      const n = h("button", { type: "button", className: "cp-default cp-none" }, h("span", { className: "cp-none-dot" }), o.noneLabel);
      n.addEventListener("mousedown", (event) => event.preventDefault());
      n.addEventListener("click", () => choose({ kind: "none" }));
      top.append(keep(n, "none"));
    }
    el.replaceChildren();
    if (top.childNodes.length) el.append(top);
    if (o.roles && o.roles.length) {
      const row = h("div", { className: "cp-row" }, ...o.roles.map(([key, label, colour]) => {
        const c = hex(colour) || roleColour(key) || "#808080";
        return keep(swatch(c, `${label} (the theme's)`, { kind: "role", role: key, hex: c }, "theme"), "role", key);
      }));
      const head = h("div", { className: "cp-head" }, h("span", {}, "Theme"));
      if (o.pen) {
        const pen = h("button", { type: "button", className: "cp-pen", title: "Edit the theme's colours (Themes panel)" }, "✎");
        pen.setAttribute("aria-label", "Edit the theme's colours");
        pen.addEventListener("click", () => { close("pen"); window.SlideLooksMode.enter("theme"); });
        head.append(pen);
      }
      el.append(head, row);
    }
    if (o.customs) {
      const plus = h("button", { type: "button", className: "cp-swatch cp-plus", title: "A colour of your own: kept with this presentation's colours" }, "+");
      plus.setAttribute("aria-label", "Add a colour of your own");
      plus.addEventListener("mousedown", (event) => event.preventDefault());
      plus.addEventListener("click", () => drawCustom());
      el.append(h("div", { className: "cp-head" }, h("span", {}, deck().name ? "Custom" : "Custom (for this visit)")),
        h("div", { className: "cp-row cp-customs" }, ...customs().map((c) => keep(swatch(c, c, { kind: "hex", hex: c }, "custom"), "hex", c)), plus));
    } else {
      const plus = h("button", { type: "button", className: "cp-more" }, "+ Another colour…");
      plus.addEventListener("click", () => drawCustom());
      el.append(h("div", { className: "cp-row cp-customs" }, plus));
    }
    const grid = h("div", { className: "cp-grid" });
    const line = (colours, what) => h("div", { className: "cp-row" }, ...colours.map((c) => keep(swatch(c, c, { kind: "hex", hex: c }, what), "hex", c)));
    grid.append(line(GREYS, "grey"), line(BRIGHT, "bright"));
    for (const step of STEPS) grid.append(line(BRIGHT.map((c) => shade(c, step)), STEP_SAID[step[0]]));
    el.append(grid);
    // Other kinds of the same thing under the colours (a shape's fill: Gradient…, Picture…): [label, run, tip] each,
    // run once the picker is closed.
    if (o.extras && o.extras.length) {
      el.append(h("div", { className: "cp-row cp-extras" }, ...o.extras.map(([label, run, tip]) => {
        const b = h("button", { type: "button", className: "cp-more" }, label);
        if (tip) b.title = tip;
        b.addEventListener("click", () => { close("extra"); run(); });
        return b;
      })));
    }
    // The mark: on what the thing has now.
    const v = o.value;
    let mark = null;
    if (v && v.kind === "default") mark = marks.find((m) => m.kind === "default");
    else if (v && v.kind === "none") mark = marks.find((m) => m.kind === "none");
    else if (v && v.kind === "role") mark = marks.find((m) => m.kind === "role" && m.key === v.role);
    else if (v && v.kind === "hex") mark = marks.find((m) => m.kind === "hex" && m.key === hex(v.hex));
    if (mark) { mark.b.classList.add("on"); mark.b.setAttribute("aria-pressed", "true"); }
    pop.mark = mark ? mark.b : null;
  }

  // ---------------------------------------------------------------- ⊕: a colour of one's own, in the page
  function drawCustom() {
    const { el, options: o } = pop;
    const start = (o.value && o.value.hex && hex(o.value.hex)) || customs()[0] || "#3366cc";
    let [hue, sat, val] = toHsv(start);
    const now = () => fromHsv(hue, sat, val);
    const square = h("div", { className: "cp-square", tabIndex: 0 });
    square.setAttribute("role", "slider");
    square.setAttribute("aria-label", "Saturation and brightness: the arrows move across and down");
    const knob = h("div", { className: "cp-knob" });
    square.append(knob);
    const slider = h("input", { type: "range", min: 0, max: 359, step: 1, className: "cp-hue", value: Math.round(hue) });
    slider.setAttribute("aria-label", "Hue");
    const field = h("input", { type: "text", className: "cp-hex", value: start, maxLength: 7, spellcheck: false });
    field.setAttribute("aria-label", "The colour as #rrggbb");
    const was = h("span", { className: "cp-was", title: "As it was" }), will = h("span", { className: "cp-will", title: "The new colour" });
    if (o.value && o.value.hex) was.style.background = o.value.hex; else was.classList.add("cp-empty");
    const ok = h("button", { type: "button", className: "cp-ok primary" }, "OK");
    const cancel = h("button", { type: "button", className: "cp-cancel" }, "Cancel");
    const show = (fromField) => {
      const c = now();
      square.style.setProperty("--cp-hue", fromHsv(hue, 1, 1));
      knob.style.left = sat * 100 + "%";
      knob.style.top = (1 - val) * 100 + "%";
      slider.value = Math.round(hue);
      will.style.background = c;
      if (!fromField) field.value = c;
      square.setAttribute("aria-valuetext", c);
    };
    const fromPointer = (event) => {
      const r = square.getBoundingClientRect();
      sat = Math.max(0, Math.min(1, (event.clientX - r.left) / r.width));
      val = 1 - Math.max(0, Math.min(1, (event.clientY - r.top) / r.height));
      show();
    };
    square.addEventListener("pointerdown", (event) => { event.preventDefault(); square.focus(); square.setPointerCapture(event.pointerId); fromPointer(event); });
    square.addEventListener("pointermove", (event) => { if (square.hasPointerCapture(event.pointerId)) fromPointer(event); });
    square.addEventListener("keydown", (event) => {
      const by = event.shiftKey ? 0.1 : 0.01;
      const move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[event.key];
      if (!move) return;
      event.preventDefault();
      event.stopPropagation();
      sat = Math.max(0, Math.min(1, sat + move[0]));
      val = Math.max(0, Math.min(1, val + move[1]));
      show();
    });
    slider.addEventListener("input", () => { hue = Number(slider.value); show(); });
    slider.addEventListener("keydown", (event) => { if (/^Arrow/.test(event.key)) event.stopPropagation(); });
    field.addEventListener("input", () => {
      const c = hex(field.value.trim().replace(/^([0-9a-f]{6})$/i, "#$1"));
      field.classList.toggle("bad", !c);
      if (!c) return;
      [hue, sat, val] = toHsv(c);
      show(true);
    });
    field.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); ok.click(); } else if (/^Arrow(Left|Right)$/.test(event.key)) event.stopPropagation(); });
    ok.addEventListener("click", () => {
      const c = now();
      if (o.customs) addCustom(c);
      choose({ kind: "hex", hex: c });
    });
    cancel.addEventListener("click", () => back());
    el.classList.add("cp-custom-mode");
    el.replaceChildren(h("div", { className: "cp-head" }, h("span", {}, o.customs ? "A colour of your own" : "Another colour")), square, slider,
      h("div", { className: "cp-custom-row" }, h("span", { className: "cp-preview" }, was, will), field),
      h("div", { className: "cp-actions" }, cancel, ok));
    show();
    place();
    square.focus({ preventScroll: true });
  }
  // From the custom picker back to the swatches (Esc, Cancel).
  function back() {
    if (!pop) return;
    drawGrid();
    place();
    const plus = pop.el.querySelector(".cp-plus, .cp-more");
    if (plus) plus.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- keys: arrows across the swatches, Esc
  function keys(event) {
    if (!pop) return;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (pop.el.classList.contains("cp-custom-mode")) back(); else close("escape");
      return;
    }
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!move || pop.el.classList.contains("cp-custom-mode")) return;
    const all = [...pop.el.querySelectorAll("button")].filter((b) => b.offsetParent && !b.classList.contains("cp-pen")); // (the pen by Tab only: the arrows stay on colours)
    const at = all.indexOf(document.activeElement);
    if (at < 0) return;
    event.preventDefault();
    const box = (b) => { const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; };
    const here = box(all[at]);
    let best = null, score = Infinity;
    for (const b of all) {
      if (b === all[at]) continue;
      const p = box(b), dx = p.x - here.x, dy = p.y - here.y;
      if (move[0]) {
        // Along the row: the next one that way on the same line.
        if (Math.abs(dy) > Math.min(p.h, here.h) / 2 || Math.sign(dx) !== move[0]) continue;
        if (Math.abs(dx) < score) { score = Math.abs(dx); best = b; }
      } else {
        // Up or down: the nearest line that way, then the nearest column on it.
        if (Math.sign(dy) !== move[1] || Math.abs(dy) < 2) continue;
        const s = Math.abs(dy) * 1000 + Math.abs(dx);
        if (s < score) { score = s; best = b; }
      }
    }
    if (best) best.focus({ preventScroll: true });
  }

  // Under its opener (or a box it was opened from), inside the window.
  function place() {
    if (!pop) return;
    const { el } = pop;
    let r = pop.opener && pop.opener.isConnected && pop.opener.getBoundingClientRect ? pop.opener.getBoundingClientRect() : pop.anchorBox;
    if (pop.options.near) r = pop.options.near;
    const { w, h: ht } = window.SlideCore.sizeOf(el); // (in the window's pixels: the editor zooms its popups, chrome.css)
    if (!r || (!r.width && !r.height)) r = { left: innerWidth / 2 - w / 2, top: 80, bottom: 80, width: 0, height: 0 };
    const below = r.bottom + 6, above = r.top - ht - 6;
    window.SlideCore.put(el, Math.round(Math.max(8, Math.min(r.left, innerWidth - w - 8))),
      Math.round(below + ht > innerHeight - 8 && above > 8 ? above : Math.max(8, Math.min(below, innerHeight - ht - 8))));
  }

  window.SlideColour = {
    open, close: () => close("escape"), get isOpen() { return !!pop; },
    hex, customs, roleColour, ROLES,
  };
})();
