// maths.js: maths edited in place (0.2, core 6). An equation clicked gets a slim strip with its TeX
// right above it while the formula is drawn anew in its place at every key (KaTeX), so nothing on
// the slide moves (2026-12-03, Benjamin: as Obsidian and Typora); while the TeX is not
// valid the last good drawing stays, dimmed, the error is said in plain words and its culprit
// is underlined in the field. Enter or a click outside takes the TeX in (one undo step),
// Shift+Enter starts a new line of the equation, Esc keeps the edit and leaves the field (Esc
// keeps, Ctrl+Z undoes). Quick buttons and a symbol search on the field insert at its cursor.
//
// Equations are text (Benjamin via RELAY, 2026-12-03): \( \) is inline maths, and a line holding only \[ \] is the
// display equation, centred in display size; the field's "On its own line" switch swaps the two, and the equation
// stays in its line all the same, drawn on a centred line of its own inside the same paragraph or point (as LaTeX
// draws display maths mid-paragraph: one bullet, one build step; Benjamin via RELAY, 2026-12-04). Insert → Equation
// puts one at the cursor while typing, else a new text box holding one display line, \[ \] (there is no equation
// thing: Benjamin (RELAY), 2026-12-10). A text holding one display line (<p>\[…\]</p> or $$…$$) is typed as the text
// it is, a click on its drawing opening the field, and its file says \[ \] once it is next edited. A $ typed is only a $ (the
// dollars that typed maths are gone for now); Pandoc's rule below reads the $…$ of the inline-source way only.
// Inline maths in typed text is one piece to step over until the cursor moves onto it (an arrow,
// Backspace or Delete into it, a click): then it opens in the text itself as its $…$, plain
// characters typed like any others, with the drawing small above it (live, the error said there);
// the cursor leaving it (or Esc, or Enter) draws it again. Displayed maths in typed text opens the
// strip, as an equation of its own does.
//
// The field itself knows nothing of the slide: open() is given a place to draw into and what to
// do with the TeX at the end, so the slide notes and the speaker notes use it too
// (manuscript.js). editor.js calls this file at a few places: texOf (the text of drawn maths,
// read back), whole (an equation of its own), openSelected and pickIn (an equation selected as typing starts), typing
// (a text being typed in), atCursor (Insert → Equation while typing).
(() => {
  const KATEX = "/vendor/katex/dist/";
  const { h, load } = window.SlideCore;
  load("/editor/maths.css");

  // ---------------------------------------------------------------- TeX in, TeX out

  // KaTeX, when the page has not loaded it yet (a slide without maths); also the editor's Insert → Equation.
  function ready() {
    if (window.katex && window.renderMathInElement) return Promise.resolve();
    load(KATEX + "katex.min.css?layer=vendor"); // (in the cascade's vendor layer, under deck.css: as deck.js loads it)
    return load(KATEX + "katex.min.js").then(() => load(KATEX + "contrib/auto-render.min.js"));
  }

  // The TeX a piece of drawn maths came from, with its delimiters, or null for anything else.
  // KaTeX keeps the TeX it was given, exactly, in the MathML's annotation.
  function texOf(node) {
    if (!node || node.nodeType !== 1 || !node.classList) return null;
    // Inline maths open as its $…$ in the text: read by Pandoc's rule (what is no longer maths is text).
    if (node.classList.contains("mf-source")) return fromDollars(node.textContent.replace(/​/g, ""));
    // A piece being edited, or selected with its field open: the TeX as typed (its drawing may be the lit preview's).
    if (node.classList.contains("mf-target")) {
      if (field && field.target === node) { const tex = keptTex(field.area.value); return !tex.trim() ? "" : field.display ? "\\[" + tex + "\\]" : "\\(" + tex + "\\)"; }
      const one = node.querySelector(".katex-display, .katex, .katex-error");
      return one ? texOf(one) : "";
    }
    const display = node.classList.contains("katex-display") || (node.classList.contains("katex-error") && node.parentNode && node.parentNode.dataset && node.parentNode.dataset.display === "");
    if (node.classList.contains("katex-display") || node.classList.contains("katex") || node.classList.contains("katex-error")) {
      const note = node.querySelector('annotation[encoding="application/x-tex"]');
      const tex = node.classList.contains("katex-error") ? node.textContent : note ? note.textContent : "";
      return display ? "\\[" + tex + "\\]" : "\\(" + tex + "\\)";
    }
    return null;
  }
  // Inside drawn maths (its MathML and spans are not text of the file).
  const inside = (node) => !!(node && node.closest && node.closest(".katex, .katex-display, .katex-error"));
  // The outermost piece of drawn maths at or around `node`.
  function atomOf(node) {
    let at = node && node.nodeType === 3 ? node.parentNode : node, found = null;
    for (; at && at.nodeType === 1; at = at.parentNode) if (at.classList.contains("katex") || at.classList.contains("katex-display") || at.classList.contains("katex-error")) found = at;
    return found;
  }

  // An element that is one equation and nothing else: its delimiters and TeX, or null.
  const PAIRS = [["\\[", "\\]", true], ["$$", "$$", true], ["\\(", "\\)", false]];
  function whole(el) {
    if (!el || el.children.length) return null;
    const text = el.textContent.trim();
    for (const [left, right, display] of PAIRS) {
      if (text.length < left.length + right.length || !text.startsWith(left) || !text.endsWith(right)) continue;
      const tex = text.slice(left.length, text.length - right.length);
      if (tex.includes(right) || (left === "$$" && tex.includes("$$"))) return null;
      return { left, right, display, tex };
    }
    return null;
  }

  // Pandoc's rule over a text: its pieces of text and of maths, in order. \$ in text is a dollar.
  function dollars(s) {
    const out = [];
    let text = "", i = 0;
    const flush = () => { if (text) out.push({ text }); text = ""; };
    while (i < s.length) {
      const c = s[i];
      if (c === "\\" && s[i + 1] === "$") { text += "$"; i += 2; continue; }
      if (c === "$" && s[i + 1] === "$") {
        const j = closing(s, i + 2, true);
        if (j > i + 2) { flush(); out.push({ tex: s.slice(i + 2, j), display: true }); i = j + 2; continue; }
        text += "$$"; i += 2; continue;
      }
      if (c === "$" && s[i + 1] && !/\s/.test(s[i + 1])) {
        const j = closing(s, i + 1, false);
        if (j > i + 1) { flush(); out.push({ tex: s.slice(i + 1, j), display: false }); i = j + 1; continue; }
      }
      text += c; i += 1;
    }
    flush();
    return out;
  }
  // A text with $…$ as the file keeps it: \( \) and \[ \].
  const fromDollars = (s) => dollars(s).map((p) => (p.tex === undefined ? p.text : p.display ? "\\[" + p.tex + "\\]" : "\\(" + p.tex + "\\)")).join("");
  // Where the maths that starts at `from` closes, or -1.
  function closing(s, from, display) {
    for (let j = from; j < s.length; j += 1) {
      if (s[j] === "\\") { j += 1; continue; }
      if (s[j] !== "$") continue;
      if (display) { if (s[j + 1] === "$") return j; continue; }
      if (!/\s/.test(s[j - 1]) && !/[0-9]/.test(s[j + 1] || "")) return j;
    }
    return -1;
  }

  // TeX drawn into `into` (its children replaced): true, or the error {message, at, length}.
  function draw(into, tex, display, lit) {
    try {
      const holder = document.createElement("span");
      // (`lit`: the editing preview's marks, as text, so the browser keeps the colour names it does not know: lightTex)
      if (lit) {
        holder.innerHTML = window.katex.renderToString(tex, { displayMode: display, throwOnError: true });
        // (the hidden MathML copy says the TeX as typed, not the marked one: `lit` is that TeX)
        holder.querySelectorAll("annotation").forEach((a) => { a.textContent = lit; });
        holder.querySelectorAll("[mathcolor]").forEach((n) => n.removeAttribute("mathcolor"));
      } else window.katex.render(tex, holder, { displayMode: display, throwOnError: true });
      into.replaceChildren(...holder.childNodes);
      return true;
    } catch (error) {
      return { message: plain(error), at: Number.isInteger(error.position) ? error.position : -1, length: error.length || 1 };
    }
  }
  // A piece of inline or display maths for typed text: KaTeX's output in a plain span (as auto-render makes it), one piece to the cursor.
  function atom(tex, display) {
    const wrap = document.createElement("span");
    if (display) wrap.dataset.display = "";
    window.katex.render(tex, wrap, { displayMode: display, throwOnError: false });
    wrap.firstElementChild.contentEditable = "false";
    return wrap;
  }

  // KaTeX's errors in plain words.
  function plain(error) {
    const raw = String(error.rawMessage || error.message || error).replace(/^KaTeX parse error:\s*/, "");
    const said = [
      [/Undefined control sequence: (\\\S+)/, (m) => `KaTeX does not know the command ${m[1]}. The symbol search below finds the right name.`],
      [/Expected '}', got 'EOF'/, () => "A { is not closed: a } is missing."],
      [/end of input in a macro argument, expected '}'/, () => "A { is not closed, or a command such as \\frac is missing its parts in { }."],
      [/Expected 'EOF', got '}'/, () => "There is a } with no { before it."],
      [/Expected group after '(\^|_)'/, (m) => `${m[1]} needs something after it.`],
      [/Expected group as argument to '(\\\w+)'/, (m) => `${m[1]} needs its part in { }.`],
      [/Double superscript/, () => "Two ^ in a row: write x^{a^b} or {x^a}^b."],
      [/Double subscript/, () => "Two _ in a row: write x_{a_b} or {x_a}_b."],
      [/Missing \\right|Expected '\\right'/, () => "A \\left has no \\right to close it."],
      [/Expected '\\end'|Mismatch/, () => "\\begin{…} and \\end{…} do not match."],
      [/No such environment: (\S+)/, (m) => `KaTeX does not know the environment ${m[1]}.`],
      [/Can't use function '\\?\$'/, () => "A $ cannot be inside maths. Write \\$ for a dollar sign."],
      [/got 'EOF'|Unexpected end of input/, () => "The formula stops before it is finished."],
      [/Unexpected character: '(.)'/, (m) => `KaTeX cannot use the character ${m[1]} here.`],
    ];
    for (const [pattern, say] of said) { const m = raw.match(pattern); if (m) return say(m); }
    return raw.replace(/ at position \d+:.*$/, "").replace(/\s+/g, " ").trim();
  }

  // ---------------------------------------------------------------- the TeX and its drawing lit together
  // While an equation is edited, the piece of its drawing at the TeX's cursor is lit (a selected range lights every
  // piece it covers), and pointing at a piece of the drawing marks its TeX (a click there selects it, a drag the TeX
  // of the pieces dragged over). Pieces are marked at every depth: each symbol, command, group or number, and inside
  // them the pieces of a script or a limit, a fraction's numerator and denominator, a root, an accent, a \left…\right
  // and a matrix's cells; a base with scripts is lit alone where the cursor is on it (the ∑ without its limits).
  // The mark is \textcolor{mfx…}{…} with a colour name no browser knows: KaTeX lays the drawing out through it (spacing,
  // limits, a script's place, as drawn plain) and the browser ignores the colour, so the drawing stays pixel-identical;
  // the mark is read back from the style attribute. In the preview only; the file keeps the TeX as typed. TeX that
  // cannot be marked so (\over in a group, a stray \right) keeps that part, or the whole, drawn plain and unlit.
  const UNMARKED = /^(?:'+|\\(?:quad|qquad|[,;:! ]|enspace|thinspace|medspace|thickspace|hspace\{[^}]*\}))$/;
  // Switches that act on the rest of their group (a mark would end them early), and a table's rules: kept as typed.
  const SWITCH = /^\\(?:displaystyle|textstyle|scriptstyle|scriptscriptstyle|rm|bf|it|sf|tt|cal|frak|Bbb|color|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge|limits|nolimits|hline|hdashline|cline|nonumber|notag|label|tag)(?![a-zA-Z])/;
  // Commands whose arguments are maths marked piece by piece (others, \text or \operatorname, are one piece).
  const RECURSE = /^\\(?:frac|dfrac|tfrac|cfrac|binom|dbinom|tbinom|sqrt|overline|underline|hat|widehat|bar|vec|tilde|widetilde|dot|ddot|check|breve|acute|grave|mathring|boxed|overbrace|underbrace|overset|underset|stackrel|cancel|bcancel|xcancel|overrightarrow|overleftarrow|underrightarrow|xrightarrow|xleftarrow|mathbf|mathit|mathbb|mathcal|mathsf|boldsymbol|bm)$/;
  const INFIX = /^\\(?:over|choose|atop|brace|brack|above)(?![a-zA-Z])/;
  const TABLES = /^(?:array|darray|subarray|alignat\*?|alignedat)$/; // (their column spec {cc} after the name)
  const hue = (k) => "mfx" + [...k.toString(26)].map((d) => String.fromCharCode(97 + parseInt(d, 26))).join("");
  const HUE = /color:mfx([a-z]+);/;
  const unhue = (s) => parseInt([...s].map((c) => (c.charCodeAt(0) - 97).toString(26)).join(""), 26);
  // The TeX with its pieces marked: { marked, pieces: [{ a, b, head, up, depth }] } (a piece's TeX from a to b; head:
  // its base's, when it has scripts; up: the piece it is in, or -1), or null when it cannot be marked. `flat`: only the
  // outermost pieces (the coarser marking, tried when the finer one does not draw).
  function lightTex(tex, flat) {
    const pieces = [], seqs = [], fail = new Error("unlit");
    const group = (j) => { let depth = 0; for (; j < tex.length; j++) { const c = tex[j]; if (c === "\\") { j++; continue; } if (c === "{") depth++; else if (c === "}" && --depth === 0) return j + 1; } return -1; };
    const bracket = (j) => { let depth = 0; for (j += 1; j < tex.length; j++) { const c = tex[j]; if (c === "\\") { j++; continue; } if (c === "{") depth++; else if (c === "}") depth--; else if (c === "]" && !depth) return j; } return -1; };
    const word = (j) => { const m = /^\\(?:[a-zA-Z]+|.)/.exec(tex.slice(j)); return m ? j + m[0].length : -1; };
    const skip = (j) => { while (tex[j] === " ") j++; return j; };
    const delim = (j) => (tex[j] === "\\" ? word(j) : j < tex.length ? j + 1 : -1);
    const infix = (i, end) => { let depth = 0; for (let j = i; j < end; j++) { const c = tex[j]; if (c === "{") depth++; else if (c === "}") depth--; else if (c === "\\") { if (!depth && INFIX.test(tex.slice(j, j + 10))) return true; j++; } } return false; };
    // Where the \right that closes a \left (whose delimiter ends at `from`) starts, or -1.
    const rightOf = (from, end) => { let depth = 0; for (let j = from; j < end; j++) { if (tex[j] !== "\\") continue; const w = word(j), cmd = tex.slice(j, w); if (cmd === "\\left") depth++; else if (cmd === "\\right") { if (!depth) return j; depth--; } j = w - 1; } return -1; };
    const endOf = (from, name, end) => { let depth = 0; for (let j = from; j < end; j++) { if (tex.startsWith(`\\begin{${name}}`, j)) depth++; else if (tex.startsWith(`\\end{${name}}`, j)) { if (!depth) return j; depth--; } if (tex[j] === "\\") j++; } return -1; };
    const inner = (i, end, up, cells) => (flat ? tex.slice(i, end) : seq(i, end, up, cells));
    // tex[i, end) marked piece by piece, each in the piece numbered `up`; `cells`: & and \\ part a matrix's cells.
    function seq(i, end, up, cells) {
      if (infix(i, end)) return tex.slice(i, end); // (\over and the like take their whole group: drawn as typed)
      const sq = seqs.length;
      seqs.push({ a: i, b: end, up });
      let out = "";
      while (i < end) {
        const c = tex[i];
        if (/\s/.test(c) || (cells && c === "&")) { out += c; i++; continue; }
        if (cells && tex.startsWith("\\\\", i)) {
          let j = i + 2;
          if (tex[skip(j)] === "[") { const shut = bracket(skip(j)); if (shut < 0) throw fail; j = shut + 1; }
          out += tex.slice(i, j); i = j; continue;
        }
        const k = pieces.length;
        pieces.push({ a: i, b: i, head: null, up, seq: sq, depth: up < 0 ? 0 : pieces[up].depth + 1 });
        let base, h;
        if (c === "{") { h = group(i); if (h < 0 || h > end) throw fail; base = "{" + inner(i + 1, h - 1, k) + "}"; }
        else if (c === "\\") {
          h = word(i);
          const cmd = tex.slice(i, h);
          if (cmd === "\\begin") {
            const m = /^\\begin\{([^}]*)\}/.exec(tex.slice(i));
            if (!m) throw fail;
            let open = i + m[0].length;
            if (TABLES.test(m[1]) && tex[skip(open)] === "{") { open = group(skip(open)); if (open < 0) throw fail; }
            const shut = endOf(open, m[1], end);
            if (shut < 0) throw fail;
            h = shut + `\\end{${m[1]}}`.length;
            base = tex.slice(i, open) + inner(open, shut, k, true) + tex.slice(shut, h);
          } else if (cmd === "\\left") {
            const d1 = delim(skip(h)), shut = d1 < 0 ? -1 : rightOf(d1, end);
            if (shut < 0) throw fail;
            h = delim(skip(shut + 6));
            if (h < 0 || h > end) throw fail;
            const body = /\\middle(?![a-zA-Z])/.test(tex.slice(d1, shut)) ? tex.slice(d1, shut) : inner(d1, shut, k);
            base = tex.slice(i, d1) + body + tex.slice(shut, h);
          } else if (/^\\(?:end|right|middle|\\)$/.test(cmd) || INFIX.test(cmd)) throw fail;
          else {
            const deep = RECURSE.test(cmd);
            base = cmd;
            for (let j = skip(h); tex[j] === "{" || tex[j] === "["; j = skip(h)) {
              const shut = tex[j] === "[" ? bracket(j) : group(j) - 1;
              if (shut < 0 || shut >= end) throw fail;
              base += tex.slice(h, j + 1) + (deep ? inner(j + 1, shut, k) : tex.slice(j + 1, shut)) + tex[shut];
              h = shut + 1;
            }
            const limits = /^\s*\\(?:no)?limits(?![a-zA-Z])/.exec(tex.slice(h));
            if (limits) { base += limits[0]; h += limits[0].length; }
          }
        } else if (/[0-9]/.test(c)) { h = i + 1; while (h < end && /[0-9.]/.test(tex[h])) h++; base = tex.slice(i, h); }
        else if (c === "^" || c === "_" || c === "}" || c === "&") throw fail;
        else { h = i + 1; base = c; }
        // Its scripts (a prime too: f' is f with a superscript), each marked inside.
        let e = h, scripts = "";
        for (let j = skip(e); j < end && (tex[j] === "^" || tex[j] === "_" || tex[j] === "'"); j = skip(e)) {
          scripts += tex.slice(e, j);
          if (tex[j] === "'") { scripts += "'"; e = j + 1; continue; }
          const s = skip(j + 1);
          if (s >= end) throw fail;
          const g = tex[s] === "{" ? group(s) : tex[s] === "\\" ? word(s) : s + 1;
          if (g < 0 || g > end) throw fail;
          scripts += tex.slice(j, s) + (tex[s] === "{" ? "{" + inner(s + 1, g - 1, k) + "}" : flat ? tex.slice(s, g) : "{" + inner(s, g, k) + "}");
          e = g;
        }
        const raw = tex.slice(i, e);
        if (UNMARKED.test(raw) || SWITCH.test(raw)) { pieces.splice(k); out += raw; i = e; continue; }
        Object.assign(pieces[k], { b: e, head: e > h ? [i, h] : null });
        out += `\\textcolor{${hue(k)}}{${base}${scripts}}`;
        i = e;
      }
      return out;
    }
    try {
      const marked = seq(0, tex.length, -1, false);
      return pieces.length < 2 ? null : { marked, pieces, seqs };
    } catch (error) {
      if (error === fail) return null;
      throw error;
    }
  }
  // What is lit for the TeX selected from s to e: [piece, whole] (whole: with the pieces inside it). A range lights
  // the outermost pieces it covers; a cursor, or a range inside one piece, the innermost piece holding it (on a base
  // with scripts, the base alone).
  function litFor(s, e) {
    const all = field.lights;
    if (s < e) {
      const covered = new Set();
      all.forEach((p, k) => { if (p.a >= s && p.b <= e) covered.add(k); });
      const top = [...covered].filter((k) => !covered.has(all[k].up)).map((k) => [k, true]);
      // (a base the range covers without its scripts: the base alone, as b in b^2 when "+b" is selected)
      all.forEach((p, k) => { if (!covered.has(k) && !covered.has(p.up) && p.head && p.head[0] >= s && p.head[1] <= e) top.push([k, false]); });
      if (top.length) return top;
    }
    let best = -1, score = -1;
    all.forEach((p, k) => {
      const ends = s === e && p.a < s && s <= p.b; // (a cursor right after a piece lights it before the next)
      if (!(ends || (p.a <= s && e <= p.b && (s < e || s < p.b)))) return;
      const mine = p.depth * 2 + (ends ? 1 : 0);
      if (mine > score) { best = k; score = mine; }
    });
    if (best < 0) return [];
    const p = all[best];
    return [[best, !(p.head && s >= p.head[0] && e <= p.head[1])]];
  }
  // A piece's own drawing (its marked elements holding no other piece's), and with `whole` the pieces' inside it too.
  const own = (k) => [...field.target.querySelectorAll(`[style*="color:${hue(k)};"]`)].filter((n) => !n.querySelector('[style*="color:mfx"]'));
  const within = (k) => field.lights.flatMap((p, j) => (p.up === k ? [j, ...within(j)] : []));
  const drawnOf = (k, whole) => (whole ? [k, ...within(k)] : [k]).flatMap(own);
  // ---- Selecting in the drawing (Benjamin, 2026-12-03). The units one can select are the TeX tree's: a piece (a base
  // with scripts first alone, the ∑, then with them), the term it stands in (between + − = and the like, or a matrix's
  // & and \\), the sequence it is in (a numerator, a script, a group's inside, the whole TeX) and so on up. A click on
  // the drawing selects the smallest unit at that spot; a click on the same spot again (or anywhere inside the
  // selection) the next bigger one, so the selection is always one stretch of TeX and one region on screen; a click
  // elsewhere starts over (and past the whole equation, too). The pointer outlines what the next click selects;
  // Shift+↑ in the TeX grows the selection the same way and Shift+↓ gives back the one before. Selected symbols change
  // colour; one soft box goes behind them only when the selection is exactly one unit (a dragged range across pieces
  // is colour alone).
  const SEPARATOR = /^(?:[+\-=<>,;]|\\(?:pm|mp|le|ge|leq|geq|ne|neq|approx|equiv|sim|simeq|cong|propto|to|mapsto|rightarrow|leftarrow|Rightarrow|Leftarrow|iff|implies|in|notin|ni|subset|subseteq|supset|supseteq|cup|cap|lt|gt))$/;
  const trimmed = ([a, b]) => { const t = field.tex; while (a < b && /\s/.test(t[a])) a++; while (b > a && /\s/.test(t[b - 1])) b--; return [a, b]; };
  // The innermost piece whose drawing holds `node`, or -1.
  function markedOf(node) {
    if (!field || !field.lights || !node) return -1;
    for (let n = node.nodeType === 1 ? node : node.parentElement; n && n !== field.target; n = n.parentElement) {
      const m = HUE.exec(n.getAttribute("style") || "");
      if (m && field.lights[unhue(m[1])]) return unhue(m[1]);
    }
    return -1;
  }
  // The piece under the pointer: KaTeX's empty layout boxes (a fraction's or a limit's) lie over the glyphs, so what
  // is drawn there (a glyph, the fraction bar, a root's or a delimiter's picture) wins, the deepest piece among them.
  const isDrawn = (n) => (n.localName !== "span" ? !!n.closest("svg") : (!n.children.length && n.textContent.trim() !== "") || n.classList.contains("frac-line") || n.classList.contains("overline-line") || n.classList.contains("underline-line"));
  function pieceIndexAt(event) {
    if (!field || !field.lights || !event) return -1;
    if (!("clientX" in event)) return markedOf(event.target || event);
    let best = -1, drawn = false;
    for (const n of document.elementsFromPoint(event.clientX, event.clientY)) {
      if (!field.target.contains(n)) continue;
      const k = markedOf(n), here = isDrawn(n);
      if (k < 0) continue;
      if ((here && !drawn) || (here === drawn && (best < 0 || field.lights[k].depth > field.lights[best].depth))) { best = k; drawn = here; }
    }
    return best >= 0 ? best : markedOf(event.target);
  }
  // The term piece k stands in: its run of neighbours in the same sequence, up to a separator or a matrix's & and \\.
  function termOf(k) {
    const all = field.lights, p = all[k], t = field.tex;
    const kin = all.map((q, j) => j).filter((j) => all[j].seq === p.seq).sort((x, y) => all[x].a - all[y].a);
    const cut = (j) => SEPARATOR.test(t.slice(all[j].a, all[j].b).trim());
    const gap = (x, y) => /&|\\\\/.test(t.slice(all[x].b, all[y].a));
    let at = kin.indexOf(k), from = at, to = at;
    if (cut(k)) return [p.a, p.b];
    while (from > 0 && !cut(kin[from - 1]) && !gap(kin[from - 1], kin[from])) from--;
    while (to < kin.length - 1 && !cut(kin[to + 1]) && !gap(kin[to], kin[to + 1])) to++;
    return [all[kin[from]].a, all[kin[to]].b];
  }
  // The units at piece k, smallest first, each holding the one before.
  function chainOf(k) {
    const all = field.lights, out = [];
    const push = (r) => {
      r = trimmed(r);
      const last = out[out.length - 1];
      if (r[0] >= r[1]) return;
      if (!last) { out.push(r); return; }
      if (r[0] <= last[0] && r[1] >= last[1] && (r[0] < last[0] || r[1] > last[1])) out.push(r);
    };
    if (all[k].head) push(all[k].head);
    for (let cur = k; cur >= 0; cur = all[cur].up) {
      const p = all[cur], sq = field.seqs[p.seq];
      if (p.head && cur !== k) push(p.head);
      push([p.a, p.b]);
      push(termOf(cur));
      push([sq.a, sq.b]);
    }
    push([0, field.tex.length]);
    return out;
  }
  // What a click on piece k selects now: the unit after the selection in its chain, else (and past the top) its first.
  function nextAt(k) {
    const chain = chainOf(k), s = field.area.selectionStart, e = field.area.selectionEnd;
    const at = chain.findIndex(([a, b]) => a === s && b === e);
    return at >= 0 && at < chain.length - 1 ? chain[at + 1] : chain[0];
  }
  // Is the TeX from s to e exactly one unit? (Each unit holding position s is in the chain of the innermost piece there.)
  function isUnit(s, e) {
    if (!field.lights || s >= e) return false;
    let best = -1;
    field.lights.forEach((p, k) => { if (p.a <= s && s < p.b && (best < 0 || p.depth > field.lights[best].depth)) best = k; });
    return best >= 0 && chainOf(best).some(([a, b]) => a === s && b === e);
  }
  // Selects the TeX from a to b in the field; `grow`: keep the selection before it, for Shift+↓.
  function selectTex([a, b], grow) {
    const { area } = field, was = [area.selectionStart, area.selectionEnd];
    field.grown = grow && !(was[0] === a && was[1] === b) ? [...(field.grown && field.grownTo && field.grownTo[0] === was[0] && field.grownTo[1] === was[1] ? field.grown : []), was] : [];
    field.grownTo = [a, b];
    area.setSelectionRange(a, b);
    light();
  }
  // Shift+↑: the next bigger unit around the selection (or at the cursor); Shift+↓: back to the one before.
  function growTex(up) {
    const { area } = field, s = area.selectionStart, e = area.selectionEnd;
    if (!up) {
      const back = field.grownTo && field.grownTo[0] === s && field.grownTo[1] === e && field.grown && field.grown.pop();
      if (back) { field.grownTo = back; area.setSelectionRange(back[0], back[1]); light(); }
      return;
    }
    if (!field.lights) return;
    let best = -1;
    field.lights.forEach((p, k) => { if (p.a <= s && e <= p.b && (s < p.b || s === e) && (best < 0 || p.depth > field.lights[best].depth)) best = k; });
    if (best < 0) { selectTex([0, field.tex.length], true); return; }
    const next = chainOf(best).find(([a, b]) => a <= s && b >= e && (a < s || b > e));
    if (next) selectTex(next, true);
  }
  // The drawn elements of the TeX from s to e (as lit), and the box around them on the screen.
  const drawnFor = (s, e) => litFor(s, e).flatMap(([k, whole]) => drawnOf(k, whole));
  function boxAround(nodes) {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const n of nodes) {
      const q = n.getBoundingClientRect();
      if (!q.width || !q.height) continue;
      l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom);
    }
    return r > l ? { left: l, top: t, width: r - l, height: b - t } : null;
  }
  function placeMark(el, rect, pad) {
    el.hidden = !rect;
    if (rect) Object.assign(el.style, { left: rect.left - pad + "px", top: rect.top - pad + "px", width: rect.width + 2 * pad + "px", height: rect.height + 2 * pad + "px" });
  }
  // The pieces lit at the TeX's selection: their colour, and one box when the selection is one unit.
  function light() {
    if (!field) return;
    field.target.querySelectorAll(".mf-lit").forEach((n) => n.classList.remove("mf-lit"));
    placeMark(field.litBox, null);
    // (A selected piece's field lights nothing until it is typed in.)
    if (!field.lights || (field.options.focus === false && document.activeElement !== field.area)) return;
    const s = field.area.selectionStart, e = field.area.selectionEnd, nodes = drawnFor(s, e);
    nodes.forEach((n) => n.classList.add("mf-lit"));
    if (isUnit(s, e)) placeMark(field.litBox, boxAround(nodes), 3);
  }
  // The thin outline around what the next click selects, and its TeX marked behind the field; null clears them.
  function hoverAt(k) {
    if (!field || !field.hoverBox) return;
    const next = k >= 0 && field.lights ? nextAt(k) : null;
    placeMark(field.hoverBox, next && boxAround(drawnFor(next[0], next[1])), 4);
    markTex(next);
  }
  const placeMarks = () => { if (field) { light(); if (field.lights && field.lights[field.hovered]) hoverAt(field.hovered); } };
  // The TeX from a to b marked behind the field's text (only while the TeX is good); null clears it.
  function markTex(range) {
    if (!field || !field.good) return;
    const { mirror, area } = field;
    mirror.replaceChildren();
    if (!range) return;
    const [a, b] = range;
    mirror.append(area.value.slice(0, a), h("mark", { className: "mf-mark-lit" }, area.value.slice(a, b)), area.value.slice(b));
  }
  // The TeX of the piece of the drawing at `node`: [a, b] (the base alone when pointed at, with scripts), or null.
  function pieceAt(event) {
    const k = pieceIndexAt(event), p = k >= 0 && field.lights[k];
    return p ? p.head || [p.a, p.b] : null;
  }

  // ---------------------------------------------------------------- what the field offers

  // Quick buttons: a template's # are its slots; the first takes what was chosen, the cursor goes there.
  const QUICK = [
    { name: "Fraction", show: "\\frac{a}{b}", insert: "\\frac{#}{#}" },
    { name: "Root", show: "\\sqrt{x}", insert: "\\sqrt{#}" },
    { name: "Superscript", show: "x^{n}", insert: "^{#}" },
    { name: "Subscript", show: "x_{n}", insert: "_{#}" },
    { name: "Sum", show: "\\textstyle\\sum", insert: "\\sum_{#}^{#}" },
    { name: "Integral", show: "\\textstyle\\int", insert: "\\int_{#}^{#}" },
    { name: "Greek letters", show: "\\alpha\\beta", menu: "greek" },
    { name: "Brackets that grow with what they hold", show: "(\\,)", menu: "brackets" },
    { name: "Matrix", show: "\\left(\\begin{smallmatrix}a&b\\\\c&d\\end{smallmatrix}\\right)", insert: "\\begin{pmatrix} # & b \\\\ c & d \\end{pmatrix}", first: "a" },
    { name: "Aligned lines: & marks where they line up, \\\\ ends a line", show: "\\begin{smallmatrix}a\\!\\!&=b\\\\&=c\\end{smallmatrix}", insert: "\\begin{aligned} # &= b \\\\ &= c \\end{aligned}", first: "a" },
  ];
  const MENUS = {
    greek: "alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega"
      .split(" ").map((n) => ({ name: n, show: "\\" + n, insert: "\\" + n + " " })),
    brackets: [["( )", "\\left( # \\right)"], ["[ ]", "\\left[ # \\right]"], ["{ }", "\\left\\{ # \\right\\}"], ["| |", "\\left| # \\right|"],
      ["‖ ‖", "\\left\\| # \\right\\|"], ["⟨ ⟩", "\\left\\langle # \\right\\rangle"], ["⌊ ⌋", "\\left\\lfloor # \\right\\rfloor"], ["⌈ ⌉", "\\left\\lceil # \\right\\rceil"]]
      .map(([name, insert]) => ({ name, show: insert.replace("#", "x"), insert })),
  };
  // The symbol search: what to insert, and the names and meanings it is found by.
  const SYMBOLS = `
\\int|integral antiderivative area
\\iint|double integral
\\oint|contour integral closed line integral
\\sum|sum sigma summation series
\\prod|product pi
\\lim_{#}|limit tends to
\\infty|infinity infinite
\\partial|partial derivative
\\nabla|nabla gradient del
\\frac{d#}{dx}|derivative d by dx
\\sqrt{#}|square root
\\sqrt[n]{#}|nth root cube root
\\frac{#}{#}|fraction divided over
\\binom{#}{#}|binomial choose
\\pm|plus or minus plus minus
\\mp|minus or plus
\\times|times multiply cross product
\\cdot|dot product multiply centre dot
\\div|divide division obelus
\\circ|compose composition ring degree
^\\circ|degrees angle
\\le|less than or equal leq at most
\\ge|greater than or equal geq at least
\\ne|not equal unequal different
\\approx|approximately about roughly
\\sim|similar tilde distributed as
\\simeq|similar or equal asymptotically
\\cong|congruent isomorphic
\\equiv|equivalent identical congruent modulo defined as
\\propto|proportional to
\\ll|much less than
\\gg|much greater than
\\in|in element of belongs to member
\\notin|not in not an element
\\subset|subset proper subset
\\subseteq|subset or equal
\\supset|superset
\\cup|union cup
\\cap|intersection cap
\\setminus|set minus difference without
\\emptyset|empty set
\\forall|for all every each
\\exists|exists there is some
\\nexists|does not exist there is no
\\neg|not negation
\\land|and logical and wedge
\\lor|or logical or vee
\\Rightarrow|implies then double arrow
\\Leftrightarrow|if and only if iff equivalent double arrow
\\implies|implies
\\iff|if and only if
\\to|to arrow tends maps right arrow
\\rightarrow|right arrow
\\leftarrow|left arrow gets
\\leftrightarrow|left right arrow both ways
\\mapsto|maps to function arrow
\\uparrow|up arrow
\\downarrow|down arrow
\\xrightarrow{#}|arrow with text over it
\\mathbb{R}|real numbers reals R
\\mathbb{N}|natural numbers naturals N
\\mathbb{Z}|integers whole numbers Z
\\mathbb{Q}|rational numbers rationals Q
\\mathbb{C}|complex numbers C
\\mathcal{#}|calligraphic script letter
\\mathbf{#}|bold vector matrix
\\boldsymbol{#}|bold symbol greek
\\mathrm{#}|upright roman
\\text{#}|text words in maths
\\operatorname{#}|operator name function name
\\ldots|dots ellipsis low dots
\\cdots|centre dots ellipsis
\\vdots|vertical dots
\\ddots|diagonal dots
\\hat{#}|hat estimate caret
\\bar{#}|bar mean average overline
\\overline{#}|overline long bar conjugate
\\underline{#}|underline
\\vec{#}|vector arrow over
\\dot{#}|dot time derivative
\\ddot{#}|double dot second derivative
\\tilde{#}|tilde wave
\\overbrace{#}^{#}|brace over
\\underbrace{#}_{#}|brace under
\\boxed{#}|box around boxed
\\cancel{#}|cancel strike out
\\langle|left angle bracket
\\rangle|right angle bracket
\\lfloor|floor left
\\rfloor|floor right
\\lceil|ceiling left
\\rceil|ceiling right
\\|#\\||norm double bar
|#||absolute value modulus bars
\\angle|angle
\\perp|perpendicular orthogonal bottom
\\parallel|parallel
\\triangle|triangle
\\star|star
\\ast|asterisk convolution
\\bullet|bullet
\\dagger|dagger adjoint
\\top|transpose top
\\ell|ell script l length
\\hbar|h bar planck reduced
\\Re|real part
\\Im|imaginary part
\\aleph|aleph cardinal
\\prime|prime
\\otimes|tensor product otimes
\\oplus|direct sum xor oplus
\\wedge|wedge exterior
\\vee|vee
\\mid|divides such that bar
\\nmid|does not divide
\\sin|sine
\\cos|cosine
\\tan|tangent
\\arcsin|arcsine inverse sine
\\log|logarithm log
\\ln|natural logarithm ln
\\exp|exponential exp
\\max|maximum
\\min|minimum
\\sup|supremum least upper bound
\\inf|infimum greatest lower bound
\\arg\\max|argmax
\\det|determinant
\\dim|dimension
\\gcd|greatest common divisor
\\mod|modulo mod
\\Pr|probability
\\mathbb{E}|expectation expected value
\\operatorname{Var}|variance
\\begin{cases} # & \\text{if } x > 0 \\\\ b & \\text{otherwise} \\end{cases}|cases piecewise brace conditions
\\begin{pmatrix} # & b \\\\ c & d \\end{pmatrix}|matrix round brackets
\\begin{bmatrix} # & b \\\\ c & d \\end{bmatrix}|matrix square brackets
\\begin{vmatrix} # & b \\\\ c & d \\end{vmatrix}|determinant bars matrix
\\begin{aligned} # &= b \\\\ &= c \\end{aligned}|aligned lines equations
\\quad|space wide gap
\\,|thin space
\\color{red}{#}|colour color red
`.trim().split("\n").map((line) => {
    const cut = line.lastIndexOf("|");
    const insert = line.slice(0, cut), names = line.slice(cut + 1);
    return { insert, names: names.toLowerCase(), cmd: insert.replace(/#/g, "").toLowerCase(), show: insert.replace(/#/g, "x") };
  });
  for (const letter of MENUS.greek) SYMBOLS.push({ insert: letter.insert.trim(), names: letter.name.toLowerCase() + " greek", cmd: letter.insert.trim().toLowerCase(), show: letter.show });

  function search(query) {
    const words = window.SlideFuzzy.words(query.replace(/^\\/, ""));
    if (!words.length) return [];
    return SYMBOLS.map((item) => ({ item, hit: window.SlideFuzzy.score(item, words, [["names", 1, true], ["cmd", 0.9, true]]) }))
      .filter((one) => one.hit).sort((a, b) => b.hit.score - a.hit.score).slice(0, 8).map((one) => one.item);
  }
  const rendered = (tex) => { try { return window.katex.renderToString(tex, { throwOnError: false }); } catch (error) { return ""; } };

  // ---------------------------------------------------------------- the field

  let field = null; // the one open: { box, area, ... }
  const keyIs = (event, action) => !!(window.SlideCore && window.SlideCore.keys.is(event, action));
  const keyName = (action) => (window.SlideCore && window.SlideCore.keys.label(action)) || "Tab";

  // Opens the field for TeX drawn into `target` (its children are the drawing).
  //   tex, display: what is there now; anchor: what it is placed under (default target)
  //   done(tex, how): the TeX to keep, how = "enter" | "escape" | "outside" | "left" | "right" (leaving by an arrow at an edge)
  //   chooseAll: the TeX chosen whole, so typing replaces it; caret: "start" | "end" (default)
  //   edges: true for inline maths in text (Backspace in an emptied piece takes it away; ← → stay in the field)
  //   focus: false leaves the keys where they are (maths in text selected whole: the small popup shown, the full editor
  //   once the keys go into the TeX, folded back by Esc); alive(): still wanted once KaTeX is there
  async function open(options) {
    await ready();
    if (options.alive && !options.alive()) return false;
    close("outside");
    const { target, display } = options;
    const before = [...target.childNodes].map((n) => n.cloneNode(true));
    const area = h("textarea", { className: "mf-tex", spellcheck: false, rows: 1, value: shownTex(options.tex), "aria-label": "The equation as TeX" });
    area.setAttribute("autocapitalize", "off");
    area.setAttribute("autocomplete", "off");
    const mirror = h("div", { className: "mf-mirror", "aria-hidden": "true" });
    const error = h("div", { className: "mf-error", hidden: true });
    error.setAttribute("role", "status");
    const find = h("input", { className: "mf-find", type: "search", placeholder: "Find a symbol: integral, approx, real numbers…", "aria-label": "Find a symbol by name or meaning" });
    const found = h("div", { className: "mf-found", hidden: true });
    found.setAttribute("role", "listbox");
    const tools = h("div", { className: "mf-tools" }, ...QUICK.map((q) => quickButton(q)), find);
    // Two sizes (Benjamin via RELAY, 2026-12-04): with the equation selected and the keys still in the text, a small
    // popup with its TeX and a quiet hint; the keys in the TeX (Tab, a click in it or on the drawing), the full editor:
    // quick buttons, the symbol search, On its own line. Esc there folds it back (fold).
    const typingHint = `Enter keeps it · Shift+Enter a new line · Esc ${options.focus === false ? "back to the text" : "keeps it"}`;
    const hint = h("div", { className: "mf-hint" });
    if (options.focus === false) {
      area.addEventListener("focus", () => setFull(true));
      area.addEventListener("blur", () => light());
    }
    // "On its own line": the equation inline, \( \), or a display line of its own, \[ \] (only for maths in text).
    let own = null;
    if (options.canSwitch) {
      const tick = h("input", { type: "checkbox", checked: !!options.display });
      own = h("label", { className: "mf-own", title: "On a line of its own, centred and larger, or in the line of text" }, tick, " On its own line");
      own.addEventListener("pointerdown", (event) => { if (event.target !== tick) event.preventDefault(); });
      tick.addEventListener("change", () => {
        if (!field) return;
        const typing = document.activeElement === tick && field.wasTyping;
        field.display = tick.checked;
        redraw();
        if (typing) field.area.focus();
      });
      tick.addEventListener("pointerdown", () => { if (field) field.wasTyping = document.activeElement === field.area; });
    }
    // A strip right above the equation, its TeX at the bottom next to the drawing (the drawing stays where it is).
    const box = h("div", { className: "edit-ui tb-pop maths-field", "aria-label": "Edit the equation" }, hint, tools, found, error, h("div", { className: "mf-edit" }, mirror, area), own);
    box.setAttribute("role", "dialog");
    const litBox = h("div", { className: "mf-unit", hidden: true }), hoverBox = h("div", { className: "mf-next", hidden: true });
    field = { box, area, mirror, error, find, found, options, before, target, display, good: true, picked: 0, litBox, hoverBox, hovered: -1, hint, typingHint, full: null };
    document.body.append(litBox, hoverBox);
    if (slidePeek) { slidePeek.peek.remove(); slidePeek = null; }
    document.body.append(box);
    setFull(options.focus !== false);
    area.addEventListener("input", () => redraw());
    area.addEventListener("keydown", areaKeys);
    area.addEventListener("keyup", light);
    area.addEventListener("pointerup", light);
    area.addEventListener("select", light);
    // Pointing at the drawing marks the piece's TeX; dragging across it (pressed on it: outside) selects the TeX from
    // the first piece to the one under the pointer.
    const hover = (event) => {
      if (!field || field.target !== target) return;
      const hit = pieceAt(event);
      if (field.dragFrom && event.buttons & 1) {
        if (hit && (hit[0] !== field.dragFrom[0] || hit[1] !== field.dragFrom[1])) {
          field.dragged = true;
          field.area.setSelectionRange(Math.min(field.dragFrom[0], hit[0]), Math.max(field.dragFrom[1], hit[1]));
          field.grown = [];
          light();
          hoverAt(-1);
        }
        return;
      }
      field.dragFrom = null;
      field.hovered = pieceIndexAt(event);
      hoverAt(field.hovered);
    };
    target.addEventListener("pointermove", hover);
    target.addEventListener("pointerup", () => { if (field) { field.dragFrom = null; if (field.hovered >= 0 && !field.dragged) hoverAt(field.hovered); field.dragged = false; } });
    target.addEventListener("pointerleave", () => { if (field && field.target === target) { field.hovered = -1; hoverAt(-1); } });
    area.addEventListener("scroll", () => { mirror.scrollTop = area.scrollTop; });
    find.addEventListener("input", () => showFound());
    find.addEventListener("focus", () => { if (field) field.sel = [area.selectionStart, area.selectionEnd]; });
    find.addEventListener("keydown", findKeys);
    window.addEventListener("pointerdown", outside, true);
    for (const type of ["mousedown", "click", "dblclick"]) window.addEventListener(type, swallow, true);
    window.addEventListener("keydown", pageKeys, true);
    window.addEventListener("resize", placeBox);
    window.addEventListener("scroll", placeMarks, true);
    window.addEventListener("resize", placeMarks);
    // The floating toolbar is placed after the selection changes, often after this: the box steps aside again then.
    const float = document.querySelector(".edit-float");
    if (float && window.MutationObserver) { field.watch = new MutationObserver(() => placeBox()); field.watch.observe(float, { attributes: true, attributeFilter: ["style", "hidden"] }); }
    redraw();
    placeBox();
    if (options.focus === false) return true;
    area.focus();
    if (options.chooseAll) area.select();
    else { const at = options.caret === "start" ? 0 : area.value.length; area.setSelectionRange(at, at); }
    return true;
  }
  // The small popup (the TeX and "Tab to edit") or the full editor. The floating toolbar and the row stay either way
  // (Benjamin via RELAY, 2026-12-04: they used to go while an equation was selected).
  function setFull(on) {
    if (!field || field.full === on) return;
    field.full = on;
    const tab = keyName("maths.tex");
    field.box.classList.toggle("mf-compact", !on);
    field.hint.textContent = on ? field.typingHint : `${tab} to edit`;
    field.box.setAttribute("aria-label", on ? "Edit the equation" : `The equation's TeX: ${tab} edits it`);
    document.documentElement.classList.toggle("maths-editing", on);
    if (!on) { closeMenu(); field.find.value = ""; field.found.hidden = true; }
    fitArea();
    placeBox();
  }
  // Esc in the full editor of a selected equation in text: folded back to the small popup, the equation still selected
  // and the keys back in the text (a second Esc there lets the equation go, as on any selected equation).
  function fold() {
    const me = picked;
    if (!field || !me || field.target !== me.wrap || !me.wrap.isConnected) { close("escape"); return; }
    setFull(false);
    me.live.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNode(me.wrap);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    light();
    placePick();
  }
  // The TeX in the field: each line of the equation (after \\) on a line of its own.
  const shownTex = (tex) => String(tex).replace(/\\\\ ?/g, "\\\\\n");
  // The TeX as the file keeps it: on one line (one space for each line break, so that KaTeX's error positions stay the field's).
  const keptTex = (text) => text.replace(/\n/g, " ");
  const same = (a, b) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

  function quickButton(q) {
    const b = h("button", { type: "button", className: "mf-quick", title: q.name + (q.menu ? "" : " (inserted at the cursor)"), "aria-label": q.name });
    b.innerHTML = rendered(q.show);
    b.addEventListener("pointerdown", (event) => event.preventDefault()); // the TeX keeps its cursor and selection
    b.addEventListener("click", () => (q.menu ? openMenu(b, MENUS[q.menu]) : insert(q.insert, q.first)));
    return b;
  }
  function openMenu(from, items) {
    closeMenu();
    const menu = h("div", { className: "mf-menu" }, ...items.map((item) => {
      const b = h("button", { type: "button", title: item.insert.replace(/#/g, "…"), "aria-label": item.name });
      b.innerHTML = rendered(item.show);
      b.addEventListener("pointerdown", (event) => event.preventDefault());
      b.addEventListener("click", () => { closeMenu(); insert(item.insert); });
      return b;
    }));
    field.menu = menu;
    field.box.append(menu);
    const r = from.getBoundingClientRect(), outer = field.box.getBoundingClientRect();
    menu.style.left = Math.max(0, Math.min(r.left - outer.left, outer.width - menu.offsetWidth)) + "px";
    menu.style.top = r.bottom - outer.top + 4 + "px";
    window.SlideCore.opened(from, menu); // (its button pressed while it is open)
    menu.querySelector("button").focus();
    menu.addEventListener("keydown", (event) => {
      const all = [...menu.querySelectorAll("button")], k = all.indexOf(document.activeElement);
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(); field.area.focus(); }
      const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 6, ArrowUp: -6 }[event.key];
      if (by) { event.preventDefault(); all[Math.max(0, Math.min(all.length - 1, k + by))].focus(); }
    });
  }
  function closeMenu() { if (field && field.menu) { field.menu.remove(); field.menu = null; } }

  // Inserts a template at the TeX's cursor: what is chosen goes into its first slot (#), the cursor after it.
  function insert(template, first) {
    const area = field.area;
    const from = area.selectionStart, to = area.selectionEnd, chosen = area.value.slice(from, to);
    const slots = template.split("#");
    const fill = chosen || first || "";
    const text = slots.length > 1 ? slots[0] + fill + slots.slice(1).join("") : template;
    area.focus();
    area.setSelectionRange(from, to);
    if (!document.execCommand("insertText", false, text)) area.setRangeText(text, from, to, "end");
    if (slots.length > 1) {
      const start = from + slots[0].length;
      // With something chosen (or a first letter given), it is chosen again, to type over; else the cursor waits in the first slot.
      if (fill) area.setSelectionRange(chosen ? start + fill.length : start, start + fill.length); else area.setSelectionRange(start, start);
      if (chosen) { const next = nextSlot(area.value, start + fill.length); if (next >= 0) area.setSelectionRange(next, next); }
    }
    redraw();
  }
  // The next empty slot, { }, after `from`.
  function nextSlot(text, from) {
    const k = text.indexOf("{}", from);
    return k >= 0 ? k + 1 : -1;
  }

  function redraw() {
    const { area, target, display, error, mirror } = field; // (display: as the switch says now)
    const tex = keptTex(area.value);
    const made = tex.trim() ? draw(target, tex, display) : (target.replaceChildren(h("span", { className: "mf-empty" }, display ? "Type an equation" : "x")), true);
    field.good = made === true;
    field.lights = null;
    field.hovered = -1;
    placeMark(field.hoverBox, null);
    if (field.good && tex.trim()) {
      // Marked at every depth, or else only the outermost pieces, or else drawn plain (unlit).
      for (const lit of [lightTex(tex), lightTex(tex, true)]) {
        if (lit && draw(target, lit.marked, display, tex) === true) { field.lights = lit.pieces; field.seqs = lit.seqs; field.tex = tex; break; }
      }
      if (!field.lights) draw(target, tex, display);
    }
    target.classList.toggle("maths-stale", !field.good);
    error.hidden = field.good;
    mirror.replaceChildren();
    if (!field.good) {
      error.textContent = made.message;
      // The culprit underlined: the field's text drawn again behind it, the bad part marked.
      const at = made.at >= 0 ? Math.min(made.at, area.value.length) : -1;
      if (at >= 0) {
        // (Positions count the TeX as kept; the field's line breaks stand where spaces were, one for one.)
        const end = Math.min(area.value.length, at + Math.max(1, made.length));
        mirror.append(area.value.slice(0, at), h("mark", {}, area.value.slice(at, end) || " "), area.value.slice(end));
      }
    }
    fitArea();
    if (window.SlideShapes && target.closest && target.closest("section")) window.SlideShapes.fit(target.closest("section"));
    if (field.options.redrawn) field.options.redrawn();
    light();
    placeBox();
  }

  // The whole TeX shown (Benjamin, 2026-12-04: the small popup cut a long equation off): the small popup as wide as its
  // longest line, up to about the slide's width (and the window's), long code wrapped over lines, never clipped or
  // scrolled sideways; the field as tall as its lines (up to 8 in the full editor, then it scrolls; all in the small one).
  let ruler = null;
  function fitArea() {
    if (!field) return;
    const { box, area } = field;
    if (field.full === false) {
      const s = getComputedStyle(area);
      ruler = ruler || document.createElement("canvas").getContext("2d");
      ruler.font = `${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      const longest = Math.max(0, ...area.value.split("\n").map((line) => ruler.measureText(line).width));
      const slide = document.querySelector(".reveal .slides"), sw = slide ? slide.getBoundingClientRect().width : 0;
      const cap = Math.max(200, Math.min(sw > 200 ? sw : 1280, innerWidth - 16));
      // (the field's padding and border, the box's padding, a little room for the caret)
      const extra = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) + parseFloat(s.borderLeftWidth) + parseFloat(s.borderRightWidth) + 14 + 6;
      box.style.width = Math.round(Math.max(160, Math.min(cap, longest + extra))) + "px";
      box.style.maxWidth = cap + "px";
    } else {
      box.style.width = "";
      box.style.maxWidth = "";
    }
    area.rows = 1;
    area.style.height = "auto";
    const line = parseFloat(getComputedStyle(area).lineHeight) || 20;
    const most = field.full === false ? Infinity : line * 8 + 16;
    area.style.height = Math.ceil(Math.min(area.scrollHeight + 2, most)) + "px";
  }
  // Right above what it edits, or under it when there is no room; inside the window.
  function placeBox() {
    if (!field) return;
    const { box } = field;
    const r = (field.options.anchor || field.target).getBoundingClientRect();
    const width = box.offsetWidth, height = box.offsetHeight, gap = field.options.gap || 8;
    const left = Math.max(8, Math.min(r.left, innerWidth - width - 8));
    // Above it, else under it; clear of the floating toolbar, which stays beside a selected equation now.
    const float = document.querySelector(".edit-float:not([hidden])"), seen = float && float.getBoundingClientRect(), f = seen && seen.width ? seen : null;
    const clear = (top) => !f || top + height <= f.top || top >= f.bottom || left + width <= f.left || left >= f.right;
    const room = (top) => top >= 8 && top + height <= innerHeight - 8;
    const spots = [r.top - height - gap, r.bottom + gap, ...(f ? [f.top - height - 6, f.bottom + 6] : [])];
    const top = spots.find((t) => room(t) && clear(t)) ?? spots.find(room) ?? spots[0];
    box.style.left = Math.round(left) + "px";
    box.style.top = Math.round(Math.max(8, Math.min(top, innerHeight - height - 8))) + "px";
  }

  function showFound() {
    const { find, found } = field;
    const hits = search(find.value);
    field.hits = hits;
    field.picked = 0;
    found.hidden = !hits.length;
    found.replaceChildren(...hits.map((item, k) => {
      const b = h("button", { type: "button", className: "mf-hit" + (k === 0 ? " on" : "") });
      const glyph = h("span", { className: "mf-glyph" });
      glyph.innerHTML = rendered(item.show);
      b.append(glyph, h("code", {}, item.insert.replace(/#/g, "…")), h("small", {}, item.names.split(" ").slice(0, 4).join(" ")));
      b.setAttribute("role", "option");
      b.addEventListener("pointerdown", (event) => event.preventDefault());
      b.addEventListener("click", () => take(k));
      return b;
    }));
    if (!hits.length && find.value.trim()) found.hidden = true;
    placeBox();
  }
  function take(k) {
    const item = field.hits && field.hits[k];
    if (!item) return;
    field.find.value = "";
    field.found.hidden = true;
    field.area.focus();
    if (field.sel) field.area.setSelectionRange(field.sel[0], field.sel[1]);
    insert(item.insert + (/^\\[a-zA-Z]+$/.test(item.insert) ? " " : ""));
  }
  function findKeys(event) {
    event.stopPropagation();
    const { found } = field;
    const all = [...found.querySelectorAll(".mf-hit")];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      field.picked = Math.max(0, Math.min(all.length - 1, field.picked + (event.key === "ArrowDown" ? 1 : -1)));
      all.forEach((b, k) => b.classList.toggle("on", k === field.picked));
    } else if (event.key === "Enter") {
      event.preventDefault();
      take(field.picked);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (field.find.value) { field.find.value = ""; showFound(); }
      field.area.focus();
      if (field.sel) field.area.setSelectionRange(field.sel[0], field.sel[1]);
    }
  }

  function areaKeys(event) {
    const area = field.area;
    if (event.isComposing) return;
    const keys = window.SlideCore && window.SlideCore.keys;
    const grow = keys && keys.is(event, "maths.grow"), shrink = !grow && keys && keys.is(event, "maths.shrink");
    if ((grow || shrink) && field.lights) {
      // Shift+↑ grows the selection to the next bigger unit of the equation, Shift+↓ gives back the one before.
      event.preventDefault();
      growTex(grow);
      return;
    }
    if (event.key === "Enter" && event.shiftKey) {
      // A new line of the equation: \\ in TeX (shown on its own line here; the file keeps it on one).
      event.preventDefault();
      if (!document.execCommand("insertText", false, " \\\\\n")) area.setRangeText(" \\\\\n", area.selectionStart, area.selectionEnd, "end");
      redraw();
    } else if (event.key === "Enter") {
      event.preventDefault();
      close("enter");
    } else if (keyIs(event, "maths.tex")) {
      // Tab in the TeX does nothing for now: the keys stay here (Benjamin via RELAY, 2026-12-04; autocomplete, maybe, later).
      event.preventDefault();
      event.stopPropagation();
    } else if (field.options.edges && event.key === "Backspace" && !area.value) {
      // Backspace in an emptied piece of maths takes the piece away.
      event.preventDefault();
      close("left");
    }
  }
  // Keys meant for the field never reach the page behind it; Esc keeps and leaves, Ctrl+S keeps first.
  function pageKeys(event) {
    if (!field || !field.box.contains(event.target)) return;
    if (event.key === "Escape" && !event.defaultPrevented) {
      if (field.menu) { event.preventDefault(); event.stopPropagation(); closeMenu(); field.area.focus(); return; }
      if (event.target === field.find) return; // the search answers its own Esc
      event.preventDefault();
      event.stopPropagation();
      // A selected equation in text folds back to its small popup; any other field (the notes') keeps and leaves.
      if (field.options.focus === false) fold(); else close("escape");
      return;
    }
    if (window.SlideCore && window.SlideCore.keys.is(event, "editor.save")) close("enter");
  }
  // A press on the drawing being edited is the field's alone: its mousedown takes no focus, its click opens nothing.
  function swallow(event) {
    if (!field || !field.target.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
  }
  function outside(event) {
    if (!field || field.box.contains(event.target)) return;
    if (field.target.contains(event.target) || (field.options.anchor && field.options.anchor.contains(event.target))) {
      event.preventDefault();
      event.stopPropagation(); // (the editor's own press would select the equation again and open a new field)
      const hit = pieceAt(event), k = pieceIndexAt(event);
      field.area.focus();
      field.dragFrom = hit;
      field.dragged = false;
      if (k >= 0) selectTex(nextAt(k), true);
      return;
    }
    close("outside");
  }

  // Ends the field: the TeX goes to done(); with nothing changed, the drawing is put back as it was.
  function close(how) {
    if (!field) return;
    const now = field;
    field = null;
    window.removeEventListener("pointerdown", outside, true);
    for (const type of ["mousedown", "click", "dblclick"]) window.removeEventListener(type, swallow, true);
    window.removeEventListener("keydown", pageKeys, true);
    window.removeEventListener("resize", placeBox);
    window.removeEventListener("scroll", placeMarks, true);
    window.removeEventListener("resize", placeMarks);
    if (now.watch) now.watch.disconnect();
    now.box.remove();
    now.litBox.remove();
    now.hoverBox.remove();
    document.documentElement.classList.remove("maths-editing");
    now.target.classList.remove("maths-stale");
    const kept = keptTex(now.area.value), tex = same(kept, now.options.tex) ? now.options.tex : kept;
    if (tex === now.options.tex && !now.options.chooseAll && now.display === now.options.display) now.target.replaceChildren(...now.before);
    else if (!now.good && tex.trim()) {
      // Kept as typed though not valid: KaTeX draws it as its error (red), and the file keeps the TeX.
      const holder = document.createElement("span");
      window.katex.render(tex, holder, { displayMode: now.display, throwOnError: false });
      now.target.replaceChildren(...holder.childNodes);
    }
    now.options.done(tex, how, now.display);
  }

  // ---------------------------------------------------------------- the slide editor

  const editor = () => window.SlideEditor;

  // An equation of its own selected on the slide (an old <p>\[…\]</p>, Enter, the row's Edit TeX): it is a text box
  // holding one display equation now, so it is typed in as one, its equation selected and its TeX typed in; the file
  // says \[ \] once it is changed ($$…$$ too). `options.chooseAll`: the TeX chosen whole; `options.type: null`: the
  // equation only selected, its small popup shown (Enter on the line, as on any line of text).
  function openSelected(options = {}) {
    const host = editor() && editor().host;
    if (!host || !host.selected) return false;
    const el = host.inner(host.selected), shown = host.liveOf(el);
    if (!shown || !host.startText(shown)) return false;
    const type = options.type === null ? null : options.chooseAll ? "all" : "end";
    if (whole(el) || shown.querySelector(".katex, .katex-display, .katex-error")) pickIn(shown, null, type);
    return true;
  }

  // A text being typed in (editor.js, startText): its maths is one piece each, and $…$ types maths.
  let typed = null; // { live }
  // (Also a text of the notes being written, manuscript.js: `draw` draws TeX that is still text, once KaTeX is there.)
  function typing(live, draw) {
    typed = { live, last: null };
    const pieces = () => { for (const one of live.querySelectorAll(".katex-display, .katex, .katex-error")) if (!inside(one.parentNode)) one.contentEditable = "false"; };
    pieces();
    if (draw && /\\\(|\\\[|\$\$/.test(live.textContent)) {
      ready().then(() => {
        if (typed.live !== live) return;
        const range = caret(), mark = range && live.contains(range.startContainer) ? document.createTextNode("") : null;
        if (mark) range.insertNode(mark);
        try { window.renderMathInElement(live, { throwOnError: false, delimiters: [{ left: "$$", right: "$$", display: true }, { left: "\\[", right: "\\]", display: true }, { left: "\\(", right: "\\)", display: false }] }); } catch (error) { /* half typed */ }
        pieces();
        if (mark && mark.isConnected) { placeAt(mark, 0); }
      });
    }
  }
  // The text being typed in now: the slide's (editor.js) or a note's, while it has the keys.
  const typingNow = () => (typed && typed.live.isConnected && typed.live.isContentEditable && document.activeElement === typed.live ? typed.live : null);
  const caret = () => { const s = getSelection(); return s.rangeCount ? s.getRangeAt(0) : null; };

  // ---- inline maths opened as its $…$ in the text (Obsidian, Typora)
  let src = null; // { span, live, preview, good }: the one open
  // A piece of inline maths in typed text opened in place as its $…$: plain characters, the drawing small above.
  // where: "start" (the cursor just after the opening $), "end" (just before the closing one), "all" (the TeX chosen).
  function openSource(piece, where) {
    const live = typingNow();
    if (!live || !piece) return;
    closeSource();
    const wrap = piece.parentNode && piece.parentNode.localName === "span" && piece.parentNode.childNodes.length === 1 && piece.parentNode !== live ? piece.parentNode : piece;
    const tex = (texOf(piece) || "\\(\\)").slice(2, -2);
    const span = h("span", { className: "mf-source", spellcheck: false }, "$" + tex + "$");
    wrap.replaceWith(span);
    const preview = h("div", { className: "edit-ui mf-preview", "aria-hidden": "true" }, h("div", { className: "mf-drawn" }), h("div", { className: "mf-error", hidden: true }));
    document.body.append(preview);
    document.documentElement.classList.add("maths-source"); // (the floating toolbar steps aside for the drawing above)
    src = { span, live, preview, good: true };
    const text = span.firstChild, range = document.createRange();
    if (where === "all") { range.setStart(text, 1); range.setEnd(text, text.length - 1); }
    else range.setStart(text, where === "start" ? 1 : text.length - 1);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    showSource();
  }
  // The small drawing above the $…$ being typed: drawn anew at every key; not valid, the last good one dimmed and the error said.
  function showSource() {
    if (!src) return;
    if (!src.span.isConnected) { dropSource(); return; }
    const { span, preview } = src, drawn = preview.firstChild, error = preview.lastChild;
    const parts = dollars(span.textContent.replace(/​/g, ""));
    const one = parts.length === 1 && parts[0].tex !== undefined ? parts[0] : null;
    const made = one ? draw(drawn, one.tex, false) : { message: parts.some((p) => p.tex !== undefined) ? "This is more than one piece of maths now: each is drawn when the cursor leaves." : "Not maths now: it needs a $ at each end, with no space inside them." };
    src.good = made === true;
    drawn.classList.toggle("maths-stale", !src.good);
    if (!src.good && !drawn.childNodes.length) drawn.textContent = " ";
    error.hidden = src.good;
    if (!src.good) error.textContent = made.message;
    const r = span.getBoundingClientRect(), width = preview.offsetWidth, height = preview.offsetHeight;
    let top = r.top - height - 6;
    if (top < 8) top = r.bottom + 6;
    preview.style.left = Math.round(Math.max(8, Math.min(r.left + r.width / 2 - width / 2, innerWidth - width - 8))) + "px";
    preview.style.top = Math.round(top) + "px";
  }
  function dropSource() {
    if (!src) return;
    src.preview.remove();
    src = null;
    document.documentElement.classList.remove("maths-source");
  }
  // The $…$ drawn again (by Pandoc's rule: what is no longer maths stays text). `caret`: put after it (Esc, Enter, an arrow out) or before it.
  function closeSource(caret) {
    if (!src) return;
    const { span, live } = src;
    dropSource();
    if (!span.isConnected) return;
    const text = span.textContent.replace(/​/g, "");
    const made = dollars(text).map((p) => (p.tex !== undefined ? atom(p.tex, p.display) : document.createTextNode(p.text)));
    if (!made.length) made.push(document.createTextNode(""));
    span.replaceWith(...made);
    if (caret === "after") placeAfter(made[made.length - 1]);
    else if (caret === "before") {
      const mark = document.createTextNode("​");
      made[0].before(mark);
      placeAt(mark, 1);
    }
    if (live.isConnected) live.dispatchEvent(new Event("input", { bubbles: true }));
  }
  // Where the cursor is in the open $…$: { at, length } or null when it is outside it.
  function inSource() {
    const range = caret();
    if (!src || !range || !src.span.isConnected || !src.span.contains(range.startContainer) || !src.span.contains(range.endContainer)) return null;
    const before = document.createRange();
    before.selectNodeContents(src.span);
    before.setEnd(range.startContainer, range.startOffset);
    return { at: before.toString().length, length: src.span.textContent.length, collapsed: range.collapsed };
  }
  // Keys in the open $…$: Esc and Enter leave it drawn, the cursor after it; an arrow at its edge leaves it on that side.
  function sourceKeys(event) {
    const here = inSource();
    if (!here) return false;
    const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    const leave = (side) => { event.preventDefault(); event.stopImmediatePropagation(); closeSource(side); };
    if (event.key === "Escape" || (event.key === "Enter" && plainKey)) { leave("after"); return true; }
    if (plainKey && here.collapsed && event.key === "ArrowRight" && here.at >= here.length) { leave("after"); return true; }
    if (plainKey && here.collapsed && event.key === "ArrowLeft" && here.at <= 0) { leave("before"); return true; }
    return false;
  }

  // A piece of maths in typed text, opened in the field; afterwards the cursor is beside it and typing goes on.
  // Inline maths opens in the text instead (openSource); this is the strip, for displayed maths.
  function openAtom(piece, where) {
    const live = typingNow();
    if (!live || !piece) return;
    const wrap = piece.parentNode && piece.parentNode.localName === "span" && piece.parentNode.childNodes.length === 1 ? piece.parentNode : piece;
    const text = texOf(piece) || "\\(\\)";
    const display = text.startsWith("\\[");
    if (!display && sourceWay()) { openSource(piece, where); return; }
    unpick();
    const target = h("span", { className: "mf-target" });
    target.contentEditable = "false";
    wrap.replaceWith(target);
    target.append(piece);
    const tex = text.slice(2, -2);
    open({
      target, tex, display, edges: true, canSwitch: true, caret: where === "start" ? "start" : "end", chooseAll: where === "all",
      redrawn: () => { live.dispatchEvent(new Event("input", { bubbles: true })); },
      done(now, how, shown) {
        let made = null;
        if (now.trim()) { made = atom(now, shown); target.replaceWith(made); }
        live.focus({ preventScroll: true });
        // The cursor beside the piece (before it when left by ←), or where it was when it went.
        if (made && how !== "left") { placeAfter(made); return; }
        const mark = document.createTextNode("​");
        if (made) made.before(mark); else target.replaceWith(mark);
        placeAt(mark, 1);
        live.dispatchEvent(new Event("input", { bubbles: true }));
      },
    });
  }

  // The piece of maths right beside the cursor (before it, or after it), or null.
  function beside(range, after) {
    if (!range || !range.collapsed) return null;
    let node = range.startContainer, offset = range.startOffset;
    if (node.nodeType === 3) {
      // (The zero-width space that holds a cursor beside maths is not a character to step over.)
      if ((after ? node.data.slice(offset) : node.data.slice(0, offset)).replace(/​/g, "")) return null;
      node = after ? node.nextSibling || climb(node, after) : node.previousSibling || climb(node, after);
    } else {
      node = after ? node.childNodes[offset] || climb(node, after, true) : node.childNodes[offset - 1] || climb(node, after, true);
    }
    while (node && node.nodeType === 3 && !node.data.replace(/​/g, "")) node = after ? node.nextSibling : node.previousSibling;
    if (!node || node.nodeType !== 1) return null;
    if (node.classList.contains("katex") || node.classList.contains("katex-display") || node.classList.contains("katex-error")) return node;
    // KaTeX's output in its plain span (auto-render's), or a piece we made.
    const only = node.localName === "span" && node.firstElementChild && node.childNodes.length === 1 ? node.firstElementChild : null;
    return only && (only.classList.contains("katex") || only.classList.contains("katex-display") || only.classList.contains("katex-error")) ? only : null;
  }
  function climb(node, after, self) {
    const live = typingNow();
    let at = self ? node : node.parentNode;
    while (at && at !== live) {
      const next = after ? at.nextSibling : at.previousSibling;
      if (next) return next;
      at = at.parentNode;
    }
    return null;
  }

  // Keys while typing. By default (RELAY for Benjamin, 2026-12-03) an arrow passing a piece of maths selects it whole,
  // its TeX shown above it (pick); Backspace or Delete selects it first, and a second press deletes it; Tab edits it
  // in the strip; Esc unselects it, the cursor after it. With editor.maths.inline-source the arrow, Backspace
  // or Delete opens it as its $…$ instead.
  function typingKeys(event) {
    if (src && !event.isComposing && sourceKeys(event)) return;
    const live = typingNow();
    const mine = picked && field && field.target === picked.wrap;
    if (!live || (field && !mine) || event.isComposing || !live.contains(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (picked && live.contains(picked.wrap)) {
      const stop = () => { event.preventDefault(); event.stopImmediatePropagation(); };
      // Tab (keys.maths.tex) types in its TeX (Benjamin via RELAY, 2026-12-03: it was Enter or F2). Enter lets the
      // equation go, the cursor after it, and then starts a new line there as anywhere in text.
      if (keyIs(event, "maths.tex")) { stop(); typeInField(); return; }
      if (event.key === "Enter") { unpick("right"); return; }
      if (event.key === "Escape" || event.key === "ArrowRight" || event.key === "ArrowDown") { stop(); unpick("right"); return; }
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") { stop(); unpick("left"); return; }
      return; // (Backspace, Delete and typing act on the selection: the equation goes)
    }
    if (event.shiftKey) return;
    const into = { ArrowLeft: [false, "end"], Backspace: [false, "end"], ArrowRight: [true, "start"], Delete: [true, "start"] }[event.key];
    if (!into) return;
    const piece = beside(caret(), into[0]);
    if (!piece || !live.contains(piece)) return;
    event.preventDefault();
    event.stopPropagation();
    if (sourceWay() && !piece.classList.contains("katex-display")) openAtom(piece, into[1]); else pick(piece);
  }
  // A click on a piece of maths while typing selects it whole (with the old way, opens it); a double click edits it.
  function typingClick(event) {
    const live = typingNow();
    if (!live || event.button !== 0) return;
    // A click on the selected piece (a second click) types in its TeX.
    // (The field's own click handler, outside(), then chooses the TeX of the piece clicked.)
    if (picked && picked.wrap.contains(event.target)) { event.preventDefault(); typeInField(); return; }
    if (field && !(picked && field.target === picked.wrap)) return;
    if (src && src.span.contains(event.target)) return; // (in the open $…$ a click places the cursor, as in any text)
    const piece = atomOf(event.target);
    if (!piece || !live.contains(piece)) return;
    event.preventDefault();
    event.stopPropagation();
    if (sourceWay()) { openAtom(piece, "end"); return; }
    pick(piece);
  }

  // ---- a piece of maths in typed text selected whole (RELAY for Benjamin, 2026-12-03): the browser's selection
  // around it (painted clear, so the glyphs are not blocked in blue), a box drawn over it (on the page, never in the
  // text), and a small popup above it at once with its TeX and "Tab to edit", while the keys stay in the text: ← → go
  // on, Tab or a click types in the TeX and the full editor opens (quick buttons, search, On its own line), Esc there
  // folds it back with the piece still selected (Benjamin via RELAY, 2026-12-04).
  // Nothing moves. The piece stands in a span (.mf-target) while it is selected; the text gets it back as it was.
  let picked = null; // { piece, wrap (the .mf-target in the text), live, box }
  const sourceWay = () => !!(window.SlideCore && window.SlideCore.pref("editor.maths.inline-source", false) === true);
  const wrapOf = (piece) => (piece.parentNode && piece.parentNode.localName === "span" && piece.parentNode.childNodes.length === 1 && piece.parentNode !== typingNow() ? piece.parentNode : piece);
  const katexIn = (node) => (node.nodeType === 1 && node.matches(".katex-display, .katex, .katex-error") ? node : node.nodeType === 1 ? node.querySelector(".katex-display, .katex, .katex-error") : null);
  function pick(piece) {
    const live = typingNow();
    if (!live) return;
    unpick();
    const inner = wrapOf(piece), text = texOf(piece) || "\\(\\)";
    const display = text.startsWith("\\[");
    const tex = text.slice(2, -2);
    const target = h("span", { className: "mf-target mf-picking" });
    target.contentEditable = "false";
    inner.replaceWith(target);
    target.append(inner);
    const range = document.createRange();
    range.selectNode(target);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    const box = h("div", { className: "edit-ui mf-picked" });
    document.body.append(box);
    const me = { piece, wrap: target, live, box, tex, display };
    picked = me;
    placePick();
    me.opened = open({
      target, tex, display, edges: true, focus: false, caret: "end", canSwitch: true,
      alive: () => picked === me && target.isConnected,
      redrawn: () => { if (field && (!same(keptTex(field.area.value), tex) || field.display !== display)) live.dispatchEvent(new Event("input", { bubbles: true })); placePick(); },
      done(now, how, shown) { leftPick(me, now, how, shown === undefined ? display : shown); },
    });
    return me;
  }
  // The field of a selected piece ended (by its own keys, or unpick): the piece back in the text, as it was or as
  // typed now; the cursor beside it, or the piece selected again (Esc in the field).
  function leftPick(me, now, how, display = me.display) {
    if (picked === me) { picked = null; me.box.remove(); }
    const { wrap: target, live } = me;
    if (!target.isConnected) return; // (typed over, or deleted)
    const changed = !same(now, me.tex) || display !== me.display;
    let made;
    if (!now.trim()) target.replaceWith(made = document.createTextNode("​"));
    else if (changed || !target.firstChild) target.replaceWith(made = atom(now, display));
    else { made = target.firstChild; target.replaceWith(...target.childNodes); }
    if (changed) live.dispatchEvent(new Event("input", { bubbles: true }));
    if (how === "pick" || how === "outside") return; // (the cursor is where the click or the selection put it)
    live.focus({ preventScroll: true });
    if (made.nodeType === 3) { placeAt(made, made.length); return; }
    if (how === "escape") { const again = katexIn(made); if (again) { pick(again); return; } }
    if (how === "left") placeBefore(made); else placeAfter(made);
  }
  // Tab or a click on the selected piece: the keys go to its TeX, the cursor at its end (`all`: the TeX chosen whole).
  function typeInField(all) {
    if (!picked || !field || field.target !== picked.wrap) return;
    const area = field.area;
    area.focus();
    if (all) area.select(); else area.setSelectionRange(area.value.length, area.value.length);
    light();
  }
  // The maths in a text that just started being typed in, selected whole with its field open (`type`: the keys in its
  // TeX, chosen whole, as a new equation's example). editor.js: Insert → Equation's new text box, an old equation of
  // its own opened by Enter or a click on its drawing (`at`: the node clicked; null takes the first piece).
  async function pickIn(live, at, type) {
    const piece = at ? atomOf(at) : live.querySelector(".katex-display, .katex, .katex-error");
    if (!piece || !live.contains(piece) || typingNow() !== live) return false;
    // (Preferences → inline-source: a click on inline maths opens it as its $…$, the TeX chosen.)
    if (at && sourceWay() && !piece.classList.contains("katex-display") && !(piece.parentNode && piece.parentNode.dataset && piece.parentNode.dataset.display === "")) { openSource(piece, "all"); return true; }
    const me = pick(piece);
    if (!me || !type) return true;
    await me.opened;
    if (picked === me) typeInField(type === "all");
    return true;
  }
  function placePick() {
    if (!picked) return;
    const r = picked.wrap.getBoundingClientRect();
    Object.assign(picked.box.style, { left: r.left - 2 + "px", top: r.top - 2 + "px", width: r.width + 4 + "px", height: r.height + 4 + "px" });
  }
  // The piece let go; side "left" or "right" puts the cursor before or after it, "pick" leaves the cursor alone.
  function unpick(side = "pick") {
    if (!picked) return false;
    const me = picked;
    if (field && field.target === me.wrap) close(side);
    else leftPick(me, me.tex, side);
    return true;
  }
  // Is the browser's selection still exactly the picked piece?
  function stillPicked() {
    if (!picked || !picked.wrap.isConnected) return false;
    const range = caret(), parent = picked.wrap.parentNode;
    if (!range || range.collapsed || range.startContainer !== parent || range.endContainer !== parent) return false;
    const k = [...parent.childNodes].indexOf(picked.wrap);
    return range.startOffset === k && range.endOffset === k + 1;
  }
  // The cursor right before a piece: at the end of the text before it (a cursor between two elements has no height,
  // so the browser draws none: RELAY for Benjamin, 2026-12-03), a zero-width text made there when there is none.
  function placeBefore(node) {
    let prev = node.previousSibling;
    if (!prev || prev.nodeType !== 3) { prev = document.createTextNode("​"); node.before(prev); }
    placeAt(prev, prev.length);
  }

  // What is typed in text beside maths (a $ is only a $: the dollars that typed maths are gone, Benjamin via RELAY,
  // 2026-12-03).
  function typingInput(event) {
    const live = typingNow();
    if (!event.isTrusted || !live || field || !live.contains(event.target)) return;
    if (src) { if (inSource()) { showSource(); return; } closeSource(); } // (a $ in the open $…$ is a character: it is read when the cursor leaves)
    const range = caret();
    if (!range || !range.collapsed) return;
    // A space typed right after maths is a no-break space to the browser; once a word follows, a plain one (as anywhere else in text).
    const here = range.startContainer, prev = here.previousSibling;
    if (here.nodeType === 3 && prev && prev.nodeType === 1 && (atomOf(prev) || prev.querySelector(".katex, .katex-error"))) {
      const fixed = here.data.replace(/(?<![\s ]) (?=[^\s ])/g, " ");
      if (fixed !== here.data) { const at = range.startOffset; here.data = fixed; placeAt(here, at); }
    }
  }
  function placeAt(node, offset) { const r = document.createRange(); r.setStart(node, offset); getSelection().removeAllRanges(); getSelection().addRange(r); }
  function placeAfter(node) {
    // A text after the maths for the cursor to stand in (an empty one is not a place a browser keeps).
    let next = node.nextSibling;
    if (!next || next.nodeType !== 3) { next = document.createTextNode("\u200b"); node.after(next); next.zero = true; }
    const r = document.createRange();
    r.setStart(next, next.zero ? 1 : 0);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
    const live = typingNow();
    if (live) live.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // Track 1's interim "equation at the cursor", now a piece of maths opened in the field (the chosen words its TeX).
  // `display`: an equation on a line of its own (the slide notes' Display maths), in a new paragraph.
  // (here: the cursor already stands on a line of its own, made by the caller: no new paragraph; editor.js's
  // Insert → Equation in a text box, TEXT-AND-LAYOUT step 5.)
  async function atCursor(display, here) {
    const live = typingNow();
    if (!live) return false;
    await ready();
    if (display && !here) document.execCommand("insertParagraph");
    const range = caret();
    if (!range) return false;
    const chosen = range.toString();
    range.deleteContents();
    const made = atom(chosen || "x", !!display);
    range.insertNode(made);
    live.dispatchEvent(new Event("input", { bubbles: true }));
    // Selected whole and its TeX typed in, chosen to type over: Esc folds back to the small popup, as for any equation.
    if (sourceWay()) { openAtom(made.firstElementChild, "all"); return true; }
    const me = pick(made.firstElementChild);
    if (!me) return false;
    await me.opened;
    if (picked === me) typeInField(true);
    return true;
  }

  // The cursor never stands inside drawn maths (a click there, as typing starts, may put it there): it goes after the piece.
  document.addEventListener("selectionchange", () => {
    // The cursor leaving the open $…$ (a click, Home, ↑, the end of typing) draws it again.
    if (src) { if (inSource() && document.activeElement === src.live) showSource(); else closeSource(); }
    // (Typing in the selected piece's field moves the page's selection into it: the piece stays selected.)
    if (picked && field && field.target === picked.wrap && field.box.contains(document.activeElement)) return;
    if (picked) { if (stillPicked()) { placePick(); return; } unpick(); }
    const live = typingNow(), range = caret();
    if (!live || field || !range) return;
    if (!range.collapsed) {
      // A double click on inline maths chooses a piece of its drawing: it is selected whole (the old way: opened as its $…$, the TeX chosen).
      const one = atomOf(range.startContainer);
      if (one && one === atomOf(range.endContainer) && live.contains(one) && !one.classList.contains("katex-display") && !(one.parentNode && one.parentNode.dataset && one.parentNode.dataset.display === "")) {
        if (sourceWay()) openSource(one, "all"); else pick(one);
      }
      return;
    }
    const piece = atomOf(range.startContainer);
    if (!piece || !live.contains(piece)) return;
    const wrap = piece.parentNode && piece.parentNode.localName === "span" && piece.parentNode.childNodes.length === 1 && piece.parentNode !== live ? piece.parentNode : piece;
    placeAfter(wrap);
  });

  // An equation of the slide selected (one click): its TeX shown under it by itself, as for maths in text (above it
  // stands the floating toolbar); Enter types in the line, its equation selected (a click on the strip edits the TeX). Gone while it is edited or typed in.
  let slidePeek = null; // { shown, peek }
  function peekSelected() {
    peekSelected.frame = 0;
    const host = editor() && editor().host;
    const el = host && host.selected && host.inner(host.selected), shown = el && host.liveOf && host.liveOf(el);
    const eq = shown && !field && !typingNow() && !host.dragging && !(host.also && host.also.length) ? whole(el) : null;
    const want = eq ? shown : null;
    if (slidePeek && slidePeek.shown === want && want && want.isConnected) { placeSlidePeek(); return; }
    if (slidePeek) { slidePeek.peek.remove(); slidePeek = null; }
    if (!want) return;
    const peek = h("div", { className: "edit-ui mf-peek mf-peek-slide", "aria-label": `The equation's TeX: Enter, then ${keyName("maths.tex")}, edits it` }, h("code", { className: "mf-peek-tex" }, eq.tex.trim() || " "),
      h("span", { className: "mf-peek-hint" }, `Enter, then ${keyName("maths.tex")}, edits`));
    peek.setAttribute("role", "status");
    peek.addEventListener("pointerdown", (event) => { event.preventDefault(); event.stopPropagation(); openSelected(); });
    document.body.append(peek);
    slidePeek = { shown: want, peek };
    placeSlidePeek();
  }
  function placeSlidePeek() {
    if (!slidePeek) return;
    const r = slidePeek.shown.getBoundingClientRect(), { peek } = slidePeek;
    // Up to about the slide's width (and the window's), the TeX wrapping over lines inside it.
    const slide = document.querySelector(".reveal .slides"), sw = slide ? slide.getBoundingClientRect().width : 0;
    peek.style.maxWidth = Math.round(Math.max(200, Math.min(sw > 200 ? sw : 1280, innerWidth - 16))) + "px";
    const width = peek.offsetWidth, height = peek.offsetHeight;
    const left = Math.max(8, Math.min(r.left, innerWidth - width - 8));
    // Under it, else above it; clear of the floating toolbar; inside the window.
    const float = document.querySelector(".edit-float:not([hidden])"), seen = float && float.getBoundingClientRect(), f = seen && seen.width ? seen : null;
    const clear = (t) => !f || t + height <= f.top || t >= f.bottom || left + width <= f.left || left >= f.right;
    const room = (t) => t >= 8 && t + height <= innerHeight - 8;
    const spots = [r.bottom + 8, r.top - height - 8, ...(f ? [f.bottom + 6, f.top - height - 6] : [])];
    const top = spots.find((t) => room(t) && clear(t)) ?? spots.find(room) ?? spots[0];
    peek.style.left = Math.round(left) + "px";
    peek.style.top = Math.round(Math.max(8, Math.min(top, innerHeight - height - 8))) + "px";
  }
  const peekSoon = () => { if (!peekSelected.frame) peekSelected.frame = requestAnimationFrame(peekSelected); };
  for (const type of ["pointerup", "keyup", "resize"]) window.addEventListener(type, peekSoon, true);
  document.addEventListener("scroll", peekSoon, true);
  // (editor.js loads after this file: its refresh is hooked once it is there)
  const hookRefresh = () => { const internal = window.SlideEditor && window.SlideEditor.internal; if (internal && internal.onRefresh) internal.onRefresh(peekSoon); else setTimeout(hookRefresh, 200); };
  hookRefresh();

  window.addEventListener("keydown", typingKeys, true);
  window.addEventListener("resize", placePick);
  document.addEventListener("scroll", placePick, true);
  window.addEventListener("pointerdown", typingClick, true);
  document.addEventListener("input", typingInput, true);

  window.SlideMaths = {
    texOf, inside, whole, dollars, plain, search, ready,
    open, close: () => close("escape"), get isOpen() { return !!field; }, get picked() { return picked ? (picked.wrap.isConnected && katexIn(picked.wrap)) || picked.piece : null; },
    openSelected, pickIn, typing, atCursor,
    // For the checks.
    symbols: SYMBOLS, quick: QUICK, lightTex,
  };
})();
