#!/usr/bin/env node
// Makes app/editor/emoji-names.json again: the short names of emojis (":tada:") as GitHub, Slack and Discord use them,
// for the popup that opens while typing (app/editor/emoji.js). A release step at most; the tool itself never runs it.
//
// The source is github/gemoji's db/emoji.json (MIT licence, Copyright (c) 2019 GitHub, Inc.; the notice is kept beside
// the data as app/editor/emoji-names.LICENSE.txt). This script fetches nothing: download the file by hand and name it,
// with the commit it was read at, so that the data says where it came from:
//   curl -o emoji.json https://raw.githubusercontent.com/github/gemoji/master/db/emoji.json
//   git ls-remote https://github.com/github/gemoji HEAD
//   node scripts/emoji-names.mjs emoji.json <commit>
//
// Kept of each emoji, in the source's own order (faces first, flags last: the order the popup falls back on): the
// character sequence as the source has it (variation selectors and joiners included), its names (aliases), and a few
// keywords (the words of its description and its tags that no name of its own already holds). Left out: emojis newer
// than Emoji 14 (EMOJI_MAX: an older system would draw an empty box for them), and skin tones (the source names none).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const EMOJI_MAX = 14.0;
const SOURCE = "https://raw.githubusercontent.com/github/gemoji/master/db/emoji.json";
const [from, commit] = process.argv.slice(2);
if (!from || !commit) { console.error("usage: node scripts/emoji-names.mjs emoji.json <commit>"); process.exit(2); }
const raw = fs.readFileSync(from);
const all = JSON.parse(raw.toString("utf8"));
if (!Array.isArray(all) || all.length < 1500) { console.error(`emoji-names: only ${all.length} emojis in ${from}: nothing written`); process.exit(1); }

const SMALL = new Set(["a", "an", "and", "of", "the", "with", "in", "on", "for", "to", "or", "at", "by", "from"]);
const seen = new Set(), list = [];
let newer = 0;
for (const one of all) {
  if (!one.emoji || !Array.isArray(one.aliases) || !one.aliases.length) continue;
  if (Number(one.unicode_version || 0) > EMOJI_MAX) { newer += 1; continue; }
  const names = one.aliases.map((name) => String(name).toLowerCase()).filter((name) => /^[a-z0-9_+-]+$/.test(name) && !seen.has(name));
  if (!names.length) continue;
  names.forEach((name) => seen.add(name));
  const held = new Set(names.flatMap((name) => name.split(/[_-]/)));
  const words = [];
  for (const word of [...String(one.description || "").toLowerCase().split(/[^a-z0-9]+/), ...(one.tags || []).flatMap((tag) => String(tag).toLowerCase().split(/[^a-z0-9]+/))]) {
    if (word.length < 2 || SMALL.has(word) || held.has(word) || words.includes(word)) continue;
    words.push(word);
  }
  list.push(words.length ? [one.emoji, names.join(" "), words.join(" ")] : [one.emoji, names.join(" ")]);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, "..", "app", "editor", "emoji-names.json");
const head = {
  source: SOURCE,
  commit,
  sha256: crypto.createHash("sha256").update(raw).digest("hex"),
  licence: "MIT, Copyright (c) 2019 GitHub, Inc. (emoji-names.LICENSE.txt)",
  made: new Date().toISOString().slice(0, 10),
  newest: `Emoji ${EMOJI_MAX.toFixed(1)}`,
  fields: ["the emoji", "its names, parted by spaces", "keywords, parted by spaces (may be missing)"],
};
// (one emoji a line, so that a new version of the source shows as a short diff)
const text = JSON.stringify(head).slice(0, -1) + ',"list":[\n' + list.map((row) => JSON.stringify(row)).join(",\n") + "\n]}\n";
fs.writeFileSync(target, text);
console.log(`emoji-names: ${list.length} emojis, ${seen.size} names, ${newer} newer than Emoji ${EMOJI_MAX.toFixed(1)} left out, ${Buffer.byteLength(text).toLocaleString("en")} bytes in app/editor/emoji-names.json`);
