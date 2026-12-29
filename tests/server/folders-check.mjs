#!/usr/bin/env node
// Slides directly in slides/, the folders a person makes for them, what the library's filters are told of a slide,
// and deleting a presentation (app/server/folders.js, routes/folders.js, deck-write.js; Benjamin, 2026-12-28).
//   node tests/server/folders-check.mjs [folder for its files (default: a temporary one)]
// The browser backend over a real folder that is a git repository; after the steps real git looks at it
// (`git fsck --strict`, `git status` clean, one commit for each change). Exit 1 when a step fails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { REPO, boot, call } from "./harness.mjs";

const W = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "folders-check-")));
fs.rmSync(W, { recursive: true, force: true });
const LIB = path.join(W, "lib");
fs.mkdirSync(LIB, { recursive: true });
for (const top of ["slides", "presentations"]) fs.cpSync(path.join(REPO, top), path.join(LIB, top), { recursive: true });
const put = (rel, text) => { fs.mkdirSync(path.dirname(path.join(LIB, rel)), { recursive: true }); fs.writeFileSync(path.join(LIB, rel), text); };
put("library.json", '{\n  "formatVersion": "2.0",\n  "merge_minutes": 0\n}\n');
put(".gitignore", ".cache/\nslides/**/thumbnail.png\npresentations/*/exports/\nexports/\n");
// Slides whose content is known, for the filters: each thing once, a placeholder that is no picture, two the same.
const slide = (id, inside, more = "") => `<section id="${id}"${more}>\n${inside}\n</section>\n`;
const el = (type, inside) => `  <div class="el el-${type}">${inside}</div>`;
const KNOWN = {
  "amber-finch": slide("amber-finch", [el("text", "<h2>Everything</h2>"), el("picture", '<img src="a.png" alt="">'), el("table", "<table><tr><td>1</td></tr></table>"),
    el("code", '<pre><code class="language-js">let a = "\\\\(";</code></pre>'), el("text", "<p>\\( e = mc^2 \\)</p>"), el("chart", '<figure class="chart"><table><tr><td>1</td></tr></table></figure>'),
    el("video", '<video src="v.mp4"></video>'), '  <aside class="notes"><p>Say hello.</p></aside>'].join("\n")),
  "brisk-heron": slide("brisk-heron", [el("text", "<h2>Only words</h2>"), el("picture", '<img data-placeholder alt="">'), '  <aside class="notes"></aside>', '  <aside class="lecture-notes"><p>Slide notes are not speaker notes.</p></aside>'].join("\n")),
  "calm-ibis": slide("calm-ibis", [el("text", "<h2>A sound</h2>"), el("audio", '<audio src="s.mp3"></audio>')].join("\n"), ' class="section"'),
  "dusty-jay": slide("dusty-jay", [el("text", "<h2>Twice</h2>"), el("text", "<p>The same words.</p>")].join("\n")),
  "eager-kite": slide("eager-kite", [el("text", "<h2>Twice</h2>"), el("text", "<p>The   same words.</p>")].join("\n  "), ' data-copy-of="dusty-jay" data-name="Second"'),
};
for (const [id, text] of Object.entries(KNOWN)) put(`slides/known/${id}/slide.html`, text);
put("presentations/one/presentation.json", JSON.stringify({ id: "first-talk", title: "One", outline: [{ slide: "amber-finch" }, { slide: "dusty-jay" }] }, null, 2) + "\n");
put("presentations/two/presentation.json", JSON.stringify({ id: "second-talk", title: "Two", outline: [{ slide: "amber-finch" }, { slide: "calm-ibis" }] }, null, 2) + "\n");
const git = (...args) => execFileSync("git", args, { cwd: LIB, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "Check", GIT_AUTHOR_EMAIL: "check@example.org", GIT_COMMITTER_NAME: "Check", GIT_COMMITTER_EMAIL: "check@example.org" } });
git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-q", "-m", "the library");
globalThis.self = globalThis;
globalThis.SlideServer = { env: { GIT_AUTHOR_NAME: "Check", GIT_AUTHOR_EMAIL: "check@example.org" } };
const S = await boot({ lib: LIB, config: path.join(W, "config"), data: path.join(W, "data") });

let failed = 0, passed = 0;
const expect = (ok, what) => { if (ok) passed += 1; else { failed += 1; console.log("  FAILED: " + what); } };
const post = (address, body) => call("POST", address, body);
const commits = () => Number(git("rev-list", "--count", "HEAD").trim());
const subject = () => git("log", "-1", "--format=%b").split("\n")[0];
const library = async () => (await call("GET", "/api/library")).json;
const byId = async (id) => (await library()).slides.find((s) => s.id === id);
const there = (rel) => fs.existsSync(path.join(LIB, rel));
const FLAT = /^[a-z0-9]+(?:-[a-z0-9]+)+\/slide\.html$/;

// ---------------------------------------------------------------- an existing library reads as before
let lib = await library();
const onDisk = fs.readdirSync(path.join(LIB, "slides")).flatMap((t) => fs.readdirSync(path.join(LIB, "slides", t)).filter((n) => there(`slides/${t}/${n}/slide.html`))).length;
expect(lib.slides.length === onDisk && onDisk > 30, `every slide of one-level folders is read: ${lib.slides.length} of ${onDisk}`);
expect(["known", "pitch", "tutorial"].every((f) => lib.folders.some((x) => x.folder === f && x.count > 0)), "the folders there are, with counts: " + JSON.stringify(lib.folders));
expect(lib.slides.every((s) => s.topic && s.slide === `${s.topic}/${s.id}/slide.html`), "each says its folder");

// ---------------------------------------------------------------- new slides stand directly in slides/
let a = await post("/api/new", { fresh: true });
const talk = a.json.name;
expect(a.status === 200 && talk, "a new presentation: " + a.text);
let deck = (await call("GET", `/api/talk/${talk}?all=1`)).json;
const first = deck.slides[0].file, firstId = deck.slides[0].id;
expect(FLAT.test(first) && there(`slides/${first}`), "its first slide is slides/<id>/slide.html: " + first);
expect(!there(`slides/${talk}`), "no folder is made for the presentation");
a = await post("/api/outline", { deck: talk, outline: [{ slide: firstId }, { new: "tutorial", layout: "plain" }], note: "added a slide" });
const second = a.json.made && a.json.made[0];
expect(a.status === 200 && FLAT.test(second || "") && there(`slides/${second}`), "a new slide in the editor is flat whatever topic the page names: " + (second || a.text));
a = await post("/api/new-slide", { slide: "", title: "On its own" });
expect(a.status === 200 && FLAT.test(a.json.file), "a new slide from the library page, no folder chosen: " + (a.json.file || a.text));
const lone = a.json.file;
a = await post("/api/new-slide", { slide: "known/words", title: "In a folder" });
expect(a.status === 200 && /^known\/[a-z0-9-]+\/slide\.html$/.test(a.json.file), "a new slide with a folder chosen is in it: " + (a.json.file || a.text));
a = await post("/api/copy-slide", { slide: lone });
expect(a.status === 200 && FLAT.test(a.json.file), "a copy of a slide in no folder is in none: " + (a.json.file || a.text));
a = await post("/api/copy-slide", { slide: "dusty-jay" });
expect(a.status === 200 && /^known\/[a-z0-9-]+\/slide\.html$/.test(a.json.file), "a copy of a slide in a folder stays beside it: " + (a.json.file || a.text));
const besideCopy = a.json.file;
a = await post("/api/copy-slide", { slide: "dusty-jay", to: "/" });
expect(a.status === 200 && FLAT.test(a.json.file), "a copy asked for in no folder: " + (a.json.file || a.text));
a = await post("/api/new", { name: "copied", from: "one", copy: true, title: "Copied" });
expect(a.status === 200 && !there("slides/copied"), "a presentation duplicated with copies gets no folder of its own");
deck = (await call("GET", "/api/talk/copied?all=1")).json;
expect(deck.slides.length === 2 && deck.slides.every((s) => s.file.startsWith("known/") && !s.missing), "its copies stand beside their originals: " + deck.slides.map((s) => s.file).join(", "));
lib = await library();
expect(lib.slides.filter((s) => s.topic === "").length === 5 && lib.slides.every((s) => typeof s.topic === "string"), "a slide in no folder says topic \"\": " + lib.slides.filter((s) => !s.topic).length);
expect((await call("GET", "/api/slide?slide=" + encodeURIComponent(first))).status === 200 && (await call("GET", "/api/slide?slide=" + firstId)).status === 200, "a flat slide opens by its key and by its id");
expect((await call("GET", "/api/search?q=" + encodeURIComponent("On its own"))).json.matches.some((m) => m.slide === lone && m.topic === ""), "the search finds it");
a = await call("GET", "/api/history?file=" + encodeURIComponent(lone));
expect(a.status === 200, "its history is read: " + a.status + " " + a.text);

// ---------------------------------------------------------------- folders: refusals
for (const [name, why] of [["", "name"], ["   ", "name"], ["a/b", "/"], ["a\\b", "\\"], ["c:d", ":"], [".hidden", "dot"], ["_x", "underscore"], ["what?", "letters"], ["ends.", "dot"], ["x".repeat(61), "60"]]) {
  a = await post("/api/folders/new", { name });
  expect(a.status === 400 && a.json.error.includes(why), `New folder "${name.slice(0, 12)}" is refused in plain words: ${a.status} ${a.json && a.json.error}`);
}
a = await post("/api/folders/new", { name: "Tutorial" });
expect(a.status === 400 && /already/.test(a.json.error), "a name taken (whatever its letters' case) is refused: " + a.text);
a = await post("/api/folders/new", { name: firstId });
expect(a.status === 400 && /slide/.test(a.json.error), "a slide's own folder is no folder's name: " + a.text);

// ---------------------------------------------------------------- folders: make, move, rename, delete
let n = commits();
a = await post("/api/folders/new", { name: "  Diagrams   och  bilder " });
expect(a.status === 200 && a.json.folder === "Diagrams och bilder" && there("slides/Diagrams och bilder"), "New folder keeps the person's words, trimmed: " + a.text);
expect(a.json.folders.some((f) => f.folder === "Diagrams och bilder" && f.count === 0) && commits() === n, "an empty folder is listed with 0 and makes no version");
a = await post("/api/folders/move", { slides: [firstId], to: "Diagrams och bilder" });
expect(a.status === 200 && a.json.moved === 1 && a.json.files[0] === `Diagrams och bilder/${firstId}/slide.html` && commits() === n + 1, "one slide moved into it, one version: " + a.text);
expect(/^Moved “.+” to Diagrams och bilder$/.test(subject()), "the version says so: " + subject());
expect((await call("GET", "/api/slide?slide=" + encodeURIComponent(first))).status === 200, "a page that still names it by its old place finds it");
a = await post("/api/save-slide", { file: first, text: (await call("GET", "/api/slide?slide=" + firstId)).json.slides[0].text.replace("</section>", '  <div class="el el-text"><p>More.</p></div>\n</section>'), all: true, deck: talk });
expect(a.status === 200 && a.json.file === `Diagrams och bilder/${firstId}/slide.html` && !there(`slides/${first}`), "and saves it where it is now: " + (a.json.file || a.text));
n = commits();
a = await post("/api/folders/move", { slides: [second, "amber-finch", lone], to: "Röda tråden" });
expect(a.status === 200 && a.json.moved === 3 && a.json.folder === "Röda tråden" && commits() === n + 1 && subject() === "Moved 3 slides to Röda tråden", "several into a folder made on the way, one version: " + subject());
deck = (await call("GET", `/api/talk/${talk}?all=1`)).json;
expect(deck.slides.length === 2 && deck.slides.every((s) => !s.missing) && deck.slides[0].file.startsWith("Diagrams och bilder/") && deck.slides[1].file.startsWith("Röda tråden/"), "the presentation still shows them: " + deck.slides.map((s) => s.file).join(", "));
expect((await call("GET", "/api/talk/one?all=1")).json.slides.every((s) => !s.missing), "and so does one that shares a moved slide");
expect(git("log", "-1", "--name-status", "--format=", "-M").split("\n").filter(Boolean).every((l) => l.startsWith("R100")), "git sees the move as renames");
expect(git("status", "--porcelain").trim() === "", "nothing is left for git: " + git("status", "--porcelain"));
a = await post("/api/folders/move", { slides: [lone], to: "Röda tråden" });
expect(a.status === 200 && a.json.moved === 0 && commits() === n + 1, "one that is there already stays, no version");
a = await post("/api/folders/move", { slides: ["no-such"], to: "Röda tråden" });
expect(a.status === 400, "a slide that is not there is refused: " + a.status);
a = await post("/api/folders/move", { slides: [second, lone], to: "" });
expect(a.status === 200 && a.json.moved === 2 && FLAT.test(a.json.files[0]) && subject() === "Moved 2 slides out of their folders" && commits() === n + 2, "and back out of the folder: " + subject());
a = await post("/api/move-slide", { slide: "amber-finch", to: "" });
expect(a.status === 200 && a.json.file === "amber-finch/slide.html", "the editor's move, to no folder: " + a.text);
a = await post("/api/move-slide", { slide: "amber-finch", to: "known" });
expect(a.status === 200 && a.json.file === "known/amber-finch/slide.html", "and into a folder: " + a.text);
n = commits();
a = await post("/api/folders/rename", { folder: "Diagrams och bilder", to: "Röda tråden" });
expect(a.status === 400 && /already/.test(a.json.error), "renamed to a name taken: refused: " + a.text);
a = await post("/api/folders/rename", { folder: "Diagrams och bilder", to: "Diagrams" });
expect(a.status === 200 && a.json.folder === "Diagrams" && there(`slides/Diagrams/${firstId}/slide.html`) && !there("slides/Diagrams och bilder") && commits() === n + 1, "a folder renamed, one version: " + a.text);
expect(subject() === "Renamed the folder Diagrams och bilder to Diagrams", "the version says so: " + subject());
a = await post("/api/folders/rename", { folder: "Diagrams", to: "diagrams" });
expect(a.status === 200 && fs.readdirSync(path.join(LIB, "slides")).includes("diagrams") && !fs.readdirSync(path.join(LIB, "slides")).includes("Diagrams"), "only its letters' case changed: " + a.text);
a = await post("/api/folders/rename", { folder: "Röda tråden", to: "Tom" });
expect(a.status === 200 && a.json.history === "" && there("slides/Tom"), "an empty folder renamed: no version");
a = await post("/api/folders/rename", { folder: "nowhere", to: "x" });
expect(a.status === 400 && /no folder/.test(a.json.error), "a folder that is not there: " + a.text);
n = commits();
a = await post("/api/folders/delete", { folder: "diagrams" });
expect(a.status === 200 && a.json.moved === 1 && !a.json.left && there(`slides/${firstId}/slide.html`) && !there("slides/diagrams") && commits() === n + 1, "a folder deleted: its slide stays, at the top: " + a.text);
expect(subject() === "Deleted the folder diagrams: its 1 slide is in no folder now", "the version says so: " + subject());
put("slides/known/shared.txt", "a file that is no slide's\n");
const inKnown = (await library()).slides.filter((s) => s.topic === "known").length;
a = await post("/api/folders/delete", { folder: "known" });
expect(a.status === 200 && a.json.moved === inKnown && a.json.left === true && there("slides/known/shared.txt") && there("slides/amber-finch/slide.html"), "a folder with a file of its own: the slides leave, the file and the folder stay: " + JSON.stringify({ moved: a.json.moved, left: a.json.left }));
a = await post("/api/folders/delete", { folder: "Tom" });
expect(a.status === 200 && a.json.moved === 0 && !there("slides/Tom"), "an empty folder deleted");
expect((await call("GET", "/api/folders")).json.folders.map((f) => f.folder).join(",") === "pitch,tutorial", "the folders left: " + (await call("GET", "/api/folders")).text);
for (const name of [talk, "one", "two", "copied", "pitch", "tutorial"]) expect((await call("GET", `/api/talk/${name}?all=1`)).json.slides.every((s) => !s.missing), `${name} still shows all its slides`);

// ---------------------------------------------------------------- a library that is read only refuses all of it
const real = S.libraries.readonly_for_you;
S.libraries.readonly_for_you = async () => true;
for (const [address, body] of [["/api/folders/new", { name: "No" }], ["/api/folders/move", { slides: [firstId], to: "No" }], ["/api/folders/rename", { folder: "pitch", to: "No" }], ["/api/folders/delete", { folder: "pitch" }]]) {
  a = await post(address, body);
  expect(a.status === 403 && a.json.error === S.libraries.READONLY_SAID, `read only: ${address} is refused with the usual words: ${a.status}`);
}
S.libraries.readonly_for_you = real;
expect(!there("slides/No") && there("slides/pitch"), "and nothing was changed");

// ---------------------------------------------------------------- what the filters are told
lib = await library();
const facts = Object.fromEntries(lib.slides.map((s) => [s.id, s]));
expect(facts["amber-finch"].has.join(",") === "picture,table,code,maths,chart,media,notes", "a slide with everything: " + facts["amber-finch"].has);
expect(facts["brisk-heron"].has.length === 0, "a placeholder is no picture, empty speaker notes and slide notes are no speaker notes: " + facts["brisk-heron"].has);
expect(facts["calm-ibis"].has.join(",") === "media" && facts["calm-ibis"].layout === "section" && facts["dusty-jay"].layout === "plain", "a sound is Video or sound; the layouts: " + facts["calm-ibis"].layout);
expect(lib.layouts.section && lib.layouts.plain, "the layouts in use have their labels: " + JSON.stringify(lib.layouts).slice(0, 120));
const twice = lib.slides.filter((s) => s.same === facts["dusty-jay"].same).map((s) => s.id).sort();
expect(twice.includes("dusty-jay") && twice.includes("eager-kite") && twice.length === 5 && facts["amber-finch"].same !== facts["dusty-jay"].same, "the same content (ids, names and spaces aside) is one group: " + twice.join(", "));
expect(facts["brisk-heron"].uses.length === 0 && new Set(facts["calm-ibis"].uses.map((u) => u.talk)).size === 1 && new Set(facts["amber-finch"].uses.map((u) => u.talk)).size === 2, "used in none, one, several");
expect(lib.slides.every((s) => /^\d{4}-\d\d-\d\d$/.test(s.changed)), "each says the day it last changed");
// (the clock time of the same change, for the list's "Today 09:24": seconds, not in the future, and on the day `changed` says or a day beside it: git writes the day in the author's zone)
expect(lib.slides.every((s) => Number.isInteger(s.changed_at) && s.changed_at > 1e9 && s.changed_at <= Date.now() / 1000 + 5 && Math.abs(new Date(s.changed + "T12:00:00Z") / 1000 - s.changed_at) < 2 * 86400),
  "each says the time it last changed: " + JSON.stringify(lib.slides.slice(0, 2).map((s) => [s.changed, s.changed_at])));
const index = (await call("GET", "/api/library?index=1")).json;
expect(index.slides.every((s) => Array.isArray(s.has) && s.same && s.layout) && Array.isArray(index.folders), "the editor's index holds the same facts and the folders");

// ---------------------------------------------------------------- deleting a presentation
// "one" shows amber-finch (so does "two") and dusty-jay (only "one"); "copied" shows two copies nothing else shows.
n = commits();
a = await post("/api/delete-presentations", { decks: ["one"] });
expect(a.status === 200 && !there("presentations/one") && there("slides/amber-finch/slide.html") && there("slides/dusty-jay/slide.html") && commits() === n + 1, "a presentation deleted: its slides stay: " + a.text.slice(0, 200));
a = await post("/api/delete-presentations", { decks: ["two"], slides: ["amber-finch", "calm-ibis"] });
expect(a.status === 200 && a.json.slides === 2 && !there("slides/amber-finch") && !there("slides/calm-ibis"), "slides named with it that nothing else shows go too");
const copies = (await call("GET", "/api/talk/copied?all=1")).json.slides.map((s) => s.file.replace(/\/slide\.html$/, ""));
await post("/api/add-reference", { deck: talk, slides: [copies[0]] });
a = await post("/api/delete-presentations", { decks: ["copied"], unused: true });
expect(a.status === 200 && a.json.slides === 1 && a.json.kept.length === 1 && there(`slides/${copies[0]}/slide.html`) && !there(`slides/${copies[1]}`), "with the option: only the slides nothing else uses go: " + JSON.stringify({ slides: a.json.slides, kept: a.json.kept }));
expect((await call("GET", `/api/talk/${talk}?all=1`)).json.slides.every((s) => !s.missing), "the presentation that shares one keeps it");
a = await post("/api/delete-presentations", { decks: ["tutorial"], slides: [copies[0]] });
expect(a.status === 200 && a.json.kept.includes(`${copies[0]}/slide.html`) && there(`slides/${copies[0]}/slide.html`), "a slide another presentation shows is never deleted with one, even when named: " + JSON.stringify(a.json.kept));
// A presentation's own folder from before (named by its id) goes with it when it is left empty.
put("slides/old-talk/faded-lark/slide.html", slide("faded-lark", el("text", "<h2>Old</h2>")));
put("presentations/old-talk/presentation.json", JSON.stringify({ id: "old-talk", title: "Old talk", outline: [{ slide: "faded-lark" }] }, null, 2) + "\n");
git("add", "-A"); git("commit", "-q", "-m", "an older presentation");
S.fs.generation += 1;
expect((await call("GET", "/api/folders")).json.folders.some((f) => f.folder === "old-talk" && f.count === 1), "an id-named folder of an older library is a folder as any other");
a = await post("/api/delete-presentations", { decks: ["old-talk"], unused: true });
expect(a.status === 200 && !there("slides/old-talk"), "deleted with its slides, its emptied folder goes too");

// ---------------------------------------------------------------- Keep one…, and a new presentation from slides
// Two copies of one slide, each shown by a presentation of its own; a third slide that is not the same.
put("slides/same-one/slide.html", slide("same-one", el("text", "<h2>Same</h2>")));
put("slides/Kept/same-two/slide.html", slide("same-two", el("text", "<h2>Same</h2>"), ' data-copy-of="same-one"'));
put("slides/other-one/slide.html", slide("other-one", el("text", "<h2>Other</h2>")));
put("presentations/p1/presentation.json", JSON.stringify({ id: "p1", title: "P1", outline: [{ slide: "same-one" }, { section: "Part", items: [{ slide: "same-two" }] }] }, null, 2) + "\n");
put("presentations/p2/presentation.json", JSON.stringify({ id: "p2", title: "P2", outline: [{ slide: "same-two" }, { slide: "other-one" }] }, null, 2) + "\n");
git("add", "-A"); git("commit", "-q", "-m", "two the same");
S.fs.generation += 1;
a = await post("/api/folders/keep-one", { keep: "same-one", drop: ["other-one"] });
expect(a.status === 400 && /not the same/.test(a.json.error) && there("slides/other-one/slide.html"), "Keep one refuses a slide that is not the same: " + a.text.slice(0, 160));
n = commits();
a = await post("/api/folders/keep-one", { keep: "same-one", drop: ["same-two"] });
expect(a.status === 200 && a.json.dropped === 1 && a.json.switched === 2 && commits() === n + 1 && /Kept one of 2 copies of “Same”/.test(subject()), "Keep one: one version, said plainly: " + a.text.slice(0, 200) + " | " + subject());
expect(there("slides/same-one/slide.html") && !there("slides/Kept/same-two"), "the other copy is gone");
const shows = async (name) => ((await call("GET", `/api/talk/${name}?all=1`)).json.slides || []).map((s) => (s.missing ? "missing" : s.id));
expect(JSON.stringify(await shows("p1")) === JSON.stringify(["same-one", "same-one"]) && JSON.stringify(await shows("p2")) === JSON.stringify(["same-one", "other-one"]), "every presentation that showed the other shows the kept one, in its place: " + JSON.stringify([await shows("p1"), await shows("p2")]));
n = commits();
a = await post("/api/new", { fresh: true, slides: ["same-one", "other-one"] });
const fromThese = a.json && a.json.name;
expect(a.status === 200 && commits() === n + 1 && JSON.stringify((await shows(fromThese)).slice(1)) === JSON.stringify(["same-one", "other-one"]) && (await shows(fromThese)).length === 3,
  "a new presentation from slides: its title slide, then the same slides (no copies), one version: " + a.text.slice(0, 160));

// A new slide on its own (the library page's New slide…): in no folder, or in the folder named.
a = await post("/api/new-slide", { slide: "", title: "On its own" });
expect(a.status === 200 && FLAT.test(a.json.file), "New slide with no folder named: flat: " + a.text.slice(0, 120));
a = await post("/api/new-slide", { slide: "Named folder/slide", title: "In a folder" });
expect(a.status === 200 && /^Named folder\/[a-z0-9-]+\/slide\.html$/.test(a.json.file) && there("slides/" + a.json.file), "New slide with a folder named: in it: " + a.text.slice(0, 120));

// ---------------------------------------------------------------- real git agrees
try { git("fsck", "--strict"); expect(true, ""); } catch (e) { expect(false, "git fsck --strict: " + String(e.stderr || e).slice(0, 300)); }
expect(git("status", "--porcelain").trim() === "", "git status is clean: " + git("status", "--porcelain").trim());

console.log(`folders: ${passed} of ${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
