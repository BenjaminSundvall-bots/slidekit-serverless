// tools/code.js: a code block's tools, the row's Code group (served as /editor/tools/code.js, apart from the Code view's
// /editor/code.js). A code block: everything starts as a sane default (the language detected, the theme's colours) and
// anything may be set by hand, which then wins, is marked "set by hand", and can be taken back to the default.
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, classOf, setClass, changed, ask, pickColour } = window.SlideToolbar;
  const LANGUAGES = ["python", "javascript", "typescript", "html", "css", "json", "bash", "c", "cpp", "java", "rust", "go", "sql", "latex", "plaintext"];
  // A code block's colours that may be set one by one (the theme's code palette has these roles, app/backend/looks.py).
  const CODE_TOKENS = [["background", "Background"], ["text", "Text"], ["keyword", "Keywords"], ["string", "Strings"], ["title", "Names of functions"],
    ["number", "Numbers"], ["comment", "Comments"]];
  window.SlideTools.type("code", { make: () => {
    const pre = document.createElement("pre"), code = document.createElement("code");
    code.className = "language-python";
    code.setAttribute("data-trim", "");
    code.textContent = "print(\"Hello\")\n";
    pre.append(code);
    return pre;
  }, open: (c) => host.startCode(c.event, c.word), letter: true });
  // The single colours a block was given by hand: {role: colour}, from its style attribute.
  function codeColours(el) {
    const own = {};
    for (const part of (el.getAttribute("style") || "").split(";")) {
      const m = part.match(/^\s*--code-([a-z]+)\s*:\s*(.+?)\s*$/);
      if (m) own[m[1]] = m[2];
    }
    return own;
  }
  // A role's colour as the block shows it now, as #rrggbb.
  function colourNow(el, role) {
    const live = host.liveOf(el) || el;
    const value = getComputedStyle(live).getPropertyValue("--code-" + role).trim();
    return /^#[0-9a-f]{6}$/i.test(value) ? value : "#808080";
  }
  // A code block's settings now: its language (set by hand or detected), its colour style and single colours, its lit lines.
  function codeOf(el) {
    const code = el.querySelector("code") || el;
    const language = ((code.className || "").match(/language-([\w+-]+)/) || [])[1] || "";
    const live = host.liveOf(code);
    const detected = live ? (([...live.classList].find((x) => x.startsWith("language-")) || "").slice(9)) : "";
    const styles = Object.keys((window.SLIDE_LOOKS && window.SLIDE_LOOKS.code_styles) || { monokai: 1, zenburn: 1, github: 1, "one-dark": 1, "solarized-light": 1 });
    const style = classOf(el, styles.map((s) => "code-style-" + s)).slice(11);
    const own = codeColours(el);
    const lines = code.getAttribute("data-line-numbers");
    return { code, language, detected, styles, style, own, lines, byHand: Boolean(language || style || Object.keys(own).length || code.hasAttribute("data-line-numbers")) };
  }
  // What is being typed in the block goes into the file first, so that the change is one of the block as it reads now.
  const taken = () => { if (host.editing && host.editing.code) host.takeNow(); else host.endText(); };
  function setCode(el, name, value) {
    taken();
    const { code } = codeOf(el);
    for (const target of [code, host.liveOf(code)]) {
      if (!target) continue;
      if (value === null) target.removeAttribute(name); else target.setAttribute(name, value);
    }
    host.commitSelect(el);
  }
  function setLanguage(el, name) {
    const { code } = codeOf(el);
    const rest = (code.className || "").split(/\s+/).filter((x) => x && !x.startsWith("language-") && x !== "hljs");
    setCode(el, "class", [...rest, ...(name ? ["language-" + name] : [])].join(" ") || null);
  }
  const setRole = (el, role, value) => { taken(); host.setStyle(el, { ["--code-" + role]: value }); changed(false); };
  function codeTools() {
    return [
      { id: "language", name: "Language", icon: "language", type: "choice", text: (s) => s.value,
        state: (c) => { const k = codeOf(c.el); return { on: Boolean(k.language), value: k.language || (k.detected ? "auto: " + k.detected : "auto"),
          tip: k.language ? `Language: ${k.language} (set by hand)` : `Language: detected${k.detected ? ", " + k.detected : ""}` }; },
        options: (c) => { const k = codeOf(c.el); return [
          { id: "auto", label: `Detect it${k.detected && !k.language ? " (now: " + k.detected + ")" : ""}`, on: !k.language, run: () => setLanguage(c.el, "") }, "-",
          ...[...new Set([...LANGUAGES, ...(k.language ? [k.language] : [])])].map((name) => ({ id: name, label: name, on: name === k.language, run: () => setLanguage(c.el, name) }))]; },
        run: (c, b) => openMenu(b, window.SlideTools.get("language").options(c)) },
      // One of the block's colours in the colour picker: Default (the style's or the theme's), Custom, the grid.
      { id: "code-colours", name: "Colours", icon: "colour", type: "choice",
        state: (c) => { const k = codeOf(c.el), set = Boolean(k.style || Object.keys(k.own).length); return { on: set, tip: set ? "Colours: set by hand for this block" : "Colours: the theme's" }; },
        options: (c) => { const el = c.el, k = codeOf(el); return [
          { id: "theme", label: "The theme's colours", on: !k.style, run: () => { taken(); setClass(el, k.styles.map((s) => "code-style-" + s), ""); changed(true); } },
          ...k.styles.map((s) => ({ id: "style-" + s, label: `Style: ${s}`, on: s === k.style, run: () => { taken(); setClass(el, k.styles.map((x) => "code-style-" + x), "code-style-" + s); changed(true); } })),
          "-",
          ...CODE_TOKENS.map(([role, label]) => ({ id: "token-" + role, label: `${label}: ${k.own[role] ? k.own[role] + " (set by hand)" : "from the " + (k.style ? "style" : "theme")}`, on: Boolean(k.own[role]),
            run: () => pickColour(null, { title: `Code: ${label}`, now: /^#[0-9a-f]{6}$/i.test(k.own[role] || "") ? k.own[role].toLowerCase() : "", roles: false, tool: "code-colours",
              write: (v) => setRole(el, role, v && /^#/.test(v) ? v : null) }) })),
          ...(Object.keys(k.own).length ? ["-", { id: "tokens-reset", label: "Single colours back to the default", run: () => { taken(); host.setStyle(el, Object.fromEntries(Object.keys(k.own).map((r) => ["--code-" + r, null]))); changed(false); } }] : []),
        ]; },
        run: (c, b) => openMenu(b, window.SlideTools.get("code-colours").options(c)) },
      { id: "line-numbers", name: "Line numbers", icon: "lines", type: "toggle", state: (c) => ({ on: codeOf(c.el).lines === "" }), run: (c) => setCode(c.el, "data-line-numbers", codeOf(c.el).lines === "" ? null : "") },
      { id: "highlight", name: "Light up lines", icon: "highlight", type: "toggle",
        state: (c) => { const { lines } = codeOf(c.el); return { on: Boolean(lines), tip: lines ? `Lines lit up: ${lines} (the others dimmed)` : "Light up lines: 3,5-7 (steps with |: 3|5-7); the others are dimmed" }; },
        run: (c) => ask("Lines to light up, as 3,5-7 (steps with |, as 3|5-7); empty for none:", codeOf(c.el).lines).then((said) => { if (said !== null) setCode(c.el, "data-line-numbers", said || null); }) },
      { id: "code-reset", name: "Back to the defaults", tip: "Back to the defaults: language detected, the theme's colours, no lines lit up", icon: "reset", state: (c) => ({ enabled: codeOf(c.el).byHand }),
        run: (c) => {
          const el = c.el, k = codeOf(el);
          taken();
          setClass(el, k.styles.map((s) => "code-style-" + s), "");
          if (Object.keys(k.own).length) host.setStyle(el, Object.fromEntries(Object.keys(k.own).map((r) => ["--code-" + r, null])));
          for (const target of [k.code, host.liveOf(k.code)]) {
            if (!target) continue;
            target.removeAttribute("data-line-numbers");
            const rest = (target.className || "").split(/\s+/).filter((x) => x && !x.startsWith("language-") && x !== "hljs");
            if (rest.length) target.className = rest.join(" "); else target.removeAttribute("class");
          }
          host.commitSelect(el);
        } },
    ];
  }
  window.SlideTools.register(codeTools());
})();
