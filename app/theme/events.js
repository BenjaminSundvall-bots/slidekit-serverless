// events.js: a slide's events (format/SPEC.md, Events), read and played. A slide whose steps are only things shown
// on a click keeps reveal.js's fragments and never needs this file; deck.js loads it when a slide of the talk has
// an events list (<aside class="events" hidden>, one <p> per event), and the editor for its Events panel.
//
// The lines, as format/events.py reads them in Python: "<trigger>[ if <condition>]: <action>, <action>…", things
// named #id. parseLine / lineOf go both ways; read(section) gives a slide's events, from its list or, without one,
// made from its fragments (each click "click: show …"), each action's thing found (el).
//
// Playing, on top of reveal.js's own stepping: prepare(section) gives a slide with a list one hidden fragment per
// click event (.ev-step), so reveal.js counts the steps, the Presenter view numbers them and a remote moves them, and
// puts the slide in its state before the first event. start(Reveal) follows reveal.js: a step shown runs that click's
// event and the chain after it (with, after a delay); a step hidden undoes them, last first, each action having
// recorded what it changed (a video's time and whether it played); the other triggers (the slide opening, a video's
// end or time, a click on a thing, a time on the slide) fire when they come, and are undone with the step they came in;
// a click on a thing and the pointer over it run that thing's own sequence, one event a click, never the steps. "if presenter" and "if audience" say where an event's actions
// happen (prepare's `where`); a countdown counts, and "go" moves the talk, only where it is presented. Modes: "live"
// (presenting), "still" (the Presenter view's previews: each step at once, nothing plays), "initial" (a thumbnail),
// "final" (Read, print, a picture of the slide as it ends: every event done).
window.SlideEvents = (() => {
  // ------------------------------------------------------------------ the lines
  const TIME = /^(?:(\d+(?:\.\d+)?)s|(\d+):(\d{1,2}(?:\.\d+)?)|(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?))$/;
  const REF = /^#([A-Za-z0-9_-]+)$/;
  const EFFECTS = ["fade", "none", "slide", "grow"];
  // The forms, as format/events.py's TRIGGERS and ACTIONS (rules/slide-html.json's "events" says them in words).
  const TRIGGERS = { click: ["ref?"], with: [], after: ["time"], open: [], end: ["ref"], at: ["ref?", "time"], hover: ["ref"] };
  const ACTIONS = { show: ["ref", "effect?"], hide: ["ref", "effect?"], highlight: ["ref"], "dim-rest": ["ref"], play: ["ref"], pause: ["ref"],
    seek: ["ref", "time"], zoom: ["ref|back"], countdown: ["ref", "time"], set: ["ref", "text"], add: ["ref", "number"], go: ["where"] };
  // The conditions known (where an event's actions happen), and where "go" goes.
  const CONDITIONS = ["presenter", "audience"];
  const WHERE = /^(?:next|prev|first|last|\d+|[a-z0-9]+(?:-[a-z0-9]+)+)$/;
  // The parts of a form the words fill: optional parts left out, the first first, when there are fewer words.
  function fit(form, count) {
    const out = [...form];
    let extra = form.length - count;
    for (const part of form) if (extra > 0 && part.endsWith("?")) { out.splice(out.indexOf(part), 1); extra -= 1; }
    return out;
  }
  function seconds(word) {
    const m = TIME.exec(word || "");
    if (!m) return null;
    if (m[1]) return Number(m[1]);
    if (m[2]) return Number(m[2]) * 60 + Number(m[3]);
    return Number(m[4]) * 3600 + Number(m[5]) * 60 + Number(m[6]);
  }
  function timeSaid(value) {
    if (value == null) return "";
    if (value < 60) return `${+value.toFixed(3)}s`;
    const whole = Math.floor(value), rest = +(value - whole).toFixed(3), h = Math.floor(whole / 3600), m = Math.floor((whole % 3600) / 60), s = whole % 60;
    const tail = String(s).padStart(2, "0") + (rest ? String(rest).slice(1) : "");
    return h ? `${h}:${String(m).padStart(2, "0")}:${tail}` : `${m}:${tail}`;
  }
  // Words, a "quoted text" one word.
  function tokens(text) {
    const out = [];
    let k = 0;
    while (k < text.length) {
      if (/\s/.test(text[k])) { k += 1; continue; }
      if (text[k] === '"') {
        let j = k + 1, word = "";
        while (j < text.length && text[j] !== '"') { if (text[j] === "\\" && j + 1 < text.length) j += 1; word += text[j]; j += 1; }
        if (j >= text.length) throw new Error("a quoted text is not closed");
        out.push(["text", word]);
        k = j + 1;
      } else {
        let j = k;
        while (j < text.length && !/\s/.test(text[j])) j += 1;
        out.push(["word", text.slice(k, j)]);
        k = j;
      }
    }
    return out;
  }
  function splitActions(text) {
    const parts = [];
    let now = "", quoted = false;
    [...text].forEach((c, k) => {
      if (c === '"' && text[k - 1] !== "\\") quoted = !quoted;
      if (c === "," && !quoted) { parts.push(now); now = ""; } else now += c;
    });
    parts.push(now);
    return parts.map((p) => p.trim());
  }
  const refOf = (word, what) => { const m = REF.exec(word || ""); if (!m) throw new Error(`${what} names a thing as #its-id, not "${word}"`); return m[1]; };
  const formSaid = (word, form) => [word, ...form.map((f) => (f.endsWith("?") ? `[<${f.slice(0, -1)}>]` : `<${f}>`))].join(" ");
  function parseTrigger(head) {
    let words = tokens(head).map((t) => t[1]), condition = null;
    if (!words.length) throw new Error("the line has no trigger before its colon");
    const at = words.indexOf("if");
    if (at >= 0) {
      condition = words.slice(at + 1).join(" ") || null;
      if (!condition) throw new Error('"if" is not followed by a condition');
      words = words.slice(0, at);
    }
    const [kind, ...rest] = words;
    const trigger = { kind, ref: null, time: null, text: null, known: !!TRIGGERS[kind] };
    if (!trigger.known) { trigger.text = rest.join(" ") || null; return { trigger, condition }; }
    const form = TRIGGERS[kind], need = form.filter((f) => !f.endsWith("?"));
    if (rest.length < need.length || rest.length > form.length) throw new Error(`the trigger "${kind}" is written ${formSaid(kind, form)}`);
    fit(form, rest.length).forEach((part, k) => {
      if (k >= rest.length) return;
      if (part.startsWith("ref")) trigger.ref = refOf(rest[k], `the trigger "${kind}"`);
      else if (part === "time") { trigger.time = seconds(rest[k]); if (trigger.time === null) throw new Error(`"${rest[k]}" is not a time (2s, 1.5s, 1:20)`); }
      else trigger.text = rest[k];
    });
    return { trigger, condition };
  }
  function parseAction(text) {
    const parts = tokens(text);
    if (!parts.length || parts[0][0] !== "word") throw new Error(parts.length ? `an action starts with a word, not "${parts[0][1]}"` : "an action is empty");
    const verb = parts[0][1], rest = parts.slice(1);
    const action = { verb, ref: null, effect: null, time: null, text: null, known: !!ACTIONS[verb] };
    if (!action.known) { action.text = text; return action; }
    const form = ACTIONS[verb], need = form.filter((f) => !f.endsWith("?"));
    if (rest.length < need.length || rest.length > form.length) throw new Error(`the action "${verb}" is written ${formSaid(verb, form)}`);
    fit(form, rest.length).forEach((part, k) => {
      if (k >= rest.length) return;
      const [kind, word] = rest[k];
      if (part === "ref|back") { if (word === "back") action.text = "back"; else action.ref = refOf(word, `the action "${verb}"`); }
      else if (part.startsWith("ref")) action.ref = refOf(word, `the action "${verb}"`);
      else if (part.startsWith("effect")) { if (!EFFECTS.includes(word)) throw new Error(`"${word}" is not an effect (${EFFECTS.join(", ")})`); action.effect = word; }
      else if (part === "time") { action.time = seconds(word); if (action.time === null) throw new Error(`"${word}" is not a time (2s, 1.5s, 1:20)`); }
      else if (part === "number") { action.time = Number(word); if (!Number.isFinite(action.time)) throw new Error(`"${word}" is not a number`); }
      else if (part === "text") { if (kind !== "text") throw new Error(`the action "${verb}" takes its text in quotes`); action.text = word; }
      else if (part === "where") { if (!WHERE.test(word)) throw new Error(`go goes to next, prev, first, last, a slide's number or its id, not "${word}"`); action.text = word; }
      else action.text = word;
    });
    return action;
  }
  // One line as an event; throws with what is wrong with it.
  function parseLine(text) {
    text = String(text).split(/\s+/).filter(Boolean).join(" ");
    const m = /:(?=\s|$)/.exec(text);
    if (!m) throw new Error("a line is <trigger>: <action>, <action>… and this one has no colon");
    const { trigger, condition } = parseTrigger(text.slice(0, m.index));
    return { trigger, condition, actions: splitActions(text.slice(m.index + 1)).map(parseAction) };
  }
  function actionSaid(a) {
    if (a.known === false) return a.text;
    if (a.verb === "zoom" && a.text === "back") return "zoom back";
    const out = [a.verb];
    if (a.ref) out.push("#" + a.ref);
    if (a.effect && a.effect !== "fade") out.push(a.effect);
    if (a.verb === "seek" || a.verb === "countdown") out.push(timeSaid(a.time));
    else if (a.verb === "add") out.push(String(+(a.time || 0)));
    else if (a.verb === "set") out.push('"' + (a.text || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"');
    else if (a.verb === "go") out.push(a.text || "next");
    return out.join(" ");
  }
  function lineOf(event) {
    const t = event.trigger, head = [t.kind];
    if (t.ref) head.push("#" + t.ref);
    if (t.time != null) head.push(timeSaid(t.time));
    if (t.text) head.push(t.text);
    if (event.condition) head.push("if", event.condition);
    return head.join(" ") + ": " + event.actions.map(actionSaid).join(", ");
  }
  // A click event: waits for the next press (numbered); a trigger not known is taken for one (SPEC: room for later). A
  // click on a thing and the pointer over it are not: they are that thing's own sequence, apart from the steps (onThing).
  const isClick = (e) => (e.trigger.kind === "click" && !e.trigger.ref) || e.trigger.known === false;
  const onThing = (e) => (e.trigger.kind === "click" || e.trigger.kind === "hover") && !!e.trigger.ref;
  const follows = (e) => e.trigger.kind === "with" || e.trigger.kind === "after";

  // ------------------------------------------------------------------ a slide's events
  const listIn = (section) => (section ? section.querySelector(":scope > aside.events, :scope > .slide-body > aside.events") : null);
  const byId = (section, id) => (id ? section.querySelector(`[id="${CSS.escape(id)}"]`) : null);
  // The fragments of a slide without a list, as reveal.js orders them: the numbered first by number, then the others in
  // the file's order, one click each. [{ els, index }] in click order.
  function fragmentGroups(section) {
    const all = [...section.querySelectorAll(".fragment")].filter((el) => !el.closest("aside") && !el.classList.contains("ev-step"));
    const numbered = new Map(), plain = [];
    for (const el of all) {
      const n = parseInt(el.getAttribute("data-fragment-index"), 10);
      if (Number.isFinite(n)) { if (!numbered.has(n)) numbered.set(n, []); numbered.get(n).push(el); } else plain.push([el]);
    }
    return [...[...numbered.keys()].sort((a, b) => a - b).map((n) => numbered.get(n)), ...plain];
  }
  // The events of a slide's <section> (the file's or the page's): { events, list (whether it has one), problems }. Each
  // action and trigger carries its thing as `el` (null when the slide has none of that id).
  function read(section) {
    const list = listIn(section), problems = [];
    if (!list) {
      // (one event a thing: the first of a click "click", the others on it "with", as the Events panel lists them)
      const events = fragmentGroups(section).flatMap((els) => els.map((el, j) => ({ trigger: { kind: j ? "with" : "click", ref: null, time: null, text: null, known: true },
        condition: null, actions: [{ verb: "show", ref: el.id || null, el, effect: null, time: null, text: null, known: true }] })));
      return { events, list: false, problems };
    }
    const events = [];
    [...list.querySelectorAll("p")].forEach((p, k) => {
      const text = p.textContent.trim();
      if (!text) return;
      try {
        const event = parseLine(text);
        event.trigger.el = byId(section, event.trigger.ref);
        for (const a of event.actions) a.el = byId(section, a.ref);
        events.push(event);
      } catch (error) { problems.push({ line: k, text, error: error.message }); events.push({ broken: text, error: error.message }); }
    });
    return { events, list: true, problems };
  }
  // Whether events can be written as plain fragments: clicks (and with) that only show, with the default effect.
  const plainOnly = (events) => events.every((e, k) => !e.broken && !e.condition && ((e.trigger.kind === "click" && !e.trigger.ref) || (e.trigger.kind === "with" && k > 0))
    && e.actions.length > 0 && e.actions.every((a) => a.verb === "show" && (!a.effect || a.effect === "fade") && a.el));

  // ------------------------------------------------------------------ the look (only on pages that play events)
  const STYLE = `
.reveal .slides section .ev-step { display: none !important; }
.reveal .slides section .ev-fx { transition: opacity .45s ease, transform .45s ease, visibility .45s; }
.reveal .slides section .ev-fx-none { transition: none !important; }
.reveal .slides section .ev-hidden { opacity: 0 !important; visibility: hidden !important; }
.reveal .slides section .ev-hidden.ev-fx-slide { transform: translateY(60px); }
.reveal .slides section .ev-hidden.ev-fx-grow { transform: scale(.25); }
.reveal .slides section .ev-dim { opacity: .28; transition: opacity .45s ease; }
.reveal .slides section .ev-highlight { outline: 4px solid var(--accent, #d9480f); outline-offset: 6px; border-radius: 3px;
  background-color: color-mix(in srgb, var(--accent, #d9480f) 16%, transparent); transition: outline-color .3s, background-color .3s; }
.reveal .slides section > .slide-body.ev-zoom { transform-origin: 0 0; transition: transform .6s ease; }
.reveal .slides section .ev-clickable { cursor: pointer; }
.reveal .slides section .ev-over { color: var(--accent, #d9480f); }
.reveal .slides section.ev-instant, .reveal .slides section.ev-instant * { transition: none !important; }
:root.editing .reveal .slides section .ev-hidden { opacity: .13 !important; visibility: visible !important; transform: none; outline: 1px dashed currentColor; }
:root.editing .reveal .slides section .ev-dim { opacity: .4; }`;
  let styled = false;
  function style() {
    if (styled || !document.head) return;
    styled = true;
    document.head.append(Object.assign(document.createElement("style"), { textContent: STYLE, id: "slide-events-style" }));
  }

  // ------------------------------------------------------------------ what an action does, and its undoing
  const mediaOf = (el) => (!el ? null : el.matches("video, audio") ? el : el.querySelector("video, audio, iframe"));
  // A YouTube player is steered with its own messages (deck.js loads it with enablejsapi=1).
  const tube = (frame, func, args) => { try { frame.contentWindow.postMessage(JSON.stringify({ event: "command", func, args: args || [] }), "https://www.youtube.com"); } catch (error) { /* not loaded */ } };
  function play(m) {
    if (m.localName === "iframe") { tube(m, "playVideo"); return; }
    const going = m.play();
    if (going && going.catch) going.catch((error) => { if (error && error.name === "NotAllowedError") { m.muted = true; m.play().catch(() => {}); } });
  }
  const pause = (m) => { if (m.localName === "iframe") tube(m, "pauseVideo"); else m.pause(); };
  function effectOn(el, effect) {
    el.classList.remove("ev-fx-none", "ev-fx-slide", "ev-fx-grow");
    el.classList.add("ev-fx");
    if (effect && effect !== "fade") el.classList.add("ev-fx-" + effect);
  }
  const classesOf = (el) => el.getAttribute("class");
  const putClasses = (el, was) => { if (was === null) el.removeAttribute("class"); else el.setAttribute("class", was); };
  // The slide's things beside `el`: the other items of its list, the others in its group or on the slide.
  function rest(el, section) {
    const body = section.querySelector(":scope > .slide-body") || section;
    let parent = el.parentElement;
    while (parent && parent !== body && !parent.matches("ul, ol") && parent.children.length === 1) parent = parent.parentElement;
    return [...(parent || body).children].filter((one) => one !== el && !one.matches("aside, .ev-step, .deck-chrome, script, style"));
  }
  // Does one action on the page; answers its undoing. `how`: { instant, section, zoomBox }.
  function perform(action, how) {
    const el = action.el, section = how.section, instant = how.instant;
    switch (action.verb) {
      case "show": case "hide": {
        if (!el) return null;
        const was = classesOf(el);
        effectOn(el, action.effect);
        el.classList.toggle("ev-hidden", action.verb === "hide");
        return () => putClasses(el, was);
      }
      case "highlight": {
        if (!el) return null;
        const had = el.classList.contains("ev-highlight");
        el.classList.add("ev-highlight");
        return () => { if (!had) el.classList.remove("ev-highlight"); };
      }
      case "dim-rest": {
        if (!el) return null;
        const dimmed = rest(el, section).filter((one) => !one.classList.contains("ev-dim")), was = el.classList.contains("ev-dim");
        dimmed.forEach((one) => one.classList.add("ev-dim"));
        el.classList.remove("ev-dim");
        return () => { dimmed.forEach((one) => one.classList.remove("ev-dim")); if (was) el.classList.add("ev-dim"); };
      }
      case "play": case "pause": case "seek": {
        const m = mediaOf(el);
        if (!m) return null;
        if (m.localName === "iframe") {
          if (action.verb === "seek") tube(m, "seekTo", [action.time || 0, true]);
          else if (!instant || action.verb === "pause") (action.verb === "play" ? play : pause)(m);
          return () => { if (action.verb === "play") pause(m); };
        }
        const time = m.currentTime, paused = m.paused || m.ended;
        if (action.verb === "seek") { try { m.currentTime = action.time || 0; } catch (error) { /* not loaded yet */ } }
        else if (action.verb === "pause") m.pause();
        else if (!instant) play(m);
        return () => { try { m.currentTime = time; } catch (error) { /* not loaded */ } if (paused) m.pause(); else if (!how.still) play(m); };
      }
      case "zoom": {
        const body = section.querySelector(":scope > .slide-body");
        if (!body) return null;
        const was = body.style.transform;
        body.classList.add("ev-zoom");
        if (action.text === "back" || !el) body.style.transform = "";
        else {
          // The thing's box in slide px, measured unzoomed (a zoom already there taken off for the measure).
          body.style.transform = "";
          const s = section.getBoundingClientRect(), t = el.getBoundingClientRect(), k = s.width / (section.offsetWidth || 1280);
          body.style.transform = was;
          const x = (t.left - s.left) / k, y = (t.top - s.top) / k, w = Math.max(1, t.width / k), h = Math.max(1, t.height / k);
          const W = section.offsetWidth || 1280, H = section.offsetHeight || 720, scale = Math.min(W / w, H / h) * 0.9;
          void body.offsetWidth; // (the zoom starts from where it was, not from the measure)
          body.style.transform = `translate(${W / 2 - (x + w / 2) * scale}px, ${H / 2 - (y + h / 2) * scale}px) scale(${scale})`;
        }
        return () => { body.style.transform = was; };
      }
      case "countdown": case "set": case "add": {
        const at = holder(el);
        if (!at) return null;
        const was = at.innerHTML;
        let timer = null;
        if (action.verb === "set") at.textContent = action.text || "";
        else if (action.verb === "add") {
          const m = /-?\d+(?:[.,]\d+)?/.exec(at.textContent), old = m ? Number(m[0].replace(",", ".")) : 0;
          const places = Math.max(m && /[.,](\d+)/.test(m[0]) ? /[.,](\d+)/.exec(m[0])[1].length : 0, (String(action.time || 0).split(".")[1] || "").length);
          const now = (old + (action.time || 0)).toFixed(places);
          at.textContent = m ? at.textContent.slice(0, m.index) + now + at.textContent.slice(m.index + m[0].length) : now;
        } else {
          const total = action.time || 0, start = Date.now();
          const tick = () => {
            const left = Math.max(0, Math.ceil(total - (Date.now() - start) / 1000));
            at.textContent = left >= 3600 ? timeSaid(left) : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
            at.classList.toggle("ev-over", how.ticks && left === 0);
            if (left === 0 && timer) { clearInterval(timer); timer = null; }
          };
          tick();
          if (how.ticks && total > 0) timer = setInterval(tick, 250);
        }
        return () => { if (timer) clearInterval(timer); at.classList.remove("ev-over"); at.innerHTML = was; };
      }
      case "go": {
        if (how.live) setTimeout(() => goTo(action.text || "next"), 0); // (only presenting, never reached at once or in a preview)
        return null;
      }
      default: return null; // (an action this reader does not know: left out)
    }
  }
  // Where a thing's words are: the thing, or the one element inside it that holds all of them (a text box's <p>).
  function holder(el) {
    if (!el) return null;
    let at = el;
    while (at.children.length === 1 && at.firstElementChild.textContent.trim() === at.textContent.trim() && !at.firstElementChild.matches("br")) at = at.firstElementChild;
    return at;
  }
  // "go": another slide, by reveal.js (start() gives it), among all the talk's slides in their order.
  let reveal = null;
  function goTo(where) {
    if (!reveal || !reveal.getSlides) return;
    const all = reveal.getSlides(), now = all.indexOf(reveal.getCurrentSlide());
    const target = where === "next" ? all[now + 1] : where === "prev" ? all[now - 1] : where === "first" ? all[0] : where === "last" ? all[all.length - 1]
      : /^\d+$/.test(where) ? all[Number(where) - 1] : all.find((s) => s.dataset.slideId === where || s.id === where); // (the page keeps a slide's id as data-slide-id: deck.js)
    if (!target) return;
    const i = reveal.getIndices(target);
    reveal.slide(i.h, i.v);
  }
  // Whether an event's actions happen here: "if presenter" only in the Presenter view, "if audience" everywhere else; a
  // condition not known is ignored (SPEC: room for later).
  const allowed = (e, where) => (e.condition === "presenter" ? where === "presenter" : e.condition === "audience" ? where !== "presenter" : true);

  // ------------------------------------------------------------------ a slide with a list, played
  const players = new WeakMap();
  // The events that follow event k (with, after), each with its time from k's own: [{ k, at (ms) }], k itself first.
  // k = -1 is the slide opening: the lines at the top that follow it.
  function chainOf(events, k) {
    const out = k >= 0 ? [{ k, at: 0 }] : [];
    let at = 0;
    for (let j = k + 1; j < events.length && !events[j].broken && follows(events[j]); j += 1) {
      if (events[j].trigger.kind === "after") at += (events[j].trigger.time || 0) * 1000;
      out.push({ k: j, at });
    }
    return out;
  }
  // What the slide opening starts: the lines at the top that follow it, and each "open" event with its chain.
  const opening = (events) => [chainOf(events, -1), ...events.map((e, k) => (!e.broken && e.trigger.kind === "open" ? chainOf(events, k) : null)).filter(Boolean)];
  // The state before the first event: a thing whose first show or hide in the list is a show starts hidden.
  function initial(player) {
    const seen = new Set();
    for (const e of player.events) {
      if (e.broken) continue;
      for (const a of e.actions) {
        if ((a.verb !== "show" && a.verb !== "hide") || !a.el || seen.has(a.el)) continue;
        seen.add(a.el);
        if (a.verb === "show") { effectOn(a.el, a.effect); a.el.classList.add("ev-hidden"); }
      }
    }
  }
  function instantly(section, fn) {
    section.classList.add("ev-instant");
    try { fn(); } finally { void section.offsetWidth; section.classList.remove("ev-instant"); }
  }
  // Prepares a slide of the page (theme/deck.js finish()): its steps for reveal.js, its first state; in "final", its last.
  // `where`: "presenter" in the Presenter view's previews, else "audience" (an event's condition).
  function prepare(section, mode, where) {
    const list = listIn(section);
    if (!list || players.has(section)) return;
    style();
    const { events } = read(section);
    const body = section.querySelector(":scope > .slide-body") || section;
    // The list says every event: a fragment beside it is ignored (SPEC), its step is not reveal.js's either.
    body.querySelectorAll(".fragment").forEach((el) => { if (!el.closest("aside")) el.classList.remove("fragment"); });
    const clicks = [];
    events.forEach((e, k) => { if (!e.broken && isClick(e)) clicks.push(k); });
    clicks.forEach((k, n) => {
      const step = document.createElement("span");
      step.className = "fragment ev-step";
      step.dataset.fragmentIndex = String(n);
      step.setAttribute("aria-hidden", "true");
      body.append(step);
    });
    const player = { section, events, clicks, chain: events.map((_e, k) => chainOf(events, k)), step: 0, done: [], timers: [], fired: new Set(), open: false, off: [], mode: mode || "live", where: where || "audience" };
    // (a countdown counts presenting, and in the Presenter view's previews; it stands still in a picture or a print)
    player.ticks = player.mode === "live" || (player.mode === "still" && player.where === "presenter");
    players.set(section, player);
    section.classList.add("has-events");
    for (const e of events) if (!e.broken && e.trigger.kind === "click" && e.trigger.el) e.trigger.el.classList.add("ev-clickable");
    instantly(section, () => {
      initial(player);
      // (the last state: a zoom left out, the slide shown whole; nothing plays)
      if (player.mode === "final") events.forEach((e) => { if (!e.broken && allowed(e, player.where)) for (const a of e.actions) if (a.verb !== "zoom") perform(a, { section, instant: true, still: true }); });
    });
  }
  // Runs a chain (chainOf), at the step the slide is at: at once, or each in its time (live).
  function run(player, chain, instant) {
    const step = player.step, still = player.mode !== "live";
    for (const { k: j, at } of chain) {
      const go = (now) => {
        const event = player.events[j];
        const undo = [];
        const how = { section: player.section, instant: now || still, still, ticks: player.ticks, live: player.mode === "live" && !now };
        const doIt = () => { if (allowed(event, player.where)) for (const a of event.actions) { const u = perform(a, how); if (u) undo.push(u); } };
        if (now || still) instantly(player.section, doIt); else doIt();
        player.done.push({ step, k: j, undo });
        if (now || still) player.fired.add(j); // (undone, it may come again: undoFrom)
      };
      if (instant || still) {
        go(true);
        // Done at once (a slide reached going backwards, a preview), a video or sound played here has also ended: what its
        // end and its times start is done too, at the same step (a click on a thing still waits for the click).
        for (const a of player.events[j].actions) {
          if (a.verb !== "play" || !a.ref) continue;
          player.events.forEach((e, m) => {
            if (e.broken || player.fired.has(m) || !(e.trigger.kind === "end" || e.trigger.kind === "at") || e.trigger.ref !== a.ref) return;
            player.fired.add(m);
            run(player, player.chain[m], true);
          });
        }
      } else if (at === 0) go(false);
      else {
        const timer = { step, fire: () => { clearTimeout(timer.id); player.timers = player.timers.filter((t) => t !== timer); go(false); } };
        timer.id = setTimeout(timer.fire, at);
        player.timers.push(timer);
      }
    }
  }
  // What came in at step `from` and after it, undone, last first.
  function undoFrom(player, from, instant) {
    for (const timer of player.timers.filter((t) => t.step >= from)) clearTimeout(timer.id);
    player.timers = player.timers.filter((t) => t.step < from);
    const doIt = () => {
      while (player.done.length && player.done[player.done.length - 1].step >= from) {
        const entry = player.done.pop();
        player.fired.delete(entry.k);
        for (const u of entry.undo.reverse()) u();
      }
    };
    if (instant || player.mode !== "live") instantly(player.section, doIt); else doIt();
  }
  // The triggers that are not clicks, while the slide is on show: a video's end or time, a click on a thing.
  // A time on the slide ("at 30s") waits presenting and in the Presenter view's previews; reached going backwards, or in
  // a preview of another kind, it has come already (sync). `back`: the slide was reached going backwards.
  function listen(player, back) {
    const fire = (k) => { if (player.fired.has(k)) return; player.fired.add(k); run(player, player.chain[k], false); };
    player.events.forEach((e, k) => {
      if (e.broken) return;
      const t = e.trigger, el = t.el;
      if (t.kind === "at" && !t.ref) {
        if (back || !player.ticks) { player.fired.add(k); run(player, player.chain[k], true); return; }
        const id = setTimeout(() => fire(k), (t.time || 0) * 1000);
        player.off.push(() => clearTimeout(id));
        return;
      }
      if (player.mode !== "live" || onThing(e)) return; // (a thing's own events: below)
      if ((t.kind === "end" || t.kind === "at") && mediaOf(el) && mediaOf(el).localName !== "iframe") {
        const m = mediaOf(el);
        const on = t.kind === "end" ? () => fire(k) : () => { if (m.currentTime >= (t.time || 0)) fire(k); };
        const name = t.kind === "end" ? "ended" : "timeupdate";
        m.addEventListener(name, on);
        player.off.push(() => m.removeEventListener(name, on));
      }
    });
    // (the slide the speaker steers in the Presenter view is a still preview, and its things answer too: steering)
    if (player.mode !== "live" && !steering) return;
    // A click on a thing, the pointer over it: the thing's own sequence, apart from the steps (as PowerPoint's triggers).
    // Each click on it (each time the pointer comes over it; on a touch screen a tap is that) does the next of its events
    // not yet done, in the list's order, with what follows it; the steps stay where they are. Undone with the step they
    // came at, they come again in their turn. The page hears of it ("deck-things"), to tell the other window (things()).
    // In the slide the speaker steers (the Presenter view) the pointer passing over a thing does nothing: a click on it
    // does its next event, written as a click on it or as the pointer over it, one sequence of the thing's events.
    const sequences = new Map();
    player.events.forEach((e, k) => {
      if (e.broken || !onThing(e) || !e.trigger.el) return;
      const kind = steering ? "click" : e.trigger.kind, key = kind + " " + e.trigger.ref;
      if (!sequences.has(key)) sequences.set(key, { el: e.trigger.el, kind, ks: [] });
      sequences.get(key).ks.push(k);
      if (steering) e.trigger.el.classList.add("ev-clickable");
    });
    for (const { el, kind, ks } of sequences.values()) {
      const next = () => {
        const k = ks.find((j) => !player.fired.has(j));
        if (k == null) return;
        fire(k);
        document.dispatchEvent(new CustomEvent("deck-things"));
      };
      const name = kind === "hover" ? "pointerenter" : "click";
      const on = (event) => { if (kind === "click") event.stopPropagation(); next(); };
      el.addEventListener(name, on);
      player.off.push(() => el.removeEventListener(name, on));
    }
  }
  // The slide is left: every event undone, at once, its listeners gone.
  function leave(player) {
    undoFrom(player, -1, true);
    player.off.splice(0).forEach((off) => off());
    player.step = 0;
    player.open = false;
    player.fired.clear();
  }
  // reveal.js moved: the slide on show brought to the step reveal.js shows (its visible .ev-step), one step at a time
  // when it went one step, at once when it jumped (a slide reached going backwards, a preview told where to be).
  let current = null;
  function sync(Reveal) {
    const now = Reveal.getCurrentSlide && Reveal.getCurrentSlide();
    const player = now ? players.get(now) : null;
    if (current && current !== player) { leave(current); current = null; }
    if (!player || player.mode === "final" || player.mode === "initial") return;
    current = player;
    const target = player.section.querySelectorAll(".ev-step.visible").length;
    if (!player.open) {
      player.open = true;
      for (const chain of opening(player.events)) run(player, chain, target > 0); // (reached going backwards: at once)
      listen(player, target > 0);
    }
    if (target > player.step) {
      const one = target === player.step + 1;
      while (player.step < target) {
        // (a delay still waiting fires now: the next press does not wait for it, as in PowerPoint)
        for (const timer of player.timers.slice()) timer.fire();
        player.step += 1;
        run(player, player.chain[player.clicks[player.step - 1]], !one);
      }
    } else if (target < player.step) {
      undoFrom(player, target + 1, target < player.step - 1);
      player.step = target;
    }
  }
  // The things' events done on the slide on show, in the order they came (their numbers in the list): the window the
  // audience sees and the slide the speaker steers tell each other, with where the talk is (theme/deck.js), as the steps.
  function things() {
    if (!current) return [];
    return current.done.filter((d) => !current.events[d.k].broken && onThing(current.events[d.k])).map((d) => d.k);
  }
  // The other window's things(), on this slide (indexh, indexv: reveal.js's state, which it comes with): those not done
  // here are done, in that order. (One the other window has undone came with a step gone back, undone here by that step.)
  function follow(state) {
    if (!current || !state || !Array.isArray(state.things) || !reveal) return 0;
    const at = reveal.getIndices(current.section);
    if (at.h !== state.indexh || (at.v || 0) !== (state.indexv || 0)) return 0;
    const done = new Set(things());
    let count = 0;
    for (const k of state.things) {
      const e = current.events[k];
      if (done.has(k) || !e || e.broken || !onThing(e)) continue;
      current.fired.add(k);
      run(current, current.chain[k], false);
      count += 1;
    }
    return count; // (how many were done here)
  }
  // `how.steering`: this page is the one the speaker steers (the Presenter view's current slide), where a still preview's
  // things answer clicks and the pointer too.
  let steering = false;
  function start(Reveal, how) {
    reveal = Reveal;
    steering = !!(how && how.steering);
    const again = () => sync(Reveal);
    for (const name of ["slidechanged", "fragmentshown", "fragmenthidden", "ready"]) Reveal.on(name, again);
    again();
  }

  // ------------------------------------------------------------------ the editor's preview of a row
  // The slide on the page shown as it stands after event `upto` of `events` (each action's thing as `el` on the page),
  // at once, nothing played, zoomed or reworded (the slide stays where and as it is edited); clear() puts it back. Hidden things
  // stay faint in the editor (the rule under :root.editing).
  const previews = new WeakMap();
  function preview(section, events, upto) {
    clear(section);
    style();
    const undo = [];
    instantly(section, () => {
      const seen = new Set();
      for (const e of events) {
        if (e.broken) continue;
        for (const a of e.actions) {
          if ((a.verb !== "show" && a.verb !== "hide") || !a.el || seen.has(a.el)) continue;
          seen.add(a.el);
          if (a.verb === "show") { const was = classesOf(a.el); a.el.classList.add("ev-hidden"); undo.push(() => putClasses(a.el, was)); }
        }
      }
      events.slice(0, upto + 1).forEach((e) => {
        if (e.broken) return;
        for (const a of e.actions) {
          if (/^(play|pause|seek|zoom|countdown|set|add|go)$/.test(a.verb)) continue; // (the words stay as written while edited)
          const u = perform(a, { section, instant: true, still: true });
          if (u) undo.push(u);
        }
      });
    });
    previews.set(section, undo);
  }
  function clear(section) {
    const undo = section && previews.get(section);
    if (!undo) return;
    previews.delete(section);
    instantly(section, () => { for (const u of undo.reverse()) u(); });
  }

  return { seconds, timeSaid, parseLine, lineOf, actionSaid, isClick, onThing, follows, read, listIn, fragmentGroups, plainOnly, TRIGGERS, ACTIONS, EFFECTS, CONDITIONS, WHERE,
    prepare, start, sync, things, follow, preview, clear, players: (section) => players.get(section) };
})();
