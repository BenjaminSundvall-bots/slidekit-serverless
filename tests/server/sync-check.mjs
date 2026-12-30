#!/usr/bin/env node
// Syncing through GitHub's web API (app/server/github.js, sync.js, git.js), tried end to end without GitHub:
// several "devices" (each a process with the browser backend over its own folders) share repositories of
// tests/server/github-mock.mjs, which keeps them as real bare git repositories.
//   node tests/server/sync-check.mjs [folder for its files (default: a temporary one)] [--keep]
// After every step real git looks at everything: `git fsck --strict` on the mock's repository and on each device's
// own, the mock's `git log` against the device's, and a clone made by real git against the device's library, file
// by file. Exit 1 when a step fails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fork, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(import.meta.url), REPO = path.resolve(path.dirname(HERE), "..", "..");

// ---------------------------------------------------------------- a device (a child process)
if (process.argv[2] === "--device") {
  const [dir, api, who, mounted] = process.argv.slice(3);
  const { boot, call, NodeStore } = await import("./harness.mjs");
  globalThis.self = globalThis;
  globalThis.SlideServer = { env: { GITHUB_API: api, GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: `${who.toLowerCase().replace(/\W+/g, ".")}@example.org`, SLIDE_DECK_PUSH_DELAY: "0" } };
  const S = await boot(mounted === "main" ? { lib: path.join(dir, "lib"), config: path.join(dir, "config"), data: path.join(dir, "data") } : { config: path.join(dir, "config"), data: path.join(dir, "data") });
  if (mounted !== "main") S.fs.mount("/lib", new NodeStore(path.join(dir, "libs")));
  process.on("message", async (m) => {
    try {
      if (m.js) process.send({ id: m.id, value: await (0, eval)(`(${m.js})`)(S, m.arg) });
      else { const a = await call(m.method, m.path, m.body); process.send({ id: m.id, value: { status: a.status, json: a.json, text: a.json ? undefined : a.text } }); }
    } catch (e) { process.send({ id: m.id, error: String(e && e.stack || e) }); }
  });
  process.send({ ready: true });
} else {
  // -------------------------------------------------------------- the check
  const args = process.argv.slice(2), keep = args.includes("--keep");
  const W = path.resolve(args.find((a) => !a.startsWith("--")) || fs.mkdtempSync(path.join(os.tmpdir(), "sync-check-")));
  fs.rmSync(W, { recursive: true, force: true });
  fs.mkdirSync(path.join(W, "remote", "acme"), { recursive: true });
  const genv = { ...process.env, HOME: W, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Real Git", GIT_AUTHOR_EMAIL: "real@example.org", GIT_COMMITTER_NAME: "Real Git", GIT_COMMITTER_EMAIL: "real@example.org" };
  const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { env: genv, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).toString();
  const bare = (name) => { const dir = path.join(W, "remote", "acme", name + ".git"); execFileSync("git", ["init", "-q", "--bare", "-b", "main", dir], { env: genv }); return dir; };
  const { start } = await import("./github-mock.mjs");
  const mock = await start({ root: path.join(W, "remote"), token: "github_pat_mock_0000000000000000WXYZ" });
  const TALKS = bare("talks"), URL = "https://github.com/acme/talks";

  let failed = 0, steps = 0;
  const ok = (what, good, more = "") => { steps++; if (!good) failed++; console.log(`${good ? "ok  " : "FAIL"} ${what}${more && !good ? "\n       " + String(more).slice(0, 1500) : ""}`); return good; };
  const devices = [];
  const device = async (name, who, zone, mounted) => {
    const dir = path.join(W, name);
    for (const f of ["config", "data", mounted === "main" ? "lib" : "libs"]) fs.mkdirSync(path.join(dir, f), { recursive: true });
    const child = fork(HERE, ["--device", dir, mock.url, who, mounted], { env: { ...process.env, TZ: zone }, stdio: ["ignore", "inherit", "inherit", "ipc"] });
    const waiting = new Map();
    let n = 0;
    await new Promise((done) => child.once("message", done));
    child.on("message", (m) => { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.fail(new Error(m.error)); else w.done(m.value); });
    const ask = (m) => new Promise((done, fail) => { const id = ++n; waiting.set(id, { done, fail }); child.send({ ...m, id }); });
    const d = { name, dir, child, lib: mounted === "main" ? path.join(dir, "lib") : null,
      get: async (p) => (await ask({ method: "GET", path: p })).json, post: async (p, body) => (await ask({ method: "POST", path: p, body: body || {} })).json,
      js: (code, arg) => ask({ js: String(code), arg }) };
    devices.push(d);
    return d;
  };
  const stop = async () => { for (const d of devices) d.child.kill(); await mock.close(); if (!keep && !args.find((a) => !a.startsWith("--"))) fs.rmSync(W, { recursive: true, force: true }); };

  // What real git says of everything, after a step. `synced`: the devices whose library must now be the remote's.
  const files_of = (top) => { const out = new Map(); const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { if ([".git", ".cache"].includes(e.name) || e.name === "thumbnail.png") continue; const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else out.set(path.relative(top, p), crypto.createHash("sha1").update(fs.readFileSync(p)).digest("hex")); } }; walk(top); return out; };
  let clones = 0;
  const verify = (what, synced, remote = TALKS) => {
    const problems = [];
    try { git(remote, "fsck", "--strict", "--no-dangling"); } catch (e) { problems.push("fsck of the remote: " + (e.stderr || e).toString()); }
    const theirs = git(remote, "log", "--format=%H", "main").trim();
    const clone = path.join(W, "clones", String(++clones));
    execFileSync("git", ["clone", "-q", remote, clone], { env: genv });
    const want = files_of(clone);
    for (const d of synced) {
      try { git(d.lib, "fsck", "--strict", "--no-dangling"); } catch (e) { problems.push(`fsck of ${d.name}: ` + (e.stderr || e).toString()); }
      const mine = git(d.lib, "log", "--format=%H").trim();
      if (mine !== theirs) problems.push(`${d.name}'s history is not the remote's (${mine.split("\n").length} commits here, ${theirs.split("\n").length} there; heads ${mine.slice(0, 7)} ${theirs.slice(0, 7)})`);
      const status = git(d.lib, "status", "--porcelain");
      if (status.trim()) problems.push(`${d.name}: real git sees changes: ${status.slice(0, 300)}`);
      const have = files_of(d.lib);
      for (const [f, h] of want) if (have.get(f) !== h) problems.push(`${d.name}: ${f} ${have.has(f) ? "differs from" : "is missing, is in"} the clone`);
      for (const f of have.keys()) if (!want.has(f)) problems.push(`${d.name}: ${f} is not in the clone`);
    }
    fs.rmSync(clone, { recursive: true, force: true });
    return ok(`${what}: real git agrees (${theirs.split("\n").length} commits, ${want.size} files)`, !problems.length, problems.join("\n       "));
  };
  const count = (stats) => Object.values(stats).reduce((a, b) => a + b, 0);

  try {
    // ---- device A: a library of its own (the tool's examples), with a history
    const A = await device("a", "Device A", "Europe/Stockholm", "main");
    for (const f of ["slides", "presentations"]) fs.cpSync(path.join(REPO, f), path.join(A.lib, f), { recursive: true });
    fs.writeFileSync(path.join(A.lib, "library.json"), '{\n  "formatVersion": "2.0",\n  "merge_minutes": 10\n}\n');
    fs.writeFileSync(path.join(A.lib, ".gitignore"), ".cache/\nslides/**/thumbnail.png\npresentations/*/exports/\nexports/\n");
    await A.js(async (S) => { for (const a of [["init", "--quiet"], ["add", "-A"], ["commit", "--quiet", "-m", "library: created"]]) { const r = await S.git.run("/lib/main", ...a); if (!r[0]) throw new Error(a + r[1]); } });
    const slides = fs.readdirSync(path.join(A.lib, "slides", "pitch")).filter((s) => fs.existsSync(path.join(A.lib, "slides", "pitch", s, "slide.html")));
    const file = (i) => `pitch/${slides[i]}/slide.html`, rel = (i) => `slides/${file(i)}`;
    const read = (d, i) => fs.readFileSync(path.join(d.lib, rel(i)), "utf8");
    // A slide changed through the tool (saved without a visit: an automatic version at once). `own`: changed by hand
    // and committed as one's own version (no "Slide-Deck: auto"), which a pull merges and never rebases.
    const edit = async (d, i, words, own) => {
      const was = read(d, i), text = was.replace("</section>", `<p>${words}</p>\n</section>`);
      if (own) { fs.writeFileSync(path.join(d.lib, rel(i)), text); return commit(d, own); }
      const a = await d.post("/api/save-slide", { deck: "pitch", file: file(i), text, was, all: true });
      if (!a || a.error) throw new Error(`save-slide on ${d.name}: ${JSON.stringify(a)}`);
    };
    function commit(d, message) { return commit_(d, message); }
    const commit_ = (d, message) => d.js(async (S, m) => { S.git.forget(); /* (the file was changed behind the backend, by this check) */ for (const a of [["add", "-A"], ["commit", "--quiet", "-m", m]]) { const r = await S.git.run(S.deck.HOME, ...a); if (!r[0]) throw new Error(a + r[1]); } }, message);

    // ---- words for what goes wrong, before anything is set
    let a = await A.post("/api/sync/test", { url: URL });
    ok("no key: said in words", a.ok === false && /no access to GitHub yet/.test(a.error), JSON.stringify(a));
    a = await A.post("/api/github/token", { token: "github_pat_mock_0000000000000000WXYZ" });
    ok("the token is saved and only its end is told", a.saved === true && a.ending === "WXYZ" && !JSON.stringify(a).includes("github_pat"), JSON.stringify(a));
    ok("the token is in /config, not in the library", fs.existsSync(path.join(A.dir, "config", "accounts.json")) && !fs.existsSync(path.join(A.lib, "accounts.json")));
    a = await A.post("/api/sync/test", { url: "https://gitlab.com/acme/talks.git" });
    ok("an address that is not GitHub's: said", a.ok === false && /Only GitHub repositories/.test(a.error), JSON.stringify(a));
    a = await A.post("/api/sync/test", { url: "https://github.com/acme/nothing" });
    ok("no such repository: names it and the access it needs", a.ok === false && /acme\/nothing/.test(a.error) && /Contents: Read and write/.test(a.error), JSON.stringify(a));
    mock.set({ fail: "401" });
    a = await A.post("/api/sync/test", { url: URL });
    ok("401: the token is wrong or has expired", a.ok === false && /wrong, or it has expired/.test(a.error), JSON.stringify(a));
    mock.set({ fail: "limit" });
    a = await A.post("/api/sync/test", { url: URL });
    ok("rate limit: asks to wait, with a time", a.ok === false && /asks to wait/.test(a.error) && /after \d\d:\d\d/.test(a.error), JSON.stringify(a));
    mock.set({ fail: "secondary", wait: 1 });
    a = await A.post("/api/sync/test", { url: "acme/talks" });
    ok("a short rate limit is waited out (and owner/repo is an address)", a.ok === true, JSON.stringify(a));
    mock.set({ fail: "readonly" });
    a = await A.post("/api/sync/upstream", { url: URL });
    ok("a token that may only read: said, nothing set", a.ok === false && /Contents: Read and write/.test(a.error) && fs.readdirSync(path.join(TALKS, "refs", "heads")).length === 0, JSON.stringify(a).slice(0, 400));
    mock.set({ fail: "" });
    await A.js(async (S) => { S.env.GITHUB_API = "http://127.0.0.1:9"; });
    a = await A.post("/api/sync/test", { url: URL });
    ok("offline: said", a.ok === false && /could not be reached/.test(a.error), JSON.stringify(a));
    await A.js(async (S, api) => { S.env.GITHUB_API = api; }, mock.url);

    // ---- the first push, to an empty repository
    mock.set({ reset: true });
    a = await A.post("/api/sync/upstream", { url: "acme/talks" });
    const first = { ...mock.stats() };
    ok("A: start syncing with an empty repository", a.ok === true && a.status.upstream === "origin/main" && a.status.url === URL && a.status.ahead === 0, JSON.stringify(a).slice(0, 600));
    ok("the first push's own commit is gone from the branch", !git(TALKS, "ls-tree", "-r", "--name-only", "main").includes(".slide-deck-first-sync"));
    verify("after the first push", [A]);
    console.log(`     requests of the first push (${git(TALKS, "ls-tree", "-r", "main").trim().split("\n").length} files): ${count(first)}  ${JSON.stringify(first)}`);

    // ---- device B: a library made from the repository
    const B = await device("b", "Device B", "America/New_York", "libs");
    await B.post("/api/github/token", { token: "github_pat_mock_0000000000000000WXYZ" });
    mock.set({ reset: true });
    a = await B.post("/api/libraries/add", { path: URL });
    const cloned = { ...mock.stats() };
    ok("B: a library made from the repository", a && a.path === "/lib/talks", JSON.stringify(a).slice(0, 300));
    B.lib = path.join(B.dir, "libs", "talks");
    a = await B.post("/api/libraries/open", { path: "/lib/talks" });
    a = await B.get("/api/sync/status");
    ok("B: it follows the repository", a.upstream === "origin/main" && a.ahead === 0 && a.behind === 0 && a.uncommitted.length === 0, JSON.stringify(a).slice(0, 400));
    verify("after the clone", [A, B]);
    console.log(`     requests of the clone: ${count(cloned)}  ${JSON.stringify(cloned)}`);

    // ---- both change different slides
    await edit(A, 0, "A wrote this on slide one.");
    await edit(B, 1, "B wrote this on slide two.");
    mock.set({ reset: true });
    a = await A.post("/api/sync/now");
    const typical = { ...mock.stats() };
    ok("A: sync now sends its version", a.ok === true && a.brief.ahead === 0, JSON.stringify(a));
    console.log(`     requests of a sync that sends one changed slide: ${count(typical)}  ${JSON.stringify(typical)}`);
    mock.set({ reset: true });
    a = await B.post("/api/sync/now");
    ok("B: sync now brings A's in and sends its own (automatic versions: a line, no merge)", a.ok === true && a.brief.ahead === 0 && git(B.lib, "rev-list", "--merges", "--count", "HEAD").trim() === "0", JSON.stringify(a));
    console.log(`     requests of a sync that gets one and sends one: ${count(mock.stats())}`);
    a = await A.post("/api/sync/now");
    ok("A: gets B's", a.ok === true && read(A, 1).includes("B wrote this") && read(A, 0).includes("A wrote this"), JSON.stringify(a));
    verify("different slides", [A, B]);

    // ---- one's own versions on both sides: a merge commit with two parents
    await edit(A, 2, "A's own words on slide three.", "A's own version");
    await edit(B, 3, "B's own words on slide four.", "B's own version");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    ok("B: its own version and A's are merged", a.ok === true && git(B.lib, "rev-list", "--parents", "-n", "1", "HEAD").trim().split(" ").length === 3, JSON.stringify(a) + git(B.lib, "log", "--oneline", "-n", "3"));
    a = await A.post("/api/sync/now");
    verify("a merge", [A, B]);

    // ---- the same line of one slide: a conflict, resolved "mine"
    await edit(A, 0, "A's line, in conflict.");
    await edit(B, 0, "B's line, in conflict.");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    ok("B: the conflict is said, with the file", a.ok === false && a.conflict && a.conflict.files.length === 1 && a.conflict.files[0] === rel(0) && a.brief.paused === true, JSON.stringify(a));
    ok("B: nothing was touched", read(B, 0).includes("B's line") && !read(B, 0).includes("<<<<<<<") && git(B.lib, "status", "--porcelain").trim() === "");
    let st = await B.get("/api/sync/status");
    ok("B: the status says paused, 1 ahead, 1 behind", st.sync.paused === true && st.ahead === 1 && st.behind === 1 && st.sync.conflict.files[0] === rel(0), JSON.stringify(st).slice(0, 500));
    a = await B.post("/api/sync/resolve", { choices: {} });
    ok("B: a choice is asked for each file", a.ok === false && /Choose mine or theirs/.test(a.error), JSON.stringify(a));
    a = await B.post("/api/sync/resolve", { choices: { [rel(0)]: "mine" } });
    ok("B: resolved keeping mine", a.ok === true && a.status.sync.paused === false && read(B, 0).includes("B's line") && !read(B, 0).includes("A's line"), JSON.stringify(a).slice(0, 500));
    a = await B.post("/api/sync/push");
    ok("B: pushed", a.ok === true, JSON.stringify(a));
    a = await A.post("/api/sync/now");
    ok("A: has B's choice", a.ok === true && read(A, 0).includes("B's line") && !read(A, 0).includes("A's line"), JSON.stringify(a));
    verify("a conflict resolved keeping mine", [A, B]);

    // ---- again, resolved "theirs"
    await edit(A, 1, "A's second line, in conflict.");
    await edit(B, 1, "B's second line, in conflict.");
    a = await B.post("/api/sync/now");
    a = await A.post("/api/sync/pull");
    ok("A: the conflict is said", a.ok === false && a.conflict && a.conflict.files[0] === rel(1), JSON.stringify(a));
    a = await A.post("/api/sync/continue");
    st = await A.get("/api/sync/status");
    ok("A: Later leaves it and syncing goes on", a.ok === true && st.sync.paused === false && st.sync.conflict === null);
    a = await A.post("/api/sync/now");
    ok("A: the next sync finds it again", a.ok === false && a.conflict && a.conflict.files[0] === rel(1), JSON.stringify(a));
    a = await A.post("/api/sync/resolve", { choices: { [rel(1)]: "theirs" } });
    ok("A: resolved taking theirs", a.ok === true && read(A, 1).includes("B's second line") && !read(A, 1).includes("A's second line"), JSON.stringify(a).slice(0, 400));
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    verify("a conflict resolved taking theirs", [A, B]);

    // ---- a slide deleted on one side; changed on the other: delete against modify
    fs.rmSync(path.join(A.lib, "slides", "pitch", slides[4]), { recursive: true });
    await commit(A, "A removes slide five");
    await edit(B, 5, "B on slide six, while A removes slide five.");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    ok("B: A's deleted slide is gone here, folder and all", a.ok === true && !fs.existsSync(path.join(B.lib, "slides", "pitch", slides[4])), JSON.stringify(a));
    a = await A.post("/api/sync/now");
    verify("a deleted slide", [A, B]);
    fs.rmSync(path.join(A.lib, "slides", "pitch", slides[6]), { recursive: true });
    await commit(A, "A removes slide seven");
    await edit(B, 6, "B changes slide seven, which A removes.");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    ok("B: removed there, changed here: a conflict in that file only", a.ok === false && a.conflict && a.conflict.files.join() === rel(6), JSON.stringify(a));
    a = await B.post("/api/sync/resolve", { choices: { [rel(6)]: "mine" } });
    ok("B: keeping mine keeps the slide", a.ok === true && read(B, 6).includes("B changes slide seven"), JSON.stringify(a).slice(0, 300));
    a = await B.post("/api/sync/now");
    a = await A.post("/api/sync/now");
    ok("A: the slide's file is back", fs.existsSync(path.join(A.lib, rel(6))));
    verify("delete against modify, keeping mine", [A, B]);
    fs.rmSync(path.join(A.lib, rel(6)));
    await commit(A, "A removes slide seven's file again");
    await edit(B, 6, "B changes it again.");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    a = await B.post("/api/sync/resolve", { choices: { [rel(6)]: "theirs" } });
    ok("B: taking theirs removes the file", a.ok === true && !fs.existsSync(path.join(B.lib, rel(6))), JSON.stringify(a).slice(0, 300));
    a = await B.post("/api/sync/now");
    a = await A.post("/api/sync/now");
    verify("delete against modify, taking theirs", [A, B]);

    // ---- binary media: sent and got byte for byte; changed on both sides: a conflict
    const media = `slides/pitch/${slides[7]}/sound.bin`, big = crypto.randomBytes(300000);
    big[10] = 0;
    fs.writeFileSync(path.join(A.lib, media), big);
    await commit(A, "A adds a binary file");
    mock.set({ reset: true });
    a = await A.post("/api/sync/now");
    ok("A: the binary file is sent as a file of its own", a.ok === true && mock.stats()["POST /git/blobs"] === 1, JSON.stringify(mock.stats()));
    a = await B.post("/api/sync/now");
    ok("B: the binary file is the same bytes", a.ok === true && Buffer.compare(fs.readFileSync(path.join(B.lib, media)), big) === 0);
    fs.writeFileSync(path.join(A.lib, media), crypto.randomBytes(1000));
    await commit(A, "A changes the binary file");
    const theirs_bytes = fs.readFileSync(path.join(A.lib, media));
    fs.writeFileSync(path.join(B.lib, media), Buffer.concat([Buffer.from([0, 1, 2]), crypto.randomBytes(1000)]));
    await commit(B, "B changes the binary file");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    ok("B: a binary file both changed is a conflict", a.ok === false && a.conflict && a.conflict.files.join() === media, JSON.stringify(a));
    a = await B.post("/api/sync/resolve", { choices: { [media]: "theirs" } });
    ok("B: taking theirs gives A's bytes", a.ok === true && Buffer.compare(fs.readFileSync(path.join(B.lib, media)), theirs_bytes) === 0, JSON.stringify(a).slice(0, 300));
    a = await B.post("/api/sync/now");
    a = await A.post("/api/sync/now");
    verify("binary media", [A, B]);

    // ---- a push that is not a fast-forward: refused, then pulled, then sent
    await edit(A, 8, "A, first to push.", "A's own");
    await edit(B, 9, "B, who must pull first.", "B's own");
    a = await A.post("/api/sync/push");
    ok("A: pushed", a.ok === true, JSON.stringify(a));
    const before = git(TALKS, "rev-parse", "main").trim();
    a = await B.post("/api/sync/push");
    ok("B: its push is refused, in words, and the remote is where it was", a.ok === false && /pull first/.test(a.error) && git(TALKS, "rev-parse", "main").trim() === before, JSON.stringify(a));
    a = await B.post("/api/sync/pull");
    ok("B: pulled (a merge)", a.ok === true && a.how === "merge", JSON.stringify(a));
    a = await B.post("/api/sync/push");
    ok("B: pushed", a.ok === true, JSON.stringify(a));
    a = await A.post("/api/sync/now");
    verify("a refused push, pulled and sent", [A, B]);

    // ---- a slide moved on one side and changed on the other: merged where it was moved to
    fs.mkdirSync(path.join(A.lib, "slides", "moved"), { recursive: true });
    fs.renameSync(path.join(A.lib, "slides", "pitch", slides[10]), path.join(A.lib, "slides", "moved", slides[10]));
    await commit(A, "A moves a slide to another topic");
    const was10 = read(B, 10);
    fs.writeFileSync(path.join(B.lib, rel(10)), was10.replace("</section>", "<p>B changed the slide A moved.</p>\n</section>"));
    await commit(B, "B changes that slide");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    const moved = path.join("slides", "moved", slides[10], "slide.html");
    ok("B: the change is in the moved slide, and the old place is gone", a.ok === true && fs.readFileSync(path.join(B.lib, moved), "utf8").includes("B changed the slide A moved") && !fs.existsSync(path.join(B.lib, "slides", "pitch", slides[10])), JSON.stringify(a));
    a = await A.post("/api/sync/now");
    verify("a moved slide", [A, B]);

    // ---- changes that are not a version yet, in a file the upstream changed too: nothing is pulled
    await edit(A, 11, "A changes slide twelve.");
    a = await A.post("/api/sync/now");
    const dirty = read(B, 11).replace("</section>", "<p>B, by hand, not a version.</p>\n</section>");
    fs.writeFileSync(path.join(B.lib, rel(11)), dirty);
    a = await B.post("/api/sync/pull");
    ok("B: said, and nothing changed", a.ok === false && /not yet a version/.test(a.error) && a.error.includes(rel(11)) && read(B, 11) === dirty, JSON.stringify(a));
    fs.writeFileSync(path.join(B.lib, rel(11)), dirty.replace("<p>B, by hand, not a version.</p>\n", ""));
    const other = read(B, 12) + "\n<!-- by hand, elsewhere -->\n";
    fs.writeFileSync(path.join(B.lib, rel(12)), other);
    a = await B.post("/api/sync/pull");
    ok("B: a change in another file stays where it is through a pull", a.ok === true && read(B, 12) === other && read(B, 11).includes("A changes slide twelve"), JSON.stringify(a));
    fs.writeFileSync(path.join(B.lib, rel(12)), other.replace("\n<!-- by hand, elsewhere -->\n", ""));
    verify("changes not yet a version", [A, B]);

    // ---- syncing by itself: the watcher's turn, taken when a page asks
    await edit(A, 12, "A, sent by itself.");
    a = await A.get("/api/sync/brief");
    ok("A: one version waits", a.upstream === true && a.ahead === 1, JSON.stringify(a));
    await A.js(async (S) => { S.sync.STATE.kicked = 0; });
    a = await A.get("/api/sync/brief");
    await A.js(async (S) => { await S.sync.STATE.thread; });
    a = await A.get("/api/sync/brief");
    ok("A: asking how it stands sent it (no button)", a.ahead === 0 && a.pushed > 0 && git(TALKS, "rev-parse", "main").trim() === git(A.lib, "rev-parse", "HEAD").trim(), JSON.stringify(a));
    a = await B.js(async (S) => S.sync.tick(Date.now() / 1000 + 3600));
    ok("B: a turn after the interval brings it in", a === "" && read(B, 12).includes("A, sent by itself"), JSON.stringify(a));
    await B.post("/api/sync/settings", { auto: false });
    await edit(A, 13, "A again.");
    await A.post("/api/sync/now");
    a = await B.js(async (S) => S.sync.tick(Date.now() / 1000 + 7200));
    ok("B: with Sync by itself off, a turn does nothing", a === "" && !read(B, 13).includes("A again."));
    await B.post("/api/sync/settings", { auto: true });
    mock.set({ fail: "401" });
    await B.js(async (S) => S.sync.tick(Date.now() / 1000 + 7200));
    a = await B.get("/api/sync/brief");
    ok("B: a turn that fails says so in the save status", /wrong, or it has expired/.test(a.problem || ""), JSON.stringify(a));
    mock.set({ fail: "" });
    await B.js(async (S) => S.sync.tick(Date.now() / 1000 + 9000));
    a = await B.get("/api/sync/brief");
    ok("B: and the next turn that works takes it back", a.problem === "" && read(B, 13).includes("A again."), JSON.stringify(a));
    await commit(B, "B's sync settings, written to library.json");
    await B.post("/api/sync/now"); await A.post("/api/sync/now");
    verify("syncing by itself", [A, B]);

    // ---- a listing GitHub cuts short ("truncated"): a third device still gets everything
    const C = await device("c", "Device C", "Asia/Kolkata", "libs");
    await C.post("/api/github/token", { token: "github_pat_mock_0000000000000000WXYZ" });
    mock.set({ truncate: 40 });
    a = await C.post("/api/libraries/add", { path: URL + ".git" });
    mock.set({ truncate: 0 });
    C.lib = path.join(C.dir, "libs", "talks");
    ok("C: a library from a repository whose listing is cut short", a && a.path === "/lib/talks", JSON.stringify(a).slice(0, 300));
    verify("a truncated listing", [A, B, C]);
    a = await C.post("/api/libraries/add", { path: "https://github.com/acme/plain" });
    bare("plain");
    execFileSync("git", ["clone", "-q", path.join(W, "remote", "acme", "plain.git"), path.join(W, "plain")], { env: genv, stdio: "ignore" });
    fs.writeFileSync(path.join(W, "plain", "README.md"), "# Not a library\n");
    git(path.join(W, "plain"), "add", "-A"); git(path.join(W, "plain"), "commit", "-q", "-m", "A README"); git(path.join(W, "plain"), "push", "-q", "origin", "HEAD:main");
    a = await C.post("/api/libraries/add", { path: "https://github.com/acme/plain" });
    ok("C: a repository that is no library is refused and leaves nothing", a.error && /not a library/.test(a.error) && !fs.existsSync(path.join(C.dir, "libs", "plain")), JSON.stringify(a));

    // ---- a repository that has commits of its own (made on GitHub with a README): joined, not refused
    const D = await device("d", "Device D", "Australia/Adelaide", "main");
    for (const f of ["slides", "presentations"]) fs.cpSync(path.join(REPO, "tests", "library", f), path.join(D.lib, f), { recursive: true });
    fs.writeFileSync(path.join(D.lib, "library.json"), '{\n  "formatVersion": "2.0"\n}\n');
    await D.js(async (S) => { for (const x of [["init", "--quiet"], ["add", "-A"], ["commit", "--quiet", "-m", "library: created"]]) { const r = await S.git.run("/lib/main", ...x); if (!r[0]) throw new Error(x + r[1]); } });
    await D.post("/api/github/token", { token: "github_pat_mock_0000000000000000WXYZ" });
    a = await D.post("/api/sync/upstream", { url: "https://github.com/acme/plain" });
    ok("D: a repository with a README of its own is joined with the library", a.ok === true && a.status.ahead === 0 && fs.existsSync(path.join(D.lib, "README.md")), JSON.stringify(a).slice(0, 500));
    verify("two histories joined", [D], path.join(W, "remote", "acme", "plain.git"));

    // ---- signed commits made by real git on the remote come over with their signatures' bytes
    const signer = path.join(W, "signer");
    execFileSync("git", ["clone", "-q", TALKS, signer], { env: genv, stdio: "ignore" });
    const head = git(signer, "rev-parse", "HEAD").trim(), tree = git(signer, "rev-parse", "HEAD^{tree}").trim();
    const signed = `tree ${tree}\nparent ${head}\nauthor Signer <s@example.org> 1798000000 +0530\ncommitter Signer <s@example.org> 1798000000 -0330\ngpgsig -----BEGIN SSH SIGNATURE-----\n U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAg\n -----END SSH SIGNATURE-----\n\nA signed commit, empty of changes\n`;
    const sid = execFileSync("git", ["-C", signer, "hash-object", "-t", "commit", "-w", "--stdin"], { env: genv, input: signed }).toString().trim();
    git(signer, "push", "-q", "origin", `${sid}:main`);
    a = await A.post("/api/sync/now");
    ok("A: a signed commit is brought over under its own id", a.ok === true && git(A.lib, "rev-parse", "HEAD").trim() === sid, JSON.stringify(a));
    await edit(A, 0, "A, on top of a signed commit.");
    a = await A.post("/api/sync/now");
    a = await B.post("/api/sync/now");
    verify("a signed commit", [A, B]);
  } catch (e) { failed++; console.log("FAIL (the check itself broke)", e); }
  await stop();
  console.log(`${steps} checks, ${failed} failed${keep ? "; files kept in " + W : ""}`);
  process.exit(failed ? 1 : 0);
}
