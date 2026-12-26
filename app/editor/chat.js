// chat.js: the Chat panel at the right of the editor page, a chat with Claude Code about this
// presentation. It is an add-on: the editor works fully without it, and without Claude Code
// the panel says so and nothing else happens. The server keeps everything (app/backend/chat.py):
// which Claude Code sessions this presentation has used, which one is connected, the turns,
// and the one turn that runs at a time. This file only shows that and sends messages.
//
// The panel shares the room at the right with Code (workspace.js lays them out): opening one
// closes the other. Whether it was open is remembered in this browser.
(() => {
  const core = window.SlideCore;
  const h = core.h;
  const OPEN = "editor.chat.open";
  let host = null;        // { deck, view, api, fit }
  let panel = null, body = null, head = null, form = null, input = null, status = null;
  let state = null;       // the last GET /api/chat
  let live = null;        // the running turn, from /api/chat/wait
  let seq = -1, polling = false, ticking = null, menuOpen = null;
  let suggest = { pieces: [], files: {} }; // Claude's suggestions not yet decided (GET /api/chat/suggestions)
  let onSlide = null, peeking = "";        // the bar over the slide, and which text of the suggestion it shows ("before", "after" or "")
  let picture = null;                      // the "show Claude this slide" toggle
  const open = () => document.documentElement.classList.contains("chatting");

  const when = (iso) => {
    if (!iso) return "";
    const t = new Date(iso), days = (Date.now() - t) / 864e5;
    return days < 1 && t.getDate() === new Date().getDate() ? t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : days < 6 ? t.toLocaleDateString([], { weekday: "short" }) + " " + t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : t.toLocaleDateString();
  };
  const seconds = (ms) => (ms >= 60000 ? `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s` : `${(ms / 1000).toFixed(1)} s`);
  const button = core.button;

  // An answer as text: paragraphs, `code` and code blocks. Nothing in it is ever parsed as HTML.
  function prose(text) {
    const out = h("div", { className: "chat-text" });
    const parts = String(text || "").split(/```[^\n]*\n?/);
    parts.forEach((part, i) => {
      if (i % 2) { out.append(h("pre", {}, part.replace(/\n$/, ""))); return; }
      for (const para of part.split(/\n{2,}/)) {
        if (!para.trim()) continue;
        const p = h("p");
        para.split(/(`[^`\n]+`)/).forEach((bit, j) => p.append(j % 2 ? h("code", {}, bit.slice(1, -1)) : bit));
        out.append(p);
      }
    });
    return out;
  }

  function turnView(turn) {
    const box = h("div", { className: "chat-turn" + (turn.outside ? " outside" : "") });
    box.append(h("div", { className: "chat-user" }, h("span", { className: "chat-who" }, turn.outside ? "You, in a terminal" : "You"), prose(turn.user),
      turn.picture ? h("div", { className: "chat-hint" }, "with a picture of the slide") : null));
    const tools = (turn.tools || []).length ? h("details", { className: "chat-tools" },
      h("summary", {}, `${turn.tools.length} step${turn.tools.length > 1 ? "s" : ""}: ${turn.tools[turn.tools.length - 1]}`),
      ...turn.tools.map((t) => h("div", {}, t))) : null;
    const meta = [turn.at ? when(turn.at) : "", turn.ms ? seconds(turn.ms) : "",
      typeof turn.cost === "number" ? `about $${turn.cost.toFixed(turn.cost < 0.1 ? 3 : 2)} at API prices` : ""].filter(Boolean).join(" · ");
    box.append(h("div", { className: "chat-claude" }, h("span", { className: "chat-who" }, "Claude"),
      tools, turn.reply ? prose(turn.reply) : null,
      turn.ok === false ? h("div", { className: "chat-error" }, "This turn did not finish: " + (turn.error || "no reason given")) : null,
      (turn.changed || []).length ? changedView(turn) : null,
      turn.suggested ? h("div", { className: "chat-changed" }, `Suggested ${turn.suggested} change${turn.suggested > 1 ? "s" : ""} in ${(turn.suggested_files || []).join(", ")}`) : null,
      meta ? h("div", { className: "chat-meta" }, meta) : null));
    return box;
  }

  // What a Direct turn changed: one commit, with Undo (git revert) while nothing has changed those files since.
  function changedView(turn) {
    const n = turn.changed.length;
    const list = h("details", { className: "chat-files" }, h("summary", {}, `Changed ${n} file${n === 1 ? "" : "s"}`), ...turn.changed.map((f) => h("div", {}, f)));
    const undo = turn.commit && !turn.undone ? button("Undo", "Take this turn's changes back (a commit of its own; the history keeps both)", async () => {
      const done = await call("undo", { session: state.connected.id, commit: turn.commit });
      if (done) { host.api.toast(`Took back what Claude changed (${done.changed.length} file${done.changed.length === 1 ? "" : "s"}).`); await afterChange({ changed: done.changed, looks: done.changed.some((f) => /^(themes|layouts)\//.test(f)) }); }
    }, "chat-undo") : null;
    return h("div", { className: "chat-changed" + (turn.undone ? " undone" : "") }, list, turn.undone ? h("span", { className: "chat-hint" }, " · undone") : null,
      turn.history ? h("span", { className: "chat-hint" }, " · not recorded: " + turn.history) : null, undo);
  }

  // ---------------------------------------------------------------- the server
  async function call(action, more) {
    try { return await core.post("/api/chat/" + action, { deck: host.deck.name, ...(more || {}) }); } catch (error) { host.api.toast(error.message, true); return null; }
  }
  async function refresh() {
    try { state = await core.get("/api/chat?deck=" + encodeURIComponent(host.deck.name)); } catch (error) { state = { available: false, why: "The server did not answer: " + error.message }; }
    live = state.busy ? { busy: state.busy, queued: state.queued } : null;
    seq = state.seq;
    if (state.available) {
      try { suggest = await core.get("/api/chat/suggestions?deck=" + encodeURIComponent(host.deck.name)); } catch (error) { suggest = { pieces: [], files: {} }; }
    }
    draw();
    drawOnSlide();
  }
  // Long polling: the server holds the question until something changed. While a turn runs only
  // its live part is drawn again; when it has ended, everything is asked for again.
  async function poll() {
    if (polling) return;
    polling = true;
    // (A turn that runs goes on being followed when the panel is closed, for the code pane, say:
    // what it changes still reaches the slide and the code.)
    while (open() || live) {
      let got = null;
      try { got = await core.get(`/api/chat/wait?deck=${encodeURIComponent(host.deck.name)}&after=${seq}`); } catch (error) { await new Promise((r) => setTimeout(r, 3000)); continue; }
      if (got.seq === seq) continue;
      const was = live;
      seq = got.seq;
      live = got.busy ? { busy: got.busy, queued: got.queued } : null;
      if (live && was) drawLive();
      else await refresh();
      if (!live && was && got.last && (got.last.changed || []).length) await afterChange(got.last);
    }
    polling = false;
  }

  // Claude changed files (a Direct turn, or an Undo): what is open here shows them at once, without
  // loading the page again (editor/outline.js, sync): changed slides take their new text, a changed
  // outline (new, moved or deleted slides, sections) is drawn again in place; the slide being edited
  // with changes of one's own keeps them, and that is said. New or changed themes and layouts are
  // read again, here and on the library page.
  const isTalkFile = (f) => f === `presentations/${host.deck.name}.json` || f === `presentations/${host.deck.name}/presentation.json`;
  async function afterChange(last) {
    const files = last.changed || [];
    if (last.looks || files.some((f) => /^(themes|layouts)\//.test(f))) await refreshLooks();
    if (!files.some((f) => isTalkFile(f) || f.startsWith("slides/"))) return;
    if (window.SlideOutline && window.SlideOutline.sync) await window.SlideOutline.sync("Claude");
    else changed(files);
  }

  // Themes and layouts read again: the editor's lists, its stylesheets, and the library page in another tab.
  async function refreshLooks() {
    try { window.SLIDE_LOOKS = await core.get("/api/looks"); } catch (error) { return; }
    if (host.api.setLooks) host.api.setLooks(window.SLIDE_LOOKS);
    for (const link of document.querySelectorAll('link[href^="/theme/looks/"]')) link.href = link.href.split("?")[0] + "?v=" + Date.now();
    try { const pipe = new BroadcastChannel("slide-deck-looks"); pipe.postMessage("changed"); pipe.close(); } catch (error) { /* no other tab hears it */ }
  }

  // Claude wrote files: the slides on screen are as they were until the page loads them again.
  function changed(files) {
    const ours = files.filter((f) => isTalkFile(f) || host.deck.slides.some((s) => "slides/" + s.file === f));
    if (!ours.length) return;
    const load = button("Show the changes", "Load the presentation again with Claude's changes", async () => {
      if (!(await host.api.settle())) return;
      const at = host.view.here(), file = (host.deck.slides[at] || {}).file;
      core.session.set("slide-deck-at:" + host.deck.name, { at, slide: file, said: "Claude's changes are loaded." });
      location.reload();
    }, "chat-primary");
    body.append(h("div", { className: "chat-notice" }, `Claude changed ${ours.length === 1 ? ours[0] : ours.length + " files of this presentation"}. `, load));
    body.scrollTop = body.scrollHeight;
  }

  // ---------------------------------------------------------------- drawing
  function draw() {
    if (!panel) return;
    closeMenu();
    head.replaceChildren();
    body.replaceChildren();
    // Its own ×, at the header's end (workspace.css: order), the chat being a panel of its own.
    head.append(button("×", "Close the chat", () => toggle(false), "chat-close"));
    if (!state) return;
    if (!state.available) {
      head.append(h("span", { className: "chat-title" }, "Chat"));
      body.append(h("div", { className: "chat-empty" }, h("p", {}, state.why),
        h("p", { className: "chat-hint" }, "With Claude Code installed (the claude command), this panel holds a chat about this presentation that can also be opened in a terminal.")));
      form.hidden = true;
      return;
    }
    form.hidden = false;
    const chat = state.connected;
    if (!chat) {
      head.append(h("span", { className: "chat-title" }, "Chat"));
      body.append(start());
    } else {
      const title = button(chat.title + " ▾", "Switch, rename, start a new chat, disconnect, or open this chat in a terminal", (event) => menu(event.currentTarget), "chat-switch");
      // Direct: Claude writes the files, each turn one commit with Undo. Suggest: it proposes, and each piece is accepted or discarded.
      const modeButton = (mode, label, tip) => {
        const b = button(label, tip, async () => { if (chat.mode !== mode && await call("mode", { session: chat.id, mode })) await refresh(); }, "chat-mode-" + mode);
        b.classList.toggle("on", chat.mode === mode);
        return b;
      };
      head.append(title, h("span", { className: "chat-modes", role: "group", "aria-label": "How Claude changes things" },
        modeButton("direct", "Editing", "Editing: Claude changes your files now; each turn is one entry in the history, with Undo per turn"),
        modeButton("suggest", "Suggesting", "Suggesting: Claude proposes changes to slides and presentations, which you accept or discard one by one")));
      if (chat.note) body.append(h("div", { className: "chat-note" }, chat.note, " ", h("span", { className: "chat-hint" }, "In a terminal: "), h("code", {}, chat.terminal)));
      if (!chat.history.length && !live) body.append(h("div", { className: "chat-empty" }, h("p", {}, "Ask about this presentation, or ask for changes to it."),
        h("p", { className: "chat-hint" }, chat.mode === "suggest"
          ? "Suggesting: Claude proposes changes to slides and presentations, shown on the slide, and you accept or discard each piece."
          : "Editing: Claude works as it would in a terminal in the library: it can fetch the web, run commands, and change slides, presentations, themes and layouts. What a turn changes is one entry in the history, with Undo.")));
      for (const turn of chat.history) body.append(turnView(turn));
    }
    status = h("div", { className: "chat-live" });
    body.append(status);
    drawLive();
    if (suggest.pieces.length) body.append(suggestions());
    body.scrollTop = body.scrollHeight;
  }

  // ---------------------------------------------------------------- Claude's suggestions
  //
  // Claude writes into a staging copy (app/backend/proposals.py); each changed element there is a
  // suggestion, grouped here by slide, with Accept and Discard each and for all of them. On the
  // slide, a bar shows Claude's version or the slide before it, the elements outlined.
  const KIND = { changed: "Changed", added: "Added", removed: "Removed", "new-file": "New file", "delete-file": "File deleted", presentation: "Presentation" };
  const WHERE = { notes: " in the speaker notes", handout: " in the slide notes", slide: "", file: "" };
  const slideOf = (rel) => (rel.startsWith("slides/") ? rel.slice(7) : null);
  function placeWords(rel) {
    const info = suggest.files[rel];
    if (isTalkFile(rel)) return "This presentation";
    if (rel.startsWith("presentations/")) return "Another presentation: " + rel.slice(14);
    if (info && info.places.length) return `Slide ${info.places.map((n) => n + 1).join(", ")}`;
    return rel.endsWith(".html") ? "Not in this presentation" : "A file";
  }
  function lines(text, className) {
    return String(text || "").split("\n").filter((line, i, all) => line || i < all.length - 1).map((line) => h("div", { className }, line || " "));
  }
  function pieceView(p) {
    const accept = button("Accept", "Write this into the slide", () => decide("accept", [p.id]), "chat-primary");
    accept.disabled = Boolean(p.conflict);
    const box = h("div", { className: "chat-piece " + p.kind + (p.conflict ? " conflict" : "") },
      h("div", { className: "chat-piece-head" }, h("span", { className: "chat-piece-kind" }, KIND[p.kind] + WHERE[p.where]), h("span", { className: "edit-gap" }),
        button("Discard", "Leave this suggestion out", () => decide("discard", [p.id])), accept),
      p.words.length ? h("div", { className: "chat-piece-words" }, p.words.join("; ") + ".") : null,
      p.kind !== "presentation" ? h("div", { className: "chat-diff" }, ...lines(p.kind === "new-file" ? "" : p.before, "del"), ...lines(p.kind === "delete-file" ? "" : p.after, "ins")) : null,
      p.conflict ? h("div", { className: "chat-conflict" }, "Not written: " + p.conflict + ". Discard it, or ask Claude again.") : null);
    return box;
  }
  function suggestions() {
    const box = h("div", { className: "chat-suggestions" });
    const all = suggest.pieces.map((p) => p.id);
    box.append(h("div", { className: "chat-suggest-head" }, h("b", {}, `Claude's suggestions (${all.length})`), h("span", { className: "edit-gap" }),
      button("Decline all", "Leave all of them out", () => decide("discard", all)),
      button("Accept all", "Write all of them into the files, as one entry in the history", () => decide("accept", suggest.pieces.filter((p) => !p.conflict).map((p) => p.id)), "chat-primary")));
    const groups = new Map();
    for (const p of suggest.pieces) groups.set(p.file, [...(groups.get(p.file) || []), p]);
    for (const [rel, pieces] of groups) {
      const info = suggest.files[rel];
      const go = info && info.places.length ? button("Show", "Go to this slide and show the suggestion on it", () => { host.view.go(info.places[0]); setTimeout(() => peek("after"), 300); }) : null;
      box.append(h("div", { className: "chat-group" }, h("div", { className: "chat-group-head" }, h("span", {}, placeWords(rel)), h("code", {}, slideOf(rel) || rel), go),
        ...pieces.map(pieceView)));
    }
    return box;
  }

  // The bar over the slide when Claude suggests something for it: its version, or the slide before it.
  function hereFile() {
    const slide = host.deck.slides[host.view.here()];
    return slide ? "slides/" + slide.file : "";
  }
  function peek(which) {
    const info = suggest.files[hereFile()];
    if (!info || which === peeking) { host.api.unpeek(); peeking = ""; drawOnSlide(); return; }
    if (host.api.peek(info[which])) peeking = which;
    drawOnSlide();
  }
  function drawOnSlide() {
    if (!onSlide) {
      onSlide = h("div", { className: "edit-ui ws-ui chat-onslide", hidden: true });
      document.body.append(onSlide);
    }
    if (peeking && !(window.SlideEditor.state().viewing === "suggestion")) peeking = ""; // Esc came back to the slide
    const rel = hereFile(), mine = open() && suggest.pieces.filter((p) => p.file === rel);
    onSlide.hidden = !mine || !mine.length;
    if (onSlide.hidden) { if (peeking) { host.api.unpeek(); peeking = ""; } return; }
    const toggle = (which, label, tip) => { const b = button(label, tip, () => peek(which)); b.classList.toggle("on", peeking === which); return b; };
    onSlide.replaceChildren(h("span", { className: "chat-dot-static" }),
      h("span", {}, `Claude suggests ${mine.length} change${mine.length > 1 ? "s" : ""} here`),
      toggle("before", "Before", "The slide as it is, with what would change outlined"),
      toggle("after", "After", "The slide as Claude would have it, with what changed outlined"),
      button("Accept these", "Write the suggestions for this slide into it", () => decide("accept", mine.filter((p) => !p.conflict).map((p) => p.id)), "chat-primary"),
      button("Discard these", "", () => decide("discard", mine.map((p) => p.id))));
  }

  async function decide(action, ids, all) {
    if (!ids.length) return;
    const chosen = suggest.pieces.filter((p) => ids.includes(p.id));
    // Unsaved changes of one's own to a slide come first: they are never written over.
    const editing = window.SlideEditor.state();
    if (action === "accept" && editing.dirty && chosen.some((p) => p.file === "slides/" + editing.file)) {
      host.api.toast(`You have changes to ${editing.file} that are not saved. Save or undo them first, then accept.`, true);
      return;
    }
    if (peeking) { host.api.unpeek(); peeking = ""; }
    const response = await fetch("/api/chat/" + action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deck: host.deck.name, ids, all: Boolean(all) }) });
    let answer = {};
    try { answer = await response.json(); } catch (error) { /* said below */ }
    if (answer.shared_slides && !all) {
      const words = answer.shared_slides.map((s) => `${s.slide}: also in ${[...new Set(s.users.map((u) => u.title))].join(", ")}`);
      const choice = await host.api.ask("These slides are shown in other presentations too", [...words, "Accepting changes them there as well."],
        [["all", "Change them everywhere"], ["cancel", "Cancel"]], "cancel");
      if (choice === "all") return decide(action, ids, true);
      return;
    }
    if (!response.ok || answer.error) { host.api.toast("Not done: " + (answer.error || response.statusText), true); await refresh(); return; }
    if (action === "accept") {
      for (const [slide, text] of Object.entries(answer.files || {})) host.api.fromDisk(slide, text);
      const n = (answer.accepted || []).length;
      if (answer.conflicts && answer.conflicts.length) host.api.toast(`${n} accepted; ${answer.conflicts.length} not written: ${answer.conflicts[0].why}.`, true);
      else host.api.toast(answer.history ? `Accepted, but no version was recorded: ${answer.history}` : `Accepted ${n} suggestion${n === 1 ? "" : "s"}.`, Boolean(answer.history));
      // A change to this talk's outline is drawn again in place (editor/outline.js, sync), as after a Direct turn.
      const outline = chosen.some((p) => isTalkFile(p.file) && answer.accepted.includes(p.id));
      await refresh();
      if (outline && window.SlideOutline && window.SlideOutline.sync) await window.SlideOutline.sync("an accepted suggestion");
      else if (outline) changed([`presentations/${host.deck.name}/presentation.json`]);
      return;
    }
    await refresh();
  }

  // The running turn and the messages waiting; the box to type in is read-only while a turn runs.
  function drawLive() {
    if (!status) return;
    clearInterval(ticking);
    status.replaceChildren();
    const busy = live && live.busy;
    const blocked = busy || (state && state.connected && state.connected.terminal_busy);
    input.readOnly = false;
    form.classList.toggle("busy", Boolean(blocked));
    input.placeholder = blocked ? "Claude is working. What you send now waits and goes next." : "A message to Claude about this presentation (Enter sends, Shift+Enter a new line)";
    if (busy && busy.terminal || (!busy && state && state.connected && state.connected.terminal_busy)) {
      status.append(h("div", { className: "chat-busy" }, "This session is open in a terminal and working there. Messages wait until it has finished."));
    } else if (busy) {
      const clock = h("span", { className: "chat-clock" });
      const tick = () => { clock.textContent = seconds(Date.now() - busy.started * 1000); };
      tick();
      ticking = setInterval(tick, 500);
      status.append(turnView({ user: busy.user, reply: busy.reply, tools: busy.tools, ok: true }),
        h("div", { className: "chat-busy" }, h("span", { className: "chat-dot" }), "Claude is working… ", clock));
    }
    for (const text of (live && live.queued) || []) status.append(h("div", { className: "chat-queued" }, h("span", { className: "chat-who" }, "Waiting to be sent"), prose(text)));
    const near = body.scrollHeight - body.scrollTop - body.clientHeight < 120;
    if (near) body.scrollTop = body.scrollHeight;
  }

  // No chat connected: a new one, one of this presentation's earlier chats, or another session.
  // (Flat rows with an icon, as the side panel's, panel.js; cohesion audit item 12.)
  function spRow(label, note, icon, tip, run, className) {
    const b = button("", tip, run, "sp-row " + (className || ""));
    if (icon && window.SlideToolbar) b.insertAdjacentHTML("beforeend", window.SlideToolbar.svg(icon));
    b.append(h("span", { className: "sp-row-text" }, h("b", {}, label), note ? h("small", {}, note) : null));
    return b;
  }
  function start() {
    const box = h("div", { className: "chat-start" });
    box.append(h("p", { className: "sp-note" }, "A chat is a Claude Code session in the library folder about this presentation; it can be opened in a terminal too. Use counts against your Claude subscription."));
    box.append(spRow("New chat", "A new Claude Code session", "newChat", "Start a new Claude Code session for this presentation", async () => { if (await call("new")) await refresh(); input.focus(); }, "chat-new"));
    box.append(spRow("Connect to another session…", "One started in the library folder, in a terminal say", "link", "A Claude Code session started in the library folder, in a terminal say", () => sessions(box), "chat-link"));
    if (state.chats.length) {
      box.append(h("h4", { className: "chat-heading" }, "Recent chats"));
      for (const chat of state.chats) box.append(spRow(chat.title, [when(chat.last_used), chat.last].filter(Boolean).join(" · "), "chat", "Connect this chat again", async () => { if (await call("connect", { session: chat.id })) await refresh(); }, "chat-recent"));
    }
    return box;
  }

  async function sessions(box) {
    const list = h("div", { className: "chat-sessions" }, h("h4", { className: "chat-heading" }, "Sessions in the library folder"));
    box.querySelector(".chat-sessions")?.remove();
    box.append(list);
    let found = [];
    try { found = (await core.get("/api/chat/sessions?deck=" + encodeURIComponent(host.deck.name))).sessions; } catch (error) { list.append(h("p", { className: "chat-hint" }, error.message)); }
    if (!found.length) list.append(h("p", { className: "chat-hint" }, "None were found. Paste a session id below."));
    for (const s of found) {
      const note = [when(new Date(s.time * 1000).toISOString()), s.attached ? "on " + s.attached : "", s.turns ? `${s.turns} turn${s.turns > 1 ? "s" : ""}` : "", s.readable ? "" : "its transcript is not understood"].filter(Boolean).join(" · ");
      list.append(spRow(s.title || "(no messages yet)", note, "chat", s.attached && s.attached !== host.deck.name ? `Connected to the presentation ${s.attached}; connecting moves it here` : "Connect this session", () => connect(s.id), "chat-recent"));
    }
    const pasted = h("input", { type: "text", placeholder: "or paste a session id", className: "chat-paste", spellcheck: false });
    pasted.addEventListener("keydown", (event) => { if (event.key === "Enter") connect(pasted.value.trim()); });
    list.append(h("div", { className: "chat-row" }, pasted, button("Connect", "", () => connect(pasted.value.trim()))));
  }

  async function connect(id, move) {
    const got = await call("connect", { session: id, move: Boolean(move) });
    if (!got) return;
    if (got.elsewhere) {
      if (await window.SlideCore.ask({ title: "Move this chat here?", text: `It is the chat of the presentation “${got.elsewhere}”. A chat belongs to one presentation at a time.`, action: "Move it here" })) return connect(id, true);
      return;
    }
    await refresh();
  }

  function closeMenu() { if (menuOpen) { menuOpen.remove(); menuOpen = null; } }
  function menu(anchor) {
    if (menuOpen) { closeMenu(); return; }
    const chat = state.connected;
    const busy = Boolean(live && live.busy);
    const item = (label, run, disabled, tip) => { const b = button(label, tip || "", () => { closeMenu(); run(); }); b.disabled = Boolean(disabled); return b; };
    const why = busy ? "Not while Claude is working on a turn" : "";
    const others = state.chats.filter((c) => !c.connected);
    const box = h("div", { className: "chat-menu" },
      ...others.slice(0, 8).map((c) => item("↪ " + c.title, async () => { if (await call("connect", { session: c.id })) refresh(); }, busy, why || "Switch to this chat")),
      others.length ? h("hr") : null,
      item("New chat", async () => { if (await call("new")) refresh(); }, busy, why),
      item("Rename…", async () => {
        const said = await window.SlideCore.ask({ title: "Rename this chat", fields: [{ name: "title", label: "Name", value: chat.title }], action: "Rename", check: (v) => (v.title ? "" : "Give it a name.") });
        if (said && await call("rename", { session: chat.id, title: said.title })) refresh();
      }),
      item("Open in a terminal…", () => terminal(chat)),
      item("Disconnect", async () => { if (await call("disconnect")) refresh(); }, busy, why || "The session stays; it is only detached from this panel"),
      item("Forget this chat", async () => {
        if (await window.SlideCore.ask({ title: "Forget this chat?", text: "It leaves this presentation's list. The chat itself stays in Claude Code and can be connected again.", action: "Forget it" })
          && await call("forget", { session: chat.id })) refresh();
      }, busy, why));
    const r = anchor.getBoundingClientRect(), p = panel.getBoundingClientRect();
    const z = core.zoomOf(panel); // (the panel zoomed by ui.scale: its own pixels)
    Object.assign(box.style, { left: (r.left - p.left) / z + "px", top: (r.bottom - p.top + 4) / z + "px" });
    panel.append(box);
    menuOpen = box;
    core.opened(anchor, box); // (its button pressed while it is open)
  }

  function terminal(chat) {
    const command = h("code", {}, chat.terminal);
    const copy = button("Copy", "", async () => { try { await navigator.clipboard.writeText(chat.terminal); copy.textContent = "Copied"; } catch (error) { getSelection().selectAllChildren(command); } });
    body.append(h("div", { className: "chat-notice" }, "The same session in a terminal: ", command, " ", copy,
      h("div", { className: "chat-hint" }, "While it works there, this panel waits. Turns made there show here when Claude Code's transcript can be read.")));
    body.scrollTop = body.scrollHeight;
  }

  // ---------------------------------------------------------------- sending
  async function send() {
    const text = input.value.trim();
    if (!text) return;
    const here = host.view.here();
    const chosen = window.SlideOutline && window.SlideOutline.chosenAt ? window.SlideOutline.chosenAt() : [];
    const withPicture = picture.classList.contains("on");
    input.value = "";
    const got = await call("send", { text, here, chosen, picture: withPicture });
    if (!got) { input.value = text; return; }
    picture.classList.remove("on");
    if (!state.connected) await refresh();
    poll();
  }

  // ---------------------------------------------------------------- the panel
  function build() {
    head = h("div", { className: "chat-head" });
    body = h("div", { className: "chat-body" });
    input = h("textarea", { className: "chat-input", rows: 3, spellcheck: true });
    input.addEventListener("keydown", (event) => {
      event.stopPropagation(); // the editor's keys are not for this box
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(); }
    });
    picture = button("Show Claude this slide", "Send a picture of the slide on screen (as saved) with the next message", () => picture.classList.toggle("on"), "chat-picture");
    form = h("div", { className: "chat-form" }, input, h("div", { className: "chat-row" }, picture,
      h("span", { className: "edit-gap" }), button("Send", "Send (Enter)", send, "chat-primary")),
      h("span", { className: "chat-hint" }, "Counts against your Claude subscription."));
    panel = h("div", { className: "edit-ui ws-ui ws-chat" }, head, body, form);
    panel.addEventListener("pointerdown", (event) => { if (menuOpen && !menuOpen.contains(event.target) && !event.target.closest(".chat-switch")) closeMenu(); });
    document.body.append(panel);
  }

  // The chat and the Code view are apart (Benjamin, 2026-12-02): they meet only when the code is beside the slide.
  const codeBeside = () => !!(window.SlideWorkspace && window.SlideWorkspace.codeBeside && window.SlideWorkspace.codeBeside());
  async function toggle(on) {
    const want = on === undefined ? !open() : Boolean(on);
    if (want === open()) return;
    if (want && codeBeside()) await host.api.toggleCode();
    document.documentElement.classList.toggle("chatting", want);
    core.choose(OPEN, want);
    if (!want) { drawOnSlide(); return; }
    if (!panel) build();
    await refresh();
    poll();
    input.focus();
  }

  function start_(given) {
    host = given;
    if (!host.deck.name) return; // one slide by itself: there is no presentation to chat about
    // The Code view beside the slide takes the chat's room: the chat steps aside (under the slide, the default, it does not).
    new MutationObserver(() => { if (open() && codeBeside()) toggle(false); })
      .observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    // The bar over the slide follows the slide on screen (and Esc, which ends showing a suggestion).
    window.Reveal.on("slidechanged", () => { peeking = ""; drawOnSlide(); });
    document.addEventListener("keyup", (event) => { if (event.key === "Escape" && peeking) drawOnSlide(); });
    // Open as it was left: the preference editor.chat.open, kept as the panel is opened and closed.
    if (core.pref(OPEN, false) === true) toggle(true);
  }

  // A message put ready in the box, for the person to send (Enter) or change: Comments → "Ask Claude to do these" (comments.js).
  async function prefill(text) {
    await toggle(true);
    if (!input) return false;
    input.value = text;
    input.focus();
    return true;
  }

  window.SlideChat = { start: start_, toggle, open, prefill };
})();
