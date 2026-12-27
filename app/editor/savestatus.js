// savestatus.js: the save status in the editor's bar as two small pictures, always there and always in the same two
// places (Benjamin, 2026-12-22): a DISK for this computer and a CLOUD for the remote, each with one badge at its lower
// right. editor.js's indicator() still decides what is said and writes the words; dress() here hides the words from the
// eye (a screen reader still reads them: the status is role="status") and draws:
//   disk    a check (green)   saved                       cloud   a check (green)    sent
//           a dot (grey)      a save waits or runs                a dot (grey)       not sent yet; with the number of
//           an ! (red)        not saved; Retry beside it                             versions that wait, when any do
//                                                                 an ! (orange)      syncing is in trouble; saving works
// A library without a remote has the cloud faint and without a badge (its hover says so). Before anything is known, and
// with nothing changed yet, the picture is the saved disk. Nothing moves: a state changes by its picture changing.
// What the remote has is asked of the server, which asks its own git and never the network (GET /api/sync/brief): when
// the status changes, and every 20 s only while something waits or is wrong. The popup (editor.js's savePop) gets one
// line about sending and the Sync now button from here.
window.SlideSaveStatus = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const PATHS = {
    disk: "M3.5 2.5h9.3l2.7 2.7v9.3a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM5.5 2.5v4h6v-4M5 15.5v-5h8v5",
    cloud: "M5.2 14.5a3.7 3.7 0 0 1-.6-7.35 4.9 4.9 0 0 1 9.5-.75 4.05 4.05 0 0 1-.3 8.1z",
  };
  const MARKS = { check: "M2.2 5.2l2 2 3.6-4.2", bad: "M5 2.2v3.4M5 7.6v.2" };
  // One picture: the thing (disk or cloud) and its badge: "check", "dot", "bad", or "" for none; `count` stands in a dot.
  function picture(base, badge, count, tip) {
    const pic = document.createElement("span");
    pic.className = "ss-pic ss-" + base;
    pic.dataset.badge = badge || "none";
    if (tip) pic.title = tip;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 18 18");
    svg.setAttribute("aria-hidden", "true");
    svg.classList.add("ss-icon");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", PATHS[base]);
    svg.append(path);
    pic.append(svg);
    if (badge) {
      const b = document.createElement("span");
      b.className = "ss-badge";
      b.setAttribute("aria-hidden", "true");
      if (MARKS[badge]) {
        const mark = document.createElementNS(NS, "svg"), line = document.createElementNS(NS, "path");
        mark.setAttribute("viewBox", "0 0 10 10");
        line.setAttribute("d", MARKS[badge]);
        mark.append(line);
        b.append(mark);
      } else if (count) { b.dataset.count = count > 99 ? "99+" : String(count); b.classList.add("ss-count"); } // (drawn by the style sheet: the status's words stay its only text)
      pic.append(b);
    }
    return pic;
  }

  let brief = null, asked = 0, key = "", turn = 0, last = null; // last: { s, how } of the latest dress(), drawn again when the server answers
  const clock = (date) => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const versions = (n) => `${n} version${n === 1 ? "" : "s"}`;
  const waits = () => !!brief && brief.upstream && (brief.ahead > 0 || !!brief.problem || brief.paused || brief.signed_out);
  async function ask() {
    asked = Date.now();
    const mine = turn += 1;
    let answer = null;
    try { answer = await window.SlideCore.get("/api/sync/brief"); } catch (error) { return; } // (the server gone: the save itself says so)
    if (mine !== turn) return; // (a later question is out: its answer is the one that counts)
    brief = answer;
    if (last && last.s.isConnected) dress(last.s, last.how, true);
  }
  // While versions wait to be sent or syncing is in trouble, and only then, the server is asked again every 20 s.
  setInterval(() => { if (waits() && Date.now() - asked >= 20000 && !document.hidden) ask(); }, 5000);
  // What is said about sending, for the hover line and the popup: "" without an upstream.
  function sending(how) {
    if (!brief || !brief.upstream) return "";
    if (brief.signed_out) return "signed out of GitHub: sign in again from the library page (your work is saved here)";
    if (brief.paused) return "syncing is paused: the other copy changed the same lines (History says which)";
    if (brief.problem) return "not synced: " + brief.problem;
    if (brief.ahead > 0) return versions(brief.ahead) + " to send" + (brief.auto ? "" : " (syncing by itself is off)");
    if (how.manual || how.open) return "not a version yet, so nothing to send";
    return "synced" + (brief.pushed ? " " + clock(new Date(brief.pushed * 1000)) : "");
  }
  // `s`: the status element as indicator() left it (its class says which state, none when nothing was changed yet or
  // saving by itself is off; its words and, when a save failed, the Retry button inside). `how`: { saved (a Date or
  // null), version (a Date or null), open (this visit's changes are not a version yet), manual (Manual history),
  // off (saving by itself is off), dirty (with it off: changes wait for Save) }.
  function dress(s, how, again) {
    last = { s, how };
    const state = ["bad", "ask", "busy", "calm"].find((name) => s.classList.contains(name)) || (how.off && how.dirty ? "busy" : "");
    s.querySelectorAll(".ss-pic").forEach((old) => old.remove());
    // (the words stay for a screen reader and for whoever reads the page's text; only the eye gets the pictures)
    if (!again) for (const node of [...s.childNodes]) if (node.nodeType === 3 && node.textContent.trim()) { const said = document.createElement("span"); said.className = "ss-said"; node.replaceWith(said); said.append(node); }
    const rest = state === "calm" || !state;
    const now = `${state}|${!!how.open}|${how.version ? how.version.getTime() : 0}|${!!how.manual}`;
    if (!again && (now !== key || Date.now() - asked > 300000)) { key = now; if (rest) ask(); }
    const up = !!brief && brief.upstream, trouble = up && (brief.paused || !!brief.problem || !!brief.signed_out);
    const disk = state === "busy" ? "dot" : state === "bad" || state === "ask" ? "bad" : "check";
    const cloud = !up ? "" : trouble ? "bad" : rest && !brief.ahead && !how.open && !how.manual ? "check" : "dot";
    s.dataset.save = disk === "dot" ? "saving" : disk === "bad" ? "unsaved" : cloud === "bad" ? "trouble" : cloud === "check" ? "synced" : "saved";
    const sent = sending(how);
    s.prepend(picture("disk", disk), picture("cloud", cloud, up && brief.ahead, up || !brief ? "" : "No remote set up: saved on this computer only"));
    if (!rest) { s.title = how.off && !s.textContent.trim() ? "Not saved yet: Save (Ctrl+S)" : s.textContent.trim().replace(/\s*Retry$/, ""); return; }
    s.title = (how.saved ? "Saved " + clock(how.saved) : "Saved") + (sent ? " · " + sent : how.manual ? " · not a version yet (Save version makes one)" : how.version ? " · version " + clock(how.version) : "");
  }
  // For the popup: one line about sending and the Sync now button ([] without an upstream). `done`: after a sync.
  // (The browser version, a library kept on this device only: one line saying so and "Back up to GitHub…", the
  // library page's own dialog, core/backup.js; `shut` closes the popup first.)
  function inPop(how, done, shut) {
    if (brief && !brief.upstream && typeof window.SLIDE_BASE === "string") {
      const line = document.createElement("p"), button = document.createElement("button");
      line.className = "ss-line";
      line.textContent = "On this device only.";
      button.type = "button";
      button.className = "ss-now";
      button.textContent = "Back up to GitHub…";
      button.title = "Keep a copy of the library in a GitHub repository, so it is safe and other devices can get it";
      button.addEventListener("click", () => { if (shut) shut(); window.SlideCore.backUp({ done: () => ask() }); });
      return [line, button];
    }
    if (!brief || !brief.upstream) return [];
    const line = document.createElement("p"), button = document.createElement("button");
    line.className = "ss-line";
    const say = () => { const sent = sending(how); line.textContent = sent.charAt(0).toUpperCase() + sent.slice(1).replace(/\.$/, "") + "."; };
    say();
    button.type = "button";
    button.className = "ss-now";
    button.textContent = "Sync now";
    button.title = "Bring in what the other copy has, then send what it lacks";
    button.addEventListener("click", async () => {
      button.disabled = true;
      line.textContent = "Syncing…";
      try {
        const answer = await window.SlideCore.post("/api/sync/now", {});
        if (answer.brief) brief = answer.brief;
        say();
        if (!answer.ok && answer.error && !brief.problem && !brief.paused) line.textContent = answer.error;
      } catch (error) { line.textContent = "Not synced: " + error.message; }
      button.disabled = false;
      turn += 1; // (an answer still on its way is older than this one)
      asked = Date.now();
      if (last && last.s.isConnected) dress(last.s, last.how, true);
      if (done) done();
    });
    return [line, button];
  }
  const badge = (which) => { const pic = last && last.s.querySelector(".ss-" + which); return pic ? pic.dataset.badge : ""; };
  // (ask: the server asked now, not at the next 20 s; the checks use it so that they do not wait for the clock)
  return { dress, inPop, ask, state: () => ({ brief, kind: last && last.s.dataset.save, disk: badge("disk"), cloud: badge("cloud"), count: last ? ((last.s.querySelector(".ss-count") || { dataset: {} }).dataset.count || "") : "" }) };
})();
