// markbar.js: the annotation bar, one for the two places it shows: the presenter view (viewer/present.js) and a
// presentation that is only shown (theme/annotate.js, which also draws the marks). One row: laser, pen, arrow, box,
// circle, numbered marker, eraser; three quick colours; one button for the stroke, a wave in its colour, width and type; undo, redo, clear.
// Its popup has all of a stroke: a preview, the width, the type, every colour and one of one's own.
//
// The bar is core/bar.js's, its tools the registry's (core/registry.js, namespace "pen"), so its arrangement is data:
// the sections below, or one's own in the preference "bars.pen" (core/settings.defaults.jsonc), and what does not fit
// is under its "⋯", core/menu.js's. The stroke's popup is a form of its own and stays here.
// The bar holds no state of its own: show(m) draws what is in hand (annotate.js, report), and a press says what is
// wanted, act(what, value), as annotate.js takes it. An exported file holds this with the viewer's scripts.
(() => {
  if (window.SlideMarkBar) return;
  // The sixth colour is ink: black on a light slide, white on a dark one.
  const COLOURS = ["#e5193c", "#ff8a00", "#ffd400", "#1faa59", "#1e6fff", "ink"];
  const NAMES = ["Red", "Orange", "Yellow", "Green", "Blue", "Black (white on a dark slide)"];
  // A stroke's width in the slide's px: any between the thinnest and the thickest; the [ and ] keys go by `step`.
  const WIDTH = { min: 3, max: 12, start: 6, step: 1.5 };
  const DASHES = ["solid", "dashed", "dotted"];
  const TOOLS = [["laser", "Laser pointer", "Laser pointer"], ["pen", "Pen", "Pen; hold Shift while drawing for a straight segment"], ["arrow", "Arrow", "Arrow"], ["rect", "Box", "Box"], ["ellipse", "Circle", "Circle"],
    ["number", "Numbered marker", "Numbered marker: each press gives the next number; drag to point at something"], ["eraser", "Eraser", "Eraser: click or drag over a mark"]];
  // The bar out of the box: the tools; red, blue and ink (one of which reads on any slide; every colour is in the
  // stroke's popup) and the stroke; undo, redo, clear. Any of the six colours may be put on it.
  const SECTIONS = [TOOLS.map(([id]) => id), ["colour-0", "colour-4", "colour-5", "stroke"], ["undo", "redo", "clear"]];
  // What a narrow bar folds behind "⋯", first to last. The tool in hand is passed over; the pen and the stroke's
  // button always stay.
  const FOLDS = [COLOURS.map((c, i) => "colour-" + i), ["clear"], ["redo"], ["number"], ["ellipse"], ["rect"], ["arrow"], ["laser"], ["undo"], ["eraser"]];
  // The keys as they are out of the box (the presenter view passes its own words: they may be changed there).
  const KEYS = { laser: "L", pen: "P", arrow: "A", rect: "R", ellipse: "C", number: "N", eraser: "X", thinner: "[", thicker: "]", dash: "D", undo: "Ctrl+Z", redo: "Ctrl+Y or Ctrl+Shift+Z", clear: "Delete",
    ...Object.fromEntries(COLOURS.map((c, i) => ["colour-" + (i + 1), String(i + 1)])) };
  // A tool's icon in core/icons.js, where its name is not its id.
  const ICON = { rect: "box", ellipse: "circle", clear: "trash" };
  const icon = (name) => window.SlideIcons.svg(ICON[name] || name);

  // The pen's tools, registered once (ctx: one bar's own, below).
  let registered = false;
  function register() {
    if (registered) return;
    registered = true;
    const said = (keys, name) => keys(name) || "no key";
    window.SlideRegistry.register("pen",
      ...TOOLS.map(([id, name, tip]) => ({ id, name, key: id, icon: ICON[id] || id, tip: (keys) => `${tip} (${said(keys, id)}); again, or Esc, puts it away`,
        run: (c) => { c.close(); c.act("tool", id); }, state: (c) => ({ on: c.m.tool === id }) })),
      ...COLOURS.map((c, i) => ({ id: "colour-" + i, name: NAMES[i], key: "colour-" + (i + 1), className: "mk-swatch", tip: (keys) => `${NAMES[i]} (${said(keys, "colour-" + (i + 1))})`,
        run: (cx) => cx.act("pick", i), state: (cx) => ({ on: cx.m.colour === i, swatch: cx.paint(i) }) })),
      // (a colour of the popup's in hand, one not on the bar: its button is the one lit)
      { id: "stroke", name: "Stroke and colours", className: "mk-line", popup: true,
        tip: (keys) => `The stroke: its width (${said(keys, "thinner")} thinner, ${said(keys, "thicker")} thicker), its type (${said(keys, "dash")} goes through the three) and more colours`,
        run: (c, b) => c.stroke(b), state: (c) => ({ on: typeof c.m.colour !== "number" || !c.onBar("colour-" + c.m.colour), html: wave(c.paint(c.m.colour), c.m.width, DASHES[c.m.dash]) }) },
      // (Undo and Redo leave "⋯" open: one presses them several times)
      { id: "undo", name: "Undo", key: "undo", icon: "undo", stay: true, tip: (keys) => `Undo: take away the last mark on this slide (${said(keys, "undo")})`,
        run: (c) => { c.close(); c.act("undo"); }, state: (c) => ({ enabled: !!c.m.undo }) },
      { id: "redo", name: "Redo", key: "redo", icon: "redo", stay: true, tip: (keys) => `Redo: bring back what Undo took away on this slide (${said(keys, "redo")})`,
        run: (c) => { c.close(); c.act("redo"); }, state: (c) => ({ enabled: !!c.m.redo }) },
      { id: "clear", name: "Clear the slide", key: "clear", icon: "trash", tip: (keys) => `Take away every mark on this slide (${said(keys, "clear")})`,
        run: (c) => { c.close(); c.act("clear"); } });
  }
  // A line type's dashes at a width, for the marks and for the samples (its round ends take a width of every gap).
  const dashes = (dash, width) => (dash === "dashed" ? `${width * 3} ${width * 2.5}` : dash === "dotted" ? `0.01 ${width * 2.2}` : "");

  const style = document.createElement("style");
  style.textContent = `
    .mk-bar, .mk-pop { --mk-text: var(--ui-text, #f3f2ef); --mk-back: var(--ui-bar, #292826); font: var(--ui-size-label, 13px)/1 var(--ui-font, Cantarell, Inter, system-ui, sans-serif); color: var(--mk-text); }
    .mk-bar.mk-dark, .mk-pop.mk-dark { --mk-text: #f3f2ef; --mk-back: #292826; }
    .mk-bar .mk-row { display: flex; flex-wrap: nowrap; align-items: center; gap: var(--ui-space-1, 4px); width: max-content; }
    .mk-bar button.mk-b, .mk-pop button.mk-b { flex: none; display: inline-grid; place-items: center; box-sizing: border-box; width: 40px; height: 40px; min-width: 0; min-height: 0; margin: 0; padding: 0;
      border: var(--ui-line-width, 1px) solid transparent; border-radius: var(--ui-radius, 6px); background: transparent; color: var(--mk-text); font: inherit; cursor: pointer; touch-action: manipulation; }
    .mk-bar button.mk-b:hover, .mk-pop button.mk-b:hover { background: color-mix(in srgb, var(--mk-text) 8%, transparent); }
    .mk-bar button.mk-b:disabled { opacity: var(--ui-disabled, 0.45); cursor: default; background: transparent; }
    .mk-bar button.mk-b.on, .mk-pop button.mk-b.on { border-color: transparent; background: var(--ui-on, rgba(255, 200, 46, 0.17)); color: var(--ui-on-ink, #ffc82e); }
    .mk-dark button.mk-b.on { background: rgba(255, 200, 46, 0.17); color: #ffc82e; }
    .mk-b svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
    .mk-bar .mk-sep { flex: none; width: 1px; height: 24px; margin: 0 2px; background: color-mix(in srgb, var(--mk-text) 16%, transparent); }
    .mk-b.mk-swatch::before { content: ""; box-sizing: border-box; width: 22px; height: 22px; border-radius: var(--ui-round, 999px); background: var(--swatch, #888888); border: 2px solid color-mix(in srgb, var(--mk-text) 25%, transparent); }
    .mk-bar button.mk-b.mk-swatch.on, .mk-pop button.mk-b.mk-swatch.on { border-color: transparent; background: transparent; }
    .mk-b.mk-swatch.on::before { border-color: var(--mk-text); box-shadow: 0 0 0 2px color-mix(in srgb, var(--mk-text) 35%, transparent); }
    .mk-bar button.mk-b.mk-line { width: 56px; }
    .mk-pop { position: fixed; z-index: 95; box-sizing: border-box; max-width: calc(100vw - 16px); padding: 6px; border-radius: var(--ui-radius-dialog, 10px); background: var(--mk-back);
      border: var(--ui-line-width, 1px) solid color-mix(in srgb, var(--mk-text) 16%, transparent); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.4); }
    /* The stroke's popup: a preview in a panel of its own, then rows of one form, the name at the left, the control at the right. */
    .mk-pop[data-pop="stroke"] { width: 280px; padding: var(--ui-space-2, 8px) 10px; overflow: auto; }
    .mk-pop .mk-preview { display: grid; place-items: center; height: 44px; margin-bottom: 4px; border-radius: 8px; background: #eceef1; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12); }
    .mk-pop .mk-preview.mk-night { background: #14161a; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.14); }
    .mk-pop .mk-preview svg, .mk-pop .mk-types svg { fill: none; stroke-linecap: round; stroke-linejoin: round; }
    .mk-pop .mk-line-row { display: grid; grid-template-columns: 52px minmax(0, 1fr); align-items: center; min-height: 40px; margin: 0; }
    .mk-pop .mk-line-row > div { display: flex; align-items: center; min-width: 0; }
    .mk-pop output { flex: none; width: 56px; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .mk-pop .mk-types { border-radius: var(--ui-radius, 6px); padding: 2px; gap: 2px; background: color-mix(in srgb, var(--mk-text) 8%, transparent); }
    .mk-pop .mk-types button.mk-b { flex: 1 1 0; height: 32px; }
    .mk-pop .mk-types button.mk-b.on { border-color: transparent; background: color-mix(in srgb, var(--ui-accent, #ffc82e) 34%, transparent); }
    .mk-pop .mk-swatches button.mk-b { flex: 0 1 28px; min-width: 0; }
    .mk-pop .mk-swatches button.mk-b.mk-plus.on { border-color: transparent; background: color-mix(in srgb, var(--mk-text) 14%, transparent); }
    .mk-pop .mk-mix[hidden] { display: none; }
    /* Where there is no height for it over or under the bar (a phone on its side): its two halves beside each other. */
    .mk-pop[data-pop="stroke"].mk-beside { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; width: 560px; }
    .mk-pop input[type="range"] { appearance: none; -webkit-appearance: none; flex: 1 1 0; width: 100%; min-width: 0; height: 40px; margin: 0; background: transparent; cursor: pointer; touch-action: none; }
    .mk-pop input[type="range"]::-webkit-slider-runnable-track { height: 14px; border-radius: var(--ui-radius, 6px); background: var(--track); }
    .mk-pop input[type="range"]::-moz-range-track { height: 14px; border-radius: var(--ui-radius, 6px); background: var(--track); }
    .mk-pop input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; width: 26px; height: 26px; margin-top: -6px; border-radius: var(--ui-round, 999px); background: var(--own); border: 3px solid #ffffff; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5); }
    .mk-pop input[type="range"]::-moz-range-thumb { box-sizing: border-box; width: 26px; height: 26px; border-radius: var(--ui-round, 999px); background: var(--own); border: 3px solid #ffffff; box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5); }
    @media (any-pointer: coarse) {
      .mk-bar button.mk-b, .mk-pop button.mk-b { width: 44px; height: 44px; }
      .mk-bar .mk-row { gap: 2px; }
      .mk-pop[data-pop="stroke"] { width: 324px; }
      .mk-pop[data-pop="stroke"].mk-beside { width: 648px; }
      .mk-pop .mk-line-row { min-height: 44px; }
      .mk-pop .mk-types button.mk-b { height: 40px; }
      .mk-pop .mk-swatches button.mk-b { flex-basis: 36px; }
    }
    @media print { .mk-bar, .mk-pop { display: none; } }`;
  document.head.append(style);

  // A line drawn over a wider pale one, so that black shows on a dark bar and white on a light one.
  function drawn(d, colour, width, dash, box) {
    const array = dash ? ` stroke-dasharray="${dash}"` : "";
    return `<svg viewBox="0 0 ${box[0]} ${box[1]}" width="${box[0]}" height="${box[1]}" aria-hidden="true"><path d="${d}" stroke-width="${width + 2}" opacity="0.45"${array}/><path d="${d}" stroke="${colour}" style="stroke:${colour}" stroke-width="${width}"${array}/></svg>`;
  }
  // The stroke's button: a short wave in the colour, the width and the type in hand (thinner than on the slide, to fit).
  const wave = (colour, width, dash) => {
    const w = Math.round((2 + (width - WIDTH.min) / (WIDTH.max - WIDTH.min) * 5) * 10) / 10;
    return drawn("M5 14C10 4 16 4 22 12S34 20 39 10", colour, w, dash === "dashed" ? `${w + 5} ${w + 3.5}` : dash === "dotted" ? `0.01 ${w * 1.8 + 1}` : "", [44, 24]);
  };
  // A colour of one's own: a hue all round and from dark to light, always strong.
  function hsl(hue, light) {
    const s = 0.85, l = light / 100, a = s * Math.min(l, 1 - l);
    const part = (n) => { const k = (n + hue / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, "0"); };
    return "#" + part(0) + part(8) + part(4);
  }

  // options: act(what, value); room(), the width it may take; scale(), a slide's px on screen; key(name), an action's key
  // as said; fold(), when the bar can be folded away (a button for it); after(event), once a button was pressed; dark: always light on dark.
  function build(options) {
    register();
    const keys = (name) => (options.key ? options.key(name) : KEYS[name]) || "";
    const said = (name) => keys(name) || "no key";
    let m = { tool: null, colour: 0, width: WIDTH.start, dash: 0, colours: COLOURS }, pop = null;
    // A button of the stroke's popup (the bar's own are core/bar.js's).
    function button(id, inside, tip, run, className) {
      const b = Object.assign(document.createElement("button"), { type: "button", title: tip, className: `mk-b ${id} ${className || ""}`.trim(), innerHTML: inside });
      b.dataset.tool = id;
      b.setAttribute("aria-label", tip);
      b.addEventListener("click", (event) => { run(b); if (options.after) options.after(event, b); });
      return b;
    }
    const paint = (colour) => (typeof colour === "number" ? m.colours[colour] : colour);
    const swatch = (i, className) => button("colour-" + i, "", `${NAMES[i]} (${said("colour-" + (i + 1))})`, () => options.act("pick", i), "mk-swatch " + (className || ""));
    // What the pen's tools are given (registered above): what is in hand, and this bar's own doings.
    // (onBar while the bar is first drawn: the defaults' colours, red, blue and ink)
    let bar = null;
    const ctx = { m, act: options.act, paint, close: () => close(), stroke: (b) => toggle(b, "stroke", strokeIn), onBar: (id) => (bar ? bar.onBar(id) : SECTIONS.flat().includes(id)) };
    const foldButton = options.fold ? button("fold", icon("fold"), "Fold the bar to a small button", () => { close(); options.fold(); }) : null;
    bar = window.SlideBar.build({ ns: "pen", name: "pen", ctx, sections: SECTIONS, fold: FOLDS, keep: ["pen", "stroke"], keys, room: options.room,
      stay: (id) => id === m.tool, end: foldButton ? [foldButton] : [], dark: options.dark, after: options.after,
      className: "mk-bar" + (options.dark ? " mk-dark" : ""), rowClass: "mk-row", buttonClass: "mk-b", sepClass: "mk-sep" });
    const el = bar.el;

    // ---- the stroke's popup: over its button where there is room, else under it, always inside the window
    const part = (...inside) => { const d = document.createElement("div"); d.className = "mk-part"; d.append(...inside); return d; };
    // A row of the stroke's popup: its name at the left, its control at the right.
    function line(name, className, ...inside) {
      const r = document.createElement(inside[0].tagName === "INPUT" ? "label" : "div"), d = document.createElement("div");
      r.className = "mk-line-row"; d.className = className;
      d.append(...inside);
      r.append(name, d);
      return r;
    }
    function slider(name, tip, range, run, ...after) {
      const input = Object.assign(document.createElement("input"), { type: "range", title: tip, ...range });
      input.setAttribute("aria-label", name);
      input.addEventListener("input", () => run(+input.value));
      // (The arrows move the slider, not the slides; let go with the mouse or a finger, the keys are the talk's again.)
      input.addEventListener("keydown", (event) => { if (/^(Arrow|Home|End|Page)/.test(event.key)) event.stopPropagation(); });
      input.addEventListener("pointerdown", () => { input.held = true; });
      for (const type of ["pointerup", "pointercancel"]) input.addEventListener(type, () => { input.held = false; if (options.after) options.after({ detail: 1 }, input); });
      return { label: line(name, "mk-slide", input, ...after), input };
    }
    // The stroke's popup: a preview as the pen draws it on the slide now, the width, the type, the other colours, one's own.
    // A colour pressed here or on the bar also takes the pen when nothing that draws is in hand ("pick", annotate.js).
    // It stays open while one tries things: a press outside it, Esc, its button again or a stroke on the slide closes it.
    function strokeIn() {
      const preview = Object.assign(document.createElement("div"), { className: "mk-preview" }), said1 = document.createElement("output");
      const width = slider("Width", `${said("thinner")} thinner, ${said("thicker")} thicker`, { min: WIDTH.min, max: WIDTH.max, step: 0.1, value: m.width }, (w) => options.act("width", w), said1);
      width.input.style.setProperty("--track", "linear-gradient(to right, var(--mk-text), var(--mk-text)) center / 100% 3px no-repeat");
      width.input.style.setProperty("--own", "var(--mk-text)");
      const types = DASHES.map((dash, i) => button("dash-" + i, `<svg viewBox="0 0 44 16" width="44" height="16" aria-hidden="true"><path d="M4 8H40" stroke="currentColor" style="stroke-width:3" stroke-dasharray="${dashes(dash, 3)}"/></svg>`,
        `${dash[0].toUpperCase() + dash.slice(1)} line (${said("dash")} goes through the three)`, () => options.act("dash", i)));
      // Every colour, one's own once there is one, and the plus that opens the sliders it is mixed with.
      const swatches = COLOURS.map((c, i) => swatch(i)), mine = button("colour-own", "", "Your own colour", () => options.act("pick", own.mixed), "mk-swatch");
      const plus = button("colour-more", icon("plus"), "Mix a colour of your own", () => { own.open = !own.open; draw(pop.box); place(); }, "mk-plus");
      const mix = () => { own.mixed = hsl(+hue.input.value, +light.input.value); options.act("pick", own.mixed); };
      const hue = slider("Hue", "A colour of your own", { min: 0, max: 359, value: own.hue }, mix), light = slider("Shade", "Darker or lighter", { min: 15, max: 85, value: own.light }, mix);
      const mixing = document.createElement("div");
      mixing.className = "mk-mix";
      mixing.append(hue.label, light.label);
      own.open = typeof m.colour === "string";
      function draw(box) {
        const real = Math.max(1, m.width * options.scale());
        // (on the slide's own ground, light or dark, so every colour shows as it will there)
        preview.classList.toggle("mk-night", m.colours[5] === "#ffffff");
        preview.innerHTML = `<svg viewBox="0 0 220 44" width="220" height="44" aria-hidden="true"><path d="M20 28C46 6 74 8 100 21S168 38 200 14" stroke="${paint(m.colour)}" stroke-width="${real}" stroke-dasharray="${dashes(DASHES[m.dash], real)}"/></svg>`;
        if (!width.input.held) width.input.value = m.width;
        said1.textContent = `${Math.round(m.width * 10) / 10} px`;
        types.forEach((b, i) => { b.classList.toggle("on", m.dash === i); b.setAttribute("aria-pressed", String(m.dash === i)); });
        swatches.forEach((b, i) => { b.style.setProperty("--swatch", paint(i)); b.classList.toggle("on", m.colour === i); });
        if (typeof m.colour === "string") own.mixed = m.colour;
        const had = mine.isConnected;
        if (own.mixed) { mine.style.setProperty("--swatch", own.mixed); if (!had) plus.before(mine); }
        mine.classList.toggle("on", typeof m.colour === "string");
        plus.classList.toggle("on", own.open);
        plus.setAttribute("aria-expanded", String(own.open));
        mixing.hidden = !own.open;
        own.hue = +hue.input.value; own.light = +light.input.value;
        for (const one of [hue, light]) one.label.style.setProperty("--own", hsl(own.hue, own.light));
        hue.label.style.setProperty("--track", `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 359].map((h) => hsl(h, 50)).join(", ")})`);
        light.label.style.setProperty("--track", `linear-gradient(to right, ${[15, 50, 85].map((l) => hsl(own.hue, l)).join(", ")})`);
        box.dataset.own = typeof m.colour === "string" ? m.colour : "";
      }
      return { parts: [part(preview, width.label, line("Style", "mk-types", ...types)), part(line("Colour", "mk-swatches", ...swatches, plus), mixing)], show: draw };
    }
    const own = { hue: 285, light: 50, mixed: "", open: false }; // the colour mixed and where its sliders stand, kept while the page is open
    function toggle(anchor, name, make) {
      const same = pop && pop.name === name;
      close();
      if (same) return;
      const { parts, show: draw } = make(), box = document.createElement("div");
      box.className = "mk-pop" + (options.dark ? " mk-dark" : "");
      box.dataset.pop = name;
      box.setAttribute("role", "group");
      box.setAttribute("aria-label", anchor.title);
      box.setAttribute("data-prevent-swipe", "");
      box.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") event.stopPropagation(); });
      box.append(...parts);
      // (on the page itself: Read on a phone cuts off what leaves the slide's box)
      (document.fullscreenElement && document.fullscreenElement !== document.documentElement ? document.fullscreenElement : document.body).append(box);
      pop = { name, box, draw, anchor };
      anchor.setAttribute("aria-expanded", "true");
      draw(box);
      place();
      document.addEventListener("pointerdown", outside, true);
    }
    // Over the bar, or under it where there is more room, never on it.
    function place() {
      const { box, anchor } = pop;
      box.classList.remove("mk-beside");
      box.style.maxHeight = "";
      const r = anchor.getBoundingClientRect(), bar = el.getBoundingClientRect(), over = bar.top - 16, under = innerHeight - bar.bottom - 16, most = Math.max(over, under);
      if (box.offsetHeight > most && innerWidth >= 600) box.classList.add("mk-beside");
      box.style.maxHeight = most + "px";
      const w = box.offsetWidth, h = box.offsetHeight;
      box.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
      box.style.top = (h <= over || over >= under ? bar.top - 8 - h : bar.bottom + 8) + "px";
    }
    const outside = (event) => { if (pop && !pop.box.contains(event.target) && !pop.anchor.contains(event.target)) close(); };
    function close() {
      if (!pop) return false;
      pop.box.remove();
      pop.anchor.setAttribute("aria-expanded", "false");
      pop = null;
      document.removeEventListener("pointerdown", outside, true);
      return true;
    }

    function show(now) {
      const had = m.tool;
      m = ctx.m = { ...m, ...now };
      if (had !== m.tool && bar.folded()) bar.fit(); // (the tool in hand is on the bar)
      bar.update();
      if (pop) pop.draw(pop.box);
    }
    return { el, show, fit: () => { bar.fit(); show({}); }, close: () => close() || bar.close() };
  }
  // The bar's own buttons as a container of the editor's Customize toolbars… (editor/customize.js): "bars.pen", which
  // takes only these, any of the six colours among them. A colour is drawn as a dot of it (ink as the text's colour).
  const OWN_NAMES = { ...Object.fromEntries(TOOLS.map(([id, name]) => [id, name])), ...Object.fromEntries(NAMES.map((n, i) => ["colour-" + i, n])),
    stroke: "Stroke and colours", undo: "Undo", redo: "Redo", clear: "Clear the slide" };
  const dot = (i) => `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="6" stroke="none" fill="${COLOURS[i] === "ink" ? "currentColor" : COLOURS[i]}"/></svg>`;
  const container = () => ({ name: "pen", label: "The pen's bar, presenting", into: "the pen's bar", menu: true, fixed: true, defaults: SECTIONS, own: Object.keys(OWN_NAMES),
    said: (k) => OWN_NAMES[k] || null, iconOf: (k) => (/^colour-\d$/.test(k) ? dot(+k.slice(7)) : k === "stroke" ? "" : icon(k)) });
  window.SlideMarkBar = { build, icon, COLOURS, WIDTH, DASHES, dashes, container };
})();
