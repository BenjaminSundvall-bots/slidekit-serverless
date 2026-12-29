// prefs.js: the Preferences popup, opened by the cog in a page's bar (core.js loads this file
// and prefs.css only then). It reads and writes ~/.config/slide-deck/settings.json through
// the server (app/backend/prefs.py), which holds only what differs from the defaults in
// core/settings.defaults.jsonc: whatever is set here is marked "set by hand" and has a reset,
// and so has each tab. One's own colour schemes are made, edited, renamed and deleted here, in
// ~/.config/slide-deck/schemes/, with the whole page as the live preview while one edits.
(() => {
  const core = window.SlideCore;
  const h = core.h;
  let data = null;      // GET /api/preferences
  let pop = null, anchor = null, tab = "colours", editing = null, filter = "", pressed = null, recording = null;

  // ---------------------------------------------------------------- talking to the server
  async function load() { data = await core.get("/api/preferences"); }
  async function write(body) {
    try {
      data = { ...data, ...(await core.post("/api/preferences", body)) };
      await core.prefsChanged();
      say("");
    } catch (error) { say(error.message, true); }
    draw();
  }
  const set = (key, value) => write({ set: { [key]: value } });
  const reset = (keys) => write({ set: Object.fromEntries(keys.map((k) => [k, null])) });

  // ---------------------------------------------------------------- colour and contrast (as app/backend/prefs.py)
  function colour(text) {
    const t = String(text || "").trim().toLowerCase();
    let m = t.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    if (m) {
      let x = m[1];
      if (x.length === 3) x = [...x].map((c) => c + c).join("");
      return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16), x.length === 8 ? parseInt(x.slice(6, 8), 16) / 255 : 1];
    }
    m = t.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/);
    if (m && [1, 2, 3].every((k) => Number(m[k]) <= 255)) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
    return null;
  }
  const lum = (c) => { const l = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * l(c[0]) + 0.7152 * l(c[1]) + 0.0722 * l(c[2]); };
  function contrast(fg, bg) {
    let f = colour(fg); const b = colour(bg);
    if (!f || !b) return 21;
    if (f[3] < 1) f = [0, 1, 2].map((k) => f[k] * f[3] + b[k] * (1 - f[3]));
    const a = lum(f), c = lum(b);
    return (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
  }
  function shortfalls(tokens, mode) {
    const out = [];
    for (const pair of data.roles.pairs) {
      if (pair.mode && mode && pair.mode !== mode) continue; // (the accent as the dark "on" writing)
      for (const fg of pair.fg) {
        for (const bg of pair.bg) {
          const f = fg.startsWith("#") ? fg : tokens[fg], b = tokens[bg];
          if (!f || !b) continue;
          const ratio = contrast(f, b);
          if (ratio < pair.min) out.push({ fg, bg, ratio, min: pair.min });
        }
      }
    }
    return out;
  }
  const hex = (c) => "#" + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

  // ---------------------------------------------------------------- small pieces
  const button = (label, tip, run, className) => { const b = h("button", { type: "button", title: tip || "", className: className || "" }, label); b.addEventListener("click", run); return b; };
  const isSet = (key) => data.set.includes(key);
  const label = (key) => (data.about[key] || key);
  // `from`: where a row that is not set by hand has its value from (a key's row: the base key set that gives it).
  function marks(keys, from) {
    const mine = keys.filter(isSet);
    if (!mine.length) return h("span", { className: "prefs-default" }, from || "default");
    return h("span", { className: "prefs-mine" }, h("span", { className: "prefs-hand", title: "Set by hand, in your preferences file" }, "set by hand"),
      button("↺", "Back to the default", () => reset(mine), "prefs-reset"));
  }
  function row(keys, title, control, about) {
    const bad = data.problems.filter((p) => keys.includes(p.key));
    return h("div", { className: "prefs-row" + (bad.length ? " bad" : "") },
      h("div", { className: "prefs-label" }, h("b", {}, title), about ? h("small", {}, about) : null,
        ...bad.map((p) => h("small", { className: "prefs-problem" }, `In your file: ${JSON.stringify(p.value)} ${p.message}; ignored.`))),
      h("div", { className: "prefs-control" }, control, marks(keys)));
  }
  let note = null;
  // (What was said survives the popup being drawn again, as a change from elsewhere does.)
  let said = { text: "", bad: false };
  function say(text, bad) { said = { text, bad: !!bad }; if (note) { note.textContent = text; note.classList.toggle("bad", !!bad); } }

  // ---------------------------------------------------------------- Colours
  const schemesOf = (mode) => data.schemes.filter((s) => s.mode === mode);
  const schemeNamed = (name) => data.schemes.find((s) => s.name === name);
  function swatches(scheme) {
    const strip = h("span", { className: "prefs-swatches", title: scheme ? scheme.title : "" });
    if (scheme) for (const k of ["bg", "bar", "raised", "text", "accent", "ok", "warn", "danger"]) strip.append(h("i", { style: `background:${scheme.tokens[k]}` }));
    return strip;
  }
  // A mode's scheme: the app's own menu (core/menu.js), in three parts with a line between: the built-in ones (the
  // Default first), one's own (none, no part), and New scheme… last, a copy of the chosen one to edit. The button says
  // the scheme in force, so backing out of New scheme… leaves it as it was.
  // While it is open, the row under the pointer or the keys is shown on the whole page, in its own mode even if that is
  // not the one in force (a dark scheme in light mode shows the page dark for that moment). Leaving a row puts the
  // scheme in force back 80 ms later, so moving from row to row never flashes it in between; closing without a choice
  // puts it back at once, and a choice keeps it until the chosen one is in force. New scheme… shows nothing.
  let schemeMenu = null; // (open: Esc closes it first, not the popup)
  // (The mode is held in core, so that a reload of the preferences while a row is shown, from another tab or a write
  // still on its way, keeps the row's mode; letting go puts back the file's mode as it is then.)
  function showScheme(s) {
    core.holdMode(s ? s.mode : null);
    preview(s);
  }
  // Each scheme's row is drawn in that scheme: its bar colour, its text, a 4 px edge of its accent, a line of its own
  // (prefs.css .prefs-scheme-row); the one in force carries a check mark in the row's own text colour.
  function paintRows(el, schemes) {
    for (const row of el.querySelectorAll(".sd-row")) {
      const s = schemes.get(row.dataset.tool);
      if (!s) continue;
      const t = s.tokens;
      row.classList.add("prefs-scheme-row");
      for (const [k, v] of [["bg", t.bar || t.raised || t.bg], ["text", t.text], ["accent", t.accent], ["line", t.line]]) if (v) row.style.setProperty("--row-" + k, v);
      const icon = row.querySelector(".sd-icon");
      if (icon) icon.remove();
      if (row.classList.contains("on")) row.append(h("span", { className: "prefs-scheme-check", "aria-hidden": "true" }, "✓"));
    }
  }
  function hoverPreview(menu, schemes) {
    let shown = null, back = null, chosen = false;
    const show = (s) => { clearTimeout(back); if (shown !== s) { shown = s; showScheme(s); } };
    const unshow = (now) => { clearTimeout(back); const go = () => { if (shown) { shown = null; showScheme(null); } }; if (now) go(); else back = setTimeout(go, 80); };
    const at = (event) => { const r = event.target.closest && event.target.closest(".sd-row"); const s = r && schemes.get(r.dataset.tool); if (s) show(s); else unshow(); };
    menu.el.addEventListener("pointerover", at);
    menu.el.addEventListener("focusin", at);
    if (menu.el.contains(document.activeElement)) at({ target: document.activeElement }); // (opened from the keys: its first row has the focus already)
    menu.el.addEventListener("pointerleave", () => { if (!menu.el.contains(document.activeElement) || !document.activeElement.matches(":focus-visible")) unshow(); });
    return {
      chose: (done) => { chosen = true; clearTimeout(back); Promise.resolve(done).finally(() => unshow(true)); },
      closed: () => setTimeout(() => { if (!chosen) unshow(true); }, 0), // (menu.js closes before it runs the row)
    };
  }
  function picker(mode) {
    const key = "scheme." + mode;
    const now = schemeNamed(data.effective[key]);
    const choose = h("button", { type: "button", className: "prefs-scheme", "aria-label": `Colour scheme in ${mode} mode`, "aria-haspopup": "menu", title: `The colour scheme in ${mode} mode` },
      h("span", {}, now ? now.title : data.effective[key]), h("span", { className: "prefs-scheme-more", "aria-hidden": "true" }, "▾"));
    let hover = null;
    const row = (s) => ({ id: "scheme-" + s.name, label: s.title, on: s.name === data.effective[key],
      run: () => { if (hover) hover.chose(s.name !== data.effective[key] ? set(key, s.name) : null); } });
    const builtIn = schemesOf(mode).filter((s) => s.source === "built-in").sort((a, b) => /^default\b/i.test(b.title) - /^default\b/i.test(a.title));
    const mine = schemesOf(mode).filter((s) => s.source === "mine");
    choose.addEventListener("click", async (event) => {
      const keyed = event.detail === 0; // (Enter or Space: the menu takes the focus, its rows reached with the arrow keys)
      if (!window.SlideMenu) await core.load("/core/menu.js").catch(() => {});
      if (!window.SlideMenu) return;
      schemeMenu = window.SlideMenu.open(choose, () => [...builtIn.map(row), ...(mine.length ? ["-", ...mine.map(row)] : []), "-",
        { id: "scheme-new", label: "New scheme…", tip: "A scheme of your own, starting as a copy of this one", run: () => duplicate(now) }],
        { label: `Colour scheme in ${mode} mode`, focus: keyed, closed: () => hover && hover.closed() });
      const byRow = new Map([...builtIn, ...mine].map((s) => ["scheme-" + s.name, s]));
      if (schemeMenu) paintRows(schemeMenu.el, byRow);
      hover = schemeMenu ? hoverPreview(schemeMenu, byRow) : null;
    });
    return h("span", { className: "prefs-inline" }, choose, swatches(now),
      now && now.source === "mine" ? button("Edit…", "Edit this scheme of yours", () => edit(now.name)) : null);
  }
  function modeSwitch() {
    const box = h("span", { className: "prefs-seg", role: "group", "aria-label": "Mode" });
    for (const [mode, text] of [["light", "Light"], ["dark", "Dark"], ["system", "System"]]) {
      const b = button(text, mode === "system" ? "As the computer is set: the light scheme or the dark one" : `Always the ${mode} scheme`, () => set("mode", mode));
      b.dataset.mode = mode;
      b.classList.toggle("on", data.effective.mode === mode);
      b.setAttribute("aria-pressed", String(data.effective.mode === mode));
      box.append(b);
    }
    return box;
  }
  function coloursTab() {
    if (editing) return schemeEditor();
    return [
      row(["mode"], "Mode", modeSwitch(), "System follows the computer's setting between the two schemes."),
      row(["scheme.light"], "Light scheme", picker("light")),
      row(["scheme.dark"], "Dark scheme", picker("dark")),
      h("p", { className: "prefs-hint" }, "Your own schemes are kept as files; About says where."),
    ];
  }
  async function duplicate(from) {
    if (!from) return;
    const name = core.freeName(from.name.replace(/-mine(-\d+)?$/, "") + "-mine", data.schemes.map((s) => s.name));
    try {
      await core.post("/api/preferences/scheme", { action: "save", name, data: { title: from.title + " (mine)", mode: from.mode, based_on: from.name, tokens: from.tokens, shape: from.shape } });
      await load();
      await write({ set: { ["scheme." + from.mode]: name } }); // the new scheme is the one chosen for its mode
      edit(name);
    } catch (error) { say(error.message, true); }
  }
  // While a scheme is edited, the page itself shows it (inline on <html>, over everything).
  function preview(scheme) {
    const root = document.documentElement;
    for (const name of [...root.style].filter((p) => p.startsWith("--ui-"))) root.style.removeProperty(name);
    root.style.removeProperty("color-scheme");
    if (!scheme) return;
    for (const [k, v] of Object.entries(scheme.tokens)) root.style.setProperty("--ui-" + k, v);
    root.style.setProperty("color-scheme", scheme.mode);
  }
  function edit(name) {
    const s = schemeNamed(name);
    if (!s) return;
    editing = JSON.parse(JSON.stringify(s));
    tab = "colours";
    preview(editing);
    draw();
  }
  function stopEditing() { unflash(); editing = null; preview(null); draw(); }
  let saveTimer = null;
  function saveSoon() {
    clearTimeout(saveTimer);
    preview(editing);
    drawWarnings();
    saveTimer = setTimeout(saveNow, 350);
  }
  async function saveNow() {
    clearTimeout(saveTimer);
    if (!editing) return;
    try {
      await core.post("/api/preferences/scheme", { action: "save", name: editing.name, data: editing });
      const at = data.schemes.findIndex((s) => s.name === editing.name);
      if (at >= 0) data.schemes[at] = JSON.parse(JSON.stringify(editing));
      await core.prefsChanged();
      say("Saved.");
    } catch (error) { say(error.message, true); }
  }
  let warnings = null;
  function drawWarnings() {
    if (!warnings || !editing) return;
    const short = shortfalls(editing.tokens, editing.mode);
    const name = (t) => (t.startsWith("#") ? "white" : t);
    warnings.replaceChildren(short.length
      ? h("div", { className: "prefs-warn" }, h("b", {}, `${short.length} pair${short.length === 1 ? "" : "s"} below WCAG AA`),
        ...short.map((x) => h("div", {}, `${name(x.fg)} on ${x.bg}: ${x.ratio.toFixed(2)}:1, needs ${x.min}`)))
      : h("div", { className: "prefs-ok" }, "Every text colour passes WCAG AA on the surfaces it stands on."));
    pop.querySelectorAll("[data-token]").forEach((r) => r.classList.toggle("short", short.some((x) => x.fg === r.dataset.token || x.bg === r.dataset.token)));
  }
  // Where a role is used (Benjamin, 2026-12-23): its eye is a toggle. A press (a click, a tap, Space or Enter) turns it
  // on, and everything on the page using the role flashes bright magenta 500 ms and black 500 ms by turns (steady
  // magenta with reduced motion) until the same eye is pressed again; pressing another eye moves the flash there. The
  // eye wears the "on" look meanwhile. While no flash is on, an eye under the pointer or with the keyboard's focus
  // shows its role in steady magenta, its own colour again the moment the pointer or focus leaves (a peek; none while
  // a flash is on, and none from the eye just turned off until the pointer comes back). Only the page's inline value
  // changes, never the scheme; it is put back too when the editing stops, the popup closes or the window loses focus.
  const LOUD = ["#ff00c8", "#000000"];
  let flashing = null, peeking = null;
  function restore(token) {
    if (editing && editing.tokens[token] !== undefined) document.documentElement.style.setProperty("--ui-" + token, editing.tokens[token]);
    else document.documentElement.style.removeProperty("--ui-" + token);
  }
  function peek(token) {
    if (flashing || peeking === token) return;
    unpeek();
    peeking = token;
    document.documentElement.style.setProperty("--ui-" + token, LOUD[0]);
  }
  function unpeek(token) {
    if (!peeking || (token && peeking !== token)) return;
    const was = peeking;
    peeking = null;
    restore(was);
  }
  function unflash() {
    unpeek();
    if (!flashing) return;
    clearInterval(flashing.timer);
    const { token, eye } = flashing;
    flashing = null;
    eye.classList.remove("on");
    eye.setAttribute("aria-pressed", "false");
    restore(token);
  }
  function flash(token, eye) {
    const again = flashing && flashing.token === token;
    unflash();
    if (again) return;
    const root = document.documentElement;
    let n = 0;
    const lit = () => root.style.setProperty("--ui-" + token, LOUD[n++ % 2]);
    flashing = { token, eye, timer: matchMedia("(prefers-reduced-motion: reduce)").matches ? null : setInterval(lit, 500) };
    eye.classList.add("on");
    eye.setAttribute("aria-pressed", "true");
    lit();
  }
  window.addEventListener("blur", unflash);
  const EYE = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2"/></svg>`;
  function flashButton(token) {
    const b = h("button", { type: "button", className: "prefs-flash", title: "Show where this is used", "aria-label": `Show where ${token} is used`, "aria-pressed": "false" });
    b.innerHTML = EYE;
    const keyed = () => b.matches(":focus-visible");
    b.addEventListener("click", () => flash(token, b)); // (a click, a tap, Space or Enter)
    b.addEventListener("pointerenter", (event) => { if (event.pointerType === "mouse") peek(token); });
    b.addEventListener("pointerleave", () => { if (!keyed()) unpeek(token); });
    b.addEventListener("focus", () => { if (keyed()) peek(token); });
    b.addEventListener("blur", () => { if (!b.matches(":hover")) unpeek(token); });
    return b;
  }
  function tokenRow(token, about) {
    const base = schemeNamed(editing.based_on);
    const value = editing.tokens[token] || "";
    const c = colour(value) || [0, 0, 0, 1];
    // A swatch that opens the one colour picker (core/colour.js, loaded on the first click): the grid and a colour of
    // one's own in the page, never the system's dialog.
    const pick = h("button", { type: "button", className: "prefs-pick", "aria-label": token + ": choose a colour" });
    pick.value = hex(c);
    pick.style.background = pick.value;
    const text = h("input", { type: "text", value, className: "prefs-hex", spellcheck: false, "aria-label": token + " as text" });
    const alpha = c[3] < 1 ? h("input", { type: "number", min: 0, max: 1, step: 0.01, value: c[3], className: "prefs-alpha", title: "Opacity", "aria-label": token + " opacity" }) : null;
    const put = (v) => { editing.tokens[token] = v; saveSoon(); };
    pick.addEventListener("click", async () => {
      if (!window.SlideColour) await core.load("/core/colour.js").catch(() => {});
      if (!window.SlideColour) return;
      window.SlideColour.open(pick, { title: token, value: { kind: "hex", hex: pick.value }, defaultLabel: false, roles: false, customs: false, keepFocus: false,
        pick: (got) => {
          const rgb = colour(got.hex);
          const a = alpha ? Number(alpha.value) : 1;
          const v = a < 1 ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})` : got.hex;
          pick.value = got.hex;
          pick.style.background = got.hex;
          text.value = v;
          put(v);
        } });
    });
    if (alpha) alpha.addEventListener("input", () => { const rgb = colour(pick.value); const v = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha.value})`; text.value = v; put(v); });
    // Live as it is typed: a colour, the swatch and the page take it at once (and the file soon after); half-typed text
    // changes nothing, and is only said to be wrong, and put back, when the field is left.
    text.addEventListener("input", () => {
      const got = colour(text.value);
      if (!got || text.value.trim() === editing.tokens[token]) return;
      pick.value = hex(got);
      pick.style.background = pick.value;
      if (alpha) alpha.value = got[3];
      put(text.value.trim());
    });
    text.addEventListener("change", () => { const got = colour(text.value); if (!got) { text.value = editing.tokens[token]; say(`"${text.value}" is not a colour`, true); return; } pick.value = hex(got); pick.style.background = pick.value; if (text.value.trim() !== editing.tokens[token]) put(text.value.trim()); });
    const differs = base && base.tokens[token] && base.tokens[token] !== value;
    const r = h("div", { className: "prefs-token" },
      h("span", { className: "prefs-token-name" }, h("code", {}, token), h("small", {}, about)),
      pick, text, alpha || h("span", { className: "prefs-alpha-gap" }),
      differs ? button("↺", `Back to ${base.title}'s ${base.tokens[token]}`, () => { editing.tokens[token] = base.tokens[token]; saveSoon(); draw(); }, "prefs-reset") : h("span", { className: "prefs-reset-gap" }),
      flashButton(token));
    r.dataset.token = token;
    return r;
  }
  function schemeEditor() {
    const s = editing;
    const base = schemeNamed(s.based_on);
    const title = h("input", { type: "text", value: s.title, "aria-label": "The scheme's title" });
    title.addEventListener("change", () => { s.title = title.value.trim() || s.name; saveSoon(); });
    const name = h("input", { type: "text", value: s.name, className: "prefs-hex", "aria-label": "The scheme's file name", pattern: "[a-z0-9][a-z0-9-]*" });
    name.addEventListener("change", async () => {
      const to = name.value.trim();
      if (to === s.name) return;
      try {
        await saveNow();
        await core.post("/api/preferences/scheme", { action: "rename", name: s.name, to });
        await load();
        await core.prefsChanged();
        edit(to);
        say("Renamed.");
      } catch (error) { name.value = s.name; say(error.message, true); }
    });
    warnings = h("div", { className: "prefs-warnings" });
    const out = [
      h("div", { className: "prefs-edit-head" },
        button("← Back", "Back to the schemes (it is saved as you go)", async () => { await saveNow(); stopEditing(); }),
        h("b", {}, "Editing a scheme of yours"), h("span", { className: "prefs-gap" }),
        base ? button("Reset all", `Every colour back to ${base.title}'s`, () => { s.tokens = { ...base.tokens }; saveSoon(); draw(); }) : null,
        button("Delete", "Delete this scheme (its file); preferences that chose it go back to the default", async () => {
          if (!(await core.ask({ title: `Delete the scheme “${s.title}”?`, text: "Its file goes; preferences that chose it go back to the default.", action: "Delete", danger: true }))) return;
          try {
            await core.post("/api/preferences/scheme", { action: "delete", name: s.name });
            editing = null;
            preview(null);
            await load();
            await core.prefsChanged();
            draw();
            say("Deleted.");
          } catch (error) { say(error.message, true); }
        }, "prefs-danger")),
      h("div", { className: "prefs-edit-names" },
        h("label", {}, "Title ", title), h("label", {}, "File ", name, h("small", {}, ".json")),
        h("small", {}, `A ${s.mode} scheme` + (base ? `, made from ${base.title}` : "") + ". The whole page shows it while you edit.")),
      warnings,
    ];
    for (const group of data.roles.groups) {
      out.push(h("h4", {}, group.name));
      for (const [token, about] of group.tokens) out.push(tokenRow(token, about));
    }
    setTimeout(drawWarnings);
    return out;
  }

  // ---------------------------------------------------------------- Fonts and size
  function textPref(key, list, placeholder) {
    const input = h("input", { type: "text", value: data.effective[key], placeholder, spellcheck: false });
    if (list) input.setAttribute("list", "prefs-fonts");
    input.addEventListener("change", () => set(key, input.value.trim()));
    return input;
  }
  function numberPref(key, min, max, step) {
    const input = h("input", { type: "number", value: data.effective[key], min, max, step });
    input.addEventListener("change", () => { const v = Number(input.value); if (Number.isFinite(v)) set(key, v); });
    return input;
  }
  // A share of the window (0.36) as a slider with its percentage, never the bare fraction (cohesion audit 22).
  function sharePref(key, min, max, said) {
    const slider = h("input", { type: "range", min, max, step: 0.01, value: data.effective[key], "aria-label": said });
    const shown = h("output", {}, Math.round(data.effective[key] * 100) + " % of the window");
    slider.addEventListener("input", () => { shown.textContent = Math.round(slider.value * 100) + " % of the window"; });
    slider.addEventListener("change", () => set(key, Number(slider.value)));
    return h("span", { className: "prefs-share" }, slider, " ", shown);
  }
  function fontsTab() {
    const fonts = h("datalist", { id: "prefs-fonts" }, ...(data.fonts || []).map((f) => h("option", { value: f })));
    const scale = h("input", { type: "range", min: 0.75, max: 1.6, step: 0.05, value: data.effective["ui.scale"], "aria-label": "Size of the pages' bars and panels" });
    const shown = h("output", {}, Math.round(data.effective["ui.scale"] * 100) + " %");
    scale.addEventListener("input", () => { shown.textContent = Math.round(scale.value * 100) + " %"; });
    scale.addEventListener("change", () => set("ui.scale", Number(scale.value)));
    return [fonts,
      row(["font.ui"], "Font of the pages", textPref("font.ui", true, "the system's"), "A family installed here (the list), or any name; empty is the system's."),
      row(["font.code"], "Font of the code pane", textPref("font.code", true, "the system's monospace")),
      row(["font.code.size"], "Code size (px)", numberPref("font.code.size", 9, 28, 0.5)),
      row(["font.read.size"], "Read text size (px)", numberPref("font.read.size", 14, 26, 0.5), "Read's slide notes on screen; paper and the PDF keep their own size."),
      row(["ui.scale"], "Size of bars and panels", h("span", { className: "prefs-inline" }, scale, shown), label("ui.scale")),
      // The bars' own arrangements (bars.*) are changed in place, in the editor (editor/customize.js); ↺ puts them all back.
      row(barKeys(), "Toolbars", window.SlideCustomize ? button("Customize toolbars…", "Add, take off and reorder the tools in the row and the menus", () => { close(); window.SlideCustomize.open(); })
        : h("span", { className: "prefs-default" }, "In the editor: View › Customize toolbars…"), "Which tools the bars show, and in what order.")];
  }
  const barKeys = () => Object.keys(data.defaults).filter((k) => k.startsWith("bars."));

  // ---------------------------------------------------------------- Layout
  function layoutTab() {
    const newThings = h("select", {}, ...[["manual", "placed by hand where they land"], ["auto", "placed by the layout"]]
      .map(([v, t]) => h("option", { value: v, selected: (data.effective["editor.new-things"] || "manual") === v }, t)));
    newThings.addEventListener("change", () => set("editor.new-things", newThings.value));
    const chat = h("input", { type: "checkbox", checked: data.effective["editor.chat.open"] === true });
    chat.addEventListener("change", () => set("editor.chat.open", chat.checked));
    return [
      h("h4", {}, "Editor"),
      row(["editor.split.beside"], "Code panel width", sharePref("editor.split.beside", 0.2, 0.75, "Width of the code panel, as a share of the window"), label("editor.split.beside")),
      row(["editor.chat.open"], "Chat open", chat, "The Chat panel beside the slide; it is kept as you open and close it in the editor."),
      row(["editor.float"], "Floating toolbar", (() => { const box = h("input", { type: "checkbox", checked: data.effective["editor.float"] !== false }); box.addEventListener("change", () => set("editor.float", box.checked)); return box; })(), "A few tools beside what is selected, as well as the row of tools (Alt+F10 moves the keys into it)."),
      row(["editor.smart-guides"], "Smart guides", (() => { const box = h("input", { type: "checkbox", checked: data.effective["editor.smart-guides"] !== false }); box.addEventListener("change", () => set("editor.smart-guides", box.checked)); return box; })(), "While dragging or resizing: a thin line to what it lines up with, equal gaps marked, and its size while resizing."),
      row(["editor.show-distances"], "Show distances while dragging", (() => { const box = h("input", { type: "checkbox", checked: data.effective["editor.show-distances"] === true }); box.addEventListener("change", () => set("editor.show-distances", box.checked)); return box; })(), "The distances to its neighbours during every drag. Off: only while Alt is held, as in Figma."),
      row(["editor.snap"], "Snap to guides", (() => { const box = h("input", { type: "checkbox", checked: data.effective["editor.snap"] !== false }); box.addEventListener("change", () => set("editor.snap", box.checked)); return box; })(), "While dragging or resizing, edges and middles snap to other things and to the slide (also in View → Snap to guides)."),
      row(["editor.soon"], "Coming soon", (() => { const box = h("input", { type: "checkbox", checked: data.effective["editor.soon"] !== false }); box.addEventListener("change", () => set("editor.soon", box.checked)); return box; })(), "Show what is planned but not built yet, stamped SOON in the menus, the row of tools and the side panel."),
      row(["editor.paste.smart"], "Smart paste", (() => { const box = h("input", { type: "checkbox", checked: data.effective["editor.paste.smart"] !== false }); box.addEventListener("change", () => set("editor.paste.smart", box.checked)); return box; })(), "A pasted YouTube address becomes the video, a picture's address the picture, a DOI a citation, #quiet-otter a link to that slide, any other address a link. Ctrl+Z or \"Keep as link\" undoes it; Ctrl+Shift+V always pastes plain text."),
      row(["editor.emoji.names"], "Emoji names while typing (:tada:)", (() => { const box = h("input", { type: "checkbox", checked: data.effective["editor.emoji.names"] !== false }); box.addEventListener("change", () => set("editor.emoji.names", box.checked)); return box; })(), "A colon and two letters open a list of emojis by name at the text cursor; Enter or Tab inserts the chosen one, Esc closes the list."),
      row(["editor.new-things"], "New things are", newThings, "Inserted or pasted. A drag keeps a thing's mode (by hand, or among the layout's places) unless Tab is pressed while dragging; the Manual and Auto buttons under it switch it."),
      h("h4", {}, "Presenter view"),
      row(["presenter.notes.size"], "Notes size (px)", numberPref("presenter.notes.size", 14, 36, 1), label("presenter.notes.size")),
      row(["presenter.side"], "Side width (px)", numberPref("presenter.side", 260, 2000, 10), label("presenter.side")),
      row(["presenter.teleprompter"], "Teleprompter at start", (() => { const box = h("input", { type: "checkbox", checked: data.effective["presenter.teleprompter"] === true }); box.addEventListener("change", () => set("presenter.teleprompter", box.checked)); return box; })(), "An experiment: the notes in big type at the top centre, near the camera, scrolling at your pace (T turns it on and off)."),
      row(["presenter.teleprompter.wpm"], "My speaking pace (words a minute)", numberPref("presenter.teleprompter.wpm", 60, 300, 5), "Every presentation's Teleprompter pace, unless one has its own (set in the Teleprompter's bar)."),
      row(["presenter.teleprompter.cue"], "Teleprompter: where I should be", (() => {
        const pick = h("select", {}, ...[["off", "Off"], ["line", "Line: the current line a little stronger"], ["word", "Word: a faint underline at the pace"]]
          .map(([v, t]) => h("option", { value: v, selected: (data.effective["presenter.teleprompter.cue"] || "off") === v }, t)));
        pick.addEventListener("change", () => set("presenter.teleprompter.cue", pick.value));
        return pick;
      })(), "A quiet cue of where the pace says you are; off by default, so the talk stays yours."),
      row(["presenter.teleprompter.opacity"], "Teleprompter opacity", numberPref("presenter.teleprompter.opacity", 0.35, 1, 0.05), "Its panel floats over the presenter view; the slide shows through, blurred."),
      row(["presenter.keep_ready"], "Keep the presentation ready", (() => { const box = h("input", { type: "checkbox", checked: data.effective["presenter.keep_ready"] === true }); box.disabled = innerWidth < 600 || innerHeight < 520; /* (a phone, as the editor's phone layout reckons it: nothing is kept there) */ box.addEventListener("change", () => set("presenter.keep_ready", box.checked)); return box; })(), "After you have presented on this screen only, the presentation stays loaded behind the editor and is made again after each save, so it starts at once. Uses more memory. Not on a phone."),
      row(["presenter.audience_window"], "Offer the audience's window", (() => { const box = h("input", { type: "checkbox", checked: data.effective["presenter.audience_window"] !== false }); box.addEventListener("change", () => set("presenter.audience_window", box.checked)); return box; })(), "When the presenter view opens without one. Off: present without an audience window (rehearsing, one screen); the Audience button opens one any time."),
      row(["presenter.strip"], "Filmstrip", (() => { const box = h("input", { type: "checkbox", checked: data.effective["presenter.strip"] !== false }); box.addEventListener("change", () => set("presenter.strip", box.checked)); return box; })(), "Slides before and after the one on show, by section, under it; off: the next slide's preview instead."),
      row(["presenter.strip.around"], "Filmstrip: slides each side", numberPref("presenter.strip.around", 0, 6, 1), "0 is by the window's width (2, or 3 on a wide screen)."),
      h("h4", {}, "Slides"),
      row(["slides.scripts"], "Slides run their code", (() => { const box = h("input", { type: "checkbox", checked: data.effective["slides.scripts"] !== false }); box.addEventListener("change", () => set("slides.scripts", box.checked)); return box; })(), "A slide's own code (a script in its file, a button that does something) runs when the slide is presented, read or exported; never while it is edited. That code can do everything this tool can in this browser: read and change every library kept here, and use a saved GitHub token. Turn this off before you open slides you did not write. It applies to pages opened after the change."),
    ];
  }

  // ---------------------------------------------------------------- History
  // The library's history mode (library.json "history", app/backend/history.py), mirrored here: it is
  // the library's, not this computer's, so it is not in the preferences file.
  let historyState = null;
  function historyTab() {
    if (!historyState) {
      fetch("/api/history-mode", { cache: "no-store" }).then((r) => r.json()).then((answer) => { historyState = answer; draw(); }).catch(() => { historyState = { failed: true }; draw(); });
      return [h("p", { className: "prefs-hint" }, "Asking the library…")];
    }
    if (historyState.failed) return [h("p", { className: "prefs-hint" }, "The history mode is the library's; it is set where the tool runs (./run).")];
    const choice = (value, text, tip) => {
      const input = h("input", { type: "radio", name: "prefs-history", value, checked: historyState.mode === value });
      input.addEventListener("change", async () => {
        const answer = await window.SlideCore.post("/api/history-mode", { mode: value });
        historyState = null;
        said.text = value === "manual" ? "Manual history: changes are written to disk and recorded only when you Save version."
          : answer.committed && answer.committed.length ? `Automatic history: what manual mode left (${answer.committed.length} file${answer.committed.length === 1 ? "" : "s"}) was recorded as one version.` : "Automatic history.";
        said.bad = !!answer.history;
        if (answer.history) said.text = "Not recorded: " + answer.history;
        draw();
      });
      return h("label", { className: "prefs-radio", title: tip }, input, " ", h("b", {}, text), h("small", {}, " " + tip));
    };
    return [
      h("h4", {}, "Version history of this library"),
      choice("automatic", "Automatic", "every visit to a slide (and every other change) becomes one version by itself, marked \"auto\"; only the tool's own files, never anything else you have staged; nothing is ever rewritten or pushed"),
      choice("manual", "Manual", "changes are written to disk at once, and nothing is recorded until you choose Save version (Ctrl+S) and say what it is"),
      historyState.waiting && historyState.waiting.length ? h("p", { className: "prefs-hint" }, `Waiting for Save version: ${historyState.waiting.slice(0, 6).join(", ")}${historyState.waiting.length > 6 ? ` and ${historyState.waiting.length - 6} more` : ""}.`) : null,
      h("h4", {}, "When a visit's version is recorded (Automatic)"),
      row(["editor.autosave.idle"], "After a pause of (min)", numberPref("editor.autosave.idle", 0.05, 240, 0.05), label("editor.autosave.idle")),
      row(["editor.autosave.cap"], "At most after (min)", numberPref("editor.autosave.cap", 0, 1440, 5), label("editor.autosave.cap")),
      h("p", { className: "prefs-hint" }, "Also when you leave the slide, press Ctrl+S, or close the page; and if the page goes quiet (a browser closed, a laptop shut), a few seconds later."),
    ].filter(Boolean);
  }

  // ---------------------------------------------------------------- About
  let about = null;
  function aboutTab() {
    if (!about) {
      fetch("/api/about", { cache: "no-store" }).then((r) => r.json()).then((answer) => { about = answer; draw(); }).catch(() => { about = { failed: true }; draw(); });
      return [h("p", { className: "prefs-hint" }, "…")];
    }
    return [
      h("h4", {}, core.product),
      h("p", {}, "Version ", h("b", { className: "prefs-version" }, about.version || "unknown"), about.version && /-dev$/.test(about.version) ? " (a development version: not released yet)" : ""),
      about.format ? h("p", { className: "prefs-hint" }, "It reads and writes the slide-deck format ", h("b", {}, about.format), " (format/SPEC.md in the tool).") : null,
      about.library ? h("p", { className: "prefs-hint" }, "Library: ", h("code", {}, about.library), about.own ? "" : " (the demo library that comes with the tool)") : null,
      about.tool ? h("p", { className: "prefs-hint" }, "The tool: ", h("code", {}, about.tool)) : null,
      h("p", { className: "prefs-hint" }, "Your preferences: ", h("code", {}, data.file), " (only what differs from the defaults; it may be edited by hand). Your colour schemes: ",
        h("code", {}, data.schemes_dir), "; chrome.css beside them is applied last, for anything else in CSS."),
      h("p", { className: "prefs-hint" }, "Free software under the MIT licence; the LiU logos are LiU's own (see LICENSE). What changed in each version: CHANGELOG.md."),
    ].filter(Boolean);
  }

  // ---------------------------------------------------------------- Keys
  // The Keys tab shows one mode at a time: a part of the tool that hears keys, with the groups of actions (the first
  // word of an action's name) it holds. The menu bar's, the typing keys and the equations' are heard in the editor.
  const MODES = [["editor", "Editor", ["editor", "menu", "text", "table", "maths"]], ["outline", "Slide list", ["outline"]], ["library", "Library", ["library"]],
    ["presenter", "Presenter", ["presenter", "teleprompter"]], ["read", "Read", ["read"]]];
  const SCOPES = { editor: "Editor", menu: "Menu bar", text: "While typing", table: "In a table", maths: "Equations", outline: "Slide list", library: "Library page", presenter: "Presenter view", teleprompter: "Teleprompter", read: "Read" };
  const actionsOf = (scope) => Object.keys(data.defaults).filter((k) => k.startsWith(`keys.${scope}.`)).map((k) => k.slice(5));
  // (A group of actions no mode names yet is a mode of its own, so that no key is ever left out of the tab.)
  function modes() {
    const known = MODES.flatMap((m) => m[2]);
    const more = [...new Set(Object.keys(data.defaults).filter((k) => k.startsWith("keys.")).map((k) => k.split(".")[1]))].filter((s) => !known.includes(s));
    return [...MODES, ...more.map((s) => [s, s.charAt(0).toUpperCase() + s.slice(1), [s]])];
  }
  const modeOf = (action) => modes().find((m) => m[2].includes(action.split(".")[0]));
  // The mode of the page the popup is opened on: the editor, the presenter view (Read while it shows Read), the library page, else Read.
  const pageMode = () => (document.querySelector(".edit-bar") ? "editor"
    : document.querySelector(".pv-bar") && !document.documentElement.classList.contains("pv-studying") ? "presenter"
      : document.querySelector("header.top") ? "library" : "read");
  let keyMode = "editor";
  const GLOBAL = ["editor.save", "editor.new-slide", "editor.code", "editor.focus", "editor.find", "editor.replace", "editor.present", "editor.present-here"];
  // (The menu bar's keys are heard wherever the editor's are: they clash with them as one.)
  const scopeOf = (action) => { const s = action.split(".")[0]; return s === "menu" ? "editor" : s; };
  // (Where the code name would mislead: three kinds of notes, each with its own name.)
  const NAMES = { "editor.focus": "Slide notes", "read.notes": "Your notes",
    "editor.insert-text": "Insert a text box", "editor.insert-rectangle": "Insert a rectangle", "editor.insert-ellipse": "Insert an ellipse", "editor.insert-line": "Insert a line", "editor.insert-arrow": "Insert an arrow",
    "editor.insert-picture": "Insert a picture", "editor.insert-table": "Insert a table", "editor.insert-code": "Insert code", "editor.insert-equation": "Insert an equation" };
  // The editor's tool for an action (editor/tools.js, the editor's page only): its name, and other programs' words for searching.
  const toolOf = (action) => window.SlideTools && window.SlideTools.all().find((t) => t.key === action);
  const nameOf = (action) => {
    const tool = toolOf(action);
    if (NAMES[action] || tool) return NAMES[action] || tool.name;
    const n = action.split(".").slice(1).join(".").replace(/-/g, " ");
    return n.charAt(0).toUpperCase() + n.slice(1);
  };
  const wordsOf = (action) => { const tool = toolOf(action); return tool ? window.SlideTools.aliases(tool).map((a) => a.word).join(" ") : ""; };
  // Two actions clash when one key is bound to both where both are heard: the same part of a page,
  // or one of the editor's page-wide keys and anything else of the editor's.
  // Keys shared on purpose, one layer above the other (cohesion audit 22: no red clash out of the box): while typing,
  // Ctrl+Enter goes on to the next text box (PowerPoint's), and the editor's Present never hears it (editor.js).
  const LAYERED = [["text.next-box", "editor.present"]];
  const layered = (a, b) => LAYERED.some(([x, y]) => (a === x && b === y) || (a === y && b === x));
  const meets = (a, b) => !layered(a, b) && (scopeOf(a) === scopeOf(b) || ((GLOBAL.includes(a) || GLOBAL.includes(b)) && ["editor", "text", "outline"].includes(scopeOf(a)) && ["editor", "text", "outline"].includes(scopeOf(b))));
  const norm = (combo) => { const p = combo.split("+"); const k = p.pop(); return [...p.map((m) => (m === "Ctrl" || m === "Meta" ? "Mod" : m)).sort(), k.length === 1 ? k.toLowerCase() : k].join("+"); };
  function clashes() {
    const out = {};
    const actions = Object.keys(data.effective).filter((k) => k.startsWith("keys.")).map((k) => k.slice(5));
    for (const a of actions) {
      for (const combo of data.effective["keys." + a]) {
        for (const b of actions) {
          if (a !== b && meets(a, b) && data.effective["keys." + b].some((c) => norm(c) === norm(combo))) (out[a] = out[a] || []).push({ combo, with: b });
        }
      }
    }
    return out;
  }
  function record(action, chip) {
    stopRecording();
    chip.textContent = "Press a key…";
    chip.classList.add("recording");
    const heard = (event) => {
      const combo = core.keys.combo(event);
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!combo) return; // only a modifier so far
      stopRecording();
      const now = data.effective["keys." + action];
      if (!now.some((c) => norm(c) === norm(combo))) set("keys." + action, [...now, combo]);
      else draw();
    };
    recording = { heard, chip };
    window.addEventListener("keydown", heard, true);
  }
  function stopRecording() {
    if (!recording) return;
    window.removeEventListener("keydown", recording.heard, true);
    recording.chip.classList.remove("recording");
    recording = null;
  }
  // A search read as a key: "ctrl+s", "ctrl s", "Ctrl-S", "shift f5" and "ctrl+shift" are the parts a key must all
  // have (the last one may be the start of a part, so a key being typed already finds). A key's own parts: partsOf.
  const KEYWORD = { ctrl: "mod", control: "mod", cmd: "mod", command: "mod", meta: "mod", "⌘": "mod", option: "alt", opt: "alt", esc: "escape", del: "delete", ins: "insert", return: "enter",
    spacebar: "space", pgup: "pageup", pgdn: "pagedown", up: "arrowup", down: "arrowdown", left: "arrowleft", right: "arrowright", "↑": "arrowup", "↓": "arrowdown", "←": "arrowleft", "→": "arrowright", plus: "+", minus: "-" };
  const typedParts = (text) => text.trim().toLowerCase().replace(/\+\+$/, "+plus").replace(/^\+$/, "plus").split(/[\s+]+|(?<=\w)-(?=\w)/).filter(Boolean).map((p) => KEYWORD[p] || p);
  const partsOf = (combo) => { // ("Mod++" is Mod and the plus sign)
    const plus = combo === "+" || combo.endsWith("++");
    return [...(plus ? combo.slice(0, -1) : combo).split("+").filter(Boolean), ...(plus ? ["+"] : [])].map((p) => KEYWORD[p.toLowerCase()] || p.toLowerCase());
  };
  function keyHit(combo, typed) {
    const has = partsOf(combo), last = typed[typed.length - 1];
    return typed.length > 0 && typed.slice(0, -1).every((p) => has.includes(p)) && has.some((p) => p === last || (last.length > 1 && p.startsWith(last)));
  }
  // The keyboard at the search's end: the next key pressed is looked up as it is, and written in the search.
  const KEYBOARD = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="4" width="13" height="8.5" rx="1.5"/><path d="M4 6.8h.5M6.5 6.8H7M9 6.8h.5M11.5 6.8h.5M4 9.8h.5M6.2 9.8h3.6M11.5 9.8h.5"/></svg>`;
  function listen(from) {
    const was = recording && recording.chip === from;
    stopRecording();
    if (was) return; // a second click takes it back
    from.classList.add("recording");
    const heard = (event) => {
      const combo = core.keys.combo(event);
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!combo) return; // only a modifier so far
      stopRecording();
      pressed = norm(combo);
      filter = core.keys.say(combo);
      draw();
    };
    recording = { heard, chip: from };
    window.addEventListener("keydown", heard, true);
  }
  // The base key set (core/settings.keysets.jsonc): what every key not set by hand has, and what Reset goes back to.
  const BASES = [["default", "Default", "The tool's own keys"], ["powerpoint", "PowerPoint", "PowerPoint's keys where it has its own"], ["slides", "Slides", "Google Slides' keys where it has its own"]];
  function baseSwitch() {
    const box = h("span", { className: "prefs-seg", role: "group", "aria-label": "Base keys" });
    for (const [id, text, tip] of BASES) {
      const b = button(text, tip, () => set("keyset", id));
      b.dataset.keyset = id;
      b.classList.toggle("on", data.effective.keyset === id);
      b.setAttribute("aria-pressed", String(data.effective.keyset === id));
      box.append(b);
    }
    return box;
  }
  function keysTab() {
    const search = h("input", { type: "search", placeholder: "Search actions or keys", value: filter, className: "prefs-search", "aria-label": "Search the keys" });
    const bar = h("div", { className: "prefs-modes" });
    const list = h("div", { className: "prefs-keys" });
    search.addEventListener("input", () => { filter = search.value; pressed = null; drawKeys(list, bar); });
    const press = button("", "Press a key to find it", () => listen(press), "prefs-press");
    press.innerHTML = KEYBOARD;
    press.setAttribute("aria-label", "Press a key to find it");
    drawKeys(list, bar);
    setTimeout(() => { if (document.activeElement === document.body || !pop.contains(document.activeElement)) search.focus(); });
    return [h("div", { className: "prefs-keys-head" }, h("div", { className: "prefs-base" }, h("b", {}, "Base keys"), baseSwitch()), h("div", { className: "prefs-find" }, search, press), bar,
      h("small", {}, "+ records a key; × takes one away. Keys inside text fields, dialogs and menus are not listed.")), list];
  }
  // One action's row.
  function keyRow(a, clash) {
    const key = "keys." + a;
    const chips = h("span", { className: "prefs-chips" });
    // (The other action's mode is said when it is not this one's: an editor's page-wide key meets the slide list's.)
    const other = (b) => nameOf(b) + (modeOf(b) !== modeOf(a) ? ` (${modeOf(b)[1]})` : "");
    for (const combo of data.effective[key]) {
      const bad = (clash[a] || []).filter((x) => norm(x.combo) === norm(combo));
      const chip = h("span", { className: "prefs-chip" + (bad.length ? " clash" : ""), title: bad.length ? "Also bound to: " + bad.map((x) => nameOf(x.with) + ` (${x.with})`).join(", ") : "" },
        h("kbd", {}, core.keys.say(combo)), button("×", `Take ${combo} away from this action`, () => set(key, data.effective[key].filter((c) => c !== combo)), "prefs-x"));
      chips.append(chip);
    }
    if (!data.effective[key].length) chips.append(h("span", { className: "prefs-none" }, "no key"));
    const add = button("+", "Record a key for this action: press it", () => record(a, add), "prefs-add");
    chips.append(add);
    const bad = data.problems.filter((p) => p.key === key);
    const r = h("div", { className: "prefs-keyrow" + ((clash[a] || []).length ? " clash" : "") },
      h("span", { className: "prefs-action", title: a }, nameOf(a),
        (clash[a] || []).length ? h("small", { className: "prefs-problem" }, "Clashes with " + [...new Set(clash[a].map((x) => other(x.with)))].join(", ")) : null,
        ...bad.map((p) => h("small", { className: "prefs-problem" }, `In your file: ${p.message}; ignored.`))),
      chips, marks([key], data.from_set.includes(key) ? data.effective.keyset : "default"));
    r.dataset.action = a;
    return r;
  }
  // The modes' row and the list under it: one mode's keys under its groups' headings, or, with words in the search,
  // what they find in every mode, under each mode's name, each mode's button saying how many it has. The words find
  // an action by its name or by its keys (keyHit); a key pressed for the search (listen) finds that key alone.
  function drawKeys(list, bar) {
    const clash = clashes();
    const words = filter.trim().toLowerCase(), typed = typedParts(filter);
    const hit = (a) => !words || (pressed ? data.effective["keys." + a].some((c) => norm(c) === pressed)
      : [nameOf(a), a, wordsOf(a)].join(" ").toLowerCase().includes(words) || data.effective["keys." + a].some((c) => keyHit(c, typed)));
    const all = modes();
    if (!all.some((m) => m[0] === keyMode)) keyMode = all[0][0];
    const tabs = h("span", { className: "prefs-mode-tabs", role: "tablist", "aria-label": "Keys of" }, ...all.map(([id, title, scopes]) => {
      const found = scopes.flatMap(actionsOf).filter(hit).length;
      const b = button(words ? `${title} ${found}` : title, words ? `${found} found in ${title}. A click shows all of its keys and empties the search.` : "", () => { filter = ""; pressed = null; keyMode = id; draw(); });
      b.setAttribute("role", "tab");
      b.dataset.keys = id;
      b.classList.toggle("on", !words && keyMode === id);
      b.classList.toggle("none", !!words && !found);
      b.setAttribute("aria-selected", String(!words && keyMode === id));
      return b;
    }));
    const [, title, scopes] = all.find((m) => m[0] === keyMode);
    const mine = scopes.flatMap(actionsOf).map((a) => "keys." + a).filter(isSet);
    const back = button("Reset this mode", mine.length ? `${title}'s keys back to the defaults: ${mine.map((k) => nameOf(k.slice(5))).join(", ")}` : `${title}'s keys are at their defaults`, () => reset(mine), "prefs-reset-mode");
    back.disabled = !mine.length;
    bar.replaceChildren(tabs, ...(words ? [] : [h("span", { className: "prefs-gap" }), back]));
    list.replaceChildren();
    for (const [, name, groups] of words ? all : [all.find((m) => m[0] === keyMode)]) {
      if (words && groups.flatMap(actionsOf).some(hit)) list.append(h("h4", {}, name));
      for (const scope of groups) {
        const shown = actionsOf(scope).filter(hit);
        if (!shown.length) continue;
        if (!words && groups.length > 1) list.append(h("h4", {}, SCOPES[scope] || scope));
        for (const a of shown) list.append(keyRow(a, clash));
      }
    }
    if (words && !list.children.length) list.append(h("p", { className: "prefs-hint" }, pressed ? `${filter} does nothing in any mode.` : `No action or key in any mode matches “${filter.trim()}”.`));
  }

  // ---------------------------------------------------------------- the file itself, in the system's editor
  // The server opens it (POST /api/open-file says only which file, never a path), making it as {} first when there is
  // none. Where nothing could open it, the popup shows the path to copy instead.
  let unopened = null; // { path, why }
  const fileName = () => data.file_path.split(/[\\/]/).pop();
  async function openFile() {
    try {
      const answer = await core.post("/api/open-file", { which: "settings" });
      unopened = answer.failed ? { path: answer.path, why: answer.failed } : null;
      say(unopened ? "" : `${fileName()} is open in your editor. What you save there shows here in a moment.`);
    } catch (error) { say(error.message, true); }
    draw();
  }
  function pathToCopy() {
    const field = h("input", { type: "text", readOnly: true, value: unopened.path, className: "prefs-path", "aria-label": "The path of your preferences file" });
    field.addEventListener("focus", () => field.select());
    const copy = button("Copy", "Copy the path", async () => {
      try { await navigator.clipboard.writeText(unopened.path); say("Copied."); } catch (error) { field.focus(); say("Press Ctrl+C to copy it."); }
    });
    return h("div", { className: "prefs-warn prefs-unopened" }, h("b", {}, `${fileName()} could not be opened from here: ${unopened.why}.`),
      "Open it yourself in any text editor. It is at:", h("span", { className: "prefs-inline" }, field, copy,
        button("✕", "Close this", () => { unopened = null; draw(); }, "prefs-close")));
  }

  // ---------------------------------------------------------------- the popup
  const TABS =[["colours", "Colours", () => ["mode", "scheme.light", "scheme.dark"]],
    ["fonts", "Fonts and size", () => ["font.ui", "font.code", "font.code.size", "font.read.size", "ui.scale", ...barKeys()]],
    ["layout", "Editing and presenting", () => Object.keys(data.defaults).filter((k) => (k.startsWith("editor.") && !k.startsWith("editor.autosave.")) || k.startsWith("presenter.") || k.startsWith("slides."))],
    ["history", "History", () => ["editor.autosave.idle", "editor.autosave.cap"]],
    ["keys", "Keys", () => Object.keys(data.defaults).filter((k) => k.startsWith("keys."))],
    ["about", "About", () => []]];
  // A press in the popup is never drawn over: a redraw between the press and its release (the save of a choice just
  // made answering) would put a new button under the release, and Firefox then sends no click. It is drawn once the
  // press is let go and its click has run.
  let holding = 0, owed = false; // (holding: when the press began; a release the page never hears, a select's own list, lets go after 1 s)
  window.addEventListener("pointerdown", (event) => { if (pop && pop.contains(event.target)) holding = performance.now(); }, true);
  const released = () => { if (holding) setTimeout(() => { holding = 0; if (owed) { owed = false; draw(); } }); };
  window.addEventListener("pointerup", released, true);
  window.addEventListener("pointercancel", released, true);
  // The search in the popup's head: while it holds words, the body is every tab's settings that have them all
  // (in the name, the explanation or a choice), under their tab's name; the keys keep their own search, in Keys.
  let query = "";
  function found() {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const has = (el, title = "") => { const text = title.toLowerCase() + " " + el.textContent.toLowerCase() + " " + [...el.querySelectorAll("input[placeholder], [title], [aria-label]")].map((e) => (e.getAttribute("aria-label") || "") + " " + (e.title || "")).join(" ").toLowerCase(); return words.every((w) => text.includes(w)); };
    const out = [];
    for (const [id, title, make] of [["colours", "Colours", coloursTab], ["fonts", "Fonts and size", fontsTab], ["layout", "Editing and presenting", layoutTab], ["history", "History", historyTab]]) {
      const kept = [].concat(make()).filter((node) => node && node.nodeType === 1).filter((node) => {
        const rows = node.matches(".prefs-row") ? [] : [...node.querySelectorAll(".prefs-row")];
        if (!rows.length) return has(node, title) && (node.matches(".prefs-row") || node.querySelector("input, select, button"));
        let any = false;
        rows.forEach((r) => { const ok = has(r, title); r.hidden = !ok; any = any || ok; });
        return any;
      });
      if (kept.length) out.push(h("h3", { className: "prefs-found-in" }, button(title, `Open ${title}`, () => { query = ""; tab = id; draw(); }, "link-button")), ...kept);
    }
    const keyHit = words.length && Object.keys(data.defaults).some((k) => k.startsWith("keys.") && words.every((w) => k.toLowerCase().includes(w)));
    if (keyHit || /^(key|keys|shortcut|shortcuts)$/.test(query.trim().toLowerCase())) out.push(h("h3", { className: "prefs-found-in" }, button("Keys", "The keys have their own search", () => { query = ""; tab = "keys"; draw(); }, "link-button")), h("p", { className: "prefs-found-none" }, "Keys are searched in the Keys tab, by action or by the key itself."));
    if (!out.length) out.push(h("p", { className: "prefs-found-none" }, `Nothing in Preferences has “${query.trim()}”.`));
    return out;
  }
  function draw() {
    if (!pop) return;
    if (holding && performance.now() - holding < 1000) { if (!owed) setTimeout(() => { if (owed) { owed = false; draw(); } }, 1000); owed = true; return; }
    stopRecording();
    const keep = pop.querySelector(".prefs-body") ? pop.querySelector(".prefs-body").scrollTop : 0;
    const focused = pop.contains(document.activeElement) || document.activeElement === document.body;
    // A text field being typed in (the keys' search, a colour's hex) is the same field after the redraw: found
    // again by its label, with its text and caret, so that typing across a redraw loses nothing.
    const was = document.activeElement;
    const typing = pop.contains(was) && was.matches("input[type=text][aria-label], input[type=search][aria-label]")
      ? { label: was.getAttribute("aria-label"), value: was.value, start: was.selectionStart, end: was.selectionEnd } : null;
    const tabs = h("div", { className: "prefs-tabs", role: "tablist" }, ...TABS.map(([id, text]) => {
      const b = button(text, "", () => { if (editing) { saveNow(); editing = null; preview(null); } tab = id; query = ""; draw(); });
      b.setAttribute("role", "tab");
      b.dataset.tab = id;
      b.classList.toggle("on", tab === id && !query.trim());
      b.setAttribute("aria-selected", String(tab === id && !query.trim()));
      return b;
    }));
    const keys = TABS.find((t) => t[0] === tab)[2]();
    const mine = keys.filter(isSet);
    const whole = data.problems.filter((p) => !p.key || !(p.key in data.defaults));
    const body = h("div", { className: "prefs-body" },
      ...whole.map((p) => h("div", { className: "prefs-warn" }, p.key ? `${p.key} in your file: ${p.message}; ignored.` : p.message)),
      ...[].concat(query.trim() ? found() : tab === "colours" ? coloursTab() : tab === "fonts" ? fontsTab() : tab === "layout" ? layoutTab() : tab === "history" ? historyTab() : tab === "about" ? aboutTab() : keysTab()));
    note = h("span", { className: "prefs-note" + (said.bad ? " bad" : ""), role: "status" }, said.text);
    if (unopened) body.prepend(pathToCopy());
    pop.replaceChildren(
      h("div", { className: "prefs-head" }, h("b", {}, "Preferences"), // (the file's place: this button's tooltip, and About)
        button(`Open ${fileName()}…`, `Open your preferences file in this computer's editor for it: ${data.file_path}`, openFile, "prefs-open-file"),
        (() => { const s = h("input", { type: "search", className: "prefs-search", placeholder: "Search", value: query, autocomplete: "off", spellcheck: false, ariaLabel: "Search preferences" });
          s.addEventListener("input", () => { query = s.value; if (editing && query.trim()) { saveNow(); editing = null; preview(null); } draw(); });
          return s; })(),
        button("✕", "Close (Esc)", close, "prefs-close")),
      tabs, body,
      h("div", { className: "prefs-foot" }, note, h("span", { className: "prefs-gap" }),
        editing || query.trim() ? null : button(tab === "keys" ? "Reset all keys" : "Reset this tab", mine.length ? `Back to the defaults: ${mine.join(", ")}` : "Everything here is at its default", () => reset(mine), "prefs-reset-tab")));
    if (!mine.length && pop.querySelector(".prefs-reset-tab")) pop.querySelector(".prefs-reset-tab").disabled = true;
    body.scrollTop = keep;
    const again = typing && [...pop.querySelectorAll("input")].find((one) => one.getAttribute("aria-label") === typing.label);
    if (again) { again.value = typing.value; again.focus({ preventScroll: true }); again.setSelectionRange(typing.start, typing.end); }
    if (focused && !pop.contains(document.activeElement)) pop.focus({ preventScroll: true }); // the keys stay in the popup after it is drawn again
    place();
  }
  function place() {
    if (!pop || !anchor) return;
    const box = anchor.getBoundingClientRect();
    // (In the window's pixels, each length divided by the popup's zoom: ui.scale, chrome.css.)
    const z = core.zoomOf(pop), px = (n) => n / z + "px";
    const width = Math.min(600 * z, innerWidth - 16);
    pop.style.width = px(width);
    pop.style.left = px(Math.max(8, Math.min(innerWidth - width - 8, box.right - width)));
    if (box.top > innerHeight / 2) { pop.style.top = "auto"; pop.style.bottom = px(innerHeight - box.top + 6); pop.style.maxHeight = px(box.top - 14); }
    else { pop.style.bottom = "auto"; pop.style.top = px(box.bottom + 6); pop.style.maxHeight = px(innerHeight - box.bottom - 14); }
  }
  // (A question the popup asked, SlideCore.ask, is not outside it.)
  function outside(event) { if (pop && !pop.contains(event.target) && !(anchor && anchor.contains(event.target)) && !event.target.closest("dialog.core-ask, .cp-picker, .sd-menu")) close(); }
  function keys(event) {
    if (event.key === "Escape" && schemeMenu && schemeMenu.el.isConnected) { event.preventDefault(); event.stopPropagation(); schemeMenu.close(); schemeMenu = null; }
    else if (event.key === "Escape" && !recording) { event.preventDefault(); event.stopPropagation(); close(); }
    else event.stopPropagation(); // the page's own keys stay out of the popup
  }
  // Esc closes it from anywhere while it is open (before the page's own Esc).
  function escape(event) {
    if (!pop || recording || event.key !== "Escape" || pop.contains(event.target) || event.target.closest("dialog.core-ask, .cp-picker, .sd-menu")) return; // (a menu of its own takes its Esc)
    event.preventDefault();
    event.stopImmediatePropagation();
    close();
  }
  function close() {
    if (!pop) return;
    stopRecording();
    unflash();
    if (editing) saveNow();
    editing = null;
    preview(null);
    pop.remove();
    pop = null;
    if (anchor) { anchor.setAttribute("aria-expanded", "false"); anchor.focus(); }
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("keydown", escape, true);
    window.removeEventListener("resize", place);
  }
  async function open(from) {
    if (pop) { close(); return; }
    anchor = from || null;
    keyMode = pageMode(); // Keys opens on the keys of the page one is on, with no search left from last time
    filter = ""; pressed = null;
    pop = h("div", { className: "prefs-pop", role: "dialog", "aria-label": "Preferences", tabIndex: -1 });
    pop.addEventListener("keydown", keys);
    document.body.append(pop);
    if (anchor) anchor.setAttribute("aria-expanded", "true");
    pop.append(h("div", { className: "prefs-body" }, "Loading…"));
    place();
    // (Esc and a click outside close it from the moment it is there, also while it still says Loading…: they were
    // listened for only once the preferences had been read, so an Esc pressed at once was lost.)
    const mine = pop;
    pop.focus();
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("resize", place);
    try { await load(); } catch (error) { if (pop === mine) pop.replaceChildren(h("div", { className: "prefs-warn" }, "Preferences could not be read: " + error.message)); return; }
    if (pop !== mine) return; // (closed, or closed and opened again, while it was read)
    draw();
    pop.focus();
  }
  // A change from elsewhere (another tab, a hand edit) while the popup is open: read it again.
  // While a key is being recorded (before the read or after it) it is not drawn: draw() would stop the recording,
  // and the recording's end draws anyway (set() → write() → draw(), or draw()), with what was read.
  core.onPrefs(async () => { if (pop && !editing) { try { await load(); if (!recording) draw(); } catch (error) { /* keep what is shown */ } } });

  window.SlidePrefs = { open, close, isOpen: () => !!pop, tab: (id) => { tab = id; draw(); } };
})();
