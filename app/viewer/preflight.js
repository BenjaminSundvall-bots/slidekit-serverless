// preflight.js: Pre-flight, the checklist before a talk, in the presenter view (queue item 5b,
// 2026-12-01). Benjamin: "Something I find myself doing before every presentation is a dry run …
// I am always nervous that I forget something. Then I can just do, not think."
//
// One screen over the presenter view, opened from its bar or offered when it opens (never forced;
// "Don't offer again" stays off). Automatic checks show their state live, ✓ ! or ✗, each with a
// one-line fix; what a browser cannot find out (Firefox has no Window Management or Battery API)
// is a box to tick by hand instead, never a guess. Then the things to do by hand, as boxes: a
// default list kept in the preferences (presenter.preflight.items, edited here: add, remove,
// reorder as lines) and this talk's own items (meta "preflight" in the presentation file, lines).
// All green says Ready, with Start presenting right there. The ticks are this run's; the last
// run's result is remembered in this browser with its date. A 30-second dry run steps the
// audience's window through the first three slides and back.
window.SlidePreflight = (() => {
  const DEFAULT_ITEMS = ["Notifications and Do Not Disturb: turned off", "Other apps closed or muted", "Screen sharing tested (in a call: share the audience's window, not this one)",
    "Water at hand", "A backup copy: an exported file on a USB stick or in the cloud", "The clicker charged", "The room's screen: resolution and shape checked"];
  let api = null, box = null, rows = {}, ticks = {}, streams = [], timers = [], placed = null, clickerWaiting = null;

  const icon = { ok: "✓", warn: "!", bad: "✗", wait: "…", manual: "", info: "i" };
  function row(id, label, manual) {
    const { h } = api;
    const tick = h("input", { type: "checkbox", className: "pf-tick" });
    tick.addEventListener("change", () => { ticks[id] = tick.checked; set(id, tick.checked ? "ok" : "manual"); });
    const made = h("li", { className: "pf-row pf-wait" }, h("span", { className: "pf-state", "aria-hidden": "true" }, icon.wait), manual ? tick : "",
      h("span", { className: "pf-what" }, h("b", {}, label), h("small", { className: "pf-fix" }, "")), h("span", { className: "pf-act" }));
    made.dataset.id = id;
    rows[id] = { el: made, tick, status: manual ? "manual" : "wait", manual };
    if (manual) { made.classList.replace("pf-wait", "pf-manual"); made.querySelector(".pf-state").textContent = ""; }
    return made;
  }
  // A check's state and its one line: ok, warn, bad, info, manual (a box to tick), wait.
  function set(id, status, fix, actions) {
    const r = rows[id];
    if (!r) return;
    if (status === "manual" && !r.manual) {
      // The browser cannot tell: the check becomes a box to tick.
      r.manual = true;
      r.el.insertBefore(r.tick, r.el.querySelector(".pf-what"));
    }
    r.status = status === "manual" && ticks[id] ? "ok" : status;
    if (r.manual && r.status === "ok") { r.tick.checked = true; ticks[id] = true; } // a test that passed ticks its box
    r.el.className = "pf-row pf-" + r.status;
    r.el.querySelector(".pf-state").textContent = r.manual && (status === "manual" || status === "ok") ? "" : icon[r.status] || "";
    if (fix !== undefined) r.el.querySelector(".pf-fix").textContent = fix;
    if (actions !== undefined) r.el.querySelector(".pf-act").replaceChildren(...actions);
    // What is found wrong can be accepted as it is, by the speaker, never by itself: it then counts as ready.
    const act = r.el.querySelector(".pf-act");
    act.querySelectorAll(".pf-accept").forEach((b) => b.remove());
    if (r.status === "warn" || r.status === "bad") {
      const accept = api.button("Fine as is", "Count this as ready: you know, and it is fine for this presentation", () => { ticks[id] = true; set(id, "ok", r.el.querySelector(".pf-fix").textContent + " (Fine as is, said by you.)"); }, "pf-accept");
      act.append(accept);
    }
    sum();
  }
  function sum() {
    if (!box) return;
    const all = Object.values(rows), left = all.filter((r) => !["ok", "info"].includes(r.status));
    const ready = !left.length;
    box.querySelector(".pf-sum").textContent = ready ? "Ready" : `${all.length - left.length} of ${all.length} ready`;
    box.classList.toggle("pf-ready", ready);
    api.core.local.set("slide-deck-preflight:" + api.talk, { at: new Date().toISOString(), ready, done: all.length - left.length, of: all.length });
  }

  // ---------------------------------------------------------------- the automatic checks
  async function screens() {
    if ("isExtended" in screen) set("screens", screen.isExtended ? "ok" : "bad", screen.isExtended ? "A second screen is connected." : "Only one screen: connect the projector or the second screen.");
    else set("screens", "manual", "This browser cannot tell (no Window Management): tick when the projector or second screen is connected.");
  }
  function audience() {
    const s = api.state;
    if (!s.attached) { set("audience", "bad", "The audience's window is not open.", [api.button("Open it", "Open the audience's window", () => api.openWindow())]); return; }
    placed = null;
    api.pipe.say("where", {});
    timers.push(setTimeout(() => {
      if (!placed) { set("audience", "manual", "The window is open but did not say where it is: tick when it is full screen on the other screen."); return; }
      const other = placed.extended === false ? false : placed.screenLeft !== (screen.availLeft || 0) || Math.abs(placed.left - window.screenX) > screen.width / 2;
      if (!placed.full) set("audience", "warn", "Open, but not full screen: press F in it (on the projector).");
      else if (other) set("audience", "ok", "Open, full screen, on the other screen.");
      else set("audience", "warn", "Full screen, but on this screen: drag it to the projector, then press F.");
    }, 600));
  }
  async function microphone() {
    const meter = api.h("meter", { className: "pf-meter", min: 0, max: 1, value: 0 });
    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streams.push(stream);
        const context = new AudioContext(), analyser = context.createAnalyser();
        context.createMediaStreamSource(stream).connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        let heard = false;
        const loop = () => {
          if (!box) { context.close(); return; }
          analyser.getByteTimeDomainData(data);
          const level = Math.min(1, Math.max(...data.map((v) => Math.abs(v - 128))) / 64);
          meter.value = level;
          if (level > 0.08 && !heard) { heard = true; set("mic", "ok", "Hearing you. (Nothing is recorded; it stays in this browser.)", [meter]); }
          requestAnimationFrame(loop);
        };
        loop();
        set("mic", "warn", "Microphone on: say something…", [meter]);
      } catch (error) {
        set("mic", "bad", error && error.name === "NotAllowedError" ? "Not allowed: let this page use the microphone (the icon in the address bar)." : "No microphone found: plug one in or choose it in the system.", [api.button("Try again", "", start)]);
      }
    };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { set("mic", "manual", "This browser cannot test it here: tick when the microphone works."); return; }
    set("mic", "manual", "For calls and recordings: Test shows a level (nothing is recorded). Tick if you need no microphone.", [api.button("Test", "Listen for a moment", start)]);
  }
  async function camera() {
    const start = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        streams.push(stream);
        const preview = api.h("video", { className: "pf-camera", muted: true, autoplay: true, playsInline: true });
        preview.srcObject = stream;
        set("camera", "ok", "The camera works (shown only here).", [preview]);
      } catch (error) {
        set("camera", "bad", error && error.name === "NotAllowedError" ? "Not allowed: let this page use the camera." : "No camera found.", [api.button("Try again", "", start)]);
      }
    };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { set("camera", "manual", "This browser cannot test it here: tick when the camera works."); return; }
    set("camera", "manual", "For calls: Test shows you to yourself. Tick if you need no camera.", [api.button("Test", "Show the camera for a moment", start)]);
  }
  // Every picture and video of the talk loads (YouTube needs the internet).
  async function media() {
    const deck = await api.deck();
    if (!deck) { set("media", "manual", "The slides could not be read here: tick when you have clicked through them."); return; }
    const files = deck.files || {};
    const wanted = [];
    let youtube = 0;
    for (const s of deck.slides) {
      const t = document.createElement("template");
      t.innerHTML = s.text;
      const base = s.assets ? `/slides/${s.assets.split("/").map(encodeURIComponent).join("/")}/` : "";
      const url = (v) => (!v ? null : /^deck-file:/.test(v) ? files[v.slice(10)] || null : /^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(v) ? v : base + v);
      t.content.querySelectorAll("img[src]").forEach((img) => wanted.push(["img", url(img.getAttribute("src"))]));
      t.content.querySelectorAll("video").forEach((v) => wanted.push(["video", url(v.getAttribute("data-src") || v.getAttribute("src"))]));
      youtube += t.content.querySelectorAll("youtube-video").length;
    }
    const load = ([kind, src]) => new Promise((done) => {
      if (!src) { done(false); return; }
      if (src.startsWith("data:")) { done(true); return; }
      if (kind === "img") { const i = new Image(); i.onload = () => done(true); i.onerror = () => done(false); i.src = src; setTimeout(() => done(false), 10000); return; }
      fetch(src, { method: "HEAD" }).then((r) => done(r.ok), () => done(false));
    });
    const results = await Promise.all(wanted.map(load));
    const failed = wanted.filter((w, k) => !results[k]).length;
    let online = navigator.onLine;
    if (youtube) online = await new Promise((done) => { const i = new Image(); i.onload = () => done(true); i.onerror = () => done(false); i.src = "https://i.ytimg.com/vi/aqz-KE-bpKQ/default.jpg?" + Date.now(); setTimeout(() => done(false), 6000); });
    if (failed) set("media", "bad", `${failed} of ${wanted.length} pictures and videos do not load: ./slide check names them.`);
    else if (youtube && !online) set("media", "warn", `All ${wanted.length} pictures and videos load, but ${youtube} YouTube video${youtube > 1 ? "s need" : " needs"} the internet, which is not there.`);
    else set("media", "ok", `All ${wanted.length} pictures and videos load` + (youtube ? `, and the ${youtube} YouTube video${youtube > 1 ? "s" : ""} can play.` : "."));
  }
  async function fonts() {
    await document.fonts.ready;
    const bad = [...document.fonts].filter((f) => f.status === "error").map((f) => f.family);
    set("fonts", bad.length ? "warn" : "ok", bad.length ? `Not loaded: ${[...new Set(bad)].join(", ")} (a fallback is used).` : "The fonts are loaded.");
  }
  async function battery() {
    if (!navigator.getBattery) { set("battery", "manual", "This browser cannot tell: tick when the charger is plugged in."); return; }
    const b = await navigator.getBattery();
    const say = () => {
      const pct = Math.round(b.level * 100);
      if (b.charging) set("battery", "ok", `Charging (${pct} %).`);
      else set("battery", pct < 30 ? "bad" : "warn", `On battery, ${pct} %: plug in the charger.`);
    };
    say();
    b.addEventListener("chargingchange", say);
    b.addEventListener("levelchange", say);
  }
  function offline(deck) {
    const youtube = deck ? deck.slides.filter((s) => /<youtube-video/.test(s.text)).length : 0;
    if (api.exported) set("offline", youtube ? "warn" : "ok", youtube ? `Works offline, except ${youtube} YouTube slide${youtube > 1 ? "s" : ""} (they show a picture and a link).` : "This file works with no internet at all.");
    else set("offline", "info", "Shown from the tool on this computer. For a presentation elsewhere, take an exported file (File → Export… in the editor).");
  }
  function clicker() {
    const test = () => {
      set("clicker", "warn", "Press your clicker's next key now…", []);
      clickerWaiting = (event) => {
        clickerWaiting = null;
        set("clicker", "ok", `It arrived: ${event.key === " " ? "Space" : event.key}. (The presentation did not move.)`, [api.button("Again", "", test)]);
      };
      timers.push(setTimeout(() => { if (clickerWaiting) { clickerWaiting = null; set("clicker", "bad", "Nothing arrived in 10 s: is it paired, and is this window in front?", [api.button("Try again", "", test)]); } }, 10000));
    };
    set("clicker", "manual", "Test it: press Test, then the clicker's next key. Or tick if you use none.", [api.button("Test", "Wait for the clicker's next key", test)]);
  }
  function teleprompter() {
    const t = api.tp();
    const clock = api.elapsed();
    const parts = [t.on ? `Teleprompter on, at ${t.pacing === "steady" ? t.lpm + " lines a minute" : t.wpm + " words a minute"}` : "Teleprompter off (T turns it on)"];
    parts.push(clock > 5 ? `the clock has run ${Math.floor(clock / 60)}:${String(clock % 60).padStart(2, "0")}` : "the clock at 0:00");
    set("pacing", clock > 5 ? "warn" : "ok", parts.join("; ") + ".", clock > 5 ? [api.button("Reset the clock", "", () => { api.resetClock(); teleprompter(); })] : []);
  }
  function hidden() {
    const list = api.hidden();
    set("hidden", "info", list.length ? `Skipped when presenting: ${list.map((s) => `${s.title}`).join(", ")}.` : "No hidden slides: every slide is shown.");
  }

  // ---------------------------------------------------------------- the panel
  function itemsNow() {
    const mine = api.core.pref("presenter.preflight.items", DEFAULT_ITEMS);
    return Array.isArray(mine) ? mine.filter((x) => typeof x === "string" && x.trim()) : DEFAULT_ITEMS;
  }
  async function open(given) {
    api = given;
    close();
    const { h } = api;
    rows = {}; ticks = {};
    const deck = await api.deck();
    const talkItems = String((deck && deck.meta && deck.meta.preflight) || "").split("\n").map((s) => s.trim()).filter(Boolean);
    const list = h("ul", { className: "pf-list" },
      row("screens", "Second screen"), row("audience", "The audience's window: open, on the other screen, full screen"), row("mic", "Microphone"), row("camera", "Camera"),
      row("media", "Pictures and videos load"), row("fonts", "Fonts"), row("battery", "Battery and charger"), row("offline", "Offline"), row("clicker", "Clicker"),
      row("pacing", "Teleprompter and timer"), row("hidden", "Hidden slides"));
    const manual = h("ul", { className: "pf-list pf-manual-list" }, ...itemsNow().map((label, k) => row("item-" + k, label, true)),
      ...talkItems.map((label, k) => row("talk-" + k, label + " (this presentation)", true)));
    const last = api.core.local.get("slide-deck-preflight:" + api.talk, null);
    const start = api.button("Start presenting", "Ready: start from the first slide, the clock at 0:00", () => { close(); api.startNow(); }, "pf-start");
    box = h("div", { className: "pf", role: "dialog", "aria-label": "Checklist" },
      h("div", { className: "pf-head" }, h("h2", {}, "Checklist"), h("span", { className: "pf-sum" }, ""),
        h("small", { className: "pf-last" }, last ? `Last run ${new Date(last.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}: ${last.ready ? "ready" : `${last.done} of ${last.of} ready`}` : "First run for this presentation"),
        api.button("✕", "Close (Esc); nothing is lost", close, "pf-close")),
      h("div", { className: "pf-body" }, h("h3", {}, "Checked for you"), list, h("h3", {}, "To do by hand"), manual,
        h("div", { className: "pf-edit" },
          api.button("Edit the list…", "The things to do before every presentation, on this computer (preferences): add, remove, reorder", () => editList()),
          api.live ? api.button("This presentation's own…", "Items only for this presentation, kept in its file", () => editTalk(talkItems)) : "",
          api.live ? api.button("Make a backup export", "Export this presentation as one file (the Export dialog, with your last settings), for a USB stick or the cloud", () => backup()) : "")),
      h("div", { className: "pf-foot" }, api.button("Run a 30-second dry run", "Steps the audience's window through the first three slides, then back", dryRun), start));
    document.body.append(box);
    box.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.stopPropagation(); close(); } });
    window.addEventListener("keydown", clickerKey, true);
    sum();
    screens(); audience(); microphone(); camera(); media(); fonts(); battery(); offline(deck); clicker(); teleprompter(); hidden();
    box.querySelector(".pf-close").focus();
  }
  function clickerKey(event) {
    if (!clickerWaiting || !box) return;
    if (!["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "ArrowLeft", "PageUp", "b", "B", "."].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    clickerWaiting(event);
  }
  function close() {
    for (const s of streams) s.getTracks().forEach((t) => t.stop());
    streams = [];
    timers.forEach(clearTimeout);
    timers = [];
    clickerWaiting = null;
    window.removeEventListener("keydown", clickerKey, true);
    if (box) box.remove();
    box = null;
  }
  // A list of items edited one a line; Keep gives `save` the lines, then the checklist is drawn again.
  function editItems(title, hint, lines, items, tip, save) {
    const { h } = api;
    const area = h("textarea", { className: "pf-area", rows: lines, value: items.join("\n") });
    const pop = h("div", { className: "pf-pop" }, h("b", {}, title), h("small", {}, hint), area,
      h("div", {}, api.button("Cancel", "", () => pop.remove()), api.button("Keep", tip, async () => {
        await save(area.value.split("\n").map((s) => s.trim()).filter(Boolean));
        pop.remove();
        open(api);
      }, "pf-keep")));
    box.append(pop);
    area.focus();
  }
  function editList() {
    editItems("Before every presentation, on this computer", "One item a line; reorder by moving lines. Empty: the defaults again.", 9, itemsNow(), "Kept in the preferences",
      (lines) => api.setPrefs({ "presenter.preflight.items": lines.length ? lines : null }));
  }
  function editTalk(items) {
    editItems("Only for this presentation", "One item a line (\"Demo video unmuted\"); kept in the presentation file, under meta.", 5, items, "Written into the presentation file, as one commit",
      (lines) => api.saveTalkItems(lines.join("\n")));
  }
  async function backup() {
    const id = "item-" + itemsNow().findIndex((x) => /backup/i.test(x));
    try {
      const made = await api.exportDialog();
      if (!made) return;
      if (rows[id]) { rows[id].tick.checked = true; ticks[id] = true; set(id, "ok", `Made ${made.file} (${made.size}); copy it to the stick or the cloud.`); }
    } catch (error) {
      if (rows[id]) set(id, "manual", "The export failed: " + error.message);
    }
  }
  // Three slides on the audience's window, then back where it was.
  function dryRun() {
    const was = api.state.n || 1;
    [1, 2, 3].forEach((n, k) => timers.push(setTimeout(() => api.go(n), k * 2500)));
    timers.push(setTimeout(() => api.go(was), 7500));
  }

  return { open, close, isOpen: () => !!box, placed: (data) => { placed = data; }, DEFAULT_ITEMS,
    // For the checks: a check's state, and ticking a box.
    status: () => Object.fromEntries(Object.entries(rows).map(([id, r]) => [id, r.status])),
    tick: (id) => { if (rows[id]) { rows[id].tick.checked = true; ticks[id] = true; set(id, "ok"); } } };
})();
