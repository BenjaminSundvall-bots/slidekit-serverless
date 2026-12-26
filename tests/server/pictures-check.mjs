#!/usr/bin/env node
// The backend's part of slide pictures drawn by the page (app/server/pictures.js job and keep, routes/pictures.js,
// app/core/slide-pictures.js draws): what a page is told to draw, what is kept of what it sends and where, what is
// refused, and that a picture kept moves nothing a library's history sees.
//   node tests/server/pictures-check.mjs [folder for its files (default: a temporary one)]
// The drawing itself needs a browser and is not tried here. Exit 1 when a step fails.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { REPO, boot, call } from "./harness.mjs";

const W = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), "pictures-check-")));
fs.rmSync(W, { recursive: true, force: true });
fs.mkdirSync(path.join(W, "lib"), { recursive: true });
for (const top of ["slides", "presentations"]) fs.cpSync(path.join(REPO, top), path.join(W, "lib", top), { recursive: true });
const S = await boot({ lib: path.join(W, "lib"), config: path.join(W, "config"), data: path.join(W, "data") });

let failed = 0, passed = 0;
const expect = (ok, what) => { if (ok) passed += 1; else { failed += 1; console.log("  FAILED: " + what); } };
// A PNG's first bytes (its signature and IHDR), which is all that is looked at, and `more` bytes after them.
const png = (w, h, more = 100) => { const b = new Uint8Array(33 + more); b.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255, h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, 8, 6, 0, 0, 0]); return b; };
const draw = "/api/pictures/draw";

// What the pages are told: pictures are to be asked for, and the page draws them.
let a = await call("GET", "/api/pictures");
expect(a.json.pictures === true && a.json.by === "page", "/api/pictures says " + a.text);
a = await call("GET", "/api/presentations");
expect(a.json.pictures === true && a.json.pictures_by === "page", "/api/presentations says pictures " + a.json.pictures + ", by " + a.json.pictures_by);

// A talk's picture: missing (410), the job, what is refused, kept, served, not asked for again.
expect((await call("GET", "/thumbnails/pitch/2.png")).status === 410, "a missing picture is 410");
const job = (await call("GET", `${draw}?talk=pitch&n=2`)).json;
expect(job.show === "/presentations/pitch/?thumb=2" && /^[0-9a-f]{20}$/.test(job.key) && job.width === 480 && job.height === 270 && !("path" in job), "the job: " + JSON.stringify(job));
expect((await call("GET", `${draw}?talk=pitch&n=99`)).status === 404, "no such slide is 404");
expect((await call("GET", `${draw}?talk=nope&n=1`)).status === 404, "no such presentation is 404");
const to = `${draw}?talk=pitch&n=2&key=${job.key}`;
expect((await call("POST", to, new TextEncoder().encode("<html>no picture</html>".repeat(8)))).status === 400, "what is no PNG is refused");
expect((await call("POST", to, png(480, 271))).status === 400, "a PNG of another height is refused");
expect((await call("POST", to, png(4800, 270))).status === 400, "a PNG far too wide is refused");
expect((await call("POST", to, png(480, 270, S.pictures.MAX_PICTURE))).status === 413, "a PNG too large is refused");
expect((await call("POST", `${draw}?talk=pitch&n=2&key=0123456789abcdef0123`, png(480, 270))).status === 409, "a picture of what the slide was is refused");
expect((await call("POST", `${draw}?talk=pitch&n=2`, png(480, 270))).status === 409, "a picture without its key is refused");
expect((await call("GET", "/thumbnails/pitch/2.png")).status === 410, "nothing refused was kept");
const generation = S.fs.generation, status = (await S.deck.git(S.deck.HOME, "status", "--porcelain", "--untracked-files=all"))[1];
a = await call("POST", to, png(480, 270));
expect(a.status === 200 && a.json.kept === true, "the picture is kept: " + a.text);
expect(S.fs.generation === generation, "keeping a picture leaves what is kept in memory as it is");
expect(fs.existsSync(path.join(W, "lib", ".cache", "thumbnails", job.key + ".png")), "a talk's picture is in .cache/thumbnails/<key>.png");
a = await call("GET", `/thumbnails/pitch/2.png?k=${job.key}`);
expect(a.status === 200 && a.headers["Content-Type"] === "image/png" && /immutable/.test(a.headers["Cache-Control"]) && a.bytes.length === 133, "the kept picture is served, to be kept by the browser");
expect((await call("GET", `${draw}?talk=pitch&n=2`)).json.drawn === true, "a picture that is there is not to be drawn");

// A slide's own picture: beside the slide, its key the slide's time; older than its slide it is none.
const slide = "pitch/velvet-fir/slide.html", own = (await call("GET", `${draw}?slide=${slide}`)).json;
expect(/^\/presentations\/_slide\/\?thumb=1&slide=pitch%2Fvelvet-fir%2Fslide\.html&theme=[a-z0-9-]+$/.test(own.show) && /^\d+$/.test(own.key), "a slide's own job: " + JSON.stringify(own));
expect((await call("POST", `${draw}?slide=${slide}&key=1`, png(480, 270))).status === 409, "a slide's own picture of what it was is refused");
expect((await call("POST", `${draw}?slide=${slide}&key=${own.key}`, png(480, 270))).json.kept === true, "a slide's own picture is kept");
expect(fs.existsSync(path.join(W, "lib", "slides", "pitch", "velvet-fir", "thumbnail.png")), "it is thumbnail.png in the slide's folder");
expect((await call("GET", `/api/slide-thumb?slide=${slide}`)).status === 200 && await S.deck.own_picture(slide) !== null, "and is served and listed");
const file = path.join(W, "lib", "slides", "pitch", "velvet-fir", "slide.html"), later = new Date(Date.now() + 5000);
fs.utimesSync(file, later, later);
S.fs.generation += 1;
expect((await call("GET", `/api/slide-thumb?slide=${slide}`)).status === 410 && await S.deck.own_picture(slide) === null, "a picture older than its slide is none");
expect(!!(await call("GET", `${draw}?slide=${slide}`)).json.show, "and is to be drawn again");

// Git sees none of it (a library's .gitignore: .cache/ and slides/**/thumbnail.png).
if ((await S.deck.git(S.deck.HOME, "rev-parse", "--git-dir"))[0]) expect((await S.deck.git(S.deck.HOME, "status", "--porcelain", "--untracked-files=all"))[1] === status, "git status is as it was before the pictures");

// A picture the page could not draw is not handed out again.
const third = (await call("GET", `${draw}?talk=pitch&n=3`)).json;
a = await call("POST", `${draw}?talk=pitch&n=3&key=${third.key}&failed=1`);
expect(a.status === 200 && a.json.kept === false, "a failure is taken: " + a.text);
expect((await call("GET", `${draw}?talk=pitch&n=3`)).json.failed === true && (await call("GET", "/thumbnails/pitch/3.png")).status === 410, "and that picture is not asked for again");

console.log(`pictures: ${passed} of ${passed + failed} checks passed`);
process.exit(failed ? 1 : 0);
