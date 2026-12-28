#!/usr/bin/env node
// Shared libraries (app/server/libraries.js, borrow.js, routes/borrow.js), tried end to end without GitHub: an owner's
// device A and a reader's device B (each a process with the browser backend over its own folders) and the stand-in
// tests/server/github-mock.mjs, where B's token may read A's repository and not push to it.
//   node tests/server/borrow-check.mjs [folder for its files (default: a temporary one)] [--keep]
// Read only and trust; a slide and a presentation copied into B's own library with the note of where they came from;
// "the original has changed", the comparison, Update, Keep mine, Stop following, the original gone, the library
// removed; a second library on the device and a copy between two of one's own. After each step real git looks at B's
// library: `git fsck --strict` and `git status` clean. Exit 1 when a step fails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fork, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(import.meta.url), REPO = path.resolve(path.dirname(HERE), "..", "..");
const OWNER = "github_pat_owner_000000000000000000AAAA", READER = "github_pat_reader_00000000000000000BBBB";

// What A's library holds: three slides of a presentation (one with a picture, one with a script, one that cites),
// a slide on its own, a theme, a layout and a font of the library's own, a reference.
export function seed(lib) {
  const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(lib, rel)), { recursive: true }); fs.writeFileSync(path.join(lib, rel), text); };
  put("library.json", '{\n  "formatVersion": "2.0",\n  "merge_minutes": 0\n}\n');
  put(".gitignore", ".cache/\nslides/**/thumbnail.png\npresentations/*/exports/\nexports/\n");
  put("slides/course/amber-finch/slide.html", '<section id="amber-finch" class="wide">\n  <div data-area="1">\n    <div class="el el-text"><h2>How a gripper holds an egg</h2></div>\n  </div>\n  <div data-area="2">\n    <div class="el el-picture"><img src="study.webp" alt="A study"></div>\n  </div>\n</section>\n');
  fs.copyFileSync(path.join(REPO, "slides", "pitch", "classic-glove", "study.webp"), path.join(lib, "slides/course/amber-finch/study.webp"));
  put("slides/course/brisk-heron/slide.html", '<section id="brisk-heron">\n  <div class="el el-text"><h2>A counter that runs</h2></div>\n  <div class="el el-text"><p id="count">0</p></div>\n  <script>document.title = "ran";</script>\n</section>\n');
  put("slides/course/calm-ibis/slide.html", '<section id="calm-ibis">\n  <div class="el el-text"><h2>Information has a measure</h2></div>\n  <div class="el el-text"><p>As shown <cite data-ref="shannon1948"></cite>.</p></div>\n</section>\n');
  put("slides/extras/dusty-jay/slide.html", '<section id="dusty-jay">\n  <div class="el el-text"><h2>A slide on its own</h2></div>\n</section>\n');
  put("presentations/course/presentation.json", JSON.stringify({ id: "eager-kite", title: "Robots, a course", theme: { name: "house" },
    outline: [{ slide: "amber-finch" }, { section: "Part two", items: [{ slide: "brisk-heron" }, { slide: "calm-ibis", hidden: true }] }] }, null, 2) + "\n");
  put("presentations/course/brief.md", "# The course\n");
  put("themes/house/theme.json", '{\n  "name": "house",\n  "label": "House",\n  "extends": "generic"\n}\n');
  put("themes/house/theme.css", "/* the house style */\n");
  put("layouts/wide.json", JSON.stringify({ name: "wide", label: "Wide", slots: [{ x: 64, y: 36, w: 1152, h: 96, default: "heading" }, { x: 64, y: 148, w: 1152, h: 536 }], positioned: false, header: true, footer: true, css: [] }, null, 2) + "\n");
  put("fonts/house.woff2", "not really a font\n");
  put("references.bib", "@article{shannon1948,\n  author = {Shannon, Claude E.},\n  title = {A Mathematical Theory of Communication},\n  journal = {Bell System Technical Journal},\n  year = {1948}\n}\n");
}

// ---------------------------------------------------------------- a device (a child process)
if (process.argv[2] === "--device") {
  const [dir, api, who, mounted] = process.argv.slice(3);
  const { boot, call, NodeStore } = await import("./harness.mjs");
  globalThis.self = globalThis;
  globalThis.SlideServer = { env: { GITHUB_API: api, GIT_AUTHOR_NAME: who, GIT_AUTHOR_EMAIL: `${who.toLowerCase().replace(/\W+/g, ".")}@example.org`, SLIDE_DECK_PUSH_DELAY: "0", SLIDE_DECK_ADDED_INTERVAL: "100000" } };
  const S = await boot(mounted === "main" ? { lib: path.join(dir, "lib"), config: path.join(dir, "config"), data: path.join(dir, "data") } : { config: path.join(dir, "config"), data: path.join(dir, "data") });
  if (mounted !== "main") S.fs.mount("/lib", new NodeStore(path.join(dir, "libs")));
  process.on("message", async (m) => {
    try {
      if (m.js) process.send({ id: m.id, value: await (0, eval)(`(${m.js})`)(S, m.arg) });
      else { const a = await call(m.method, m.path, m.body); process.send({ id: m.id, value: { status: a.status, json: a.json, text: a.json ? undefined : a.text, headers: a.headers } }); }
    } catch (e) { process.send({ id: m.id, error: String(e && e.stack || e) }); }
  });
  process.send({ ready: true });
} else if (process.argv[1] && path.resolve(process.argv[1]) === HERE) {
  // -------------------------------------------------------------- the check
  const args = process.argv.slice(2), keep = args.includes("--keep");
  const W = path.resolve(args.find((a) => !a.startsWith("--")) || fs.mkdtempSync(path.join(os.tmpdir(), "borrow-check-")));
  fs.rmSync(W, { recursive: true, force: true });
  fs.mkdirSync(path.join(W, "remote", "acme"), { recursive: true });
  const genv = { ...process.env, HOME: W, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "Real Git", GIT_AUTHOR_EMAIL: "real@example.org", GIT_COMMITTER_NAME: "Real Git", GIT_COMMITTER_EMAIL: "real@example.org" };
  const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { env: genv, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 }).toString();
  const TALKS = path.join(W, "remote", "acme", "talks.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", TALKS], { env: genv });
  const { start } = await import("./github-mock.mjs");
  const mock = await start({ root: path.join(W, "remote"), token: OWNER, users: { [READER]: { login: "reader-b", id: 4242, name: "Bea Reader", push: false } } });

  let failed = 0, steps = 0;
  const ok = (what, good, more = "") => { steps++; if (!good) failed++; console.log(`${good ? "ok  " : "FAIL"} ${what}${more && !good ? "\n       " + String(more).slice(0, 1800) : ""}`); return good; };
  const devices = [];
  const device = async (name, who, mounted) => {
    const dir = path.join(W, name);
    for (const f of ["config", "data", mounted === "main" ? "lib" : "libs"]) fs.mkdirSync(path.join(dir, f), { recursive: true });
    const child = fork(HERE, ["--device", dir, mock.url, who, mounted], { env: { ...process.env, TZ: "Europe/Stockholm" }, stdio: ["ignore", "inherit", "inherit", "ipc"] });
    const waiting = new Map();
    let n = 0;
    await new Promise((done) => child.once("message", done));
    child.on("message", (m) => { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.fail(new Error(m.error)); else w.done(m.value); });
    const ask = (m) => new Promise((done, fail) => { const id = ++n; waiting.set(id, { done, fail }); child.send({ ...m, id }); });
    const d = { name, dir, child, lib: mounted === "main" ? path.join(dir, "lib") : null,
      get: async (p) => (await ask({ method: "GET", path: p })).json, post: async (p, body) => (await ask({ method: "POST", path: p, body: body || {} })).json,
      raw: (method, p, body) => ask({ method, path: p, body }), js: (code, arg) => ask({ js: String(code), arg }) };
    devices.push(d);
    return d;
  };
  const stop = async () => { for (const d of devices) d.child.kill(); await mock.close(); if (!keep && !args.find((a) => !a.startsWith("--"))) fs.rmSync(W, { recursive: true, force: true }); };
  const sha = (file) => crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  const J = (x) => JSON.stringify(x);
  // Real git on a library of B's: nothing broken, nothing left uncommitted.
  const sound = (what, lib) => {
    const problems = [];
    try { git(lib, "fsck", "--strict", "--no-dangling"); } catch (e) { problems.push("fsck: " + (e.stderr || e).toString()); }
    const status = git(lib, "status", "--porcelain");
    if (status.trim()) problems.push("real git sees changes: " + status.slice(0, 400));
    return ok(`${what}: real git agrees (fsck --strict, status clean, ${git(lib, "rev-list", "--count", "HEAD").trim()} versions)`, !problems.length, problems.join("\n       "));
  };

  try {
    // ---- A, the owner: library L1 with a history, pushed
    const A = await device("a", "Ada Owner", "main");
    seed(A.lib);
    await A.js(async (S) => { for (const a of [["init", "--quiet"], ["add", "-A"], ["commit", "--quiet", "-m", "library: created"]]) { const r = await S.git.run("/lib/main", ...a); if (!r[0]) throw new Error(a + r[1]); } });
    let a = await A.post("/api/github/token", { token: OWNER });
    ok("A: the token's account is asked of GitHub", a.saved === true && a.user === "Mock User", J(a));
    ok("A: the library's history is in the account's name", git(A.lib, "config", "user.name").trim() === "Mock User" && git(A.lib, "config", "user.email").trim() === "1+mock-user@users.noreply.github.com");
    a = await A.post("/api/sync/upstream", { url: "acme/talks" });
    ok("A: the library is on GitHub", a.ok === true, J(a).slice(0, 400));
    const commitA = async (message) => { await A.js(async (S, m) => { S.git.forget(); for (const x of [["add", "-A"], ["commit", "--quiet", "-m", m]]) { const r = await S.git.run(S.deck.HOME, ...x); if (!r[0]) throw new Error(x + r[1]); } }, message); const s = await A.post("/api/sync/now"); if (!s.ok) throw new Error("A sync: " + J(s)); };
    const editA = async (rel, change, message) => { const file = path.join(A.lib, rel); fs.writeFileSync(file, change(fs.readFileSync(file, "utf8"))); await commitA(message); };

    // ---- B: a library of its own, then L1 added with a token that may not push
    const B = await device("b", "Device B", "libs");
    a = await B.post("/api/library/init", { path: "mine", examples: false });
    const MINE = path.join(B.dir, "libs", "mine"), L1 = path.join(B.dir, "libs", "talks");
    ok("B: a library of its own", a.path === "/lib/mine", J(a));
    a = await B.post("/api/github/token", { token: READER });
    ok("B: the reader's token is saved, its account known", a.saved === true && a.user === "Bea Reader", J(a));
    ok("B: its library's history is in that name", git(MINE, "config", "user.name").trim() === "Bea Reader" && git(MINE, "config", "user.email").trim() === "4242+reader-b@users.noreply.github.com");
    a = await B.post("/api/libraries/add", { path: "acme/talks" });
    ok("B: L1 is added by its address, read only, not trusted and not yet asked", a.path === "/lib/talks" && a.shared.readonly === true && a.shared.trusted === false && a.shared.asked === false && a.shared.from === "acme/talks" && a.shared.tag === "read only, not trusted", J(a).slice(0, 500));
    const config = () => JSON.parse(fs.readFileSync(path.join(B.dir, "config", "config.json"), "utf8"));
    ok("the trust and read-only state is kept on the device, in /config, not in the library", config().shared.info["/lib/talks"].trusted === false && config().shared.info["/lib/talks"].readonly === true && !fs.existsSync(path.join(L1, "config.json")) && git(L1, "status", "--porcelain").trim() === "");
    a = await B.post("/api/libraries/add", { path: "https://github.com/acme/talks" });
    ok("the same repository is not added twice", a.path === "/lib/talks" && a.already === true, J(a).slice(0, 200));
    a = await B.get("/api/libraries");
    const row = (list, p) => list.find((l) => l.path === p);
    ok("the list has one's own first, then the added one with its tag", a.libraries[0].path === "/lib/mine" && a.libraries[0].own === true && row(a.libraries, "/lib/talks").tag === "read only, not trusted" && row(a.libraries, "/lib/talks").own === false, J(a).slice(0, 600));

    // ---- opened: writes refused in plain words, no code runs until it is trusted
    a = await B.post("/api/libraries/open", { path: "/lib/talks" });
    ok("B: the read-only library opens", a.path === "/lib/talks", J(a).slice(0, 200));
    a = await B.get("/api/presentations");
    ok("the library page is told: its name, read only, not trusted", a.library.name === "talks" && a.library.shared.readonly === true && a.library.shared.trusted === false && a.presentations.length === 1, J(a.library));
    const SAID = "This library is read only for you: you can copy from it into your own";
    const text0 = fs.readFileSync(path.join(L1, "slides/course/amber-finch/slide.html"), "utf8");
    for (const [what, p, body] of [["saving a slide", "/api/save-slide", { deck: "course", file: "course/amber-finch/slide.html", text: text0.replace("egg", "EGG"), was: text0, all: true }],
      ["a new presentation", "/api/new", { fresh: true }], ["deleting a slide", "/api/delete-slides", { slides: ["extras/dusty-jay/slide.html"], force: true }],
      ["renaming", "/api/retitle", { deck: "course", title: "X" }], ["a new slide", "/api/new-slide", { slide: "extras/x", title: "X" }]]) {
      const r = await B.raw("POST", p, body);
      ok(`read only: ${what} is refused with the plain sentence`, r.status === 403 && r.json.error === SAID, J(r).slice(0, 300));
    }
    a = await B.post("/api/sync/push");
    ok("read only: a push is refused", a.ok === false && a.error.startsWith(SAID), J(a));
    ok("read only: nothing was written", git(L1, "status", "--porcelain").trim() === "" && fs.readFileSync(path.join(L1, "slides/course/amber-finch/slide.html"), "utf8") === text0);
    a = await B.get("/api/deck/course");
    ok("not trusted: the presentation's answer has no scripts: true (slides.scripts is on)", a.scripts === undefined && a.slides.length >= 2 && a.readonly_said === SAID, J({ scripts: a.scripts, said: a.readonly_said }));
    let r = await B.raw("GET", "/slides/course/amber-finch/slide.html");
    ok("not trusted: a file of the library opened as a page is sandboxed", r.status === 200 && r.headers["Content-Security-Policy"] === "sandbox", J(r.headers));
    a = await B.raw("POST", "/api/export", { deck: "course", format: "html" });
    const exported = a.json && a.json.path ? fs.readFileSync(path.join(B.dir, a.json.path.startsWith("/lib/") ? "libs" + a.json.path.slice(4) : a.json.path.replace(/^\/data/, "data")), "utf8") : "";
    ok("not trusted: an export is made cleaned (no script of the slide, no scripts: true)", a.status === 200 && exported.length > 1000 && !exported.includes('document.title = \\"ran\\"') && !exported.includes("document.title = &quot;ran") && !/"scripts":\s*true/.test(exported), J(a.json).slice(0, 300) + " " + exported.length);
    a = await B.post("/api/libraries/trust", { path: "/lib/talks", trusted: true });
    ok("Trust it: kept on the device, the tag follows", a.shared.trusted === true && a.shared.asked === true && a.shared.tag === "read only" && config().shared.info["/lib/talks"].trusted === true, J(a.shared));
    a = await B.get("/api/deck/course");
    ok("trusted: the presentation's answer says scripts: true", a.scripts === true);
    r = await B.raw("GET", "/slides/course/amber-finch/slide.html");
    ok("trusted: its files are served as before", r.status === 200 && !r.headers["Content-Security-Policy"]);
    a = await B.post("/api/libraries/trust", { path: "/lib/talks", trusted: false });
    a = await B.get("/api/deck/course");
    ok("trust taken back: no scripts again", a.scripts === undefined);
    sound("L1 on B after being looked at", L1);

    // ---- a slide and a presentation copied into B's own library, naming the target
    a = await B.post("/api/libraries/borrow", { kind: "slide", name: "extras/dusty-jay/slide.html", from: "/lib/talks", to: "/lib/mine" });
    ok("a slide is copied to the library named", a.library === "/lib/mine" && /^[a-z]+-[a-z]+$/.test(a.name) && a.name !== "dusty-jay" && a.code.length === 0, J(a));
    const lone = a.name, headA = git(A.lib, "rev-parse", "HEAD").trim();
    const note = (lib, rel) => JSON.parse(fs.readFileSync(path.join(lib, rel, "origin.json"), "utf8"));
    let n = note(MINE, `slides/extras/${lone}`);
    ok("the slide's origin is recorded exactly", n.library === "acme/talks" && n.slide === "dusty-jay" && n.path === "slides/extras/dusty-jay" && n.commit === headA
      && n.tree === git(A.lib, "rev-parse", "HEAD:slides/extras/dusty-jay").trim() && /^[0-9a-f]{40}$/.test(n.copy) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(n.at)
      && J(Object.keys(n)) === J(["library", "slide", "path", "commit", "tree", "copy", "at"]), J(n));
    ok("the copy differs from the original only in its id", fs.readFileSync(path.join(MINE, `slides/extras/${lone}/slide.html`), "utf8") === fs.readFileSync(path.join(A.lib, "slides/extras/dusty-jay/slide.html"), "utf8").replace('id="dusty-jay"', `id="${lone}"`));
    sound("B's library after a slide came in", MINE);
    ok("the copy's own version is its folder's tree without the note", (() => { git(MINE, "rm", "-q", "--cached", `slides/extras/${lone}/origin.json`); const t = git(MINE, "write-tree", `--prefix=slides/extras/${lone}/`).trim(); git(MINE, "reset", "-q"); return t === n.copy; })(), n.copy);
    a = await B.post("/api/libraries/borrow", { kind: "presentation", name: "course", from: "/lib/talks", to: "/lib/mine" });
    ok("a presentation is copied with its slides; the one that holds code is named", a.library === "/lib/mine" && a.name === "course" && a.code.length === 1 && a.code[0] === "A counter that runs"
      && ["the theme house", "its fonts", "the layout wide", "1 reference"].every((w) => a.brought.includes(w)), J(a));
    const talk = JSON.parse(fs.readFileSync(path.join(MINE, "presentations/course/presentation.json"), "utf8"));
    ok("the presentation's origin is recorded exactly", talk.origin.library === "acme/talks" && talk.origin.presentation === "eager-kite" && talk.origin.name === "course" && talk.origin.commit === headA && /Z$/.test(talk.origin.at) && talk.id === "eager-kite", J(talk.origin));
    const ids = [talk.outline[0].slide, talk.outline[1].items[0].slide, talk.outline[1].items[1].slide];
    ok("its outline names the copies, sections and hidden kept", ids.every((i) => /^[a-z]+-[a-z]+$/.test(i) && !["amber-finch", "brisk-heron", "calm-ibis"].includes(i)) && talk.outline[1].section === "Part two" && talk.outline[1].items[1].hidden === true, J(talk.outline));
    const [pic, code, cites] = ids;
    ok("a slide's files came with it, identical", sha(path.join(MINE, `slides/course/${pic}/study.webp`)) === sha(path.join(A.lib, "slides/course/amber-finch/study.webp"))
      && fs.readFileSync(path.join(MINE, `slides/course/${code}/slide.html`), "utf8") === fs.readFileSync(path.join(A.lib, "slides/course/brisk-heron/slide.html"), "utf8").replace('id="brisk-heron"', `id="${code}"`));
    ok("what the slides need came too: theme, fonts, layout, the reference, the brief", ["themes/house/theme.json", "themes/house/theme.css", "fonts/house.woff2", "layouts/wide.json", "presentations/course/brief.md"].every((f) => fs.existsSync(path.join(MINE, f)) && sha(path.join(MINE, f)) === sha(path.join(A.lib, f)))
      && fs.readFileSync(path.join(MINE, "references.bib"), "utf8").includes("shannon1948"));
    n = note(MINE, `slides/course/${pic}`);
    ok("each of its slides has its own note", n.slide === "amber-finch" && n.tree === git(A.lib, "rev-parse", "HEAD:slides/course/amber-finch").trim() && note(MINE, `slides/course/${code}`).slide === "brisk-heron" && note(MINE, `slides/course/${cites}`).slide === "calm-ibis");
    sound("B's library after a presentation came in", MINE);
    ok("each copy was one version", git(MINE, "log", "--format=%s", "-n", "2").trim().split("\n").join("|") === `auto pres/eager-kite: new|auto slide/${lone}: new`, git(MINE, "log", "--format=%s", "-n", "3"));
    ok("the versions are in the account's name", git(MINE, "log", "--format=%an <%ae>", "-n", "1").trim() === "Bea Reader <4242+reader-b@users.noreply.github.com>");
    a = await B.post("/api/libraries/borrow", { kind: "presentation", name: "course", from: "/lib/talks", to: "/lib/mine" });
    const again = JSON.parse(fs.readFileSync(path.join(MINE, `presentations/${a.name}/presentation.json`), "utf8"));
    ok("taken a second time, its slides are not doubled", a.name !== "course" && again.id !== "eager-kite" && J(again.outline) === J(talk.outline) && fs.readdirSync(path.join(MINE, "slides/course")).length === 3, J(a));
    sound("B's library after the second copy", MINE);

    // ---- home again: the borrowed slides and how they stand
    a = await B.post("/api/libraries/open", { path: "/lib/mine" });
    a = await B.get("/api/libraries");
    ok("the library left is the one Copy to… offers first", row(a.libraries, "/lib/talks").previous === true);
    a = await B.get("/api/borrowed");
    const of = (list, id) => list.slides.find((s) => s.id === id);
    ok("B's library lists its four borrowed slides, all up to date", a.slides.length === 4 && a.slides.every((s) => s.state === "same" && s.changed === false && s.origin.library === "acme/talks" && s.library === "/lib/talks") && J(a.presentations) === "{}"
      && a.origins.course.library === "acme/talks", J(a).slice(0, 900));
    a = await B.get("/api/library");
    ok("the Slides tab still lists them as slides of the library", a.slides.length === 4 && a.slides.find((s) => s.id === pic).uses.length === 2);

    // ---- A changes one original and pushes; B fetches
    await editA("slides/course/amber-finch/slide.html", (t) => t.replace("holds an egg", "holds an egg, gently"), "A changes the gripper slide");
    fs.copyFileSync(path.join(REPO, "slides", "pitch", "quiet-chart", "editor.webp"), path.join(A.lib, "slides/course/amber-finch/editor.webp"));
    await editA("slides/course/amber-finch/slide.html", (t) => t.replace('<img src="study.webp" alt="A study">', '<img src="editor.webp" alt="The editor">'), "A swaps its picture");
    fs.rmSync(path.join(A.lib, "slides/course/amber-finch/study.webp"));
    await commitA("A removes the old picture");
    a = await B.get("/api/borrowed");
    ok("before a fetch nothing is known", a.slides.every((s) => s.state === "same"));
    a = await B.post("/api/libraries/fetch", {});
    ok("B fetches the added library (read only: only a fetch)", a.fetched.length === 1 && a.fetched[0].ok === true && a.fetched[0].moved === true && git(L1, "rev-parse", "HEAD").trim() === git(A.lib, "rev-parse", "HEAD").trim(), J(a.fetched));
    sound("L1 on B after the fetch", L1);
    a = await B.get("/api/borrowed");
    ok("update available for exactly that slide", a.slides.filter((s) => s.state === "update").map((s) => s.id).join() === pic && of(a, pic).changed === false && a.presentations.course === 1 && Object.keys(a.presentations).length === 2, J(a.slides.map((s) => [s.id, s.state, s.changed])) + J(a.presentations));
    a = await B.get(`/api/borrowed/compare?slide=${pic}`);
    ok("the comparison: mine unchanged, the original's version now", a.state === "update" && a.changed === false && a.version.tree === git(A.lib, "rev-parse", "HEAD:slides/course/amber-finch").trim() && a.version.commit === git(A.lib, "rev-parse", "HEAD").trim()
      && a.origin.tree !== a.version.tree && a.theirs.title === "How a gripper holds an egg, gently" && a.title === "How a gripper holds an egg" && a.theme === "house", J(a));
    a = await B.get(`/api/deck/_slide?slide=original:${pic}&theme=house`);
    ok("the original now can be shown in the copy's place, its files from its library", a.slides[0].text.includes("gently") && a.slides[0].text.includes(`id="${pic}"`) && a.slides[0].assets === "~/talks/course/amber-finch" && a.scripts === undefined, J(a.slides[0]).slice(0, 300));
    r = await B.raw("GET", "/slides/~/talks/course/amber-finch/editor.webp");
    ok("and its picture is served from there", r.status === 200 && r.headers["Content-Type"] === "image/webp" && r.headers["Content-Security-Policy"] === "sandbox", J(r.headers));

    // ---- Update
    const before = git(MINE, "rev-list", "--count", "HEAD").trim();
    a = await B.post("/api/borrowed/update", { slide: pic });
    ok("Update to the original", a.ok === true && a.replaced === false, J(a));
    ok("the copy's content is the original's new version, with B's id kept", fs.readFileSync(path.join(MINE, `slides/course/${pic}/slide.html`), "utf8") === fs.readFileSync(path.join(A.lib, "slides/course/amber-finch/slide.html"), "utf8").replace('id="amber-finch"', `id="${pic}"`)
      && sha(path.join(MINE, `slides/course/${pic}/editor.webp`)) === sha(path.join(A.lib, "slides/course/amber-finch/editor.webp")) && !fs.existsSync(path.join(MINE, `slides/course/${pic}/study.webp`)));
    n = note(MINE, `slides/course/${pic}`);
    ok("the note says the new version", n.tree === git(A.lib, "rev-parse", "HEAD:slides/course/amber-finch").trim() && n.commit === git(A.lib, "rev-parse", "HEAD").trim() && n.slide === "amber-finch" && /Z$/.test(n.updated) && n.declined === undefined, J(n));
    a = await B.get("/api/talk/course");
    ok("B's presentation still shows it, at its place", a.slides[0].id === pic && a.slides[0].title === "How a gripper holds an egg, gently", J(a.slides[0]).slice(0, 200));
    a = await B.get("/api/borrowed");
    ok("the badge is gone", a.slides.every((s) => s.state === "same" && !s.changed) && J(a.presentations) === "{}", J(a.slides.map((s) => [s.id, s.state, s.changed])));
    ok("the update was one version", Number(git(MINE, "rev-list", "--count", "HEAD").trim()) === Number(before) + 1 && git(MINE, "log", "--format=%s", "-n", "1").trim() === `auto slide/${pic}: edit`, git(MINE, "log", "--format=%s%n%b", "-n", "1"));
    sound("B's library after the update", MINE);

    // ---- B edits a borrowed slide, then A changes its original
    const mineText = fs.readFileSync(path.join(MINE, `slides/course/${cites}/slide.html`), "utf8");
    a = await B.post("/api/save-slide", { deck: "course", file: `course/${cites}/slide.html`, text: mineText.replace("has a measure", "has a measure, said B"), was: mineText, all: true });
    ok("B edits a borrowed slide", a && !a.error, J(a).slice(0, 300));
    a = await B.get("/api/borrowed");
    ok("it says changed here, and keeps its note", of(a, cites).changed === true && of(a, cites).state === "same" && note(MINE, `slides/course/${cites}`).slide === "calm-ibis", J(of(a, cites)));
    await editA("slides/course/calm-ibis/slide.html", (t) => t.replace("As shown", "As was shown"), "A changes the measure slide");
    await B.post("/api/libraries/fetch", { path: "/lib/talks" });
    a = await B.get("/api/borrowed");
    ok("changed here and update available, for that slide only", of(a, cites).changed === true && of(a, cites).state === "update" && a.slides.filter((s) => s.state === "update").length === 1, J(a.slides.map((s) => [s.id, s.state, s.changed])));
    r = await B.raw("POST", "/api/borrowed/update", { slide: cites });
    ok("Update asks for the explicit choice", r.status === 409 && r.json.mine_changed === true && /replaces your changes/.test(r.json.error) && fs.readFileSync(path.join(MINE, `slides/course/${cites}/slide.html`), "utf8").includes("said B"), J(r.json));

    // ---- Keep mine
    a = await B.post("/api/borrowed/keep", { slide: cites });
    n = note(MINE, `slides/course/${cites}`);
    ok("Keep mine: the version that was declined is remembered", a.ok === true && n.declined === git(A.lib, "rev-parse", "HEAD:slides/course/calm-ibis").trim() && fs.readFileSync(path.join(MINE, `slides/course/${cites}/slide.html`), "utf8").includes("said B"), J(n));
    a = await B.get("/api/borrowed");
    ok("the badge is gone, the slide still says changed here", of(a, cites).state === "same" && of(a, cites).changed === true && J(a.presentations) === "{}");
    sound("B's library after Keep mine", MINE);
    await editA("slides/course/calm-ibis/slide.html", (t) => t.replace("As was shown", "As was first shown"), "A changes the measure slide again");
    await B.post("/api/libraries/fetch", {});
    a = await B.get("/api/borrowed");
    ok("the original changed again: update available again", of(a, cites).state === "update" && of(a, cites).changed === true);
    a = await B.post("/api/borrowed/update", { slide: cites, force: true });
    ok("Update with the explicit choice replaces B's changes", a.ok === true && a.replaced === true && fs.readFileSync(path.join(MINE, `slides/course/${cites}/slide.html`), "utf8") === fs.readFileSync(path.join(A.lib, "slides/course/calm-ibis/slide.html"), "utf8").replace('id="calm-ibis"', `id="${cites}"`)
      && note(MINE, `slides/course/${cites}`).declined === undefined, J(a));
    a = await B.get("/api/borrowed");
    ok("up to date and no longer changed here", of(a, cites).state === "same" && of(a, cites).changed === false);
    sound("B's library after the forced update", MINE);

    // ---- Stop following
    a = await B.post("/api/borrowed/stop", { slide: lone });
    ok("Stop following removes the note; the slide stays", a.ok === true && !fs.existsSync(path.join(MINE, `slides/extras/${lone}/origin.json`)) && fs.existsSync(path.join(MINE, `slides/extras/${lone}/slide.html`)));
    a = await B.get("/api/borrowed");
    ok("it is no longer listed as borrowed", a.slides.length === 3 && !of(a, lone));
    sound("B's library after Stop following", MINE);

    // ---- A deletes an original
    fs.rmSync(path.join(A.lib, "slides/course/brisk-heron"), { recursive: true });
    fs.writeFileSync(path.join(A.lib, "presentations/course/presentation.json"), fs.readFileSync(path.join(A.lib, "presentations/course/presentation.json"), "utf8").replace(/\{\s*"slide": "brisk-heron"\s*\},?\s*/, ""));
    await commitA("A deletes the counter slide");
    await B.post("/api/libraries/fetch", {});
    a = await B.get("/api/borrowed");
    ok("the original gone: said for that slide only", of(a, code).state === "gone" && a.slides.filter((s) => s.state === "gone").length === 1 && fs.existsSync(path.join(MINE, `slides/course/${code}/slide.html`)), J(a.slides.map((s) => [s.id, s.state])));
    r = await B.raw("POST", "/api/borrowed/update", { slide: code });
    ok("there is nothing to update to, said", r.status === 400 && /was deleted in acme\/talks/.test(r.json.error), J(r.json));

    // ---- a second library on the device, and a copy between two of one's own
    r = await B.raw("POST", "/api/libraries/new", { name: "mine" });
    ok("a name that is taken is refused in plain words", r.status === 400 && r.json.error === "There is a library called mine already: choose another name.", J(r.json));
    a = await B.post("/api/libraries/new", { name: "teaching" });
    const TEACH = path.join(B.dir, "libs", "teaching");
    ok("a second library kept on this device is made and opened", a.path === "/lib/teaching" && row(a.libraries, "/lib/teaching").open === true && row(a.libraries, "/lib/teaching").own === true && row(a.libraries, "/lib/teaching").tag === "" && row(a.libraries, "/lib/mine").previous === true
      && git(TEACH, "config", "user.name").trim() === "Bea Reader", J(a).slice(0, 700));
    a = await B.get("/api/presentations");
    ok("it is the open library, one's own, empty", a.library.name === "teaching" && a.library.shared.own === true && a.presentations.length === 0);
    a = await B.post("/api/libraries/open", { path: "/lib/mine" });
    a = await B.post("/api/libraries/borrow", { kind: "slide", name: `course/${cites}/slide.html`, from: "/lib/mine", to: "/lib/teaching" });
    const moved = a.name;
    n = note(TEACH, `slides/course/${moved}`);
    ok("a slide is copied between two libraries of one's own, to the one named; its origin is the library's name", a.library === "/lib/teaching" && n.library === "mine" && n.slide === cites && n.commit === git(MINE, "rev-parse", "HEAD").trim() && n.tree === git(MINE, "rev-parse", `HEAD:slides/course/${cites}`).trim(), J(a) + J(n));
    sound("the second library after a slide came in", TEACH);
    a = await B.post("/api/libraries/open", { path: "/lib/teaching" });
    a = await B.get("/api/borrowed");
    ok("there it follows the library it came from", a.slides.length === 1 && a.slides[0].state === "same" && a.slides[0].library === "/lib/mine", J(a.slides));
    a = await B.post("/api/libraries/open", { path: "/lib/mine" });

    // ---- B removes L1 from the device
    r = await B.raw("POST", "/api/libraries/remove", { path: "/lib/mine" });
    ok("the open library is not removed", r.status === 400 && /is open/.test(r.json.error), J(r.json));
    // (2026-12-28) One made on this device, not open: the only copy, so refused until forced.
    a = await B.post("/api/libraries/new", { name: "scratch" });
    const scratch = a.path || "/lib/scratch";
    await B.post("/api/libraries/open", { path: "/lib/mine" });
    r = await B.raw("POST", "/api/libraries/remove", { path: scratch });
    ok("a library that is only on this device is not removed without being forced", r.status === 409 && r.json.local === true && /only on this device/.test(r.json.error), J(r.json));
    a = await B.post("/api/libraries/remove", { path: scratch, force: true });
    ok("forced, it goes", a.removed === scratch && !row(a.libraries, scratch), J(a).slice(0, 300));
    a = await B.post("/api/libraries/remove", { path: "/lib/talks" });
    ok("the added library is taken off the device", a.removed === "/lib/talks" && !fs.existsSync(L1) && !row(a.libraries, "/lib/talks") && config().shared.info["/lib/talks"] === undefined && !config().libraries.includes("/lib/talks"), J(a).slice(0, 300));
    a = await B.get("/api/borrowed");
    ok("the borrowed slides remain and say where they came from", a.slides.length === 3 && a.slides.every((s) => s.state === "away" && s.origin.library === "acme/talks" && s.library === "") && fs.existsSync(path.join(MINE, `slides/course/${pic}/slide.html`)), J(a.slides.map((s) => [s.id, s.state, s.origin.library])));
    r = await B.raw("POST", "/api/borrowed/update", { slide: pic });
    ok("updating says the library is not on this device", r.status === 400 && /not on this device/.test(r.json.error), J(r.json));
    sound("B's library at the end", MINE);
    ok("the remote was never written by B", git(TALKS, "log", "--format=%an", "main").trim().split("\n").every((who) => who !== "Bea Reader"));
  } catch (e) {
    ok("the check ran to its end", false, e && e.stack || e);
  }
  await stop();
  console.log(`\n${steps - failed} of ${steps} passed${failed ? `, ${failed} FAILED` : ""}`);
  process.exit(failed ? 1 : 0);
}
