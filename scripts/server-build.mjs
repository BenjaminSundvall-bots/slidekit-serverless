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
const text = `// Made by scripts/server-build.mjs: do not edit. The tool's own files, for sw.js and app/server/fs.js.\nself.SLIDE_BUILD = ${JSON.stringify({ id, stamp, scripts, files })};\n`;
const target = path.join(REPO, "app", "server", "build.js");
if (process.argv.includes("--check")) { const same = fs.existsSync(target) && fs.readFileSync(target, "utf8") === text; console.log(same ? "build.js is current" : "build.js is out of date: run node scripts/server-build.mjs"); process.exit(same ? 0 : 1); }
fs.writeFileSync(target, text);
console.log(`build ${id}: ${scripts.length} backend files, ${Object.keys(files).length} tool files, ${(Object.values(files).reduce((a, b) => a + b, 0) / 1e6).toFixed(1)} MB`);
