// format/events.py carried over (S.events).
// A slide's events (format/SPEC.md, Events): the list in <aside class="events" hidden>, one <p> a line, read and
// written for readers and tools (the validator, the converters). theme/events.js reads and writes the same lines
// in the page; the words are rules/slide-html.json's "events".
//
// A line is one event: its trigger, an optional condition, a colon, its actions:
//
//     click: show #chart fade, play #clip
//     after 2s: show #why
//     end #clip: hide #clip, show #chart
//     click if time allows: zoom #bar
//     hover #map: show #legend
//     open if presenter: countdown #clock 5:00
//     at 30s: go next
//
// parse_line(text) answers {"trigger": {"kind", "ref", "time", "text"}, "condition", "actions": [{"verb", "ref",
// "effect", "time", "text", "known"}]} or throws S.ValueError with what is wrong; line_of(event) writes it back.
// Nothing here reads a file: every function is sync.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  const events = S.events = S.events || {};

  // ---- Python's own, where S.py has none (local helpers) ----
  // What str.split() and str.isspace() call whitespace (JavaScript's \s differs by a few characters).
  const WS = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const SPACE = new RegExp(`^[${WS}]$`), SPACES = new RegExp(`[${WS}]+`);
  const words_of = (text) => String(text).split(SPACES).filter(Boolean);           // str.split()
  const one_spaced = (text) => words_of(text).join(" ");                           // " ".join(text.split())
  /** repr() of a string, as Python's {word!r} writes it in a message. */
  const repr = (text) => {
    text = String(text);
    const quote = text.includes("'") && !text.includes('"') ? '"' : "'";
    let out = "";
    for (const c of text) {
      const code = c.codePointAt(0);
      if (c === "\\" || c === quote) out += "\\" + c;
      else if (c === "\n") out += "\\n";
      else if (c === "\r") out += "\\r";
      else if (c === "\t") out += "\\t";
      else if (c !== " " && /[\p{C}\p{Zl}\p{Zp}\p{Zs}]/u.test(c)) out += code < 0x100 ? "\\x" + code.toString(16).padStart(2, "0") : code < 0x10000 ? "\\u" + code.toString(16).padStart(4, "0") : "\\U" + code.toString(16).padStart(8, "0");
      else out += c;
    }
    return quote + out + quote;
  };
  /** format(value, "g") with a precision: 2 → "2", 1.5 → "1.5", 1e-05 as Python writes it. */
  const fmt_g = (value, precision = 6) => {
    if (value !== value) return "nan";
    if (!Number.isFinite(value)) return value > 0 ? "inf" : "-inf";
    if (value === 0) return Object.is(value, -0) ? "-0" : "0";
    const [mantissa, power] = value.toExponential(precision - 1).split("e"), exponent = parseInt(power, 10);
    const bare = (digits) => digits.includes(".") ? digits.replace(/0+$/, "").replace(/\.$/, "") : digits;
    if (exponent < -4 || exponent >= precision) return bare(mantissa) + "e" + (exponent < 0 ? "-" : "+") + String(Math.abs(exponent)).padStart(2, "0");
    return bare(value.toFixed(Math.max(0, precision - 1 - exponent)));
  };
  /** float(word): the number, or null when Python's float() refuses the word. */
  const FLOAT = /^[+-]?(?:(?:[0-9]+(?:_[0-9]+)*\.?(?:[0-9]+(?:_[0-9]+)*)?|\.[0-9]+(?:_[0-9]+)*)(?:[eE][+-]?[0-9]+(?:_[0-9]+)*)?|inf(?:inity)?|nan)$/i;
  const to_float = (word) => {
    const bare = String(word).replace(new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), "");
    if (!FLOAT.test(bare)) return null;
    const lower = bare.toLowerCase().replace(/_/g, "");
    return /nan$/.test(lower) ? NaN : /inf/.test(lower) ? (lower[0] === "-" ? -Infinity : Infinity) : Number(lower);
  };
  /** Python's IndexError, where the language raised it (parse_trigger): not a ValueError, so read() does not catch it. */
  class IndexError extends S.PyError {}
  events.IndexError = IndexError;
  const W = "\\p{L}\\p{N}_";  // \w, in any language

  // (\d is [0-9] here: Python's also takes other scripts' digits, which no line is written with.)
  events.TIME = /^(?:([0-9]+(?:\.[0-9]+)?)s|([0-9]+):([0-9]{1,2}(?:\.[0-9]+)?)|([0-9]+):([0-9]{1,2}):([0-9]{1,2}(?:\.[0-9]+)?))$/;
  events.REF = /^#([A-Za-z0-9_-]+)$/;
  events.EFFECTS = ["fade", "none", "slide", "grow"];
  // The forms of a trigger and of an action: the first word, and what follows it ("ref", "time", "word", "text").
  events.TRIGGERS = { click: ["ref?"], with: [], after: ["time"], open: [], end: ["ref"], at: ["ref?", "time"], hover: ["ref"] };
  events.ACTIONS = { show: ["ref", "effect?"], hide: ["ref", "effect?"], highlight: ["ref"], "dim-rest": ["ref"],
    play: ["ref"], pause: ["ref"], seek: ["ref", "time"], zoom: ["ref|back"],
    countdown: ["ref", "time"], set: ["ref", "text"], add: ["ref", "number"], go: ["where"] };
  // Those that wait for a click (numbered), and those that follow the event before them in the list. A click on a thing
  // (click #id) and the pointer over it (hover #id) are not among the clicks: that thing's own sequence (on_thing).
  events.CLICK = ["click"];
  events.FOLLOW = ["with", "after"];
  // The conditions a reader knows: where the event's actions happen.
  events.CONDITIONS = ["presenter", "audience"];
  // Where "go" goes: one of these, a slide's number in the talk, or a slide's id.
  events.WHERE = /^(?:next|prev|first|last|[0-9]+|[a-z0-9]+(?:-[a-z0-9]+)+)$/;

  /** '2s', '1.5s', '1:20' or '1:02:03' as seconds; null when it is none of these. */
  events.seconds = (word) => {
    const m = events.TIME.exec(word || "");
    if (!m) return null;
    if (m[1]) return parseFloat(m[1]);
    if (m[2]) return parseInt(m[2], 10) * 60 + parseFloat(m[3]);
    return parseInt(m[4], 10) * 3600 + parseInt(m[5], 10) * 60 + parseFloat(m[6]);
  };

  /** Seconds as a line writes them: 2s, 1.5s; a minute or more m:ss. */
  events.time_said = (value) => {
    if (value === null || value === undefined) return "";
    if (value < 60) return `${fmt_g(value)}s`;
    const whole = Math.trunc(value);
    const rest = value - whole;
    let m = Math.floor(whole / 60);
    const s = whole - m * 60, h = Math.floor(m / 60);
    m -= h * 60;
    const tail = String(s).padStart(2, "0") + (rest ? fmt_g(rest, 3).slice(1) : "");
    return h ? `${h}:${String(m).padStart(2, "0")}:${tail}` : `${m}:${tail}`;
  };

  /** The words of a part of a line, a "quoted text" one word (its quotes taken off, \" a quote inside it):
   *  [[kind ("word" or "text"), the word], …]. */
  events.tokens = (given) => {
    const text = Array.from(given), out = [];
    let k = 0;
    while (k < text.length) {
      if (SPACE.test(text[k])) k += 1;
      else if (text[k] === '"') {
        let j = k + 1, word = "";
        while (j < text.length && text[j] !== '"') {
          if (text[j] === "\\" && j + 1 < text.length) j += 1;
          word += text[j];
          j += 1;
        }
        if (j >= text.length) throw new S.ValueError("a quoted text is not closed");
        out.push(["text", word]);
        k = j + 1;
      } else {
        let j = k;
        while (j < text.length && !SPACE.test(text[j])) j += 1;
        out.push(["word", text.slice(k, j).join("")]);
        k = j;
      }
    }
    return out;
  };

  /** The actions of a line, split at the commas outside quotes. */
  events.split_actions = (given) => {
    const text = Array.from(given), parts = [];
    let now = "", quoted = false;
    text.forEach((c, k) => {
      if (c === '"' && (k === 0 || text[k - 1] !== "\\")) quoted = !quoted;
      if (c === "," && !quoted) { parts.push(now); now = ""; }
      else now += c;
    });
    parts.push(now);
    return parts.map((p) => one_strip(p));
  };
  const one_strip = (text) => text.replace(new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), "");  // str.strip()

  events._ref = (word, what) => {
    const m = events.REF.exec(word || "");
    if (!m) throw new S.ValueError(`${what} names a thing as #its-id, not ${word === null || word === undefined ? "None" : repr(word)}`);
    return m[1];
  };

  /** A form as an error says it: click [<ref>], at [<ref>] <time>. */
  events.form_said = (word, form) => [word, ...form.map((f) => f.endsWith("?") ? `[<${f.slice(0, -1)}>]` : `<${f}>`)].join(" ");

  /** The parts of a form the words given fill: optional parts left out, the first first, when there are fewer words. */
  events.fit = (given, rest) => {
    const form = [...given], extra = form.length - rest.length;
    for (const part of form.filter((p) => p.endsWith("?")).slice(0, Math.max(0, extra))) form.splice(form.indexOf(part), 1);
    return form;
  };

  /** The part before the colon: the trigger, and the condition after "if". [trigger, condition]. */
  events.parse_trigger = (head) => {
    let words = events.tokens(head).map((token) => token[1]);
    if (!words.length) throw new S.ValueError("the line has no trigger before its colon");
    let condition = null;
    if (words.includes("if")) {
      const at = words.indexOf("if");
      condition = words.slice(at + 1).join(" ") || null;
      words = words.slice(0, at);
      if (!condition) throw new S.ValueError('"if" is not followed by a condition');
    }
    if (!words.length) throw new IndexError("list index out of range");  // (Python's words[0], of a line that begins with "if")
    const kind = words[0], rest = words.slice(1);
    const trigger = { kind, ref: null, time: null, text: null };
    if (!Object.hasOwn(events.TRIGGERS, kind)) {
      trigger.known = false;
      trigger.text = rest.join(" ") || null;
      return [trigger, condition];
    }
    trigger.known = true;
    const form = events.TRIGGERS[kind];
    const need = form.filter((f) => !f.endsWith("?"));
    if (rest.length < need.length || rest.length > form.length) throw new S.ValueError(`the trigger ${repr(kind)} is written ` + events.form_said(kind, form));
    events.fit(form, rest).forEach((part, i) => {
      const word = rest[i];
      if (part.startsWith("ref")) trigger.ref = events._ref(word, `the trigger ${repr(kind)}`);
      else if (part === "time") {
        trigger.time = events.seconds(word);
        if (trigger.time === null) throw new S.ValueError(`${repr(word)} is not a time (2s, 1.5s, 1:20)`);
      } else trigger.text = word;
    });
    return [trigger, condition];
  };

  events.parse_action = (text) => {
    const parts = events.tokens(text);
    if (!parts.length || parts[0][0] !== "word") throw new S.ValueError(!parts.length ? "an action is empty" : `an action starts with a word, not ${repr(parts[0][1])}`);
    const verb = parts[0][1], rest = parts.slice(1);
    const action = { verb, ref: null, effect: null, time: null, text: null, known: Object.hasOwn(events.ACTIONS, verb) };
    if (!action.known) {
      action.text = text;  // (kept as written: a writer keeps what it does not know)
      return action;
    }
    const form = events.ACTIONS[verb];
    const need = form.filter((f) => !f.endsWith("?"));
    if (rest.length < need.length || rest.length > form.length) throw new S.ValueError(`the action ${repr(verb)} is written ` + events.form_said(verb, form));
    events.fit(form, rest).forEach((part, i) => {
      const [kind, word] = rest[i];
      if (part === "ref|back") {
        if (word === "back") action.text = "back";
        else action.ref = events._ref(word, `the action ${repr(verb)}`);
      } else if (part.startsWith("ref")) action.ref = events._ref(word, `the action ${repr(verb)}`);
      else if (part.startsWith("effect")) {
        if (!events.EFFECTS.includes(word)) throw new S.ValueError(`${repr(word)} is not an effect (${events.EFFECTS.join(", ")})`);
        action.effect = word;
      } else if (part === "time") {
        action.time = events.seconds(word);
        if (action.time === null) throw new S.ValueError(`${repr(word)} is not a time (2s, 1.5s, 1:20)`);
      } else if (part === "number") {
        action.time = to_float(word);
        if (action.time === null) throw new S.ValueError(`${repr(word)} is not a number`);
      } else if (part === "text") {
        if (kind !== "text") throw new S.ValueError(`the action ${repr(verb)} takes its text in quotes`);
        action.text = word;
      } else if (part === "where") {
        if (!events.WHERE.test(word)) throw new S.ValueError(`go goes to next, prev, first, last, a slide's number or its id, not ${repr(word)}`);
        action.text = word;
      } else action.text = word;
    });
    return action;
  };

  /** One line of the list as an event; S.ValueError says what is wrong with it. */
  events.parse_line = (given) => {
    const text = one_spaced(py.html_unescape(given));
    const m = new RegExp(`:(?=[${WS}]|$)`).exec(text);
    if (!m) throw new S.ValueError("a line is <trigger>: <action>, <action>… and this one has no colon");
    const [trigger, condition] = events.parse_trigger(text.slice(0, m.index));
    const actions = events.split_actions(text.slice(m.index + 1)).map((part) => events.parse_action(part));
    return { trigger, condition, actions };
  };

  events.action_said = (action) => {
    if (!("known" in action ? action.known : true)) return action.text;
    const verb = action.verb, out = [action.verb];
    if (verb === "zoom" && action.text === "back") return "zoom back";
    if (action.ref) out.push("#" + action.ref);
    if (action.effect && action.effect !== "fade") out.push(action.effect);
    if (verb === "seek" || verb === "countdown") out.push(events.time_said(action.time));
    else if (verb === "add") out.push(fmt_g(action.time));
    else if (verb === "set") out.push('"' + (action.text || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"');
    else if (verb === "go") out.push(action.text || "next");
    return out.join(" ");
  };

  events.line_of = (event) => {
    const t = event.trigger;
    const head = [t.kind];
    if (t.ref) head.push("#" + t.ref);
    if (t.time !== null && t.time !== undefined) head.push(events.time_said(t.time));
    if (t.text) head.push(t.text);
    if (event.condition) head.push("if", event.condition);
    return head.join(" ") + ": " + event.actions.map((a) => events.action_said(a)).join(", ");
  };

  // (\b and \w written out: with the i and u flags together JavaScript's own are not Python's.)
  events.LIST = new RegExp(`<aside(?![${W}])[^>]*(?<![${W}])class\\s*=\\s*["'][^"']*(?<![${W}-])events(?![${W}-])[^"']*["'][^>]*>(.*?)</aside>`, "isu");

  /** The lines of a slide's events list, as written ([] without one). */
  events.lines_in = (slide_text) => {
    const m = events.LIST.exec(slide_text || "");
    if (!m) return [];
    return Array.from(m[1].matchAll(new RegExp(`<p(?![${W}])[^>]*>(.*?)</p>`, "gisu")), (p) => one_spaced(p[1].replace(/<[^>]+>/g, " ")));
  };

  /** [events, problems] of a slide's file text: each line parsed; a line that cannot be is a problem ([its index, what]). */
  events.read = (slide_text) => {
    const found = [], problems = [];
    events.lines_in(slide_text).forEach((line, k) => {
      if (!line) return;
      try { found.push(events.parse_line(line)); }
      catch (e) { if (!(e instanceof S.ValueError)) throw e; problems.push([k, e.message]); }
    });
    return [found, problems];
  };

  /** How many presses the events take: those that wait for a click (an unknown trigger counts as one). */
  events.clicks = (list) => list.filter((e) => events.is_click(e.trigger)).length;

  /** Whether a trigger waits for a press (a step of the slide): a click (not on a thing), or one not known. */
  events.is_click = (trigger) => (trigger.kind === "click" && !trigger.ref) || !("known" in trigger ? trigger.known : true);

  /** Whether a trigger is a click on a thing or the pointer over it: the thing's own sequence, apart from the steps
   *  (as PowerPoint's triggers): each click on it (each time the pointer comes over it) does the next of its events. */
  events.on_thing = (trigger) => (trigger.kind === "click" || trigger.kind === "hover") && !!trigger.ref;

  /** The list as a slide's file holds it, its lines given (escaped here). */
  events.aside_of = (lines, indent = "  ") => {
    const inner = lines.map((line) => `\n${indent}  <p>${py.html_escape(line, false)}</p>`).join("");
    return `${indent}<aside class="events" hidden>${inner}\n${indent}</aside>`;
  };

  // Not carried over: nothing; every function of format/events.py is here.
})(typeof self !== "undefined" ? self : globalThis);
