#!/usr/bin/env node
// Writes app/server/build.js: what the service worker (sw.js) needs to know about the tool's own files, since a
// static host cannot list a folder. `scripts` are the backend's files in loading order; `files` maps every file the
// backend may read under /tool (the pages, themes, layouts, templates, the examples, vendor/) to its size; `id`
// changes when any of them does, which is what makes a browser fetch the new tool. Run it after changing the tool:
//   node scripts/server-build.mjs          (--check: exit 1 when build.js is out of date, writing nothing)
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { REPO, serverFiles } from "../tests/server/harness.mjs";

const TOPS = ["app", "format", "templates", "slides", "presentations", "vendor", "pyproject.toml", "LICENSE"];
const SKIP = [/^app\/(backend|convert|cli|server)\//, /\.py$/, /(^|\/)\./, /(^|\/)__pycache__\//, /^format\/examples\//, /(^|\/)thumbnail\.png$/, /^presentations\/[^/]+\/exports\//, /\.md$/i, /\.map$/];
const files = {}, hash = crypto.createHash("sha1");
const walk = (rel) => {
  const full = path.join(REPO, rel);
  if (!fs.existsSync(full)) return;
  if (fs.statSync(full).isDirectory()) { for (const name of fs.readdirSync(full).sort()) walk(rel + "/" + name); return; }
  if (SKIP.some((p) => p.test(rel))) return;
  const data = fs.readFileSync(full);
  files[rel] = data.length; hash.update(rel).update(data);
};
TOPS.forEach(walk);
const scripts = serverFiles();
for (const s of scripts) hash.update(s).update(fs.readFileSync(path.join(REPO, "app", "server", s)));
hash.update(fs.readFileSync(path.join(REPO, "sw.js")));
const id = hash.digest("hex").slice(0, 12);
// `stamp`: when this build was made (seconds), the date the tool's own files are given; kept while the id stands.
const target0 = path.join(REPO, "app", "server", "build.js");
const before = fs.existsSync(target0) ? /"id":"([0-9a-f]+)","stamp":(\d+)/.exec(fs.readFileSync(target0, "utf8")) : null;
const stamp = before && before[1] === id ? Number(before[2]) : Math.floor(Date.now() / 1000);
// The packs: the files a page opens with, end to end in two files, so a browser's first visit asks for two files
// in place of some three hundred (sw.js cuts them apart into its cache). `packs` lists each one's files and sizes in
// order. The theme's fonts are apart: they seldom change, and they do not shrink on the way.
const PACKED = /^(app\/(core|library|editor|theme|viewer)\/|templates\/|format\/rules\/|format\/version\.json$|slides\/[^/]+\/[^/]+\/slide\.html$|presentations\/[^/]+\/presentation\.json$|vendor\/reveal\.js\/dist\/(reset\.css|reveal\.css|reveal\.js)$)/;
const FONT = /^app\/theme\/.*\.(woff2?|ttf|otf)$/;
const inPack = Object.keys(files).filter((file) => PACKED.test(file) && files[file] < 2 * 1024 * 1024);
const packs = [["pack-code.txt", inPack.filter((f) => !FONT.test(f))], ["pack-fonts.bin", inPack.filter((f) => FONT.test(f))]]
  .map(([file, list]) => ({ file, files: list.map((f) => [f, files[f]]), data: Buffer.concat(list.map((f) => fs.readFileSync(path.join(REPO, f)))) }));
const text = `// Made by scripts/server-build.mjs: do not edit. The tool's own files, for sw.js and app/server/fs.js.\nself.SLIDE_BUILD = ${JSON.stringify({ id, stamp, scripts, files, packs: packs.map(({ file, files }) => ({ file, files })) })};\n`;
const target = path.join(REPO, "app", "server", "build.js");
if (process.argv.includes("--check")) { const same = fs.existsSync(target) && fs.readFileSync(target, "utf8") === text; console.log(same ? "build.js is current" : "build.js is out of date: run node scripts/server-build.mjs"); process.exit(same ? 0 : 1); }
fs.writeFileSync(target, text);
// The backend's own files as one, for a host (sw.js): the same scripts in the same order.
{ const to = path.join(REPO, "app", "server", "bundle.js"), all = scripts.map((file) => `// ---- ${file}\n${fs.readFileSync(path.join(REPO, "app", "server", file), "utf8")}\n;\n`).join("");
  if (!fs.existsSync(to) || fs.readFileSync(to, "utf8") !== all) fs.writeFileSync(to, all); }
for (const pack of packs) { const to = path.join(REPO, "app", "server", pack.file); if (!fs.existsSync(to) || !fs.readFileSync(to).equals(pack.data)) fs.writeFileSync(to, pack.data); }
console.log(`packs: ${packs.map((p) => `${p.file} ${p.files.length} files ${(p.data.length / 1e6).toFixed(1)} MB`).join(", ")}`);
console.log(`build ${id}: ${scripts.length} backend files, ${Object.keys(files).length} tool files, ${(Object.values(files).reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB`);
