// history.js: the History panel (5e, 2026-12-01), one implementation for the library page and
// the editor, opened from the clock icon in their top bars (core.js, historyButton) and loaded on
// the first click. It shows the library's git as a person needs it: where it stands with its
// upstream, the versions (the tool's automatic ones marked and gathered into runs, one's own
// standing out), and the settings: Automatic or Manual history, syncing by itself or by hand.
// What it does is the server's (app/backend/sync.py, app/backend/history.py); styles in core/history.css.
// In the browser version (app/server/) the other copy is a repository on GitHub, reached with a token kept on
// this device (in words: a key): the panel knows it by GET /api/github/token answering. It is then about history
// (Benjamin, 2026-12-27): one line at the top says where the library's other copy is ("On this device only" with
// Back up to GitHub…, core/backup.js's dialog; or "Backed up to owner/name · when" with Sync now), the versions come
// right after it, and the sync address, the key's row and the settings are behind More (hubLine, morePart).
window.SlideHistory = (() => {
  const core = window.SlideCore;
  const h = core.h;
  let panel = null, filter = "all", openRuns = new Set(), choices = {};
  const context = () => (typeof window.SlideHistoryContext === "function" ? window.SlideHistoryContext() : {}) || {};
  const get = (path) => fetch(path, { cache: "no-store" }).then((r) => r.json());
  const button = core.button;
  const when = core.ago;
  let said = { text: "", bad: false };
  const say = (text, bad) => { said = { text, bad: !!bad }; };

  // (browser version) What a fetch or push under way is doing, shown in the status line while the action waits.
  function watch() {
    if (!data.github) return () => {};
    const timer = setInterval(async () => {
      try {
        const { busy } = await get("/api/github/token");
        if (!busy || !panel) return;
        let line = panel.querySelector(".hp-said");
        if (!line) { line = h("p", { className: "hp-said", role: "status" }); panel.querySelector(".hp-head").after(line); }
        line.className = "hp-said";
        line.textContent = busy;
      } catch (error) { /* (asked again at the next turn) */ }
    }, 700);
    return () => clearInterval(timer);
  }

  async function act(path, body, done) {
    const unwatch = watch();
    try {
      const answer = await core.post(path, body || {});
      if (answer.ok === false || answer.error) say(answer.error || "That did not work.", true);
      else say(done || "Done.");
      return answer;
    } catch (error) {
      say(error.message, true);
      return null;
    } finally {
      unwatch();
      load(); // (what the action changed, read again)
    }
  }

  // ---------------------------------------------------------------- status at a glance
  function statusPart(s) {
    if (!s.git) return [h("p", { className: "hp-warn" }, `This library has no history: ${s.reason}.`)];
    const parts = [];
    // (Plain words, cohesion audit 7: git's branch, upstream and its address only on hover.)
    const line = h("p", { className: "hp-line", title: s.upstream ? `${s.branch} → ${s.upstream}` : s.branch },
      s.upstream ? h("b", {}, "Synced with another copy") : h("b", {}, "Not synced to another computer"),
      s.upstream ? h("span", { className: "hp-counts", title: "Versions here not sent yet (↑), and versions there not here yet (↓)" }, ` ↑${s.ahead} ↓${s.behind}`) : null);
    parts.push(line);
    if (s.upstream) {
      parts.push(h("p", { className: "hp-quiet" },
        s.ahead ? `${s.ahead} version${s.ahead === 1 ? " is" : "s are"} not sent yet. ` : "Everything here is sent. ",
        s.behind ? `${s.behind} from the other copy ${s.behind === 1 ? "is" : "are"} not here yet. ` : "",
        `Last looked ${when(s.fetched)}.`));
    }
    parts.push(waitingLine(s));
    if (s.busy) parts.push(h("p", { className: "hp-warn" }, s.busy));
    return parts;
  }
  // Changes that are saved and not a version yet, in one quiet line (null when there are none).
  function waitingLine(s) {
    const n = s.uncommitted.length;
    return n ? h("p", { className: "hp-quiet", title: s.uncommitted.join("\n") },
      `${n} change${n === 1 ? "" : "s"} saved but not yet a version` + (s.mode === "manual" ? " (manual history: Save version makes one)" : " (a version when the visit ends)") + ".") : null;
  }

  // ---------------------------------------------------------------- the browser version: one line, and More
  let more = false;
  const repoOf = (url) => { const at = /github\.com[/:]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(url || ""); return at ? at[1] : ""; };
  function hubLine(s) {
    const opener = button(more ? "More ▾" : "More ▸", s.upstream ? "The sync address, this device's access to GitHub, automatic or manual history" : "Automatic or manual history, syncing by itself", () => { more = !more; draw(); }, "hp-more");
    opener.setAttribute("aria-expanded", String(more));
    const busy = s.busy ? h("p", { className: "hp-warn" }, s.busy) : null;
    if (!s.upstream) {
      return [h("div", { className: "hp-row hp-backup" }, h("b", { className: "hp-grow" }, "On this device only"),
        button("Back up to GitHub…", "Keep a copy of the library in a GitHub repository, so it is safe and other devices can get it", () => core.backUp({ done: () => load() }), "hp-main"), opener), busy];
    }
    const repo = repoOf(s.url), hub = data.github, failed = hub.signed_out ? "" : s.sync.error;
    // (A sign-in with GitHub that ended on this device: said in the line's place, with the way back in.)
    // (The same when someone signed out by hand of a library that is backed up.)
    if (hub.signed_out || (s.upstream && !hub.saved && hub.signin)) {
      return [h("div", { className: "hp-row hp-backup" }, h("span", { className: "hp-grow" }, h("b", {}, hub.signed_out ? "Signed out of GitHub" : "Not signed in to GitHub"), h("span", { className: "hp-quiet" }, " · nothing is sent or fetched until you sign in; your library is safe on this device")),
        hub.signin && window.SlideBackup ? button("Sign in again", "Goes to GitHub and comes back to the library page", () => window.SlideBackup.signIn(hub.signin, { then: "sync" }), "hp-main") : null, opener), busy];
    }
    const where = repo ? h("a", { href: "https://github.com/" + repo, target: "_blank", rel: "noopener noreferrer", title: "Open it on GitHub" }, repo) : s.url;
    const waits = [s.ahead ? `${s.ahead} not sent yet` : "", s.behind ? `${s.behind} not here yet` : ""].filter(Boolean).join(", ");
    return [h("div", { className: "hp-row hp-backup", title: `${s.branch} → ${s.upstream}` },
      h("span", { className: "hp-grow hp-token" }, failed ? h("b", {}, "Backup failed: ") : h("b", {}, "Backed up to "), failed ? failed : where,
        failed ? null : h("span", { className: "hp-quiet" }, ` · ${when(s.sync.pushed || s.fetched)}` + (waits ? ` · ${waits}` : ""))),
      button(failed ? "Try again" : "Sync now", "Bring in what GitHub has, then send what it lacks", () => act("/api/sync/now", {}, "In step with GitHub."), failed ? "hp-main" : ""), opener), busy];
  }
  // Behind More: the existing controls, moved (the sync address without "Try it": Use this address tries it first).
  function morePart(s) {
    const hub = data.github, parts = [];
    if (s.upstream) {
      const input = h("input", { type: "text", className: "hp-url", placeholder: "https://github.com/owner/repository", value: s.url || "" });
      input.setAttribute("aria-label", "Sync address");
      input.title = "Where the other copy of this library is kept: a repository on GitHub (owner/repository is enough)";
      parts.push(h("h4", {}, "Sync address"), h("div", { className: "hp-row" }, input,
        button("Use this address", "Sync with this repository instead: it is tried first, and nothing changes if it does not answer", () => act("/api/sync/upstream", { url: input.value.trim() }, "Syncing: the other copy has everything."))));
    }
    if (s.upstream || hub.saved || hub.signed_out) parts.push(...tokenPart(hub, repoOf(s.url).split("/")[1] || ""));
    parts.push(...settingsPart(s, true));
    return [h("div", { className: "hp-more-body" }, ...parts.filter(Boolean))];
  }

  // ---------------------------------------------------------------- the upstream
  // (The server on a computer, any git address. The browser version draws hubLine and morePart instead: draw().)
  function upstreamPart(s) {
    if (!s.git) return [];
    // The tool's own folder (its examples) is never synced: said, with no address to give (app/backend/sync.py, own()).
    if (s.own) return [h("h4", {}, "Sync address"), h("p", { className: "hp-quiet hp-own" }, s.own)];
    const input = h("input", { type: "text", className: "hp-url", placeholder: "An address (https://…) or a folder", value: s.url || "" });
    input.setAttribute("aria-label", "Sync address");
    input.title = "Where another copy of this library is kept: a git address (GitHub, GitLab, a server) or a folder, as a USB stick";
    const test = button("Try it", "Whether the address answers (it changes nothing)", () => act("/api/sync/test", { url: input.value.trim() }, "The address answers."));
    const set = button(s.upstream ? "Use this address" : "Start syncing", s.upstream ? "Sync with this address instead" : "Send this library there, then keep the two in step",
      () => act("/api/sync/upstream", { url: input.value.trim() }, "Syncing: the other copy has everything."), "hp-main");
    return [h("h4", {}, "Sync address"), h("div", { className: "hp-row" }, input, test, set),
      s.upstream ? null : h("p", { className: "hp-quiet" }, "Give an address to keep another copy of this library in step, on another computer or a server.")];
  }

  // ---------------------------------------------------------------- the GitHub key (browser version)
  // (GitHub calls it a token; a person reads "key" everywhere. Its page on GitHub, filled in, is core/backup.js's.)
  const KEYS = "https://github.com/settings/personal-access-tokens";
  let swapping = false;
  function tokenPart(hub, repo) {
    const link = (text, href, tip) => h("a", { href, target: "_blank", rel: "noopener noreferrer", title: tip }, text);
    const make = () => link("Make a key on GitHub", window.SlideBackup ? window.SlideBackup.keyUrl(repo) : KEYS + "/new", "Opens GitHub's page for a new key, filled in: choose your repository there, then Generate token");
    const field = () => {
      const input = h("input", { type: "password", className: "hp-url", placeholder: "Paste the key here (github_pat_…)", autocomplete: "off", spellcheck: false });
      input.setAttribute("aria-label", "GitHub key");
      const save = async () => {
        if (!input.value.trim()) { say("Paste the key first.", true); return draw(); }
        // (`use`: the key becomes an account of this device, and this library syncs through it from now on.)
        const answer = await act("/api/github/token", { token: input.value.trim(), use: true }, "The key is saved on this device.");
        if (answer && answer.saved) swapping = false;
      };
      input.addEventListener("keydown", (event) => { if (event.key === "Enter") save(); });
      return [input, button("Save key", "Keep the key on this device, for syncing with GitHub", save, "hp-main")];
    };
    // Signed in with GitHub (the app of core/github-app.json): who, and Sign out. Not handed to another device: its
    // renewal works once, so two devices sharing it would end each other's; the other device signs in.
    if (hub.kind === "app") {
      return [h("h4", {}, "GitHub"),
        h("div", { className: "hp-row" }, h("span", { className: "hp-grow" }, `Signed in to GitHub as ${hub.name || hub.login || "you"}`),
          button("Sign out", "Remove the sign-in from this device (syncing stops until you sign in again)", () => act("/api/github/token", { token: "" }, "Signed out of GitHub on this device."))),
        h("p", { className: "hp-quiet hp-token" }, "Signing out removes the access from this device only. Which repositories the tool may use, and removing it from your account, is on GitHub: ",
          link("manage it there", (hub.signin && hub.signin.manage) || "https://github.com/settings/installations", "GitHub → Settings → Applications"), ".")];
    }
    if (!hub.saved && hub.signin && window.SlideBackup) {
      return [h("h4", {}, "GitHub"),
        h("div", { className: "hp-row" }, h("span", { className: "hp-grow" }, hub.signed_out ? "Signed out of GitHub: sign in again." : "This device is not signed in to GitHub, so nothing is sent or fetched."),
          button("Sign in with GitHub", "Goes to GitHub and comes back to the library page", () => window.SlideBackup.signIn(hub.signin, { then: "sync" }), "hp-main")),
        swapping ? null : h("p", { className: "hp-quiet" }, button("Use a key instead", "Without signing in: paste a key made on GitHub by hand", () => { swapping = true; draw(); }, "hp-more")),
        swapping ? h("p", { className: "hp-quiet hp-token" }, make(), ", copy it and paste it here.") : null,
        swapping ? h("div", { className: "hp-row" }, ...field(), button("Cancel", "", () => { swapping = false; draw(); })) : null];
    }
    if (!hub.saved) {
      return [h("h4", {}, "GitHub key"),
        h("p", { className: "hp-quiet hp-token" }, "No key is saved on this device, so nothing is sent or fetched. A key lets this device read and write your library's repository and nothing else. ",
          make(), ", copy it and paste it here."),
        h("div", { className: "hp-row" }, ...field()),
        h("p", { className: "hp-quiet" }, "It is kept on this device only, never inside the library.")];
    }
    return [h("h4", {}, "GitHub key"),
      h("p", { className: "hp-quiet hp-token" }, `A key ending in …${hub.ending} is saved on this device. `,
        link("Edit it on GitHub", KEYS, "Your keys on GitHub: which repositories one covers, when it runs out")),
      h("div", { className: "hp-row" },
        swapping ? null : button("Replace…", "Put another key in its place", () => { swapping = true; draw(); }),
        swapping ? null : button("Use on another device…", "Show this key as a code to scan and a link to copy, so another device can sync without a new key",
          () => core.load("/core/other-device.js").then(() => window.SlideOtherDevice.share(data.status && data.status.url))),
        button("Remove", "Forget the key on this device (syncing stops until another is saved; the key itself stays valid on GitHub until you delete it there)",
          () => { swapping = false; return act("/api/github/token", { token: "" }, "The key is removed from this device."); })),
      swapping ? h("p", { className: "hp-quiet hp-token" }, make(), ", copy it and paste it here.") : null,
      swapping ? h("div", { className: "hp-row" }, ...field(), button("Cancel", "Keep the key that is saved", () => { swapping = false; draw(); })) : null];
  }

  // ---------------------------------------------------------------- settings
  function settingsPart(s, hubbed) {
    if (!s.git) return [];
    const mode = (value, text, tip) => {
      const input = h("input", { type: "radio", name: "hp-mode", value, checked: s.mode === value });
      input.addEventListener("change", () => act("/api/history-mode", { mode: value }, value === "manual" ? "Manual history: changes are recorded when you Save version." : "Automatic history."));
      return h("label", { className: "hp-choice", title: tip }, input, " ", text);
    };
    const auto = h("input", { type: "checkbox", checked: s.sync.auto });
    auto.addEventListener("change", () => act("/api/sync/settings", { auto: auto.checked }, auto.checked ? "Syncing by itself." : "Syncing by hand: Get changes and Send changes."));
    const every = h("input", { type: "number", min: 1, max: 1440, step: 1, value: s.sync.interval, className: "hp-interval" });
    every.addEventListener("change", () => act("/api/sync/settings", { interval: Number(every.value) }, `Looking for changes every ${every.value} min.`));
    const parts = [h("h4", {}, "Settings"),
      h("div", { className: "hp-row" }, mode("automatic", "Automatic history", "every visit to a slide becomes a version by itself, marked auto"), mode("manual", "Manual", "nothing is recorded until Save version")),
      h("label", { className: "hp-choice", title: "With a sync address: look for changes there every few minutes, and send a minute after the last version" }, auto, " Sync by itself",
        h("span", { className: "hp-quiet" }, " (look every "), every, h("span", { className: "hp-quiet" }, " min, send a minute after a version)"))];
    if (s.upstream && !s.sync.auto) {
      parts.push(h("div", { className: "hp-row" },
        button("Get changes", "Bring the other copy's new versions here", () => act("/api/sync/pull", {}, "Got the changes.")),
        button("Send changes", "Send this library's new versions to the other copy", () => act("/api/sync/push", {}, "Sent."))));
    }
    if (s.sync.error && !hubbed) parts.push(h("p", { className: "hp-warn" }, s.sync.error));  // (the browser version says it in its one line)
    return parts;
  }

  // ---------------------------------------------------------------- a conflict
  function conflictPart(s) {
    const c = s.sync && s.sync.conflict;
    if (!c) return [];
    const rows = c.files.map((file) => {
      const pick = (side, text) => {
        const input = h("input", { type: "radio", name: "hp-c-" + file, value: side, checked: choices[file] === side });
        input.addEventListener("change", () => { choices[file] = side; });
        return h("label", {}, input, " ", text);
      };
      return h("div", { className: "hp-file" }, h("code", {}, file), pick("mine", "keep mine"), pick("theirs", "take theirs"));
    });
    return [h("div", { className: "hp-conflict", role: "alert" },
      h("b", {}, "Syncing is paused."),
      h("p", {}, `The other copy (${c.upstream}) changed the same lines as this library in ${c.files.length === 1 ? "this file" : "these files"}. Your work here is a version and safe; nothing was combined. Choose, file by file, which one stays:`),
      ...rows,
      h("div", { className: "hp-row" },
        button("Apply and go on", "One merge version that keeps what you chose; syncing goes on", () => act("/api/sync/resolve", { choices }, "Merged as you chose; syncing goes on."), "hp-main"),
        button("Later", "Leave it; syncing goes on and asks again at the next pull", () => act("/api/sync/continue", {}, "Left for later."))),
      // (No terminal reaches a library kept in the browser.)
      data.github ? null : h("p", { className: "hp-quiet" }, "Or in a terminal: ", h("code", {}, `cd "${s.library}" && git pull`), " and resolve as git says."))];
  }

  // ---------------------------------------------------------------- the versions
  // Who made a version, quietly after its time: the commit's own author, which the server says only for a library
  // synced with a repository (a library on this device alone has one person: nothing is said).
  const by = (version, lead = " · ") => (version.author ? h("span", { className: "hp-by", title: version.author }, lead + version.author) : null);
  function versionRow(c, ctx) {
    const items = c.items.slice(0, 4).map((item) => {
      const href = item.kind === "slide" && item.path ? core.urls.editor(ctx.presentation || "", item.path) : item.kind === "presentation" ? core.urls.editor(item.path) : "";
      const words = item.title || item.id; // (its id and file on hover)
      return href ? h("a", { href, title: `${item.id} · ${item.file}` }, words) : h("span", { title: `${item.id} · ${item.file}` }, words);
    });
    const restorable = c.items.filter((item) => (item.kind === "slide" && item.path) || item.kind === "presentation");
    const row = h("div", { className: "hp-commit" + (c.auto ? " auto" : " mine") },
      h("span", { className: "hp-when", title: new Date(c.time * 1000).toLocaleString() + (c.author ? ` · ${c.author}` : "") }, when(c.time), by(c, "")), // (the name under the time: the column is narrow)
      h("span", { className: "hp-dot" + (c.pushed ? " pushed" : ""), title: c.pushed ? "Synced" : "Not sent yet" }),
      h("span", { className: "hp-subject", title: `${c.short} ${c.subject}` }, c.auto ? h("i", { className: "hp-badge" }, "auto") : h("i", { className: "hp-badge mine" }, "yours"), " ",
        // The tool's: the body's first line (the title), then what it did; one's own: one's subject.
        c.auto && c.title ? h("span", {}, c.title, h("small", { className: "hp-what" }, " " + named(c, c.subject.replace(/^auto [^:]*: /, "")))) : named(c, c.subject.replace(/^auto /, ""))),
      items.length ? h("span", { className: "hp-items" }, ...items, c.items.length > 4 ? h("span", {}, `+${c.items.length - 4}`) : null) : null,
      restorable.length ? button("Restore…", "Bring a slide or the presentation back to this version: a new version, nothing rewritten", async () => {
        const name = (i) => `${i.kind === "presentation" ? "the presentation" : "the slide"} ${i.id}`;
        const said = await core.ask({ title: "Restore to this version?", text: (restorable.length === 1 ? `${name(restorable[0])[0].toUpperCase() + name(restorable[0]).slice(1)} comes back as it was ${day(c.time).toLowerCase()}.` : "Which one comes back as it was then?")
            + " It is recorded as a new version; nothing is lost.",
          choices: restorable.slice(0, 6).map((i, n) => ({ key: String(n), label: restorable.length === 1 ? "Restore" : "Restore " + name(i), primary: restorable.length === 1 })) });
        const item = said === null ? null : restorable[Number(said)];
        if (!item) return;
        await act("/api/sync/restore", { commit: c.id, kind: item.kind, id: item.kind === "slide" ? item.path : item.path }, `Restored ${item.id} to ${c.short}, as a new version.`);
      }, "hp-restore") : null);
    return row;
  }
  function versionsPart(list, ctx, note) {
    const filters = [["all", "All"], ["manual", "Yours only"], ctx.slide ? ["slide", "This slide"] : null, ctx.presentation ? ["presentation", "This presentation"] : null].filter(Boolean);
    const bar = h("div", { className: "hp-filters", role: "group" }, ...filters.map(([value, text]) => {
      const b = button(text, "", () => { filter = value; load(); }, filter === value ? "on" : "");
      b.setAttribute("aria-pressed", String(filter === value));
      return b;
    }));
    const out = [h("h4", {}, "Versions"), bar, note || null];
    // The tool's automatic versions in a row are one line, opened with a click; one's own always stand out.
    for (let k = 0; k < list.length;) {
      let j = k;
      while (j < list.length && list[j].auto) j += 1;
      const run = list.slice(k, j);
      if (run.length >= 3 && !openRuns.has(run[0].id)) {
        out.push(button(`${run.length} automatic versions, ${when(run[run.length - 1].time)} to ${when(run[0].time)} ▸`, "Show each", () => { openRuns.add(run[0].id); draw(); }, "hp-run"));
        k = j;
        continue;
      }
      if (run.length) { run.forEach((c) => out.push(versionRow(c, context()))); k = j; continue; }
      out.push(versionRow(list[k], context()));
      k += 1;
    }
    if (!list.length) out.push(h("p", { className: "hp-quiet" }, "No versions yet."));
    return out;
  }

  // ---------------------------------------------------------------- the panel
  let data = { status: null, commits: [] };
  async function load() {
    const ctx = context();
    const value = filter === "slide" ? ctx.slide : filter === "presentation" ? ctx.presentation : "";
    try {
      const [status, log, hub] = await Promise.all([get("/api/sync/status"), get(`/api/sync/log?what=${filter}&value=${encodeURIComponent(value || "")}`),
        get("/api/github/token").catch(() => null)]); // (only the browser version answers this one)
      data = { status, commits: log.commits || [], github: hub && typeof hub.saved === "boolean" ? hub : null };
      if (data.github) await core.backupModule().catch(() => null);  // (the key's page on GitHub, filled in: core/backup.js)
    } catch (error) {
      say("The history could not be read: " + error.message, true);
    }
    draw();
  }
  function draw() {
    if (!panel) return;
    const s = data.status;
    const keep = panel.querySelector(".hp-body") ? panel.querySelector(".hp-body").scrollTop : 0;
    // The browser version (a library of one's own with a history): the one line, More, then the versions.
    const hubbed = !!(s && data.github && s.git && !s.own);
    const body = h("div", { className: "hp-body" }, ...(!s ? [h("p", {}, "Reading the history…")]
      : hubbed ? [...hubLine(s), ...conflictPart(s), ...(more ? morePart(s) : []), ...versionsPart(data.commits, context(), waitingLine(s))]
        : [...statusPart(s), ...conflictPart(s), ...upstreamPart(s), ...settingsPart(s), ...versionsPart(data.commits, context())]).filter(Boolean));
    panel.replaceChildren(...[
      h("div", { className: "hp-head" }, h("b", {}, "Version history"), h("span", { className: "hp-gap" }),
        button("↻", "Read again", () => load(), "hp-icon"), button("✕", "Close (Esc)", close, "hp-icon")),
      said.text ? h("p", { className: "hp-said" + (said.bad ? " bad" : ""), role: "status" }, said.text) : null,
      body].filter(Boolean));
    body.scrollTop = keep;
  }
  function close() {
    closeMenu();
    if (!panel) return;
    panel.remove();
    panel = null;
    document.removeEventListener("keydown", keys, true);
  }
  // A question asked from here (SlideCore.ask: Restore…) has its own keys and clicks; the panel and the dropdown stay.
  const asked = (event) => Boolean(event.target.closest && event.target.closest("dialog.core-ask"));
  const keys = (event) => { if (event.key === "Escape" && panel && !asked(event)) { event.preventDefault(); event.stopPropagation(); close(); } };
  // ---------------------------------------------------------------- the clock's dropdown
  // As Google Slides' version history menu: the recent versions in plain words, newest first. On a
  // slide in the editor its versions come first, each shown in the slide's place by a click (a
  // preview, read-only) with Restore beside it; then the presentation's, each with Restore…; on the
  // library page the library's. Show all versions opens the whole panel (upstream, settings, every
  // version). Esc, a click outside or the clock again closes it, and the slide is the current one again.
  // In the editor the same list is the rail's History panel (editor/panel.js, embed()): `inline` then
  // holds how to close that panel, and there is no clock, no placing and no closing on a click outside.
  let menu = null, clock = null, menuSaid = { text: "", bad: false }, inline = null;
  const SHOWN = 5;
  const day = (seconds) => {
    const d = new Date(seconds * 1000), today = new Date();
    const time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === today.toDateString()) return "Today " + time;
    if (d.toDateString() === new Date(Date.now() - 86400000).toDateString()) return "Yesterday " + time;
    return d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + time;
  };
  // A version said in words: its title, else its subject with each slide's or presentation's id put as its title (cohesion audit 8).
  const named = (c, text) => (c.items || []).reduce((t, i) => (i.title && i.id ? t.split(i.id).join(`“${i.title}”`) : t), text);
  const plain = (c) => (c.auto && c.title ? c.title : named(c, c.subject.replace(/^auto [^:]*: /, "").replace(/^auto /, "")));
  const slideWords = (subject) => subject.replace(/^slide: .*?\.(?:html|link) /, "").replace(/^auto [^:]*: /, "") || "a change";
  function menuRow(main, small, run, extra) {
    const b = h("button", { type: "button", className: "hm-pick" }, h("b", {}, main), small ? h("small", {}, small) : null);
    if (extra && extra.by) { b.firstChild.append(extra.by); extra = extra.extra; } // ({ by, extra }: who made it, after the time)
    if (run) b.addEventListener("click", run); else b.disabled = true;
    return h("div", { className: "hm-row" }, b, extra || null);
  }
  async function drawMenu() {
    if (!menu) return;
    const mine = menu;
    const ctx = context(), v = ctx.versions;
    const parts = [];
    const [status, slide, talk] = await Promise.all([
      get("/api/sync/status").catch(() => null),
      v && ctx.slide ? v.list().catch((error) => ({ error: error.message })) : null,
      get(`/api/sync/log?what=${ctx.presentation ? "presentation" : "all"}&value=${encodeURIComponent(ctx.presentation || "")}&n=${ctx.presentation ? 4 : 6}`).catch(() => ({ commits: [] })),
    ]);
    if (!menu || menu !== mine) return;
    if (status && !status.git) {
      parts.push(h("p", { className: "hm-note" }, `This library has no history: ${status.reason}. Saving works all the same.`));
    } else {
      if (status) {
        const waiting = status.uncommitted.length, ahead = status.ahead || 0;
        parts.push(h("p", { className: "hm-note" },
          waiting ? (status.mode === "manual" ? `${waiting} changed file${waiting === 1 ? "" : "s"} not saved as a version yet (manual history).` : "The changes of this visit become a version when you leave the slide.")
            : status.upstream ? (ahead ? `Every change is a version; ${ahead} not synced yet.` : "Every change is a version, and synced.") : "Every change is a version."));
      }
      // This slide: the current version, then its recent ones; a click shows one in the slide's place.
      if (slide && !slide.error && slide.git !== false) {
        parts.push(h("h4", {}, "This slide"));
        const current = menuRow("Current version", slide.uncommitted ? "with this visit's changes" : "as last saved", () => { v.back(); markMenu(); });
        current.dataset.id = "";
        parts.push(current);
        for (const version of slide.versions.slice(0, SHOWN)) {
          const restore = button("Restore", "Make this version the slide again; the one now stays in the history", async () => {
            if (await v.restore()) menuSaid = { text: `This slide is back as it was ${day(Date.parse(version.date) / 1000).toLowerCase()}.`, bad: false };
            drawMenu();
          }, "hm-restore");
          const row = menuRow(day(Date.parse(version.date) / 1000), slideWords(version.subject), async () => {
            if (v.shown() === version.id) { v.back(); markMenu(); return; }
            if (await v.preview(version)) markMenu();
          }, { by: by(version), extra: restore });
          row.dataset.id = version.id;
          row.title = "Show this version in the slide's place (nothing changes until Restore)";
          parts.push(row);
        }
        if (!slide.versions.length) parts.push(h("p", { className: "hm-note" }, "No versions of this slide yet: leaving it after a change makes one."));
        if (ctx.slidePanel) parts.push(menuRow("This slide's versions and recent steps…", "", () => { closeMenu(); ctx.slidePanel(); }));
      } else if (slide && slide.error) {
        parts.push(h("p", { className: "hm-note bad" }, "This slide's versions could not be read: " + slide.error));
      }
      // The presentation's (or, on the library page, the library's) recent versions, each with Restore….
      const list = (talk.commits || []).slice(0, ctx.presentation ? 4 : 6);
      parts.push(h("h4", {}, ctx.presentation ? "This presentation" : "This library"));
      for (const c of list) {
        const target = ctx.presentation ? { kind: "presentation", path: ctx.presentation, id: ctx.presentationLabel || ctx.presentation }
          : c.items.find((i) => (i.kind === "slide" && i.path) || i.kind === "presentation");
        const restore = target ? button("Restore…", "Bring it back to this version: recorded as a new version, nothing rewritten", async () => {
          const what = target.kind === "presentation" ? `the presentation ${target.id}` : `the slide ${target.id}`;
          if (!(await core.ask({ title: "Restore to this version?", text: `${what[0].toUpperCase() + what.slice(1)} comes back as it was ${day(c.time).toLowerCase()}. It is recorded as a new version; nothing is lost.`, action: "Restore" }))) return;
          const answer = await core.post("/api/sync/restore", { commit: c.id, kind: target.kind, id: target.path }).catch((error) => ({ error: error.message }));
          menuSaid = answer && !answer.error && answer.ok !== false ? { text: `${what[0].toUpperCase() + what.slice(1)} is back as it was. Reload to see it.`, bad: false } : { text: (answer && answer.error) || "That did not work.", bad: true };
          drawMenu();
        }, "hm-restore") : null;
        parts.push(menuRow(day(c.time), (c.auto ? "" : "Yours: ") + plain(c), null, { by: by(c), extra: restore }));
      }
      if (!list.length) parts.push(h("p", { className: "hm-note" }, "No versions yet."));
    }
    const all = button("Show all versions…", "Every version of the library, its upstream and syncing", () => { closeMenu(); open(); }, "hm-all");
    const keepScroll = menu.querySelector(".hm-body") ? menu.querySelector(".hm-body").scrollTop : 0;
    const body = h("div", { className: "hm-body" }, ...parts);
    menu.replaceChildren(...[
      inline ? null : h("div", { className: "hm-head" }, h("b", {}, "Version history")),
      menuSaid.text ? h("p", { className: "hm-said" + (menuSaid.bad ? " bad" : ""), role: "status" }, menuSaid.text) : null,
      body, h("div", { className: "hm-foot" }, all)].filter(Boolean));
    body.scrollTop = keepScroll;
    markMenu();
  }
  function markMenu() {
    if (!menu) return;
    const v = context().versions, shown = (v && v.shown()) || "";
    for (const row of menu.querySelectorAll(".hm-row[data-id]")) {
      const on = row.dataset.id === shown;
      row.classList.toggle("on", on);
      row.querySelector(".hm-pick").setAttribute("aria-pressed", String(on));
    }
  }
  function place() {
    if (!menu || !clock) return;
    const r = clock.getBoundingClientRect();
    menu.style.top = Math.round(r.bottom + 6) + "px";
    menu.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + "px";
  }
  // `quiet`: the rail's panel is closing anyway (unembed), so it is not asked to close.
  function closeMenu(quiet) {
    if (!menu) return;
    const v = context().versions;
    if (v && v.shown()) v.back(); // (a version looked at and not restored: the slide is the current one again)
    const was = inline;
    if (was) menu.replaceChildren(); else menu.remove();
    menu = null;
    inline = null;
    if (was && !quiet && was.leave) was.leave();
    if (clock) clock.setAttribute("aria-expanded", "false");
    document.removeEventListener("keydown", menuKeys, true);
    document.removeEventListener("pointerdown", outside, true);
    window.removeEventListener("resize", place);
  }
  const outside = (event) => { if (menu && !asked(event) && !menu.contains(event.target) && !(clock && clock.contains(event.target))) closeMenu(); };
  function menuKeys(event) {
    if (!menu || asked(event)) return;
    if (inline) {
      // In the side panel Esc only puts the current slide back over a version being looked at (the
      // panel itself stays, a side mode); the arrows move only when the focus is in the list.
      const v = context().versions;
      if (event.key === "Escape" && v && v.shown()) { event.preventDefault(); event.stopPropagation(); v.back(); markMenu(); return; }
      if (event.key === "Escape" || !menu.contains(document.activeElement)) return;
    }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); const back = clock; closeMenu(); if (back) back.focus(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const all = [...menu.querySelectorAll("button:not(:disabled)")];
      const at = all.indexOf(document.activeElement);
      const next = all[(at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length];
      if (next) { event.preventDefault(); event.stopPropagation(); next.focus(); }
    }
  }
  function openMenu(anchor) {
    if (menu) { closeMenu(); return; }
    if (panel) { close(); return; } // (the clock again with the whole panel open closes it)
    clock = anchor || null;
    menuSaid = { text: "", bad: false };
    menu = h("div", { className: "hm", role: "dialog", tabIndex: -1 });
    menu.setAttribute("aria-label", "Version history");
    menu.append(h("div", { className: "hm-head" }, h("b", {}, "Version history")), h("p", { className: "hm-note" }, "Reading the history…"));
    document.body.append(menu);
    if (clock) clock.setAttribute("aria-expanded", "true");
    place();
    document.addEventListener("keydown", menuKeys, true);
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", place);
    menu.focus();
    drawMenu();
  }

  // The rail's History panel in the editor: the list drawn into `container` (the side panel's body);
  // `leave` closes that panel (Show all versions…, This slide's versions… go elsewhere).
  function embed(container, leave) {
    if (menu) closeMenu(true);
    if (panel) close();
    menu = container;
    clock = null;
    inline = { leave };
    menuSaid = { text: "", bad: false };
    menu.classList.add("hm", "hm-in");
    menu.replaceChildren(h("p", { className: "hm-note" }, "Reading the history…"));
    document.addEventListener("keydown", menuKeys, true);
    drawMenu();
  }
  const unembed = () => { if (inline) closeMenu(true); };

  function open() {
    closeMenu();
    if (panel) { close(); return; }
    panel = h("aside", { className: "hp", role: "dialog", tabIndex: -1 });
    panel.setAttribute("aria-label", "Version history");
    document.body.append(panel);
    say("");
    draw();
    load();
    panel.focus();
    document.addEventListener("keydown", keys, true);
  }
  return { open, close, reload: load, menu: openMenu, menuOpen: () => !!menu && !inline, embed, unembed };
})();
