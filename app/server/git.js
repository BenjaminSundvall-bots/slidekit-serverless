// git, in the browser: the version history of a library is a real git repository in the library's folder
// (<library>/.git), and this file is the git program as far as the tool runs it. Python ran `git -C <folder> …`
// (deck.git); here deck.git calls S.git.run(folder, …arguments), which answers [it worked, what git printed] for
// exactly the invocations the tool makes, with git's exit status and git's words (checked against git 2.43, command
// by command). An invocation that is not carried over answers [false, "git: '<what>' is not supported in the
// browser"]: nothing here pretends.
//
// What is on disk is what git itself keeps, so the folder stays a repository any git can use, and one that real
// git made or cloned can be opened here:
//   .git/HEAD, .git/config, .git/refs/heads/<branch>     written and read (read too: packed-refs)
//   .git/objects/xx/…                                    loose objects (zlib: CompressionStream("deflate"))
//   .git/objects/pack/*.pack + *.idx                     read only (deltas too); nothing here writes a pack
//   .git/index                                           version 2 (read: 2, 3 and 4), see "the index" below
//
// Another copy of the library is a remote as git keeps one ([remote "origin"] in .git/config, refs/remotes/…), but
// the only remote a browser's page may talk to is GitHub, through its web API: `ls-remote`, `fetch` and `push` hand
// over to app/server/github.js, which works on the object store's functions (S.git.repo, read_object,
// write_object, has_object, read_tree, write_tree, read_commit, write_commit, resolve_ref, update_ref, resolve,
// flatten, missing_objects, merge_bases, is_ancestor). An address that is not GitHub's is refused in words.
// Bringing the other copy's commits in is here in full: `merge` (fast-forward, a real three-way merge by file and
// by line with git's conflict marks, MERGE_HEAD and the index's three versions of a file in conflict, --abort),
// `merge-tree --write-tree` (the same merge without touching anything), `rebase` (see there: all or nothing).
// Not here, and said so when asked: pull, clone (S.github.clone makes a library from a repository), revert, stash.
//
// Who commits: user.name and user.email of the repository's config, else S.env.GIT_AUTHOR_NAME / GIT_AUTHOR_EMAIL,
// else "slidekit" <slidekit@localhost> (unlike real git, where the environment comes first); the time is the
// browser's, with its time zone, unless S.env.GIT_AUTHOR_DATE / GIT_COMMITTER_DATE give one. `git init` names the
// first branch S.env.GIT_DEFAULT_BRANCH, else "main".
//
// Simplified, on purpose:
//   - no reflog (.git/logs) is written; no hooks are run; no commit is signed;
//   - a file's mode is 100644 when it is new (a store keeps no modes) and what the index or the last commit says
//     otherwise; a symbolic link or a submodule in a repository real git made is left as it is and never reported
//     as changed; a folder that is a repository of its own is not added;
//   - the index holds, for each file, its size and the time it was written (to the millisecond) and zeros where a
//     file system would give more (ctime, device, inode, owner); real git then compares the content once and
//     refreshes the entry. Extensions of an index real git wrote (its cache of trees, …) are dropped when the index
//     is written again; a split or sparse index is refused;
//   - file names are text (UTF-8): a name that is not is read with replacement characters.
// In memory only (made again when the worker starts): what was read from the object store (objects, trees,
// commits, the lists of the packs), which files were found unchanged at which size and time, and the answers of
// the commands that only read, kept until a file is written (fs.generation).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const git = S.git = S.git || {};

  // ---------------------------------------------------------------- small things
  /** What ends a command as git ends it: `status` is its exit status, `message` what it wrote to its error
   *  stream, `stdout` what it had printed before. */
  class Fatal extends Error {
    constructor(message, status = 128, stdout = "") { super(message); this.status = status; this.stdout = stdout; }
  }
  /** An invocation that is not carried over. */
  class Unsupported extends Error {
    constructor(what) { super(`git: '${what}' is not supported in the browser`); this.what = what; }
  }
  /** An object the repository does not have. */
  class Missing extends Error {}
  Object.assign(git, { Fatal, Unsupported, Missing });

  const hex = (bytes) => { let out = ""; for (let i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? "0" : "") + bytes[i].toString(16); return out; };
  const unhex = (text) => { const out = new Uint8Array(text.length >> 1); for (let i = 0; i < out.length; i++) out[i] = parseInt(text.substr(i * 2, 2), 16); return out; };
  const lossy = new TextDecoder("utf-8");
  const text_of = (bytes) => lossy.decode(bytes);
  const HEX40 = /^[0-9a-f]{40}$/;
  const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
  /** The order of two names as git orders them: byte by byte in UTF-8 (which is the order of their characters). */
  const order = (a, b) => {
    if (a === b) return 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      let x = a.charCodeAt(i), y = b.charCodeAt(i);
      if (x === y) continue;
      if (x >= 0xd800 && y >= 0xd800) { x = x <= 0xdfff ? x + 0x2000 : x - 0x800; y = y <= 0xdfff ? y + 0x2000 : y - 0x800; }
      return x - y;
    }
    return a.length - b.length;
  };
  const basename = (path) => path.slice(path.lastIndexOf("/") + 1);
  const ms_of = (seconds) => Math.round(seconds * 1000);

  // zlib, the platform's (a service worker and Node have both streams).
  const through = async (stream, bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const deflate = (bytes) => through(new CompressionStream("deflate"), bytes);
  const inflate = async (bytes) => {
    try { return await through(new DecompressionStream("deflate"), bytes); }
    catch (e) { throw new Fatal("fatal: an object of the repository cannot be read (its zlib data is damaged)"); }
  };
  /** The first bytes of what a zlib stream holds (at least `n`, or all of it), without unpacking the rest. */
  const inflate_head = async (bytes, n) => {
    const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader(), chunks = [];
    let have = 0;
    try {
      while (have < n) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); have += value.length; }
      await reader.cancel().catch(() => {});
    } catch (e) { throw new Fatal("fatal: an object of the repository cannot be read (its zlib data is damaged)"); }
    return py.concat(chunks);
  };

  // What is kept in memory (see the top of this file). Keys begin with the repository's .git folder.
  const KEPT = { objects: new Map(), bytes: 0, trees: new Map(), commits: new Map(), flat: new Map(), sizes: new Map(), packs: new Map(), known: new Set(),
    stats: new Map(), answers: new Map(), loose: new Map(), index: new Map(), generation: -1, listings: new Map(), seen: -1 };
  const LIMIT = 48 * 1024 * 1024;
  const keep_object = (key, found) => {
    if (found.data.length > 4 * 1024 * 1024) return;
    if (KEPT.bytes + found.data.length > LIMIT) { KEPT.objects.clear(); KEPT.bytes = 0; }
    if (!KEPT.objects.has(key)) { KEPT.objects.set(key, found); KEPT.bytes += found.data.length; }
  };
  const bounded = (map, n) => { if (map.size > n) { let drop = map.size - Math.floor(n / 2); for (const key of map.keys()) { if (drop-- <= 0) break; map.delete(key); } } };
  /** Forget everything kept in memory (for a check that changes a repository behind this file's back). */
  git.forget = () => { for (const part of Object.values(KEPT)) if (part && part.clear) part.clear(); KEPT.bytes = 0; KEPT.generation = -1; KEPT.seen = -1; };
  /** What is kept until a file is written (fs.generation): the answers of the commands that only read, the index as
   *  read, the lists of loose objects (`generation`); and, kept through this file's own writes into .git, what was
   *  seen of the working tree: its folders' lists, the ignore rules, where the repository is, its packs (`seen`). */
  const fresh = () => {
    if (KEPT.generation !== fs.generation) { KEPT.answers.clear(); KEPT.loose.clear(); KEPT.index.clear(); KEPT.generation = fs.generation; }
    if (KEPT.seen !== fs.generation) { KEPT.listings.clear(); KEPT.seen = fs.generation; }
  };
  /** A write of this file's own into .git: what was seen of the working tree stands, unless someone else wrote meanwhile. */
  const write_own = async (path, data) => {
    fresh();
    const before = fs.generation;
    await fs.write(path, data);
    if (fs.generation === before + 1 && KEPT.seen === before) KEPT.seen = fs.generation;
  };

  // ---------------------------------------------------------------- the repository
  /** The repository a folder is in: {top, gitdir}, or null. The tool's own folder (/tool) is never one: it is
   *  hosted as plain files, without its .git. */
  git.repo = async (directory) => {
    if (directory && typeof directory === "object") return directory;
    fresh();
    const asked = "repo\0" + py.path.normpath(String(directory));
    if (!KEPT.listings.has(asked)) KEPT.listings.set(asked, await find_repo(directory));
    return KEPT.listings.get(asked);
  };
  const find_repo = async (directory) => {
    let at = py.path.normpath(String(directory));
    const tool = S.deck && S.deck.ROOT ? py.path.normpath(S.deck.ROOT) : "/tool";
    for (;;) {
      if (at === tool || at.startsWith(tool + "/")) return null;
      const gitdir = py.path.join(at, ".git");
      if (await fs.isfile(py.path.join(gitdir, "HEAD")) && await fs.isdir(py.path.join(gitdir, "objects"))) return { top: at, gitdir };
      if (await fs.isfile(gitdir)) throw new Unsupported("a .git file (a linked worktree or a submodule)");
      const up = py.path.dirname(at);
      if (up === at || !up) return null;
      at = up;
    }
  };
  const read_or_null = async (path) => { try { return await fs.read(path); } catch (e) { if (!(e instanceof S.OSError)) throw e; return null; } };
  const text_or_null = async (path) => { const bytes = await read_or_null(path); return bytes === null ? null : text_of(bytes); };

  // ---- config
  /** .git/config as [[section, subsection | null, key, value]] in the file's order. */
  const parse_config = (text) => {
    const out = [];
    let section = "", sub = null;
    const lines = text.replace(/\\\r?\n/g, "").split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line[0] === "#" || line[0] === ";") continue;
      const head = /^\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]\s*(.*)$/.exec(line);
      let rest = line;
      if (head) {
        section = head[1].toLowerCase(); sub = head[2] === undefined ? null : head[2].replace(/\\(.)/g, "$1");
        const dot = section.indexOf(".");
        if (sub === null && dot > 0) { sub = section.slice(dot + 1); section = section.slice(0, dot); }
        rest = head[3];
        if (!rest) continue;
      }
      const m = /^([A-Za-z][A-Za-z0-9-]*)\s*(?:=\s*(.*))?$/.exec(rest);
      if (!m) continue;
      let value = "", quoted = false, raw_value = m[2] === undefined ? "true" : m[2], pending = "";
      for (let i = 0; i < raw_value.length; i++) {
        const c = raw_value[i];
        if (c === "\\" && i + 1 < raw_value.length) { const n = raw_value[++i]; value += pending + (n === "n" ? "\n" : n === "t" ? "\t" : n === "b" ? "\b" : n); pending = ""; }
        else if (c === '"') { quoted = !quoted; value += pending; pending = ""; }
        else if (!quoted && (c === "#" || c === ";")) break;
        else if (!quoted && /\s/.test(c)) pending += c;
        else { value += pending + c; pending = ""; }
      }
      out.push([section, sub, m[1].toLowerCase(), value]);
    }
    return out;
  };
  const config_of = async (repo) => parse_config((await text_or_null(py.path.join(repo.gitdir, "config"))) || "");
  const split_key = (key) => {
    const first = key.indexOf("."), last = key.lastIndexOf(".");
    if (first < 0) return null;
    return [key.slice(0, first).toLowerCase(), first === last ? null : key.slice(first + 1, last), key.slice(last + 1).toLowerCase()];
  };
  /** A value of the repository's config ("user.name"), the last one written; `given` (-c key=value) comes first. */
  const config_get = async (ctx, key) => {
    const want = split_key(key);
    if (!want) return null;
    for (const [k, v] of ctx.given || []) { const have = split_key(k); if (have && have[0] === want[0] && have[1] === want[1] && have[2] === want[2]) return v; }
    let found = null;
    for (const [section, sub, name, value] of await config_of(ctx.repo)) if (section === want[0] && sub === want[1] && name === want[2]) found = value;
    return found;
  };
  const config_set = async (repo, key, value) => {
    const want = split_key(key);
    if (!want) throw new Fatal(`error: key does not contain a section: ${key}`, 2);
    const path = py.path.join(repo.gitdir, "config"), text = (await text_or_null(path)) || "";
    const written = /^\s|\s$|[#;"\\\n]/.test(value) ? '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n") + '"' : value;
    const lines = text.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    let inside = false, header = -1, done = false, last = -1;
    for (let i = 0; i < lines.length; i++) {
      const head = /^\s*\[\s*([A-Za-z0-9.-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\s*\]/.exec(lines[i]);
      if (head) { inside = head[1].toLowerCase() === want[0] && (head[2] === undefined ? null : head[2].replace(/\\(.)/g, "$1")) === want[1]; if (inside) header = last = i; continue; }
      if (!inside) continue;
      if (lines[i].trim()) last = i;
      const m = /^\s*([A-Za-z][A-Za-z0-9-]*)\s*(=|$)/.exec(lines[i]);
      if (m && m[1].toLowerCase() === want[2]) { lines[i] = `\t${want[2]} = ${written}`; done = true; }
    }
    if (!done && header >= 0) lines.splice(last + 1, 0, `\t${want[2]} = ${written}`);
    else if (!done) lines.push(want[1] === null ? `[${want[0]}]` : `[${want[0]} "${want[1].replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`, `\t${want[2]} = ${written}`);
    await write_own(path, lines.join("\n") + "\n");
  };

  // ---------------------------------------------------------------- the object store
  const loose_path = (repo, oid) => py.path.join(repo.gitdir, "objects", oid.slice(0, 2), oid.slice(2));

  // ---- packs (read only)
  /** The packs of a repository: [{path, blob, count, names (the sorted ids, 20 bytes each), offsets, ends}]. */
  const packs_of = async (repo) => {
    fresh();
    const key = "packs\0" + repo.gitdir;
    if (KEPT.listings.has(key)) return KEPT.listings.get(key);
    const folder = py.path.join(repo.gitdir, "objects", "pack"), found = [];
    let names = [];
    try { names = await fs.listdir(folder); } catch (e) { if (!(e instanceof S.OSError)) throw e; }
    for (const name of names) {
      if (!name.endsWith(".idx") || !names.includes(name.slice(0, -4) + ".pack")) continue;
      const path = py.path.join(folder, name.slice(0, -4) + ".pack");
      if (!KEPT.packs.has(path)) KEPT.packs.set(path, await load_pack(path, py.path.join(folder, name)));
      found.push(KEPT.packs.get(path));
    }
    KEPT.listings.set(key, found);
    return found;
  };
  const load_pack = async (path, idx_path) => {
    const idx = await fs.read(idx_path), view = new DataView(idx.buffer, idx.byteOffset, idx.byteLength);
    const blob = await fs.blob(path);
    let count, names, offsets;
    if (view.getUint32(0) === 0xff744f63) {
      if (view.getUint32(4) !== 2) throw new Unsupported(`a pack index of version ${view.getUint32(4)}`);
      count = view.getUint32(8 + 255 * 4);
      const at_names = 8 + 1024, at_small = at_names + 24 * count, at_large = at_small + 4 * count;
      names = idx.subarray(at_names, at_names + 20 * count);
      offsets = new Float64Array(count);
      for (let i = 0; i < count; i++) {
        const small = view.getUint32(at_small + 4 * i);
        offsets[i] = small & 0x80000000 ? view.getUint32(at_large + 8 * (small & 0x7fffffff)) * 4294967296 + view.getUint32(at_large + 8 * (small & 0x7fffffff) + 4) : small;
      }
    } else {  // (version 1: the fan-out table, then an offset and an id for each object)
      count = view.getUint32(255 * 4);
      names = new Uint8Array(20 * count); offsets = new Float64Array(count);
      for (let i = 0; i < count; i++) { offsets[i] = view.getUint32(1024 + 24 * i); names.set(idx.subarray(1024 + 24 * i + 4, 1024 + 24 * i + 24), 20 * i); }
    }
    const fanout = new Uint32Array(257), first = view.getUint32(0) === 0xff744f63 ? 8 : 0;
    for (let i = 0; i < 256; i++) fanout[i + 1] = view.getUint32(first + 4 * i);
    const sorted = Float64Array.from(offsets).sort();
    return { path, blob, count, names, offsets, fanout, sorted, size: blob.size, bases: new Map() };
  };
  /** Where in a pack's sorted ids `prefix` (bytes, the last one perhaps half: `odd`) begins and ends: [from, to). */
  const pack_range = (pack, prefix, odd) => {
    const cmp = (i) => {  // the id at i against the prefix: <0, 0 (it begins with it), >0
      for (let k = 0; k < prefix.length; k++) {
        let have = pack.names[20 * i + k];
        if (odd && k === prefix.length - 1) have &= 0xf0;
        if (have !== prefix[k]) return have - prefix[k];
      }
      return 0;
    };
    let lo = pack.fanout[prefix[0]], hi = odd && prefix.length === 1 ? pack.fanout[Math.min(256, (prefix[0] | 0x0f) + 1)] : pack.fanout[prefix[0] + 1];
    let a = lo, b = hi;
    while (a < b) { const mid = (a + b) >> 1; if (cmp(mid) < 0) a = mid + 1; else b = mid; }
    const from = a;
    b = hi;
    while (a < b) { const mid = (a + b) >> 1; if (cmp(mid) <= 0) a = mid + 1; else b = mid; }
    return [from, a];
  };
  const pack_find = (pack, oid) => { const [from, to] = pack_range(pack, unhex(oid), false); return to > from ? pack.offsets[from] : -1; };
  const TYPES = { 1: "commit", 2: "tree", 3: "blob", 4: "tag" };
  const pack_slice = async (pack, from, to) => new Uint8Array(await pack.blob.slice(from, to).arrayBuffer());
  /** Where the entry at `offset` ends: where the next one begins (the pack's last 20 bytes are its checksum). */
  const pack_end = (pack, offset) => {
    let a = 0, b = pack.sorted.length;
    while (a < b) { const mid = (a + b) >> 1; if (pack.sorted[mid] <= offset) a = mid + 1; else b = mid; }
    return a < pack.sorted.length ? pack.sorted[a] : pack.size - 20;
  };
  /** The head of a pack's entry: {kind (1–4, 6: a delta on the entry at `base_offset`, 7: on the object `base`), size, data: where its zlib data begins}. */
  const pack_head = async (pack, offset) => {
    const head = await pack_slice(pack, offset, Math.min(pack.size, offset + 48));
    let i = 0, c = head[i++], shift = 4, size = c & 15;
    const kind = (c >> 4) & 7;
    while (c & 128) { c = head[i++]; size += (c & 127) * Math.pow(2, shift); shift += 7; }
    const out = { kind, size };
    if (kind === 6) {
      c = head[i++];
      let back = c & 127;
      while (c & 128) { c = head[i++]; back = (back + 1) * 128 + (c & 127); }
      out.base_offset = offset - back;
    } else if (kind === 7) { out.base = hex(head.subarray(i, i + 20)); i += 20; }
    out.data = offset + i;
    return out;
  };
  const delta_number = (delta, at) => { let value = 0, shift = 0, c; do { c = delta[at.i++]; value += (c & 127) * Math.pow(2, shift); shift += 7; } while (c & 128); return value; };
  const apply_delta = (base, delta) => {
    const at = { i: 0 };
    if (delta_number(delta, at) !== base.length) throw new Fatal("fatal: a pack of the repository is damaged (a delta does not fit its base)");
    const out = new Uint8Array(delta_number(delta, at));
    let to = 0;
    while (at.i < delta.length) {
      const c = delta[at.i++];
      if (c & 128) {
        let from = 0, n = 0;
        if (c & 1) from = delta[at.i++];
        if (c & 2) from |= delta[at.i++] << 8;
        if (c & 4) from |= delta[at.i++] << 16;
        if (c & 8) from += delta[at.i++] * 16777216;
        if (c & 16) n = delta[at.i++];
        if (c & 32) n |= delta[at.i++] << 8;
        if (c & 64) n |= delta[at.i++] << 16;
        if (!n) n = 0x10000;
        out.set(base.subarray(from, from + n), to); to += n;
      } else if (c) { out.set(delta.subarray(at.i, at.i + c), to); at.i += c; to += c; }
      else throw new Fatal("fatal: a pack of the repository is damaged (a delta with an unknown instruction)");
    }
    return out;
  };
  const pack_read = async (repo, pack, offset) => {
    if (pack.bases.has(offset)) return pack.bases.get(offset);
    const head = await pack_head(pack, offset);
    const data = await inflate(await pack_slice(pack, head.data, pack_end(pack, offset)));
    let found;
    if (head.kind === 6 || head.kind === 7) {
      const base = head.kind === 6 ? await pack_read(repo, pack, head.base_offset) : await git.read_object(repo, head.base);
      found = { type: base.type, data: apply_delta(base.data, data) };
    } else if (TYPES[head.kind]) found = { type: TYPES[head.kind], data };
    else throw new Fatal("fatal: a pack of the repository is damaged (an entry of an unknown kind)");
    // (a delta's base is asked for again by the next delta on it: the last few are kept)
    if (found.data.length < 1024 * 1024) { pack.bases.set(offset, found); bounded(pack.bases, 64); }
    return found;
  };

  /** Whether the repository has an object. */
  git.has_object = async (repo, oid) => {
    repo = await git.repo(repo);
    const key = repo.gitdir + "\0" + oid;
    if (KEPT.known.has(key)) return true;
    let found = await fs.isfile(loose_path(repo, oid));
    if (!found) for (const pack of await packs_of(repo)) if (pack_find(pack, oid) >= 0) { found = true; break; }
    if (found) { KEPT.known.add(key); bounded(KEPT.known, 200000); }
    return found;
  };
  /** An object: {type: "blob" | "tree" | "commit" | "tag", data: its bytes}. git.Missing when it is not there. */
  git.read_object = async (repo, oid) => {
    repo = await git.repo(repo);
    const key = repo.gitdir + "\0" + oid;
    if (KEPT.objects.has(key)) return KEPT.objects.get(key);
    let found = null;
    const loose = await read_or_null(loose_path(repo, oid));
    if (loose) {
      const all = await inflate(loose), cut = all.indexOf(0), head = text_of(all.subarray(0, cut)).split(" ");
      found = { type: head[0], data: all.subarray(cut + 1) };
    } else {
      for (const pack of await packs_of(repo)) {
        const offset = pack_find(pack, oid);
        if (offset >= 0) { found = await pack_read(repo, pack, offset); break; }
      }
    }
    if (!found) throw new Missing(`fatal: unable to read ${oid}`);
    KEPT.known.add(key);
    keep_object(key, found);
    return found;
  };
  /** How many bytes an object holds, without unpacking it where that can be avoided. */
  const object_size = async (repo, oid) => {
    const key = repo.gitdir + "\0" + oid;
    if (KEPT.sizes.has(key)) return KEPT.sizes.get(key);
    let size = -1;
    if (KEPT.objects.has(key)) size = KEPT.objects.get(key).data.length;
    else {
      const loose = await read_or_null(loose_path(repo, oid));
      if (loose) { const head = await inflate_head(loose, 32); size = parseInt(text_of(head.subarray(0, head.indexOf(0))).split(" ")[1], 10); }
      else {
        for (const pack of await packs_of(repo)) {
          const offset = pack_find(pack, oid);
          if (offset < 0) continue;
          const head = await pack_head(pack, offset);
          if (head.kind < 5) size = head.size;
          else { const start = await inflate_head(await pack_slice(pack, head.data, pack_end(pack, offset)), 24), at = { i: 0 }; delta_number(start, at); size = delta_number(start, at); }
          break;
        }
      }
    }
    if (size < 0) throw new Missing(`fatal: unable to read ${oid}`);
    KEPT.sizes.set(key, size); bounded(KEPT.sizes, 100000);
    return size;
  };
  /** The id git gives these bytes as an object of that type. */
  git.hash_object = async (type, data) => py.sha1(py.concat([py.utf8(`${type} ${data.length}\0`), data]));
  /** Write an object (bytes) of a type; returns its id. An object that is there already is not written again. */
  git.write_object = async (repo, type, data) => {
    repo = await git.repo(repo);
    data = py.bytes(data);
    const whole = py.concat([py.utf8(`${type} ${data.length}\0`), data]), oid = await py.sha1(whole);
    if (!(await git.has_object(repo, oid))) {
      await write_own(loose_path(repo, oid), await deflate(whole));
      KEPT.known.add(repo.gitdir + "\0" + oid);
      if (type !== "blob") keep_object(repo.gitdir + "\0" + oid, { type, data });
    }
    return oid;
  };

  // ---- trees
  /** A tree's entries: [{mode: "100644" | "100755" | "120000" | "160000" | "40000", name, oid}], in git's order. */
  git.read_tree = async (repo, oid) => {
    repo = await git.repo(repo);
    const key = repo.gitdir + "\0" + oid;
    if (KEPT.trees.has(key)) return KEPT.trees.get(key);
    if (oid === EMPTY_TREE && !(await git.has_object(repo, oid))) return [];
    const found = await git.read_object(repo, oid);
    if (found.type !== "tree") throw new Fatal(`fatal: not a tree object: ${oid}`);
    const data = found.data, out = [];
    let at = 0;
    while (at < data.length) {
      const space = data.indexOf(32, at), nul = data.indexOf(0, space);
      out.push({ mode: text_of(data.subarray(at, space)), name: text_of(data.subarray(space + 1, nul)), oid: hex(data.subarray(nul + 1, nul + 21)) });
      at = nul + 21;
    }
    KEPT.trees.set(key, out); bounded(KEPT.trees, 20000);
    return out;
  };
  const is_tree = (entry) => entry.mode === "40000";
  /** Write a tree of [{mode, name, oid}] (in any order); returns its id. */
  git.write_tree = async (repo, entries) => {
    const sorted = [...entries].sort((a, b) => order(a.name + (is_tree(a) ? "/" : ""), b.name + (is_tree(b) ? "/" : "")));
    const parts = [];
    for (const e of sorted) parts.push(py.utf8(`${e.mode} ${e.name}\0`), unhex(e.oid));
    return git.write_object(repo, "tree", py.concat(parts));
  };
  /** Every file of a tree: Map of path → {mode, oid}, in git's order. */
  git.flatten = async (repo, oid) => {
    repo = await git.repo(repo);
    const key = repo.gitdir + "\0" + oid;
    if (KEPT.flat.has(key)) return KEPT.flat.get(key);
    const out = new Map();
    const walk = async (tree, under) => {
      for (const e of await git.read_tree(repo, tree)) {
        if (is_tree(e)) await walk(e.oid, under + e.name + "/");
        else out.set(under + e.name, { mode: e.mode, oid: e.oid });
      }
    };
    if (oid) await walk(oid, "");
    KEPT.flat.set(key, out); bounded(KEPT.flat, 6);
    return out;
  };
  /** The entry of a tree at a path ({mode, oid}), or null. */
  const tree_entry = async (repo, tree, path) => {
    let at = { mode: "40000", oid: tree };
    for (const part of path.split("/").filter(Boolean)) {
      if (!is_tree(at)) return null;
      const found = (await git.read_tree(repo, at.oid)).find((e) => e.name === part);
      if (!found) return null;
      at = found;
    }
    return at;
  };
  /** A tree with some of its files changed: `changes` is a Map of path → {mode, oid}, or null for a file that
   *  goes. Only the folders on the way are written again. Returns the new tree's id (null: nothing is left). */
  const tree_update = async (repo, oid, changes) => {
    const entries = new Map((oid ? await git.read_tree(repo, oid) : []).map((e) => [e.name, e]));
    const under = new Map();
    let touched = false;
    for (const [path, change] of changes) {
      const cut = path.indexOf("/");
      if (cut < 0) {
        const was = entries.get(path);
        if (change === null) { if (was && !is_tree(was)) { entries.delete(path); touched = true; } }
        else if (!was || was.mode !== change.mode || was.oid !== change.oid) { entries.set(path, { mode: change.mode, name: path, oid: change.oid }); touched = true; }
      } else {
        const name = path.slice(0, cut);
        if (!under.has(name)) under.set(name, new Map());
        under.get(name).set(path.slice(cut + 1), change);
      }
    }
    for (const [name, inner] of under) {
      const was = entries.get(name), before = was && is_tree(was) ? was.oid : null;
      const now = await tree_update(repo, before, inner);
      if (now === before) continue;
      touched = true;
      if (now === null) entries.delete(name); else entries.set(name, { mode: "40000", name, oid: now });
    }
    if (!entries.size) return null;
    return touched || !oid ? git.write_tree(repo, [...entries.values()]) : oid;
  };

  // ---- commits
  const person = (line) => {
    const m = /^(.*?) ?<([^>]*)> (-?\d+) ([+-]\d{4})$/.exec(line || "");
    return m ? { name: m[1], email: m[2], time: parseInt(m[3], 10), zone: m[4] } : { name: line || "", email: "", time: 0, zone: "+0000" };
  };
  /** A commit: {oid, tree, parents, author: {name, email, time (seconds), zone ("+0100")}, committer, message}. */
  git.read_commit = async (repo, oid) => {
    repo = await git.repo(repo);
    const key = repo.gitdir + "\0" + oid;
    if (KEPT.commits.has(key)) return KEPT.commits.get(key);
    let found = await git.read_object(repo, oid);
    for (let n = 0; found.type === "tag" && n < 8; n++) {  // (an annotated tag names what it tags)
      const m = /^object ([0-9a-f]{40})/.exec(text_of(found.data));
      if (!m) break;
      oid = m[1]; found = await git.read_object(repo, oid);
    }
    if (found.type !== "commit") throw new Fatal(`fatal: not a commit: ${oid}`);
    const data = found.data;
    let cut = -1;
    for (let i = 0; i + 1 < data.length; i++) if (data[i] === 10 && data[i + 1] === 10) { cut = i; break; }
    const head = text_of(cut < 0 ? data : data.subarray(0, cut)), out = { oid, tree: "", parents: [], author: person(""), committer: person(""), message: "" };
    let encoding = "";
    for (const line of head.split("\n")) {
      if (line.startsWith("tree ")) out.tree = line.slice(5);
      else if (line.startsWith("parent ")) out.parents.push(line.slice(7));
      else if (line.startsWith("author ")) out.author = person(line.slice(7));
      else if (line.startsWith("committer ")) out.committer = person(line.slice(10));
      else if (line.startsWith("encoding ")) encoding = line.slice(9).trim();
    }
    const body = cut < 0 ? new Uint8Array(0) : data.subarray(cut + 2);
    let decoder = lossy;
    if (encoding && !/^utf-?8$/i.test(encoding)) { try { decoder = new TextDecoder(encoding); } catch (e) { decoder = lossy; } }
    out.message = decoder.decode(body);
    KEPT.commits.set(key, out); bounded(KEPT.commits, 50000);
    return out;
  };
  const person_line = (who) => `${who.name} <${who.email}> ${who.time} ${who.zone}`;
  /** Write a commit {tree, parents, author, committer, message}; returns its id. */
  git.write_commit = async (repo, commit) => {
    const lines = [`tree ${commit.tree}`, ...commit.parents.map((p) => `parent ${p}`), `author ${person_line(commit.author)}`, `committer ${person_line(commit.committer || commit.author)}`];
    return git.write_object(repo, "commit", py.utf8(lines.join("\n") + "\n\n" + commit.message));
  };

  // ---- refs
  const packed_refs = async (repo) => {
    const out = new Map(), text = await text_or_null(py.path.join(repo.gitdir, "packed-refs"));
    for (const line of (text || "").split("\n")) { const m = /^([0-9a-f]{40}) (\S+)$/.exec(line.trim()); if (m) out.set(m[2], m[1]); }
    return out;
  };
  /** The commit a ref names ("HEAD", "refs/heads/main"), or null. */
  git.resolve_ref = async (repo, name, depth = 0) => {
    repo = await git.repo(repo);
    const text = await text_or_null(py.path.join(repo.gitdir, name));
    if (text !== null) {
      const said = text.trim();
      if (said.startsWith("ref:")) return depth > 5 ? null : git.resolve_ref(repo, said.slice(4).trim(), depth + 1);
      return HEX40.test(said) ? said : null;
    }
    return (await packed_refs(repo)).get(name) || null;
  };
  /** Make a ref name a commit ("refs/heads/main"; "HEAD" moves the branch it names, or itself when it names none). */
  git.update_ref = async (repo, name, oid) => {
    repo = await git.repo(repo);
    if (name === "HEAD") { const head = await head_of(repo); if (head.ref) name = head.ref; }
    await write_own(py.path.join(repo.gitdir, name), oid + "\n");
  };
  /** HEAD: {ref: "refs/heads/main" | null (it names a commit itself), oid: the commit, or null before the first}. */
  const head_of = async (repo) => {
    const said = ((await text_or_null(py.path.join(repo.gitdir, "HEAD"))) || "").trim();
    if (said.startsWith("ref:")) { const ref = said.slice(4).trim(); return { ref, oid: await git.resolve_ref(repo, ref) }; }
    return { ref: null, oid: HEX40.test(said) ? said : null };
  };
  git.head = async (repo) => head_of(await git.repo(repo));

  /** The loose objects whose id begins with two characters: their ids. */
  const loose_under = async (repo, two) => {
    fresh();
    const key = repo.gitdir + "\0" + two;
    if (!KEPT.loose.has(key)) {
      let names = [];
      try { names = await fs.listdir(py.path.join(repo.gitdir, "objects", two)); } catch (e) { if (!(e instanceof S.OSError)) throw e; }
      KEPT.loose.set(key, names.filter((n) => /^[0-9a-f]{38}$/.test(n)).map((n) => two + n));
    }
    return KEPT.loose.get(key);
  };
  /** Every object whose id begins with `prefix` (4 characters or more). */
  const objects_with = async (repo, prefix) => {
    const found = new Set((await loose_under(repo, prefix.slice(0, 2))).filter((oid) => oid.startsWith(prefix)));
    const odd = prefix.length % 2 === 1, bytes = unhex(odd ? prefix + "0" : prefix);
    for (const pack of await packs_of(repo)) {
      const [from, to] = pack_range(pack, bytes, odd);
      for (let i = from; i < to; i++) found.add(hex(pack.names.subarray(20 * i, 20 * i + 20)));
    }
    return [...found];
  };
  /** The shortest beginning of an id (at least `least` characters) that no other object shares. */
  const abbreviate = async (repo, oid, least) => {
    let n = least;
    if (!n) {  // (git's own rule: 7, and more in a repository with many packed objects)
      let count = 0;
      for (const pack of await packs_of(repo)) count += pack.count;
      n = Math.max(7, Math.floor((Math.floor(Math.log2(Math.max(1, count))) + 2) / 2));
    }
    n = Math.max(4, Math.min(40, n));
    const others = (await objects_with(repo, oid.slice(0, 4))).filter((other) => other !== oid);
    for (; n < 40; n++) { const start = oid.slice(0, n); if (!others.some((other) => other.startsWith(start))) break; }
    return oid.slice(0, n);
  };

  /** What a revision names: the id of a commit (or of what `rev:path` names), or null. "HEAD", a branch, a tag,
   *  an id or its beginning, each with ~n, ^ or ^n after it; "rev:path"; `@{u}` (`@{upstream}`, `branch@{u}`): what
   *  the branch follows on its remote. Any other `@{…}` is not here (Unsupported). */
  git.resolve = async (repo, rev) => {
    repo = await git.repo(repo);
    const follows = /^([^@^~:]*)@\{(?:u|upstream)\}/i.exec(rev);
    if (follows) rev = (await upstream_of(repo, follows[1])).ref + rev.slice(follows[0].length);
    else if (rev.includes("@{")) throw new Unsupported(rev);
    const colon = rev.indexOf(":");
    if (colon >= 0) {
      const commit = await git.resolve(repo, rev.slice(0, colon) || "HEAD");
      if (!commit) return null;
      const found = await git.read_object(repo, commit).catch((e) => { if (e instanceof Missing) return null; throw e; });
      const tree = !found ? null : found.type === "tree" ? commit : (await git.read_commit(repo, commit)).tree;
      const entry = tree ? await tree_entry(repo, tree, rev.slice(colon + 1)) : null;
      return entry ? entry.oid : null;
    }
    const m = /^(.*?)((?:\^\d*|~\d*|\^\{(?:commit|tree)?\})*)$/.exec(rev);
    let oid = await resolve_name(repo, m[1] === "@" ? "HEAD" : m[1]);
    for (const step of m[2].match(/\^\{[a-z]*\}|\^\d*|~\d*/g) || []) {
      if (!oid) return null;
      if (step === "^{tree}") { oid = (await git.read_commit(repo, oid)).tree; continue; }
      if (step.startsWith("^{")) { oid = (await git.read_commit(repo, oid)).oid; continue; }
      const n = step.length > 1 ? parseInt(step.slice(1), 10) : 1;
      if (step[0] === "^") { if (n) oid = (await git.read_commit(repo, oid)).parents[n - 1] || null; }
      else for (let i = 0; i < n && oid; i++) oid = (await git.read_commit(repo, oid)).parents[0] || null;
    }
    return oid;
  };
  const resolve_name = async (repo, name) => {
    if (!name) return null;
    if (HEX40.test(name)) return await git.has_object(repo, name) ? name : null;
    if (/^[A-Z_]+$/.test(name)) return git.resolve_ref(repo, name);
    for (const ref of name.startsWith("refs/") ? [name] : [`refs/${name}`, `refs/tags/${name}`, `refs/heads/${name}`, `refs/remotes/${name}`, `refs/remotes/${name}/HEAD`]) {
      const found = /^[\w./-]+$/.test(ref) && !ref.includes("..") ? await git.resolve_ref(repo, ref) : null;
      if (found) return found;
    }
    if (/^[0-9a-f]{4,39}$/.test(name)) { const found = await objects_with(repo, name); if (found.length === 1) return found[0]; }
    return null;
  };

  /** The commits reachable from `tips`, as a Set of ids. */
  const ancestors = async (repo, tips) => {
    const seen = new Set(), todo = [...tips];
    while (todo.length) {
      const oid = todo.pop();
      if (!oid || seen.has(oid)) continue;
      seen.add(oid);
      for (const p of (await git.read_commit(repo, oid)).parents) if (!seen.has(p)) todo.push(p);
    }
    return seen;
  };
  /** What `wants` (commit ids) need that `haves` (commit ids) do not bring: {commits: [ids, oldest first],
   *  trees: [ids], blobs: [ids]}: the commits reachable from wants and not from haves, and the trees and blobs
   *  of those commits that the commits they stand on do not have. For sending history somewhere else. */
  git.missing_objects = async (repo, wants, haves = []) => {
    repo = await git.repo(repo);
    const have = await ancestors(repo, haves), commits = [...await ancestors(repo, wants)].filter((oid) => !have.has(oid));
    const fresh_commits = new Set(commits), known = new Set(), trees = [], blobs = [];
    const mark = async (tree) => {
      if (known.has(tree)) return;
      known.add(tree);
      for (const e of await git.read_tree(repo, tree)) { if (is_tree(e)) await mark(e.oid); else known.add(e.oid); }
    };
    const parsed = [];
    for (const oid of commits) parsed.push(await git.read_commit(repo, oid));
    for (const c of parsed) for (const p of c.parents) if (!fresh_commits.has(p)) await mark((await git.read_commit(repo, p)).tree);
    const gather = async (tree) => {
      if (known.has(tree)) return;
      known.add(tree); trees.push(tree);
      for (const e of await git.read_tree(repo, tree)) {
        if (is_tree(e)) await gather(e.oid);
        else if (e.mode !== "160000" && !known.has(e.oid)) { known.add(e.oid); blobs.push(e.oid); }
      }
    };
    parsed.sort((a, b) => a.committer.time - b.committer.time);
    // (parents before children: by time, and where the times tie, by what stands on what)
    const done = new Set(), ordered = [];
    const place = (c) => { if (done.has(c.oid)) return; done.add(c.oid); for (const p of c.parents) { const before = parsed.find((x) => x.oid === p); if (before) place(before); } ordered.push(c); };
    parsed.forEach(place);
    for (const c of ordered) await gather(c.tree);
    return { commits: ordered.map((c) => c.oid), trees, blobs };
  };

  // ---------------------------------------------------------------- the index
  // .git/index: for each file git knows, its path, mode and blob, and the size and time the file had when it was
  // last found to hold that blob (so that a file that was not touched need not be read again). `stage` is 0 but
  // in a merge left half done by real git.
  const read_index = async (repo, kept = false) => {
    fresh();
    if (kept && KEPT.index.has(repo.gitdir)) return KEPT.index.get(repo.gitdir);  // (only for a command that changes nothing in it)
    const index = await load_index(repo);
    if (kept) KEPT.index.set(repo.gitdir, index);
    return index;
  };
  const load_index = async (repo) => {
    const path = py.path.join(repo.gitdir, "index"), bytes = await read_or_null(path);
    const index = { entries: new Map(), unmerged: [], stamp: 0 };
    if (!bytes) return index;
    index.stamp = ms_of(await fs.getmtime(path));
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (text_of(bytes.subarray(0, 4)) !== "DIRC") throw new Fatal("fatal: index file corrupt: bad signature");
    const version = view.getUint32(4), count = view.getUint32(8);
    if (version < 2 || version > 4) throw new Fatal(`fatal: index file corrupt: version ${version} is not known`);
    let at = 12, last = "";
    for (let i = 0; i < count; i++) {
      const e = { mtime: view.getUint32(at + 8), nsec: view.getUint32(at + 12), mode: view.getUint32(at + 24), size: view.getUint32(at + 36),
        oid: hex(bytes.subarray(at + 40, at + 60)), flags: view.getUint16(at + 60), more: 0 };
      let name_at = at + 62;
      if (e.flags & 0x4000) { e.more = view.getUint16(name_at); name_at += 2; }
      if (version === 4) {
        let c = bytes[name_at++], strip = c & 127;
        while (c & 128) { c = bytes[name_at++]; strip = (strip + 1) * 128 + (c & 127); }
        const end = bytes.indexOf(0, name_at), kept = py.utf8(last);
        e.path = text_of(py.concat([kept.subarray(0, kept.length - strip), bytes.subarray(name_at, end)]));
        at = end + 1;
      } else {
        const end = bytes.indexOf(0, name_at);
        e.path = text_of(bytes.subarray(name_at, end));
        at += ((name_at - at) + (end - name_at) + 8) & ~7;
      }
      last = e.path;
      e.stage = (e.flags >> 12) & 3;
      if (e.stage) index.unmerged.push(e); else index.entries.set(e.path, e);
    }
    while (at + 8 <= bytes.length - 20) {
      const sign = text_of(bytes.subarray(at, at + 4)), size = view.getUint32(at + 4);
      if (sign === "link") throw new Unsupported("a split index (core.splitIndex)");
      if (sign === "sdir") throw new Unsupported("a sparse index");
      at += 8 + size;
    }
    return index;
  };
  /** Write the index. An entry whose file was written in this very millisecond (or, in an index read from disk,
   *  not before that index was) says nothing about the file's size and time: it is read again when asked. */
  const write_index = async (repo, index) => {
    const now = Date.now(), stats = stats_of(repo);
    const entries = [...index.entries.values(), ...index.unmerged].sort((a, b) => order(a.path, b.path) || a.stage - b.stage);
    const parts = [], extended = entries.some((e) => e.more);
    const head = new Uint8Array(12), hv = new DataView(head.buffer);
    head.set(py.utf8("DIRC")); hv.setUint32(4, extended ? 3 : 2); hv.setUint32(8, entries.length);
    parts.push(head);
    for (const e of entries) {
      const whole = e.mtime * 1000 + Math.floor(e.nsec / 1e6);
      if ((e.mtime || e.size) && (whole >= now || (index.stamp && (e.nsec ? whole >= index.stamp : e.mtime >= Math.floor(index.stamp / 1000))))) { e.mtime = 0; e.nsec = 0; e.size = 0; }
      if (!e.mtime && !e.size && !e.stage) {  // (unknown: what was found since, if it was this blob)
        const seen = stats.get(e.path);
        if (seen && seen.oid === e.oid && seen.ms < now) { e.mtime = Math.floor(seen.ms / 1000); e.nsec = (seen.ms % 1000) * 1e6; e.size = seen.size >>> 0; }
      }
      const name = py.utf8(e.path), more = e.more ? 2 : 0, length = (62 + more + name.length + 8) & ~7;
      const out = new Uint8Array(length), v = new DataView(out.buffer);
      v.setUint32(8, e.mtime); v.setUint32(12, e.nsec); v.setUint32(24, e.mode); v.setUint32(36, e.size >>> 0);
      out.set(unhex(e.oid), 40);
      v.setUint16(60, ((e.flags & 0x8000) | (e.more ? 0x4000 : 0) | ((e.stage || 0) << 12) | Math.min(name.length, 0xfff)) >>> 0);
      if (more) v.setUint16(62, e.more);
      out.set(name, 62 + more);
      parts.push(out);
    }
    const body = py.concat(parts);
    await write_own(py.path.join(repo.gitdir, "index"), py.concat([body, unhex(await py.sha1(body))]));
    index.stamp = 0;
  };
  const FILE = 0o100644, LINK = 0o120000, MODULE = 0o160000;
  const mode_text = (mode) => mode.toString(8);
  const stats_of = (repo) => { if (!KEPT.stats.has(repo.gitdir)) KEPT.stats.set(repo.gitdir, new Map()); return KEPT.stats.get(repo.gitdir); };
  const stat_or_null = async (path) => { try { const s = await fs.stat(path); return s.dir ? null : s; } catch (e) { if (!(e instanceof S.OSError)) throw e; return null; } };
  /** What a file of the working tree is now, against its entry in the index: null when it is gone, else
   *  {oid, size, ms, read: whether it had to be read}. A file whose size and time are the entry's is not read. */
  const file_now = async (repo, index, entry, path, write) => {
    const full = py.path.join(repo.top, path), stat = await stat_or_null(full);
    if (!stat) return null;
    const ms = ms_of(stat.mtime), stats = stats_of(repo);
    if (entry && (entry.mode === LINK || entry.mode === MODULE)) return { oid: entry.oid, size: stat.size, ms, read: false };
    if (entry && (entry.mtime || entry.size) && entry.size === (stat.size >>> 0) && entry.mtime === Math.floor(ms / 1000) && (!entry.nsec || entry.nsec === (ms % 1000) * 1e6)) {
      const whole = entry.mtime * 1000 + Math.floor(entry.nsec / 1e6);
      const racy = index.stamp && (entry.nsec ? whole >= index.stamp : entry.mtime >= Math.floor(index.stamp / 1000));
      if (!racy) return { oid: entry.oid, size: stat.size, ms, read: false };
    }
    const seen = stats.get(path);
    if (seen && seen.size === stat.size && seen.ms === ms && (!write || await git.has_object(repo, seen.oid))) return { oid: seen.oid, size: stat.size, ms, read: false };
    const began = Date.now(), data = await fs.read(full);
    const oid = write ? await git.write_object(repo, "blob", data) : await git.hash_object("blob", data);
    if (ms < began && data.length === stat.size) stats.set(path, { size: stat.size, ms, oid });
    return { oid, size: data.length, ms, read: true };
  };
  const set_entry = (index, path, mode, now) => {
    const was = index.entries.get(path);
    index.unmerged = index.unmerged.filter((e) => e.path !== path);
    index.entries.set(path, { path, mode, oid: now.oid, size: now.size >>> 0, mtime: Math.floor(now.ms / 1000), nsec: (now.ms % 1000) * 1e6, flags: was ? was.flags & 0x8000 : 0, more: 0, stage: 0 });
  };

  // ---------------------------------------------------------------- paths: what a command is asked about
  const GLOB = /[*?[\\]/;
  const literal = (c) => /[.*+?^${}()|[\]\\/]/.test(c) ? "\\" + c : c;
  /** A shell pattern as a regular expression. `slashes`: whether * and ? stop at a "/" (.gitignore's way; a
   *  pathspec's do not). */
  const glob = (pattern, slashes) => {
    let out = "";
    const any = slashes ? "[^/]" : "[\\s\\S]";
    for (let i = 0; i < pattern.length; i++) {
      const c = pattern[i];
      if (c === "*") {
        if (pattern[i + 1] === "*" && slashes) {
          const before = i === 0 || pattern[i - 1] === "/";
          let j = i; while (pattern[j + 1] === "*") j++;
          if (before && pattern[j + 1] === "/") { out += "(?:.*/)?"; i = j + 1; continue; }
          if (before && j + 1 === pattern.length) { out += ".*"; i = j; continue; }
          i = j;
        }
        out += any + "*";
      } else if (c === "?") out += any;
      else if (c === "[") {
        let j = i + 1, body = "";
        if (pattern[j] === "!" || pattern[j] === "^") { body = "^"; j++; }
        if (pattern[j] === "]") { body += "\\]"; j++; }
        for (; j < pattern.length && pattern[j] !== "]"; j++) {
          if (pattern[j] === "[" && pattern[j + 1] === ":") {
            const end = pattern.indexOf(":]", j + 2), name = end < 0 ? "" : pattern.slice(j + 2, end);
            const known = { alpha: "\\p{L}", digit: "0-9", alnum: "\\p{L}0-9", upper: "\\p{Lu}", lower: "\\p{Ll}", space: "\\s", punct: "!-\\/:-@\\[-`{-~", xdigit: "0-9A-Fa-f" }[name];
            if (known) { body += known; j = end + 1; continue; }
          }
          if (pattern[j] === "\\" && j + 1 < pattern.length) { j++; body += "\\" + pattern[j]; continue; }
          body += /[\\\]^[]/.test(pattern[j]) ? "\\" + pattern[j] : pattern[j];
        }
        if (j >= pattern.length) { out += "\\["; continue; }  // (no closing bracket: the character itself)
        out += slashes ? `(?!/)[${body}]` : `[${body}]`;
        i = j;
      } else if (c === "\\" && i + 1 < pattern.length) { i++; out += literal(pattern[i]); }
      else out += literal(c);
    }
    return new RegExp("^" + out + "$", "su");
  };
  /** The paths a command names, from the repository's top: [{given, path ("" for all of it), pattern}]. */
  const pathspecs = (ctx, given) => given.map((raw) => {
    const full = py.path.normpath(py.path.isabs(raw) ? raw : py.path.join(ctx.cwd, raw));
    if (full !== ctx.repo.top && !full.startsWith(ctx.repo.top + "/")) throw new Fatal(`fatal: ${raw}: '${raw}' is outside repository at '${ctx.repo.top}'`);
    const path = full === ctx.repo.top ? "" : full.slice(ctx.repo.top.length + 1);
    return { given: raw, path, pattern: GLOB.test(path) ? glob(path, false) : null };
  });
  const matches = (spec, path) => spec.path === "" || path === spec.path || path.startsWith(spec.path + "/") || !!(spec.pattern && spec.pattern.test(path));
  const within = (specs, path) => !specs.length || specs.some((spec) => matches(spec, path));
  /** Whether something under a folder could be meant (a folder that is not need not be looked into). */
  const may_hold = (specs, folder) => !specs.length || specs.some((spec) => spec.pattern || spec.path === "" || spec.path === folder || spec.path.startsWith(folder + "/") || folder.startsWith(spec.path + "/"));

  // ---- what git ignores (.gitignore in each folder, .git/info/exclude)
  const parse_ignore = (text, base) => {
    const out = [];
    for (let line of text.split(/\r?\n/)) {
      if (!line || line[0] === "#") continue;
      line = line.replace(/((?:\\.|[^\\ ])*) *$/, "$1");  // (spaces at the end go, unless written "\ ")
      let negated = false;
      if (line[0] === "!") { negated = true; line = line.slice(1); }
      if (!line) continue;
      let dir_only = false;
      if (line.endsWith("/")) { dir_only = true; line = line.replace(/\/+$/, ""); }
      if (!line) continue;
      const anchored = line.includes("/");
      if (line[0] === "/") line = line.slice(1);
      out.push({ negated, dir_only, anchored, base, test: glob(line, true) });
    }
    return out;
  };
  /** What a folder of the working tree holds ([{name, is_dir, is_file}]), or null when it is no folder. */
  const scan = async (ctx, folder) => {
    fresh();
    const key = "scan\0" + ctx.repo.top + "\0" + folder;
    if (!KEPT.listings.has(key)) {
      let found = null;
      try { found = await fs.scandir(py.path.join(ctx.repo.top, folder)); } catch (e) { if (!(e instanceof S.OSError)) throw e; }
      KEPT.listings.set(key, found);
    }
    return KEPT.listings.get(key);
  };
  const holds = async (ctx, folder, name) => ((await scan(ctx, folder)) || []).some((e) => e.name === name);
  const rules_in = async (ctx, folder) => {
    fresh();
    const key = "ignore\0" + ctx.repo.gitdir + "\0" + folder;
    if (!KEPT.listings.has(key)) {
      const text = folder === null ? await text_or_null(py.path.join(ctx.repo.gitdir, "info", "exclude"))
        : await holds(ctx, folder, ".gitignore") ? await text_or_null(py.path.join(ctx.repo.top, folder, ".gitignore")) : null;
      KEPT.listings.set(key, text ? parse_ignore(text, folder || "") : []);
    }
    return KEPT.listings.get(key);
  };
  /** Whether a rule speaks of this path itself: true (ignored), false (taken back with "!"), null (no rule). */
  const rule_for = async (ctx, path, is_dir) => {
    const parts = path.split("/"), name = parts[parts.length - 1];
    for (let depth = parts.length - 1; depth >= -1; depth--) {
      const folder = depth < 0 ? null : parts.slice(0, depth).join("/");
      const rules = await rules_in(ctx, folder), under = folder ? path.slice(folder.length + 1) : path;
      for (let i = rules.length - 1; i >= 0; i--) {
        const rule = rules[i];
        if (rule.dir_only && !is_dir) continue;
        if (rule.test.test(rule.anchored ? under : name)) return !rule.negated;
      }
    }
    return null;
  };
  /** Whether git ignores a path: a rule names it, or one of the folders it is in. */
  const ignored = async (ctx, path, is_dir) => {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) if (await rule_for(ctx, parts.slice(0, i).join("/"), i < parts.length || is_dir) === true) return true;
    return false;
  };
  /** The folders that hold a file git knows. */
  const tracked_folders = (index) => {
    if (!index.folders) {
      index.folders = new Set();
      for (const path of [...index.entries.keys(), ...index.unmerged.map((e) => e.path)]) { let cut = path.lastIndexOf("/"); while (cut > 0) { const f = path.slice(0, cut); if (index.folders.has(f)) break; index.folders.add(f); cut = f.lastIndexOf("/"); } }
    }
    return index.folders;
  };
  /** The files of the working tree git does not know and does not ignore, sorted. `whole`: a folder with
   *  nothing known in it is named once ("folder/") instead of file by file (git status's default). */
  const untracked = async (ctx, index, specs, whole) => {
    const out = [], folders = tracked_folders(index), unmerged = new Set(index.unmerged.map((e) => e.path));
    const any_in = async (folder) => {  // whether a folder holds a file that is not ignored
      for (const e of (await scan(ctx, folder)) || []) {
        if (e.name === ".git") continue;
        const path = folder + "/" + e.name;
        if (await rule_for(ctx, path, e.is_dir) === true) continue;
        if (e.is_file || (!(await holds(ctx, path, ".git")) ? await any_in(path) : true)) return true;
      }
      return false;
    };
    const walk = async (folder) => {
      for (const e of (await scan(ctx, folder)) || []) {
        if (e.name === ".git") continue;
        const path = folder ? folder + "/" + e.name : e.name;
        if (e.is_file) {
          if (!index.entries.has(path) && !unmerged.has(path) && within(specs, path) && await rule_for(ctx, path, false) !== true) out.push(path);
          continue;
        }
        if (!may_hold(specs, path)) continue;
        if (!folders.has(path) && await rule_for(ctx, path, true) === true) continue;
        if (!folders.has(path) && await holds(ctx, path, ".git")) { if (within(specs, path)) out.push(path + "/"); continue; }  // (a repository of its own)
        if (whole && !folders.has(path) && within(specs, path)) { if (!index.entries.has(path) && await any_in(path)) out.push(path + "/"); continue; }
        await walk(path);
      }
    };
    await walk("");
    return out.sort(order);
  };

  // ---------------------------------------------------------------- what differs
  const KIND = (mode) => mode === "120000" ? "link" : mode === "160000" ? "module" : "file";
  /** What differs between two trees (either may be null), under `specs`: [{path, status: "A" | "M" | "D" | "T",
   *  old: {mode, oid} | null, now: {mode, oid} | null}], in git's order. */
  const diff_trees = async (repo, before, after, specs) => {
    const out = [];
    const all = async (tree, under, status) => {
      for (const e of await git.read_tree(repo, tree)) {
        const path = under + e.name;
        if (is_tree(e)) { if (may_hold(specs, path)) await all(e.oid, path + "/", status); }
        else if (within(specs, path)) out.push(status === "A" ? { path, status, old: null, now: { mode: e.mode, oid: e.oid } } : { path, status, old: { mode: e.mode, oid: e.oid }, now: null });
      }
    };
    const walk = async (a, b, under) => {
      const left = a ? await git.read_tree(repo, a) : [], right = b ? await git.read_tree(repo, b) : [];
      const names = new Map();
      for (const e of left) names.set(e.name, [e, null]);
      for (const e of right) { if (names.has(e.name)) names.get(e.name)[1] = e; else names.set(e.name, [null, e]); }
      for (const [name, [x, y]] of names) {
        const path = under + name;
        if (x && y && x.oid === y.oid && x.mode === y.mode) continue;
        const xt = x && is_tree(x), yt = y && is_tree(y);
        if (xt && yt) { if (may_hold(specs, path)) await walk(x.oid, y.oid, path + "/"); continue; }
        if (xt) { if (may_hold(specs, path)) await all(x.oid, path + "/", "D"); }
        else if (x && within(specs, path)) out.push({ path, status: y && !yt ? (KIND(x.mode) === KIND(y.mode) ? "M" : "T") : "D", old: { mode: x.mode, oid: x.oid }, now: y && !yt ? { mode: y.mode, oid: y.oid } : null });
        if (yt) { if (may_hold(specs, path)) await all(y.oid, path + "/", "A"); }
        else if (y && !x || (y && xt)) { if (within(specs, path)) out.push({ path, status: "A", old: null, now: { mode: y.mode, oid: y.oid } }); }
      }
    };
    await walk(before, after, "");
    return out.sort((p, q) => order(p.path, q.path));
  };
  /** Whether two trees differ under `specs` (cheaper than listing what does). */
  const trees_differ = async (repo, before, after, specs) => {
    if (before === after) return false;
    if (!specs.length) return true;
    return (await diff_trees(repo, before, after, specs)).length > 0;
  };

  // ---- renames, as git finds them (diffcore-rename.c, diffcore-delta.c)
  const MAX_SCORE = 60000, HASHBASE = 107927;
  /** A blob's content in spans (a line, or 64 bytes), each hashed: Map of hash → how many bytes. */
  const spans = (data) => {
    const out = new Map();
    let binary = false;
    for (let i = 0; i < Math.min(data.length, 8000); i++) if (data[i] === 0) { binary = true; break; }
    let a = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i++) {
      const c = data[i], old = a;
      if (!binary && c === 13 && i + 1 < data.length && data[i + 1] === 10) continue;
      a = ((a << 7) ^ (b >>> 25)) >>> 0;
      b = ((b << 7) ^ (old >>> 25)) >>> 0;
      a = (a + c) >>> 0;
      if (++n < 64 && c !== 10) continue;
      const h = ((a + Math.imul(b, 0x61)) >>> 0) % HASHBASE;
      out.set(h, (out.get(h) || 0) + n);
      n = 0; a = 0; b = 0;
    }
    if (n > 0) { const h = ((a + Math.imul(b, 0x61)) >>> 0) % HASHBASE; out.set(h, (out.get(h) || 0) + n); }
    return out;
  };
  /** How alike two blobs are, 0 to MAX_SCORE (git's estimate_similarity). `work` keeps what was read. */
  const similarity = async (repo, source, target, least, work) => {
    if (KIND(source.mode) !== "file" || KIND(target.mode) !== "file") return 0;
    const size = async (oid) => object_size(repo, oid);
    const a = await size(source.oid), b = await size(target.oid), most = Math.max(a, b), delta = most - Math.min(a, b);
    if (most * (MAX_SCORE - least) < delta * MAX_SCORE) return 0;
    const counted = async (oid) => { if (!work.has(oid)) work.set(oid, spans((await git.read_object(repo, oid)).data)); return work.get(oid); };
    const from = await counted(source.oid), to = await counted(target.oid);
    let copied = 0;
    for (const [h, n] of from) { const m = to.get(h); if (m) copied += Math.min(n, m); }
    return b ? Math.floor(copied * MAX_SCORE / most) : 0;
  };
  const better = (x, y) => {  // git's score_compare: < 0 when x comes before y
    if (x.dst < 0) return y.dst >= 0 ? 1 : 0;
    if (y.dst < 0) return -1;
    return x.score === y.score ? y.name - x.name : y.score - x.score;
  };
  /** Pairs each target with the source it most likely came from. sources: [{path, mode, oid, used (0: a file
   *  that is gone, which a rename may take; 1: a file that stays, which can only be copied from)}], targets:
   *  [{path, mode, oid}]. Returns a Map of target → {source, score}. `copies`: sources that stay may be taken. */
  const pair_up = async (repo, sources, targets, copies) => {
    const pairs = new Map(), least = MAX_SCORE / 2, work = new Map();
    // The same content: the first source in path order, one with the same file name before others.
    const by_oid = new Map();
    for (const s of sources) { if (!by_oid.has(s.oid)) by_oid.set(s.oid, []); by_oid.get(s.oid).push(s); }
    for (const t of targets) {
      let best = null, best_score = -1;
      for (const s of by_oid.get(t.oid) || []) {
        if ((KIND(s.mode) !== "file" || KIND(t.mode) !== "file") && s.mode !== t.mode) continue;
        if (s.used && !copies) continue;
        const score = (s.used ? 0 : 1) + (basename(s.path) === basename(t.path) ? 1 : 0);
        if (score > best_score) { best = s; best_score = score; if (score === 2) break; }
      }
      if (best) { pairs.set(t, { source: best, score: MAX_SCORE }); best.used++; }
    }
    let left = targets.filter((t) => !pairs.has(t)), from = copies ? sources : sources.filter((s) => !s.used);
    if (!left.length || !from.length || left.length * from.length > 1000 * 1000) return pairs;
    if (!copies) {
      // A file name that only one source and only one target have: taken when they are three quarters alike.
      const count = (list) => { const m = new Map(); for (const x of list) { const b = basename(x.path); m.set(b, m.has(b) ? null : x); } return m; };
      const names_from = count(from), names_to = count(targets), close = least + Math.floor(0.5 * (MAX_SCORE - least));
      for (const s of from) {
        const t = names_from.get(basename(s.path)) === s ? names_to.get(basename(s.path)) : null;
        if (!t || pairs.has(t)) continue;
        const score = await similarity(repo, s, t, close, work);
        if (score >= close) { pairs.set(t, { source: s, score }); s.used++; }
      }
      left = targets.filter((t) => !pairs.has(t)); from = sources.filter((s) => !s.used);
      if (!left.length || !from.length) return pairs;
    }
    const found = [];
    for (let i = 0; i < left.length; i++) {
      const top = [0, 1, 2, 3].map(() => ({ dst: -1, score: 0, name: 0 }));
      for (let j = 0; j < from.length; j++) {
        const one = { dst: i, src: j, score: await similarity(repo, from[j], left[i], least, work), name: basename(from[j].path) === basename(left[i].path) ? 1 : 0 };
        let worst = 0;
        for (let k = 1; k < 4; k++) if (better(top[k], top[worst]) > 0) worst = k;
        if (better(top[worst], one) > 0) top[worst] = one;
      }
      found.push(...top);
    }
    found.sort(better);
    for (const pass of copies ? [0, 1] : [0]) {
      for (const one of found) {
        if (one.dst < 0 || pairs.has(left[one.dst])) continue;
        if (one.score < least) break;
        if (!pass && from[one.src].used) continue;
        pairs.set(left[one.dst], { source: from[one.src], score: one.score });
        from[one.src].used++;
      }
    }
    return pairs;
  };
  /** A list of differences with its renames found (git's -M): an added file that is a removed one, moved,
   *  becomes {status: "R", score (0–100), from, path} and the removal goes. */
  const with_renames = async (repo, entries) => {
    const gone = entries.filter((e) => e.status === "D"), came = entries.filter((e) => e.status === "A");
    if (!gone.length || !came.length) return entries;
    const sources = gone.map((e) => ({ path: e.path, mode: e.old.mode, oid: e.old.oid, used: 0, entry: e }));
    const targets = came.map((e) => ({ path: e.path, mode: e.now.mode, oid: e.now.oid, entry: e }));
    const pairs = await pair_up(repo, sources, targets, false), taken = new Set();
    for (const [t, { source, score }] of pairs) {
      Object.assign(t.entry, { status: "R", score: Math.floor(score * 100 / MAX_SCORE), from: source.path, old: source.entry.old });
      taken.add(source.entry);
    }
    return entries.filter((e) => !taken.has(e));
  };

  // ---------------------------------------------------------------- what git prints
  /** A path as git prints it: in quotes, with what is not plain ASCII written in octal, unless core.quotepath is
   *  off (then only control characters, quotes and backslashes make git quote it). */
  const quoted = (path, plain, spaces) => {
    const special = { 7: "\\a", 8: "\\b", 9: "\\t", 10: "\\n", 11: "\\v", 12: "\\f", 13: "\\r", 34: '\\"', 92: "\\\\" };
    const bytes = py.utf8(path);
    let need = false;
    for (const b of bytes) if (b < 32 || b === 34 || b === 92 || b === 127 || (b >= 128 && !plain)) { need = true; break; }
    if (!need) return spaces && path.includes(" ") ? `"${path}"` : path;
    const out = [];
    let run = [];
    const flush = () => { if (run.length) { out.push(text_of(new Uint8Array(run))); run = []; } };
    for (const b of bytes) {
      if (special[b]) { flush(); out.push(special[b]); }
      else if (b < 32 || b === 127 || (b >= 128 && !plain)) { flush(); out.push("\\" + b.toString(8).padStart(3, "0")); }
      else run.push(b);
    }
    flush();
    return `"${out.join("")}"`;
  };
  const plain_paths = async (ctx) => /^(off|false|no|0)$/i.test((await config_get(ctx, "core.quotepath")) || "");

  const two = (n) => String(n).padStart(2, "0");
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const zone_minutes = (zone) => (zone[0] === "-" ? -1 : 1) * (parseInt(zone.slice(1, 3), 10) * 60 + parseInt(zone.slice(3, 5), 10));
  /** A commit's time in one of git's ways of writing a date. */
  const date_text = (who, how) => {
    const d = new Date((who.time + zone_minutes(who.zone) * 60) * 1000);
    const day = `${String(d.getUTCFullYear()).padStart(4, "0")}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`, clock = `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`;
    if (how === "short") return day;
    if (how === "iso" || how === "iso8601") return `${day} ${clock} ${who.zone}`;
    if (how === "iso-strict" || how === "iso8601-strict") return `${day}T${clock}${who.zone.slice(0, 3)}:${who.zone.slice(3)}`;
    if (how === "unix") return String(who.time);
    if (how === "raw") return `${who.time} ${who.zone}`;
    if (how === "rfc" || how === "rfc2822") return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${clock} ${who.zone}`;
    if (how === "default") return `${DAYS[d.getUTCDay()]} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()} ${clock} ${d.getUTCFullYear()} ${who.zone}`;
    throw new Unsupported(`--date=${how}`);
  };
  /** A commit's message in git's parts: {subject, body}. */
  const message_parts = (message) => {
    const lines = message.split("\n");
    let i = 0;
    while (i < lines.length && !lines[i].trim()) i++;
    const subject = [];
    for (; i < lines.length && lines[i].trim(); i++) subject.push(lines[i].replace(/\s+$/, ""));
    while (i < lines.length && !lines[i].trim()) i++;
    return { subject: subject.join(" "), body: lines.slice(i).join("\n") };
  };
  /** The trailers of a message ("Key: value" lines of its last paragraph): [[key, value]]. */
  const trailers_of = (message) => {
    const lines = message.replace(/\s+$/, "").split("\n");
    let start = lines.length;
    while (start > 0 && lines[start - 1].trim()) start--;
    if (start === 0) return [];  // (the subject's own paragraph is never trailers)
    const block = lines.slice(start), found = [];
    let other = 0, known = 0;
    for (const line of block) {
      const m = /^([A-Za-z0-9-]+)\s*:\s*(.*)$/.exec(line);
      if (/^\s/.test(line) && found.length) found[found.length - 1][1] += "\n" + line;
      else if (m) { found.push([m[1], m[2]]); if (/^(Signed-off-by|\(cherry picked from commit )/.test(line)) known++; }
      else if (/^\(cherry picked from commit /.test(line)) known++;
      else other++;
    }
    if (other && !(known && found.length * 3 >= other)) return [];
    return found;
  };
  const trailers_text = (message, options) => {
    let key = null, value_only = false, separator = null, only = false;
    for (const option of options ? options.split(",") : []) {
      const [name, value] = option.includes("=") ? [option.slice(0, option.indexOf("=")), option.slice(option.indexOf("=") + 1)] : [option, null];
      if (name === "key") { key = (key || []).concat(value.replace(/:$/, "").toLowerCase()); only = true; }
      else if (name === "valueonly" && (value === null || value === "true")) value_only = true;
      else if (name === "only" && (value === null || value === "true")) only = true;
      else if (name === "separator") separator = value.replace(/%x([0-9a-fA-F]{2})/g, (all, h) => String.fromCharCode(parseInt(h, 16))).replace(/%n/g, "\n");
      else throw new Unsupported(`%(trailers:${option})`);
    }
    void only;
    const lines = trailers_of(message).filter(([k]) => !key || key.includes(k.toLowerCase())).map(([k, v]) => value_only ? v : `${k}: ${v}`);
    return separator === null ? lines.map((line) => line + "\n").join("") : lines.join(separator);
  };
  /** One commit in a --format. */
  const formatted = async (ctx, format, commit, date) => {
    const parts = message_parts(commit.message);
    let out = "";
    for (let i = 0; i < format.length; i++) {
      if (format[i] !== "%") { out += format[i]; continue; }
      const rest = format.slice(i + 1);
      let m;
      if ((m = /^x([0-9a-fA-F]{2})/.exec(rest))) { out += String.fromCharCode(parseInt(m[1], 16)); i += 3; continue; }
      if ((m = /^\(trailers(?::([^)]*))?\)/.exec(rest))) { out += trailers_text(commit.message, m[1] || ""); i += m[0].length; continue; }
      const who = rest[0] === "a" ? commit.author : rest[0] === "c" ? commit.committer : null;
      if (who && rest.length > 1) {
        const c = rest[1];
        const said = c === "n" ? who.name : c === "e" ? who.email : c === "t" ? String(who.time) : c === "d" ? date_text(who, date) : c === "I" ? date_text(who, "iso-strict")
          : c === "i" ? date_text(who, "iso") : c === "D" ? date_text(who, "rfc") : c === "s" ? date_text(who, "short") : null;
        if (said === null) throw new Unsupported(`log --format=%${rest.slice(0, 2)}`);
        out += said; i += 2; continue;
      }
      const c = rest[0];
      if (c === "H") out += commit.oid;
      else if (c === "h") out += await abbreviate(ctx.repo, commit.oid, 0);
      else if (c === "T") out += commit.tree;
      else if (c === "t") out += await abbreviate(ctx.repo, commit.tree, 0);
      else if (c === "P") out += commit.parents.join(" ");
      else if (c === "p") { const short = []; for (const p of commit.parents) short.push(await abbreviate(ctx.repo, p, 0)); out += short.join(" "); }
      else if (c === "s") out += parts.subject;
      else if (c === "b") out += parts.body;
      else if (c === "B") out += commit.message.replace(/^\n+/, "");
      else if (c === "n") out += "\n";
      else if (c === "%") out += "%";
      else throw new Unsupported(`log --format=%${c || ""}`);
      i += 1;
    }
    return out;
  };

  // ---------------------------------------------------------------- the commands
  const NOT_A_REPOSITORY = "fatal: not a git repository (or any of the parent directories): .git";
  const no_revision = (rev) => new Fatal(`fatal: ambiguous argument '${rev}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`, 128, "");
  /** The arguments before and after "--". */
  const split_paths = (args) => { const cut = args.indexOf("--"); return cut < 0 ? [args, null] : [args.slice(0, cut), args.slice(cut + 1)]; };
  const branch_of = (head) => head.ref ? head.ref.replace(/^refs\/heads\//, "") : "HEAD";

  const commands = {};

  commands.init = async (ctx, args) => {
    let quiet = false, branch = null;
    for (const a of args) {
      if (a === "--quiet" || a === "-q") quiet = true;
      else if (a.startsWith("--initial-branch=")) branch = a.slice(17);
      else throw new Unsupported(`init ${a}`);
    }
    const gitdir = py.path.join(ctx.cwd, ".git"), again = await fs.isfile(py.path.join(gitdir, "HEAD"));
    if (!again) {
      branch = branch || (S.env || {}).GIT_DEFAULT_BRANCH || "main";
      for (const folder of ["objects/info", "objects/pack", "refs/heads", "refs/tags", "info"]) await fs.makedirs(py.path.join(gitdir, folder));  // (a write others see: what was kept of this folder is looked at again)
      // (filemode = false: nothing here keeps a file's mode, so git is told not to look at it)
      await fs.write(py.path.join(gitdir, "config"), "[core]\n\trepositoryformatversion = 0\n\tfilemode = false\n\tbare = false\n\tlogallrefupdates = true\n");
      await fs.write(py.path.join(gitdir, "description"), "Unnamed repository; edit this file 'description' to name the repository.\n");
      await fs.write(py.path.join(gitdir, "HEAD"), `ref: refs/heads/${branch}\n`);
    }
    return { status: 0, stdout: quiet ? "" : `${again ? "Reinitialized existing" : "Initialized empty"} Git repository in ${gitdir}/\n` };
  };

  commands.config = async (ctx, args) => {
    const plain = args.filter((a) => a !== "--get" && a !== "--local");
    if (plain.some((a) => a.startsWith("-")) || !plain.length || plain.length > 2) throw new Unsupported(`config ${args.join(" ")}`);
    if (plain.length === 2) { await config_set(ctx.repo, plain[0], plain[1]); return { status: 0 }; }
    const found = await config_get(ctx, plain[0]);
    return found === null ? { status: 1 } : { status: 0, stdout: found + "\n" };
  };

  commands["rev-parse"] = async (ctx, args) => {
    let out = "", short = null, abbrev = false, verify = false, quiet = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "--git-dir") out += (ctx.cwd === ctx.repo.top ? ".git" : ctx.repo.gitdir) + "\n";
      else if (a === "--show-toplevel") out += ctx.repo.top + "\n";
      else if (a === "--is-inside-work-tree") out += "true\n";
      else if (a === "--git-path") { const name = args[++i] || ""; out += py.path.relpath(py.path.join(ctx.repo.gitdir, name), ctx.cwd) + "\n"; }
      else if (a === "--short") short = 0;
      else if (a.startsWith("--short=")) short = parseInt(a.slice(8), 10) || 0;
      else if (a === "--abbrev-ref") abbrev = true;
      else if (a === "--symbolic-full-name") continue;
      else if (a === "--verify") verify = true;
      else if (a === "-q" || a === "--quiet") quiet = true;
      else if (a.startsWith("-")) throw new Unsupported(`rev-parse ${a}`);
      else {
        const follows = /^([^@^~:]*)@\{(?:u|upstream)\}$/i.exec(a), up = follows ? await upstream_of(ctx.repo, follows[1]) : null;
        const oid = await git.resolve(ctx.repo, a);
        if (!oid) {
          if (verify) throw new Fatal(quiet ? "" : "fatal: Needed a single revision", quiet ? 1 : 128, out);
          throw Object.assign(no_revision(a), { stdout: out + a + "\n" });
        }
        if (abbrev) {
          if (up) out += `${up.remote}/${up.branch}\n`;
          else if (a === "HEAD" || a === "@") out += branch_of(await head_of(ctx.repo)) + "\n";
          else if (await git.resolve_ref(ctx.repo, `refs/heads/${a}`) || a.startsWith("refs/")) out += a.replace(/^refs\/(heads|tags|remotes)\//, "") + "\n";
          else out += a + "\n";
        } else out += (short === null ? oid : await abbreviate(ctx.repo, oid, short)) + "\n";
      }
    }
    return { status: 0, stdout: out };
  };

  /** The commits a list of revisions names: [tips, tips whose history is left out] ("A", "A..B", "^A"). */
  const revisions = async (ctx, revs) => {
    const tips = [], hidden = [];
    const one = async (rev) => { const oid = await git.resolve(ctx.repo, rev); if (!oid) throw Object.assign(no_revision(rev)); return (await git.read_commit(ctx.repo, oid)).oid; };
    for (const rev of revs) {
      if (rev.includes("...")) throw new Unsupported(`${ctx.command} ${rev}`);
      if (rev.includes("..")) { const [a, b] = rev.split(".."); hidden.push(await one(a || "HEAD")); tips.push(await one(b || "HEAD")); }
      else if (rev[0] === "^") hidden.push(await one(rev.slice(1)));
      else tips.push(await one(rev));
    }
    return [tips, hidden];
  };

  commands["rev-list"] = async (ctx, args) => {
    const revs = args.filter((a) => !a.startsWith("--")), flags = args.filter((a) => a.startsWith("-")).sort().join(" ");
    if (flags === "--count --left-right" && revs.length === 1 && revs[0].includes("...")) {
      // What each of two histories has that the other has not: "<left>\t<right>".
      const [x, y] = revs[0].split("..."), [tips] = await revisions(ctx, [x || "HEAD", y || "HEAD"]);
      const left = await ancestors(ctx.repo, [tips[0]]), right = await ancestors(ctx.repo, [tips[1]]);
      return { status: 0, stdout: `${[...left].filter((oid) => !right.has(oid)).length}\t${[...right].filter((oid) => !left.has(oid)).length}\n` };
    }
    if (flags !== "--count" || !revs.length) throw new Unsupported(`rev-list ${args.join(" ")}`);
    const [tips, hidden] = await revisions(ctx, revs);
    const out = hidden.length ? await ancestors(ctx.repo, hidden) : new Set();
    let n = 0;
    for (const oid of await ancestors(ctx.repo, tips)) if (!out.has(oid)) n++;
    return { status: 0, stdout: n + "\n" };
  };

  commands["cat-file"] = async (ctx, args) => {
    if (args.length !== 2 || !["-e", "-t"].includes(args[0])) throw new Unsupported(`cat-file ${args.join(" ")}`);
    const oid = await git.resolve(ctx.repo, args[1]);
    if (!oid || !(await git.has_object(ctx.repo, oid))) {
      const colon = args[1].indexOf(":");
      if (colon >= 0 && await git.resolve(ctx.repo, args[1].slice(0, colon) || "HEAD")) throw await no_path(ctx, args[1]);
      throw new Fatal(colon >= 0 ? `fatal: invalid object name '${args[1].slice(0, colon)}'.` : `fatal: Not a valid object name ${args[1]}`);
    }
    return { status: 0, stdout: args[0] === "-t" ? (await git.read_object(ctx.repo, oid)).type + "\n" : "" };
  };
  /** git's words for `rev:path` when the commit has no such path. */
  const no_path = async (ctx, name) => {
    const colon = name.indexOf(":"), rev = name.slice(0, colon), path = name.slice(colon + 1);
    if (await fs.exists(py.path.join(ctx.cwd, path))) return new Fatal(`fatal: path '${path}' exists on disk, but not in '${rev}'`);
    return new Fatal(`fatal: path '${path}' does not exist in '${rev}'`);
  };

  commands.show = async (ctx, args) => {
    if (args.length !== 1 || args[0].startsWith("-") || !args[0].includes(":")) throw new Unsupported(`show ${args.join(" ")}`);
    const name = args[0], colon = name.indexOf(":");
    const commit = await git.resolve(ctx.repo, name.slice(0, colon) || "HEAD");
    if (!commit) throw new Fatal(`fatal: invalid object name '${name.slice(0, colon)}'.`);
    const oid = await git.resolve(ctx.repo, name);
    if (!oid) throw await no_path(ctx, name);
    const found = await git.read_object(ctx.repo, oid);
    if (found.type !== "blob") throw new Unsupported("show of a folder");
    return { status: 0, stdout: text_of(found.data) };
  };

  commands["check-ignore"] = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    if (options.join(" ") !== "-q" || !paths || paths.length !== 1) throw new Unsupported(`check-ignore ${args.join(" ")}`);
    const [spec] = pathspecs(ctx, paths), index = await read_index(ctx.repo, true);
    if (!spec.path) return { status: 1 };
    // What git knows is not ignored, whatever the rules say: the file itself, or a folder with such a file in it.
    if (index.entries.has(spec.path) || tracked_folders(index).has(spec.path)) return { status: 1 };
    return { status: await ignored(ctx, spec.path, await fs.isdir(py.path.join(ctx.repo.top, spec.path))) ? 0 : 1 };
  };

  commands["ls-files"] = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    if (options.some((a) => !["--error-unmatch", "--others", "--exclude-standard"].includes(a)) || options.includes("--others") !== options.includes("--exclude-standard")) throw new Unsupported(`ls-files ${options.join(" ")}`);
    const specs = pathspecs(ctx, paths || []), index = await read_index(ctx.repo, true);
    if (options.includes("--others")) {  // (the files git does not know and does not ignore)
      const plain_ = await plain_paths(ctx);
      return { status: 0, stdout: (await untracked(ctx, index, specs, false)).map((name) => quoted(name, plain_) + "\n").join("") };
    }
    const names = [...index.entries.keys(), ...new Set(index.unmerged.map((e) => e.path))].sort(order), plain = await plain_paths(ctx);
    const under = ctx.cwd === ctx.repo.top ? "" : ctx.cwd.slice(ctx.repo.top.length + 1) + "/";
    const shown = names.filter((name) => (specs.length ? within(specs, name) : name.startsWith(under)));
    const stdout = shown.map((name) => quoted(py.path.relpath("/" + name, "/" + under), plain) + "\n").join("");
    if (options.includes("--error-unmatch")) {
      const none = specs.filter((spec) => !names.some((name) => matches(spec, name)));
      if (none.length) throw new Fatal(none.map((spec) => `error: pathspec '${spec.given}' did not match any file(s) known to git`).join("\n") + "\nDid you forget to 'git add'?", 1, stdout);
    }
    return { status: 0, stdout };
  };

  /** The files of the last commit: Map of path → {mode, oid} (empty before the first commit). */
  const head_files = async (ctx) => {
    const head = await head_of(ctx.repo);
    return head.oid ? git.flatten(ctx.repo, (await git.read_commit(ctx.repo, head.oid)).tree) : new Map();
  };

  commands.add = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    const named = (paths || []).concat(options.filter((a) => !a.startsWith("-")));
    if (options.some((a) => a.startsWith("-") && a !== "-A" && a !== "--all")) throw new Unsupported(`add ${options.join(" ")}`);
    const everything = options.includes("-A") || options.includes("--all");
    if (!named.length && !everything) throw new Unsupported("add without -A or a path");
    const specs = pathspecs(ctx, named), index = await read_index(ctx.repo);
    const seen = specs.map(() => false);
    const mark = (path) => specs.forEach((spec, i) => { if (matches(spec, path)) seen[i] = true; });
    let changed = false;
    for (const [path, entry] of [...index.entries]) {
      if (!within(specs, path)) continue;
      mark(path);
      const now = await file_now(ctx.repo, index, entry, path, true);
      if (!now) { index.entries.delete(path); changed = true; continue; }
      if (entry.mode === MODULE || entry.mode === LINK) continue;
      if (now.oid !== entry.oid || now.read) { set_entry(index, path, entry.mode, now); changed = true; }
    }
    for (const e of [...index.unmerged]) {
      if (!within(specs, e.path) || index.entries.has(e.path)) continue;
      mark(e.path);
      const now = await file_now(ctx.repo, index, null, e.path, true);
      index.unmerged = index.unmerged.filter((u) => u.path !== e.path);
      if (now) set_entry(index, e.path, e.mode, now);
      changed = true;
    }
    for (const path of await untracked(ctx, index, specs, false)) {
      if (path.endsWith("/")) continue;  // (a repository of its own is not taken in: see the top of this file)
      mark(path);
      const now = await file_now(ctx.repo, index, null, path, true);
      if (now) { set_entry(index, path, FILE, now); changed = true; }
    }
    const refused = [];
    for (let i = 0; i < specs.length; i++) {
      if (seen[i] || !specs[i].path) continue;
      const full = py.path.join(ctx.repo.top, specs[i].path);
      if (!(await fs.exists(full))) throw new Fatal(`fatal: pathspec '${specs[i].given}' did not match any files`);
      if (await ignored(ctx, specs[i].path, await fs.isdir(full))) refused.push(py.path.relpath(full, ctx.cwd));
    }
    if (changed) await write_index(ctx.repo, index);
    if (refused.length) {
      throw new Fatal("The following paths are ignored by one of your .gitignore files:\n" + refused.join("\n") +
        "\nhint: Use -f if you really want to add them.\nhint: Turn this message off by running\nhint: \"git config advice.addIgnoredFile false\"", 1);
    }
    return { status: 0 };
  };

  /** What the index holds that the last commit does not, under `specs`: [{path, status, old, now}]. */
  const staged = async (ctx, index, specs) => {
    const head = await head_files(ctx), out = [];
    for (const [path, e] of index.entries) {
      if (!within(specs, path)) continue;
      const was = head.get(path), now = { mode: mode_text(e.mode), oid: e.oid };
      if (!was) out.push({ path, status: "A", old: null, now });
      else if (was.oid !== now.oid || was.mode !== now.mode) out.push({ path, status: KIND(was.mode) === KIND(now.mode) ? "M" : "T", old: was, now });
    }
    for (const [path, was] of head) if (!index.entries.has(path) && within(specs, path) && !index.unmerged.some((e) => e.path === path)) out.push({ path, status: "D", old: was, now: null });
    return out.sort((a, b) => order(a.path, b.path));
  };

  commands.diff = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    if (options.includes("--name-only")) return diff_names(ctx, options, paths);
    if (options.slice().sort().join(" ") !== "--cached --quiet") throw new Unsupported(`diff ${options.join(" ")}`);
    const index = await read_index(ctx.repo, true), specs = pathspecs(ctx, paths || []);
    const differs = (await staged(ctx, index, specs)).length > 0 || index.unmerged.some((e) => within(specs, e.path));
    return { status: differs ? 1 : 0 };
  };

  /** `git diff --name-only --no-renames` in the three ways the tool asks: `A...B` (what B changed since the two
   *  parted), `<commit>` (what the working tree has that the commit has not), `--cached <commit>` (the index). */
  const diff_names = async (ctx, options, paths) => {
    const flags = options.filter((a) => a.startsWith("-")), revs = options.filter((a) => !a.startsWith("-")), repo = ctx.repo;
    if (flags.some((a) => !["--name-only", "--no-renames", "--cached"].includes(a)) || !flags.includes("--no-renames") || revs.length !== 1 || paths) throw new Unsupported(`diff ${options.join(" ")}`);
    const tree_of = async (oid) => (await git.read_commit(repo, oid)).tree;
    let found = [];
    if (revs[0].includes("...")) {
      const [x, y] = revs[0].split("..."), [tips] = await revisions(ctx, [x || "HEAD", y || "HEAD"]);
      const bases = await git.merge_bases(repo, tips[0], tips[1]);
      if (!bases.length) throw new Fatal(`fatal: ${revs[0]}: no merge base`);
      found = (await diff_trees(repo, await tree_of(bases[0]), await tree_of(tips[1]), [])).map((e) => e.path);
    } else {
      const [tips] = await revisions(ctx, revs), files = await git.flatten(repo, await tree_of(tips[0])), index = await read_index(repo, true);
      const unmerged = new Set(index.unmerged.map((e) => e.path));
      for (const path of new Set([...files.keys(), ...index.entries.keys(), ...unmerged])) {
        const entry = index.entries.get(path), was = files.get(path);
        if (unmerged.has(path) || !entry) { found.push(path); continue; }
        if (!was || was.mode !== mode_text(entry.mode)) { found.push(path); continue; }
        if (flags.includes("--cached")) { if (was.oid !== entry.oid) found.push(path); continue; }
        const now = await file_now(repo, index, entry, path, false);
        if (!now || now.oid !== was.oid) found.push(path);
      }
    }
    const plain = await plain_paths(ctx);
    return { status: 0, stdout: found.sort(order).map((path) => quoted(path, plain) + "\n").join("") };
  };

  /** The state of the working tree as `git status` sees it: {staged: Map path → entry of staged(), with renames
   *  found; unstaged: Map path → "M" | "D"; conflicts: Map path → "UU" …; untracked: [paths]}. */
  const state = async (ctx, specs, whole, index = null) => {
    index = index || await read_index(ctx.repo, true);
    const changes = new Map();
    for (const e of await with_renames(ctx.repo, await staged(ctx, index, []))) if (within(specs, e.path)) changes.set(e.path, e);
    const unstaged = new Map();
    for (const [path, entry] of index.entries) {
      if (!within(specs, path)) continue;
      const now = await file_now(ctx.repo, index, entry, path, false);
      if (!now) unstaged.set(path, "D"); else if (now.oid !== entry.oid) unstaged.set(path, "M");
    }
    const conflicts = new Map(), CODES = { 1: "DD", 2: "AU", 3: "UD", 4: "UA", 5: "DU", 6: "AA", 7: "UU" };
    for (const e of index.unmerged) if (within(specs, e.path)) conflicts.set(e.path, (conflicts.get(e.path) || 0) | (1 << (e.stage - 1)));
    for (const [path, mask] of conflicts) conflicts.set(path, CODES[mask]);
    return { index, staged: changes, unstaged, conflicts, untracked: whole === null ? [] : await untracked(ctx, index, specs, whole) };
  };

  commands.status = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    let nul = false, whole = true;
    for (const a of options) {
      if (a === "--porcelain" || a === "--porcelain=v1") continue;
      if (a === "-z") nul = true;
      else if (a === "--untracked-files=all" || a === "-uall") whole = false;
      else if (a === "--untracked-files=no" || a === "-uno") whole = null;
      else if (a === "--untracked-files=normal" || a === "-unormal") whole = true;
      else throw new Unsupported(`status ${a}`);
    }
    if (!options.some((a) => a.startsWith("--porcelain"))) throw new Unsupported("status without --porcelain");
    const found = await state(ctx, pathspecs(ctx, paths || []), whole), plain = await plain_paths(ctx);
    const show = (path) => nul ? path : quoted(path, plain, true), end = nul ? "\0" : "\n";
    let out = "";
    for (const path of [...new Set([...found.staged.keys(), ...found.unstaged.keys(), ...found.conflicts.keys()])].sort(order)) {
      if (found.conflicts.has(path)) { out += `${found.conflicts.get(path)} ${show(path)}${end}`; continue; }
      const e = found.staged.get(path), x = e ? e.status : " ", y = found.unstaged.get(path) || " ";
      if (e && e.status === "R") out += nul ? `${x}${y} ${path}\0${e.from}\0` : `${x}${y} ${show(e.from)} -> ${show(path)}\n`;
      else out += `${x}${y} ${show(path)}${end}`;
    }
    for (const path of found.untracked) out += `?? ${show(path)}${end}`;
    return { status: 0, stdout: out };
  };

  /** `git status` in its long words, as `git commit` prints it when there is nothing to commit. */
  const long_status = async (ctx, index) => {
    const found = await state(ctx, [], true, index), head = await head_of(ctx.repo), plain = await plain_paths(ctx);
    let out = head.ref ? `On branch ${branch_of(head)}\n` : "Not currently on any branch.\n";
    if (!head.oid) out += "\nInitial commit\n\n";
    const WORDS = { A: "new file:   ", M: "modified:   ", D: "deleted:    ", R: "renamed:    ", T: "typechange: " };
    if (found.staged.size) {
      out += "Changes to be committed:\n" + (head.oid ? '  (use "git restore --staged <file>..." to unstage)\n' : '  (use "git rm --cached <file>..." to unstage)\n');
      for (const [path, e] of [...found.staged].sort((a, b) => order(a[0], b[0]))) out += `\t${WORDS[e.status]}${e.status === "R" ? quoted(e.from, plain) + " -> " : ""}${quoted(path, plain)}\n`;
      out += "\n";
    }
    if (found.unstaged.size) {
      const gone = [...found.unstaged.values()].includes("D");
      out += `Changes not staged for commit:\n  (use "git add${gone ? "/rm" : ""} <file>..." to update what will be committed)\n  (use "git restore <file>..." to discard changes in working directory)\n`;
      for (const [path, what] of [...found.unstaged].sort((a, b) => order(a[0], b[0]))) out += `\t${WORDS[what]}${quoted(path, plain)}\n`;
      out += "\n";
    }
    if (found.untracked.length) {
      out += 'Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n';
      for (const path of found.untracked) out += `\t${quoted(path, plain)}\n`;
      out += "\n";
    }
    if (found.staged.size) return out;
    if (found.unstaged.size) return out + 'no changes added to commit (use "git add" and/or "git commit -a")\n';
    if (found.untracked.length) return out + 'nothing added to commit but untracked files present (use "git add" to track)\n';
    return out + (head.oid ? "nothing to commit, working tree clean\n" : 'nothing to commit (create/copy files and use "git add" to track)\n');
  };

  // ---- who commits, and when
  const tidy = (text) => String(text).replace(/[<>\n]/g, "").replace(/^[\s.,:;"'\\]+|[\s.,:;"'\\]+$/g, "");
  const zone_of = (seconds) => { const minutes = -new Date(seconds * 1000).getTimezoneOffset(), a = Math.abs(minutes); return (minutes < 0 ? "-" : "+") + two(Math.floor(a / 60)) + two(a % 60); };
  /** A date as GIT_AUTHOR_DATE gives it: "@<seconds> +0100", "<seconds> +0100", or ISO 8601 ("2026-12-01T10:00:00+01:00"). */
  const date_given = (said) => {
    let m = /^@?(\d+)(?:\s+([+-]\d{4}))?$/.exec(said.trim());
    if (m) return { time: parseInt(m[1], 10), zone: m[2] || zone_of(parseInt(m[1], 10)) };
    m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?)(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(said.trim());
    if (m) {
      const zone = !m[3] ? null : m[3] === "Z" ? "+0000" : m[3].replace(":", "");
      const clock = m[2].length === 5 ? m[2] + ":00" : m[2];
      if (zone) return { time: Math.floor(Date.parse(`${m[1]}T${clock}Z`) / 1000) - zone_minutes(zone) * 60, zone };
      const time = Math.floor(new Date(`${m[1]}T${clock}`).getTime() / 1000);
      return { time, zone: zone_of(time) };
    }
    throw new Fatal(`fatal: invalid date format: ${said}`);
  };
  /** [author, committer] of a commit made now: the name and e-mail the repository's config gives (user.name,
   *  user.email), else S.env's (GIT_AUTHOR_NAME, GIT_AUTHOR_EMAIL; GIT_COMMITTER_… for the committer), else
   *  "slidekit" <slidekit@localhost>; the time is now in the browser's time zone, unless S.env.GIT_AUTHOR_DATE /
   *  GIT_COMMITTER_DATE say another. */
  const identities = async (ctx) => {
    const env = S.env || {}, now = Math.floor(Date.now() / 1000);
    const name = await config_get(ctx, "user.name"), email = await config_get(ctx, "user.email");
    const author = { name: tidy(name || env.GIT_AUTHOR_NAME || "slidekit"), email: tidy(email || env.GIT_AUTHOR_EMAIL || "slidekit@localhost"), ...(env.GIT_AUTHOR_DATE ? date_given(env.GIT_AUTHOR_DATE) : { time: now, zone: zone_of(now) }) };
    const committer = { name: tidy(name || env.GIT_COMMITTER_NAME || env.GIT_AUTHOR_NAME || "slidekit"), email: tidy(email || env.GIT_COMMITTER_EMAIL || env.GIT_AUTHOR_EMAIL || "slidekit@localhost"),
      ...(env.GIT_COMMITTER_DATE ? date_given(env.GIT_COMMITTER_DATE) : { time: now, zone: zone_of(now) }) };
    return [author, committer];
  };
  /** A message as git keeps one given with -m: no spaces at line ends, no empty lines around it, never two empty lines together. */
  const tidy_message = (text) => {
    const out = [];
    for (const line of text.split("\n").map((l) => l.replace(/\s+$/, ""))) { if (line || (out.length && out[out.length - 1])) out.push(line); }
    while (out.length && !out[out.length - 1]) out.pop();
    return out.length ? out.join("\n") + "\n" : "";
  };

  commands.commit = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    let quiet = false, only = false;
    const messages = [], named = paths ? [...paths] : [];
    for (let i = 0; i < options.length; i++) {
      const a = options[i];
      if (a === "-q" || a === "--quiet") quiet = true;
      else if (a === "--only" || a === "-o") only = true;
      else if (a === "-m") messages.push(options[++i] || "");
      else if (a.startsWith("--message=")) messages.push(a.slice(10));
      else if (a === "--no-edit") continue;
      else if (a.startsWith("-")) throw new Unsupported(`commit ${a}`);
      else named.push(a);
    }
    // A merge that was begun and stopped (git merge --no-commit, or one with conflicts, all resolved now) is ended by a commit with both parents.
    const merging = await text_or_null(py.path.join(ctx.repo.gitdir, "MERGE_HEAD"));
    if (!quiet && merging === null) throw new Unsupported("commit without --quiet");
    if (!messages.length) throw new Unsupported("commit without -m");
    if (merging !== null && named.length) throw new Fatal("fatal: cannot do a partial commit during a merge.");
    if (only && !named.length) throw new Fatal("fatal: No paths with --include/--only does not make sense.");
    for (const marker of ["CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]) {
      if (await fs.exists(py.path.join(ctx.repo.gitdir, marker))) throw new Unsupported("commit while a rebase, cherry-pick or revert is in progress");
    }
    const index = await read_index(ctx.repo), head = await head_of(ctx.repo);
    if (index.unmerged.length) {
      throw new Fatal("error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.");
    }
    const before = head.oid ? await git.read_commit(ctx.repo, head.oid) : null, files = await head_files(ctx);
    const changes = new Map();
    let touched = false;
    if (named.length) {
      // Exactly these paths as they are in the working tree, on top of the last commit (--only is git's way with
      // paths): what else is staged stays staged and is not in the commit.
      const specs = pathspecs(ctx, named), known = [...new Set([...index.entries.keys(), ...files.keys()])].sort(order);
      for (const spec of specs) if (!known.some((path) => matches(spec, path))) throw new Fatal(`error: pathspec '${spec.given}' did not match any file(s) known to git`, 1);
      for (const path of known.filter((p) => within(specs, p))) {
        const entry = index.entries.get(path) || null, was = files.get(path);
        const now = await file_now(ctx.repo, index, entry, path, true);
        if (!now) { changes.set(path, null); if (entry) { index.entries.delete(path); touched = true; } continue; }
        const mode = entry ? entry.mode : was ? parseInt(was.mode, 8) : FILE;
        changes.set(path, { mode: mode_text(mode), oid: now.oid });
        if (!entry || entry.oid !== now.oid || now.read) { set_entry(index, path, mode, now); touched = true; }
      }
    } else {
      for (const e of await staged(ctx, index, [])) changes.set(e.path, e.now);
    }
    let tree = await tree_update(ctx.repo, before ? before.tree : null, changes);
    if (tree === null) tree = await git.write_object(ctx.repo, "tree", new Uint8Array(0));
    if (merging === null && (before ? tree === before.tree : !changes.size)) {
      if (touched) await write_index(ctx.repo, index);
      return { status: 1, stdout: await long_status(ctx, named.length ? await index_like_head(ctx, index, files) : index) };
    }
    const message = tidy_message(messages.join("\n\n"));
    if (!message) throw new Fatal("Aborting commit due to empty commit message.", 1);
    const [author, committer] = await identities(ctx);
    const oid = await git.write_commit(ctx.repo, { tree, parents: before ? [before.oid, ...(merging || "").split(/\s+/).filter((p) => HEX40.test(p))] : [], author, committer, message });
    await git.update_ref(ctx.repo, "HEAD", oid);
    if (touched || !(await fs.isfile(py.path.join(ctx.repo.gitdir, "index")))) await write_index(ctx.repo, index);
    if (merging !== null) await end_merge(ctx.repo);
    return { status: 0, stdout: quiet ? "" : `[${branch_of(head)} ${await abbreviate(ctx.repo, oid, 0)}] ${message_parts(message).subject}\n` };
  };
  /** The index a commit of some paths would have made its commit from, when that commit came to nothing: the
   *  last commit's files (what else is staged then reads as not staged, as git says it). */
  const index_like_head = async (ctx, index, files) => {
    const like = { entries: new Map(), unmerged: [], stamp: index.stamp };
    for (const [path, was] of files) {
      const e = index.entries.get(path);
      like.entries.set(path, e && e.oid === was.oid ? e : { path, mode: parseInt(was.mode, 8), oid: was.oid, size: 0, mtime: 0, nsec: 0, flags: 0, more: 0, stage: 0 });
    }
    return like;
  };

  commands.checkout = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    if (options.length === 1 && (options[0] === "--ours" || options[0] === "--theirs") && paths && paths.length) {
      // A file in conflict as one side has it (the index still says it is in conflict: `git add` ends that).
      const stage = options[0] === "--ours" ? 2 : 3, index_ = await read_index(ctx.repo, true);
      for (const spec of pathspecs(ctx, paths)) {
        const inside = [...new Set(index_.unmerged.filter((e) => matches(spec, e.path)).map((e) => e.path))];
        if (!inside.length && ![...index_.entries.keys()].some((path) => matches(spec, path))) throw new Fatal(`error: pathspec '${spec.given}' did not match any file(s) known to git`, 1);
        for (const path of inside) {
          const e = index_.unmerged.find((u) => u.path === path && u.stage === stage);
          if (!e) throw new Fatal(`error: path '${path}' does not have ${stage === 2 ? "our" : "their"} version`, 1);
          await fs.write(py.path.join(ctx.repo.top, path), (await git.read_object(ctx.repo, e.oid)).data);
        }
      }
      return { status: 0 };
    }
    if (options.length !== 1 || options[0].startsWith("-") || !paths || !paths.length) throw new Unsupported(`checkout ${args.join(" ")}`);
    const oid = await git.resolve(ctx.repo, options[0]);
    if (!oid) throw new Fatal(`fatal: invalid reference: ${options[0]}`);
    const files = await git.flatten(ctx.repo, (await git.read_commit(ctx.repo, oid)).tree), specs = pathspecs(ctx, paths), index = await read_index(ctx.repo);
    for (const spec of specs) if (![...files.keys()].some((path) => matches(spec, path))) throw new Fatal(`error: pathspec '${spec.given}' did not match any file(s) known to git`, 1);
    for (const [path, file] of files) {
      if (!within(specs, path) || file.mode === "160000") continue;
      const full = py.path.join(ctx.repo.top, path), data = (await git.read_object(ctx.repo, file.oid)).data;
      const entry = index.entries.get(path), have = entry && entry.oid === file.oid ? await file_now(ctx.repo, index, entry, path, false) : null;
      if (!have || have.oid !== file.oid) await fs.write(full, data);
      const stat = await stat_or_null(full);
      set_entry(index, path, parseInt(file.mode, 8), { oid: file.oid, size: stat ? stat.size : data.length, ms: stat ? ms_of(stat.mtime) : 0 });
    }
    await write_index(ctx.repo, index);
    return { status: 0 };
  };

  commands.log = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    let limit = Infinity, follow = false, filter = null, renames = true, names = null, format = null, date = "default";
    const revs = [];
    for (let i = 0; i < options.length; i++) {
      const a = options[i];
      let m;
      if ((m = /^-(\d+)$/.exec(a))) limit = parseInt(m[1], 10);
      else if (a === "-n") limit = parseInt(options[++i], 10);
      else if ((m = /^--max-count=(\d+)$/.exec(a))) limit = parseInt(m[1], 10);
      else if (a === "--follow") follow = true;
      else if ((m = /^--diff-filter=([A-Z]+)$/.exec(a))) filter = m[1];
      else if (a === "--no-renames") renames = false;
      else if (a === "-M") renames = true;
      else if (a === "--name-only") names = "only";
      else if (a === "--name-status") names = "status";
      else if ((m = /^--(?:format|pretty)=(?:t?format:)?([\s\S]*)$/.exec(a))) format = m[1];
      else if (a.startsWith("--date=")) date = a.slice(7);
      else if (a.startsWith("-")) throw new Unsupported(`log ${a}`);
      else revs.push(a);
    }
    if (format === null || ["oneline", "short", "medium", "full", "fuller", "raw", "reference", "email"].includes(format)) throw new Unsupported("log without --format=<the placeholders>");
    let specs = pathspecs(ctx, paths || []);
    if (follow && specs.length !== 1) throw new Fatal("fatal: --follow requires exactly one pathspec");
    const repo = ctx.repo, head = await head_of(repo);
    if (!revs.length && !head.oid) throw new Fatal(`fatal: your current branch '${branch_of(head)}' does not have any commits yet`);
    const [tips, hidden_tips] = await revisions(ctx, revs.length ? revs : ["HEAD"]);
    const hidden = hidden_tips.length ? await ancestors(repo, hidden_tips) : new Set(), plain = await plain_paths(ctx);
    // The walk: newest first by the committer's time, as git log goes.
    const queue = [], seen = new Set();
    let serial = 0;
    const push = async (oid) => {
      if (seen.has(oid) || hidden.has(oid)) return;
      seen.add(oid);
      const c = await git.read_commit(repo, oid), item = { c, n: serial++ };
      let at = queue.length;
      while (at > 0 && (queue[at - 1].c.committer.time < c.committer.time)) at--;
      queue.splice(at, 0, item);
    };
    for (const tip of tips) await push(tip);
    let out = "", shown = 0;
    while (queue.length && shown < limit) {
      const c = queue.shift().c;
      const parents = [];
      for (const p of c.parents) parents.push(await git.read_commit(repo, p));
      let show = true, entries = [];
      if (specs.length) {
        if (!parents.length) show = (await diff_trees(repo, null, c.tree, specs)).length > 0;
        else if (parents.length === 1) show = await trees_differ(repo, parents[0].tree, c.tree, specs);
        else {
          let same = null;
          for (const p of parents) if (!(await trees_differ(repo, p.tree, c.tree, specs))) { same = p; break; }
          if (same) { await push(same.oid); continue; }
        }
      }
      for (const p of parents) await push(p.oid);
      if (!show) continue;
      shown++;
      const wants = names || filter || follow;
      if (wants && parents.length <= 1) {
        entries = await diff_trees(repo, parents.length ? parents[0].tree : null, c.tree, specs);
        if (follow) {
          // The one file, through its moves: where it comes to be, it is looked for among the files of the commit
          // before (the same content, or the most alike); from there on back it is followed under that name.
          const came = entries.find((e) => e.status === "A");
          if (came && parents.length) {
            const before = await git.flatten(repo, parents[0].tree), after = await git.flatten(repo, c.tree);
            const sources = [...before].map(([path, f]) => ({ path, mode: f.mode, oid: f.oid, used: after.has(path) ? 1 : 0 }));
            const target = { path: came.path, mode: came.now.mode, oid: came.now.oid };
            const pair = (await pair_up(repo, sources, [target], true)).get(target);
            if (pair) {
              Object.assign(came, { status: pair.source.used > 1 ? "C" : "R", score: Math.floor(pair.score * 100 / MAX_SCORE), from: pair.source.path });
              specs = [{ given: pair.source.path, path: pair.source.path, pattern: null }];
            }
          }
        } else if (renames) entries = await with_renames(repo, entries);
        if (filter) entries = entries.filter((e) => filter.includes(e.status));
      }
      if ((filter || follow) && !entries.length) continue;
      out += await formatted(ctx, format, c, date) + "\n";
      if (names && entries.length) {
        out += "\n";
        for (const e of entries) {
          if (names === "only") out += quoted(e.path, plain) + "\n";
          else if (e.status === "R" || e.status === "C") out += `${e.status}${String(e.score).padStart(3, "0")}\t${quoted(e.from, plain)}\t${quoted(e.path, plain)}\n`;
          else out += `${e.status}\t${quoted(e.path, plain)}\n`;
        }
      }
    }
    return { status: 0, stdout: out };
  };

  // ---------------------------------------------------------------- merging: lines
  // A text file changed on both sides is merged line by line, as git's own xdiff does it (xdiff/xmerge.c, level
  // "zealous", style "merge"): what differs between the base and each side is found, changes that do not touch
  // are both taken, changes that touch are a conflict unless they are the same change, and a conflict is narrowed
  // to the lines the two sides really differ in. The lines that differ are found by Myers' algorithm and then
  // moved as xdiff moves them (xdl_change_compact), so that the same edits give the same hunks as git's in all
  // but unusual texts (xdiff also leaves out lines that occur very often before it compares: not done here).
  const bin = (bytes) => { let out = ""; for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192)); return out; };
  const unbin = (text) => { const out = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i); return out; };
  const split_lines = (text) => {
    const out = [];
    for (let at = 0; at < text.length;) { const cut = text.indexOf("\n", at); if (cut < 0) { out.push(text.slice(at)); break; } out.push(text.slice(at, cut + 1)); at = cut + 1; }
    return out;
  };
  /** Which lines of a and of b (lists of numbers, one per distinct line) are not in the other: two lists of 0 and 1, each one longer than its text. */
  const diff_marks = (a, b) => {
    const n = a.length, m = b.length, ca = new Uint8Array(n + 1), cb = new Uint8Array(m + 1);
    let start = 0, ea = n, eb = m;
    while (start < n && start < m && a[start] === b[start]) start++;
    while (ea > start && eb > start && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
    const N = ea - start, M = eb - start;
    const all = () => { for (let i = start; i < ea; i++) ca[i] = 1; for (let j = start; j < eb; j++) cb[j] = 1; };
    if (!N || !M) { all(); return [ca, cb]; }
    const max = N + M, off = max + 1, v = new Int32Array(2 * max + 3), trace = [];
    let found = -1;
    outer: for (let d = 0; d <= max; d++) {
      if (d > 4000) break;  // (two texts with little in common: all of it is said to differ)
      trace.push(v.slice(off - d - 1, off + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1, y = x - k;
        while (x < N && y < M && a[start + x] === b[start + y]) { x++; y++; }
        v[off + k] = x;
        if (x >= N && y >= M) { found = d; break outer; }
      }
    }
    if (found < 0) { all(); return [ca, cb]; }
    let x = N, y = M;
    for (let d = found; d > 0; d--) {
      const saved = trace[d], get = (k) => saved[k + d + 1], k = x - y;
      const from = k === -d || (k !== d && get(k - 1) < get(k + 1)) ? k + 1 : k - 1, px = get(from), py_ = px - from;
      while (x > px && y > py_) { x--; y--; }
      if (x === px) { cb[start + y - 1] = 1; y--; } else { ca[start + x - 1] = 1; x--; }
    }
    return [ca, cb];
  };
  /** xdiff's xdl_change_compact: each run of changed lines is moved up and down over equal lines to where git puts it. */
  const compact = (lines, chg, other) => {
    const n = lines.length, no = other.length - 1, at = (list, i) => i >= 0 && list[i];
    const g = { start: 0, end: 0 }, go = { start: 0, end: 0 };
    while (chg[g.end]) g.end++;
    while (other[go.end]) go.end++;
    const next = (list, length, group) => { if (group.end === length) return false; group.start = group.end + 1; for (group.end = group.start; list[group.end]; group.end++); return true; };
    const previous = (list, group) => { if (group.start === 0) return false; group.end = group.start - 1; for (group.start = group.end; at(list, group.start - 1); group.start--); return true; };
    const down = () => { if (g.end < n && lines[g.start] === lines[g.end]) { chg[g.start++] = 0; chg[g.end++] = 1; while (chg[g.end]) g.end++; return true; } return false; };
    const up = () => { if (g.start > 0 && lines[g.start - 1] === lines[g.end - 1]) { chg[--g.start] = 1; chg[--g.end] = 0; while (at(chg, g.start - 1)) g.start--; return true; } return false; };
    for (;;) {
      if (g.end !== g.start) {
        let size, earliest, matching;
        do {
          size = g.end - g.start; matching = -1;
          while (up()) previous(other, go);
          earliest = g.end;
          if (go.end > go.start) matching = g.end;
          while (down()) { next(other, no, go); if (go.end > go.start) matching = g.end; }
        } while (size !== g.end - g.start);
        if (g.end !== earliest && matching !== -1) while (go.end === go.start) { if (!up()) break; previous(other, go); }
      }
      if (!next(chg, n, g)) break;
      next(other, no, go);
    }
  };
  /** What turns a into b: [{i1, chg1 (lines of a that go, from i1), i2, chg2 (lines of b that come, from i2)}]. */
  const diff_script = (a, b) => {
    const [ca, cb] = diff_marks(a, b), out = [];
    compact(a, ca, cb); compact(b, cb, ca);
    for (let i = a.length, j = b.length; i > 0 || j > 0; i--, j--) {
      if ((i > 0 && ca[i - 1]) || (j > 0 && cb[j - 1])) {
        const l1 = i, l2 = j;
        while (i > 0 && ca[i - 1]) i--;
        while (j > 0 && cb[j - 1]) j--;
        out.unshift({ i1: i, i2: j, chg1: l1 - i, chg2: l2 - j });
      }
    }
    return out;
  };
  /** Three texts (one character a byte) merged: {text, conflicts: how many}. `name1`, `name2`: what the conflict marks call the two sides. */
  const merge_lines = (base, ours, theirs, name1, name2) => {
    const ids = new Map(), id = (line) => { let n = ids.get(line); if (n === undefined) { n = ids.size; ids.set(line, n); } return n; };
    const O = split_lines(base), A = split_lines(ours), B = split_lines(theirs), o = O.map(id), a = A.map(id), b = B.map(id);
    const s1 = diff_script(o, a), s2 = diff_script(o, b);
    if (!s1.length) return { text: theirs, conflicts: 0 };
    if (!s2.length) return { text: ours, conflicts: 0 };
    const list = [];
    const append = (mode, i0, chg0, i1, chg1, i2, chg2) => {
      const m = list[list.length - 1];
      if (m && (i1 <= m.i1 + m.chg1 || i2 <= m.i2 + m.chg2)) {
        if (mode !== m.mode) m.mode = 0;
        m.chg0 = i0 + chg0 - m.i0; m.chg1 = i1 + chg1 - m.i1; m.chg2 = i2 + chg2 - m.i2;
      } else list.push({ mode, i0, chg0, i1, chg1, i2, chg2 });
    };
    const differ = (x, y, count) => { for (let i = 0; i < count; i++) if (a[x + i] !== b[y + i]) return true; return false; };
    let p = 0, q = 0;
    while (p < s1.length && q < s2.length) {
      const x = s1[p], y = s2[q];
      if (x.i1 + x.chg1 < y.i1) { append(1, x.i1, x.chg1, x.i2, x.chg2, y.i2 - y.i1 + x.i1, x.chg1); p++; continue; }
      if (y.i1 + y.chg1 < x.i1) { append(2, y.i1, y.chg1, x.i2 - x.i1 + y.i1, y.chg1, y.i2, y.chg2); q++; continue; }
      if (x.i1 !== y.i1 || x.chg1 !== y.chg1 || x.chg2 !== y.chg2 || differ(x.i2, y.i2, x.chg2)) {
        const off = x.i1 - y.i1, ffo = off + x.chg1 - y.chg1;
        let i0 = x.i1, i1 = x.i2, i2 = y.i2;
        if (off > 0) { i0 -= off; i1 -= off; } else i2 += off;
        let chg0 = x.i1 + x.chg1 - i0, chg1 = x.i2 + x.chg2 - i1, chg2 = y.i2 + y.chg2 - i2;
        if (ffo < 0) { chg0 -= ffo; chg1 -= ffo; } else chg2 += ffo;
        append(0, i0, chg0, i1, chg1, i2, chg2);
      }
      const e1 = x.i1 + x.chg1, e2 = y.i1 + y.chg1;
      if (e1 >= e2) q++;
      if (e2 >= e1) p++;
    }
    for (; p < s1.length; p++) { const x = s1[p]; append(1, x.i1, x.chg1, x.i2, x.chg2, x.i1 + B.length - O.length, x.chg1); }
    for (; q < s2.length; q++) { const y = s2[q]; append(2, y.i1, y.chg1, y.i1 + A.length - O.length, y.chg1, y.i2, y.chg2); }
    // A conflict is narrowed to what the two sides differ in (the lines they share in it are plain text again) …
    for (let k = 0; k < list.length; k++) {
      const m = list[k];
      if (m.mode || !m.chg1 || !m.chg2) continue;
      const script = diff_script(a.slice(m.i1, m.i1 + m.chg1), b.slice(m.i2, m.i2 + m.chg2));
      if (!script.length) { m.mode = 4; continue; }
      const parts = script.map((x) => ({ mode: 0, i0: m.i0, chg0: m.chg0, i1: x.i1 + m.i1, chg1: x.chg1, i2: x.i2 + m.i2, chg2: x.chg2 }));
      list.splice(k, 1, ...parts);
      k += parts.length - 1;
    }
    // … and two conflicts with three lines or fewer between them are one.
    for (let k = 0; k + 1 < list.length;) {
      const m = list[k], after = list[k + 1];
      if (m.mode !== 0 || after.mode !== 0 || after.i1 - (m.i1 + m.chg1) > 3) { k++; continue; }
      m.chg1 = after.i1 + after.chg1 - m.i1; m.chg2 = after.i2 + after.chg2 - m.i2;
      list.splice(k + 1, 1);
    }
    const crlf = (L, i) => {
      if (i < L.length - 1) return L[i].endsWith("\r\n") ? 1 : 0;
      if (!L.length) return -1;
      if (L[i] !== undefined && L[i].endsWith("\n")) return L[i].endsWith("\r\n") ? 1 : 0;
      if (!i) return -1;
      return L[i - 1].endsWith("\r\n") ? 1 : 0;
    };
    const side = (L, from, count, cr) => { const text = L.slice(from, from + count).join(""); return count && !text.endsWith("\n") ? text + (cr ? "\r\n" : "\n") : text; };
    let out = "", at = 0, conflicts = 0;
    for (const m of list) {
      if (m.mode === 0) {
        let cr = crlf(A, m.i1 ? m.i1 - 1 : 0);
        if (cr) cr = crlf(B, m.i2 ? m.i2 - 1 : 0);
        if (cr) cr = crlf(O, 0);
        const end = cr > 0 ? "\r\n" : "\n";
        conflicts++;
        out += A.slice(at, m.i1).join("") + `<<<<<<< ${name1}${end}` + side(A, m.i1, m.chg1, cr > 0) + `=======${end}` + side(B, m.i2, m.chg2, cr > 0) + `>>>>>>> ${name2}${end}`;
      } else if (m.mode & 3) {
        out += A.slice(at, m.i1).join("");
        if (m.mode & 1) out += A.slice(m.i1, m.i1 + m.chg1).join("");
        if (m.mode & 2) out += B.slice(m.i2, m.i2 + m.chg2).join("");
      } else continue;
      at = m.i1 + m.chg1;
    }
    return { text: out + A.slice(at).join(""), conflicts };
  };
  git.merge_text = (base, ours, theirs, name1 = "ours", name2 = "theirs") => {
    const made = merge_lines(bin(py.bytes(base)), bin(py.bytes(ours)), bin(py.bytes(theirs)), name1, name2);
    return { data: unbin(made.text), conflicts: made.conflicts };
  };

  // ---------------------------------------------------------------- merging: histories and trees
  /** The newest commits both histories share (none: they have nothing in common). */
  git.merge_bases = async (repo, one, two) => {
    repo = await git.repo(repo);
    const mine = await ancestors(repo, [one]), shared = [...await ancestors(repo, [two])].filter((oid) => mine.has(oid));
    const parents = [];
    for (const oid of shared) parents.push(...(await git.read_commit(repo, oid)).parents);
    const older = await ancestors(repo, parents), found = [];
    for (const oid of shared) if (!older.has(oid)) found.push(await git.read_commit(repo, oid));
    return found.sort((a, b) => b.committer.time - a.committer.time).map((c) => c.oid);
  };
  /** Whether the history of `tip` holds `oid`. */
  git.is_ancestor = async (repo, oid, tip) => (await ancestors(await git.repo(repo), [tip])).has(oid);
  const is_binary = (data) => { for (let i = 0, n = Math.min(data.length, 8000); i < n; i++) if (data[i] === 0) return true; return false; };
  /** The trees of two commits merged from the tree they both stand on (null: none), file by file, as git's `ort`
   *  does it in what a library meets: a file only one side changed is that side's; a text file both changed is
   *  merged by lines; a file one side moved and the other changed is merged where it was moved to. A conflict is a
   *  file both changed in the same lines (its text gets git's marks), a binary file both changed (ours stays), or
   *  a file one side changed and the other removed (the changed one stays).
   *  → {tree: the merged tree, changes: Map path → {mode, oid} | null (what differs from ours), conflicts: Map
   *  path → {kind, o, a, b}, said: what git prints}.
   *  Not done, unlike git: a file moved by both sides to two places, a moved folder taking the other side's new
   *  files with it, several common ancestors merged first (the newest is taken), links and submodules merged. */
  const merge_trees = async (repo, base, ours, theirs, names) => {
    const O = base ? await git.flatten(repo, base) : new Map(), A = await git.flatten(repo, ours), B = await git.flatten(repo, theirs);
    const same = (x, y) => (!x && !y) || (!!x && !!y && x.oid === y.oid && x.mode === y.mode);
    const cases = new Map();
    for (const path of new Set([...O.keys(), ...A.keys(), ...B.keys()])) cases.set(path, { o: O.get(path) || null, a: A.get(path) || null, b: B.get(path) || null, pa: path, pb: path });
    // A file one side moved: looked for only when a file that is gone on one side was changed on the other.
    if (base && [...cases.values()].some((c) => c.o && ((!c.a && c.b && !same(c.o, c.b)) || (!c.b && c.a && !same(c.o, c.a))))) {
      const moved = async (side) => { const out = new Map(); for (const e of await with_renames(repo, await diff_trees(repo, base, side, []))) if (e.status === "R") out.set(e.from, e.path); return out; };
      const ra = await moved(ours), rb = await moved(theirs);
      for (const [mine, from_a] of [[ra, true], [rb, false]]) {
        for (const [from, to] of mine) {
          const c = cases.get(from), t = cases.get(to), other = from_a ? rb : ra;
          if (!c || !c.o || !t) continue;
          if (other.has(from)) {  // (both moved it: to the same place, it is merged there)
            if (other.get(from) === to && from_a) { cases.set(to, { o: c.o, a: t.a, b: t.b, pa: to, pb: to }); cases.delete(from); }
            continue;
          }
          const theirs_now = from_a ? c.b : c.a;
          if (!theirs_now || same(c.o, theirs_now) || (from_a ? t.b : t.a) || t.o) continue;
          cases.set(to, from_a ? { o: c.o, a: t.a, b: c.b, pa: to, pb: from } : { o: c.o, a: c.a, b: t.b, pa: from, pb: to });
          cases.delete(from);
        }
      }
    }
    const result = new Map(), conflicts = new Map(), said = [], read = async (x) => x ? (await git.read_object(repo, x.oid)).data : new Uint8Array(0);
    for (const path of [...cases.keys()].sort(order)) {
      const c = cases.get(path), { o, a, b } = c;
      if (same(a, b)) { if (a) result.set(path, a); continue; }
      if (same(o, a)) { if (b) result.set(path, b); continue; }
      if (same(o, b)) { if (a) result.set(path, a); continue; }
      if (a && b) {
        const mode = a.mode === b.mode || !o || o.mode === b.mode ? a.mode : b.mode;
        // (content that only one side changed is that side's, with the other's mode: nothing to merge line by line)
        const one = o && o.oid === a.oid ? b.oid : o && o.oid === b.oid ? a.oid : null;
        if (one) { result.set(path, { mode, oid: one }); continue; }
        let made = null;
        if ([o, a, b].every((x) => !x || KIND(x.mode) === "file") && a.oid !== b.oid) {
          const [x, y, z] = [await read(o), await read(a), await read(b)];
          if (!is_binary(x) && !is_binary(y) && !is_binary(z)) made = merge_lines(bin(x), bin(y), bin(z), c.pa !== c.pb ? `${names.ours}:${c.pa}` : names.ours, c.pa !== c.pb ? `${names.theirs}:${c.pb}` : names.theirs);
          else said.push(`warning: Cannot merge binary files: ${path} (${names.ours} vs. ${names.theirs})`);
        }
        said.push(`Auto-merging ${path}`);
        const text = a.oid === b.oid ? a.oid : made ? await git.write_object(repo, "blob", unbin(made.text)) : null;
        if (text && !(made && made.conflicts)) { result.set(path, { mode, oid: text }); continue; }
        const kind = o ? "content" : "add/add", binary = !made;
        conflicts.set(path, { kind: binary ? "binary" : kind, o, a, b });
        result.set(path, text ? { mode, oid: text } : a);
        said.push(`CONFLICT (${kind}): Merge conflict in ${path}`);
        continue;
      }
      conflicts.set(path, { kind: "modify/delete", o, a, b });
      result.set(path, a || b);
      said.push(`CONFLICT (modify/delete): ${path} deleted in ${a ? names.theirs : names.ours} and modified in ${a ? names.ours : names.theirs}.  Version ${a ? names.ours : names.theirs} of ${path} left in tree.`);
    }
    const folders = new Set();
    for (const path of result.keys()) for (let cut = path.lastIndexOf("/"); cut > 0; cut = path.lastIndexOf("/", cut - 1)) folders.add(path.slice(0, cut));
    for (const path of result.keys()) if (folders.has(path)) throw new Fatal(`fatal: after this merge '${path}' would be a file and a folder at once: that is not merged in the browser`);
    const changes = new Map();
    for (const path of A.keys()) if (!result.has(path)) changes.set(path, null);
    for (const [path, now] of result) { const was = A.get(path); if (!was || was.oid !== now.oid || was.mode !== now.mode) changes.set(path, now); }
    let tree = await tree_update(repo, ours, changes);
    if (tree === null) tree = await git.write_object(repo, "tree", new Uint8Array(0));
    return { tree, changes, conflicts, said };
  };

  // ---- the working tree and the index, changed by a merge
  /** Refuses (as git does) when one of `paths` holds changes that are not committed, or a file git does not know. */
  const refuse_dirty = async (ctx, index, files, paths, what = "merge") => {
    const dirty = [], strangers = [];
    for (const path of [...paths].sort(order)) {
      const entry = index.entries.get(path), was = files.get(path);
      if (index.unmerged.some((e) => e.path === path)) { dirty.push(path); continue; }
      if (entry) {
        const now = await file_now(ctx.repo, index, entry, path, false);
        if (!was || was.oid !== entry.oid || !now || now.oid !== entry.oid) dirty.push(path);
      } else if (was) dirty.push(path);
      else if (await stat_or_null(py.path.join(ctx.repo.top, path))) strangers.push(path);
    }
    const listed = (list) => list.map((path) => `\t${path}\n`).join("");
    if (dirty.length) throw new Fatal(`error: Your local changes to the following files would be overwritten by ${what}:\n${listed(dirty)}Please commit your changes or stash them before you ${what}.\nAborting`, 1);
    if (strangers.length) throw new Fatal(`error: The following untracked working tree files would be overwritten by ${what}:\n${listed(strangers)}Please move or remove them before you ${what}.\nAborting`, 1);
  };
  /** A folder that has become empty goes, and the folders above it that are empty then. */
  const prune = async (top, folder) => {
    while (folder !== top && folder.startsWith(top + "/")) {
      try { if ((await fs.listdir(folder)).length) return; await fs.rmdir(folder); } catch (e) { if (!(e instanceof S.OSError)) throw e; return; }
      folder = py.path.dirname(folder);
    }
  };
  /** Makes the working tree and the index hold `changes` (Map path → {mode, oid} | null for a file that goes);
   *  `conflicts` (Map path → {o, a, b}) are written to the index as git writes a file in conflict: its three versions. */
  const write_changes = async (ctx, index, changes, conflicts = new Map()) => {
    const top = ctx.repo.top;
    for (const [path, now] of changes) {
      if (now !== null) continue;
      const full = py.path.join(top, path);
      if (await stat_or_null(full)) { await fs.remove(full); await prune(top, py.path.dirname(full)); }
      index.entries.delete(path);
      index.unmerged = index.unmerged.filter((e) => e.path !== path);
    }
    for (const [path, now] of changes) {
      if (now === null) continue;
      const full = py.path.join(top, path);
      if (now.mode !== "160000") await fs.write(full, (await git.read_object(ctx.repo, now.oid)).data);
      const stat = await stat_or_null(full);
      set_entry(index, path, parseInt(now.mode, 8), { oid: now.oid, size: stat ? stat.size : 0, ms: stat ? ms_of(stat.mtime) : 0 });
    }
    for (const [path, c] of conflicts) {
      index.entries.delete(path);
      index.unmerged = index.unmerged.filter((e) => e.path !== path);
      [c.o, c.a, c.b].forEach((x, i) => { if (x) index.unmerged.push({ path, mode: parseInt(x.mode, 8), oid: x.oid, size: 0, mtime: 0, nsec: 0, flags: 0, more: 0, stage: i + 1 }); });
    }
    delete index.folders;
    await write_index(ctx.repo, index);
  };
  const tree_changes = async (repo, before, after) => new Map((await diff_trees(repo, before, after, [])).map((e) => [e.path, e.now]));
  const MERGE_FILES = ["MERGE_HEAD", "MERGE_MODE", "MERGE_MSG"];
  const end_merge = async (repo) => { for (const name of MERGE_FILES) { const path = py.path.join(repo.gitdir, name); if (await fs.isfile(path)) await fs.remove(path); } };

  commands.merge = async (ctx, args) => {
    let commit = true, ff = true, unrelated = false, message = null, rev = null, abort = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "--no-edit") continue;
      if (a === "--no-commit") commit = false;
      else if (a === "--no-ff") ff = false;
      else if (a === "--allow-unrelated-histories") unrelated = true;
      else if (a === "--abort") abort = true;
      else if (a === "-m") message = args[++i] || "";
      else if (a.startsWith("-") || rev !== null) throw new Unsupported(`merge ${a}`);
      else rev = a;
    }
    const repo = ctx.repo, head = await head_of(repo), marker = (name) => py.path.join(repo.gitdir, name);
    if (abort) {
      if (!(await fs.isfile(marker("MERGE_HEAD")))) throw new Fatal("fatal: There is no merge to abort (MERGE_HEAD missing).");
      // What the merge wrote goes back to the last commit's; a file with changes of one's own that it did not touch stays.
      const index = await read_index(repo), files = await head_files(ctx), back = new Map();
      for (const e of index.unmerged) back.set(e.path, files.get(e.path) || null);
      for (const [path, e] of index.entries) { const was = files.get(path); if (!was || was.oid !== e.oid || was.mode !== mode_text(e.mode)) back.set(path, was || null); }
      for (const [path, was] of files) if (!index.entries.has(path)) back.set(path, was);
      await write_changes(ctx, index, back);
      await end_merge(repo);
      return { status: 0 };
    }
    if (rev === null) throw new Unsupported("merge without a commit to merge");
    if (await fs.isfile(marker("MERGE_HEAD"))) throw new Fatal("fatal: You have not concluded your merge (MERGE_HEAD exists).\nPlease, commit your changes before you merge.");
    const theirs = await git.resolve(repo, rev);
    if (!theirs) throw new Fatal(`merge: ${rev} - not something we can merge`, 1);
    if (!head.oid) throw new Unsupported("merge into a branch without a commit");
    const bases = await git.merge_bases(repo, head.oid, theirs);
    if (bases.includes(theirs)) return { status: 0, stdout: "Already up to date.\n" };
    const index = await read_index(repo), files = await head_files(ctx), mine = await git.read_commit(repo, head.oid), other = await git.read_commit(repo, theirs);
    if (ff && bases.includes(head.oid)) {
      const changes = await tree_changes(repo, mine.tree, other.tree);
      await refuse_dirty(ctx, index, files, changes.keys());
      await write_changes(ctx, index, changes);
      await write_own(marker("ORIG_HEAD"), head.oid + "\n");
      await git.update_ref(repo, "HEAD", theirs);
      return { status: 0, stdout: `Updating ${await abbreviate(repo, head.oid, 0)}..${await abbreviate(repo, theirs, 0)}\nFast-forward\n` };
    }
    if (!bases.length && !unrelated) throw new Fatal("fatal: refusing to merge unrelated histories");
    const merged = await merge_trees(repo, bases.length ? (await git.read_commit(repo, bases[0])).tree : null, mine.tree, other.tree, { ours: "HEAD", theirs: rev });
    await refuse_dirty(ctx, index, files, new Set([...merged.changes.keys(), ...merged.conflicts.keys()]));
    const said = merged.said.map((line) => line + "\n").join("");
    const text = tidy_message(message !== null ? message : `Merge commit '${rev}'`);
    if (merged.conflicts.size || !commit) {
      await write_changes(ctx, index, merged.changes, merged.conflicts);
      await write_own(marker("ORIG_HEAD"), head.oid + "\n");
      await write_own(marker("MERGE_HEAD"), theirs + "\n");
      await write_own(marker("MERGE_MODE"), ff ? "" : "no-ff");
      await write_own(marker("MERGE_MSG"), text + (merged.conflicts.size ? `\n# Conflicts:\n${[...merged.conflicts.keys()].map((path) => `#\t${path}\n`).join("")}` : ""));
      if (merged.conflicts.size) throw new Fatal("", 1, said + "Automatic merge failed; fix conflicts and then commit the result.\n");
      return { status: 0, stdout: said + "Automatic merge went well; stopped before committing as requested\n" };
    }
    await write_changes(ctx, index, merged.changes);
    await write_own(marker("ORIG_HEAD"), head.oid + "\n");
    const [author, committer] = await identities(ctx);
    const oid = await git.write_commit(repo, { tree: merged.tree, parents: [head.oid, theirs], author, committer, message: text });
    await git.update_ref(repo, "HEAD", oid);
    return { status: 0, stdout: said + "Merge made by the 'ort' strategy.\n" };
  };

  commands["merge-tree"] = async (ctx, args) => {
    const revs = args.filter((a) => !a.startsWith("-")), flags = args.filter((a) => a.startsWith("-"));
    if (!flags.includes("--write-tree") || !flags.includes("--name-only") || !flags.includes("--no-messages") || revs.length !== 2
      || flags.some((a) => !["--write-tree", "--name-only", "--no-messages", "--allow-unrelated-histories"].includes(a))) throw new Unsupported(`merge-tree ${args.join(" ")}`);
    const repo = ctx.repo, [one, two] = [await git.resolve(repo, revs[0]), await git.resolve(repo, revs[1])];
    if (!one || !two) throw new Fatal(`fatal: ${one ? revs[1] : revs[0]} - not something we can merge`);
    const bases = await git.merge_bases(repo, one, two);
    if (!bases.length && !flags.includes("--allow-unrelated-histories")) throw new Fatal("fatal: refusing to merge unrelated histories");
    const merged = await merge_trees(repo, bases.length ? (await git.read_commit(repo, bases[0])).tree : null, (await git.read_commit(repo, one)).tree, (await git.read_commit(repo, two)).tree, { ours: revs[0], theirs: revs[1] });
    const plain = await plain_paths(ctx), names = [...merged.conflicts.keys()].sort(order).map((path) => quoted(path, plain) + "\n").join("");
    return { status: merged.conflicts.size ? 1 : 0, stdout: merged.tree + "\n" + names };
  };

  commands["merge-base"] = async (ctx, args) => {
    const revs = args.filter((a) => a !== "--is-ancestor");
    if (revs.length !== 2 || revs.some((a) => a.startsWith("-"))) throw new Unsupported(`merge-base ${args.join(" ")}`);
    const [tips] = await revisions(ctx, revs);
    if (args.includes("--is-ancestor")) return { status: await git.is_ancestor(ctx.repo, tips[0], tips[1]) ? 0 : 1 };
    const bases = await git.merge_bases(ctx.repo, tips[0], tips[1]);
    return bases.length ? { status: 0, stdout: bases[0] + "\n" } : { status: 1 };
  };

  commands["ls-tree"] = async (ctx, args) => {
    const revs = args.filter((a) => !a.startsWith("-"));
    if (args.filter((a) => a.startsWith("-")).sort().join(" ") !== "--name-only -r" || revs.length !== 1) throw new Unsupported(`ls-tree ${args.join(" ")}`);
    const oid = await git.resolve(ctx.repo, revs[0]);
    if (!oid) throw new Fatal(`fatal: Not a valid object name ${revs[0]}`);
    const plain = await plain_paths(ctx);
    return { status: 0, stdout: [...(await git.flatten(ctx.repo, (await git.read_commit(ctx.repo, oid)).tree)).keys()].map((path) => quoted(path, plain) + "\n").join("") };
  };

  commands.rm = async (ctx, args) => {
    const [options, paths] = split_paths(args);
    if (options.some((a) => !["-q", "--quiet", "--ignore-unmatch"].includes(a)) || !paths || !paths.length) throw new Unsupported(`rm ${args.join(" ")}`);
    const specs = pathspecs(ctx, paths), index = await read_index(ctx.repo);
    const gone = [...new Set([...index.entries.keys(), ...index.unmerged.map((e) => e.path)])].filter((path) => within(specs, path)).sort(order);
    if (!gone.length && !options.includes("--ignore-unmatch")) throw new Fatal(`fatal: pathspec '${specs[0].given}' did not match any files`);
    for (const path of gone) {
      const full = py.path.join(ctx.repo.top, path);
      index.entries.delete(path);
      index.unmerged = index.unmerged.filter((e) => e.path !== path);
      if (await stat_or_null(full)) { await fs.remove(full); await prune(ctx.repo.top, py.path.dirname(full)); }
    }
    if (gone.length) { delete index.folders; await write_index(ctx.repo, index); }
    return { status: 0, stdout: options.includes("-q") || options.includes("--quiet") ? "" : gone.map((path) => `rm '${path}'\n`).join("") };
  };

  /** `git rebase [--autostash] <upstream>`: the commits here that the upstream has not are made again on top of
   *  it, one by one (a merge among them is left out, and one that changes nothing there is dropped, as git does).
   *  Nothing is moved until all of them fit: a commit that does not fit ends it with nothing changed, so there is
   *  never a rebase left half done here, and `rebase --abort` has nothing to give up. Changes that are not
   *  committed stay where they are (they are in other files, or it is refused), which is what --autostash is for. */
  commands.rebase = async (ctx, args) => {
    if (args.length === 1 && args[0] === "--abort") throw new Fatal("fatal: No rebase in progress?");
    const revs = args.filter((a) => a !== "--autostash");
    if (revs.length !== 1 || revs[0].startsWith("-")) throw new Unsupported(`rebase ${args.join(" ")}`);
    const repo = ctx.repo, head = await head_of(repo), onto = await git.resolve(repo, revs[0]);
    if (!onto) throw new Fatal(`fatal: invalid upstream '${revs[0]}'`);
    if (!head.oid || !head.ref) throw new Unsupported("rebase without a branch checked out");
    const theirs = await ancestors(repo, [onto]), mine = [], seen = new Set();
    const place = async (oid) => {  // (parents first)
      if (seen.has(oid) || theirs.has(oid)) return;
      seen.add(oid);
      const c = await git.read_commit(repo, oid);
      for (const p of c.parents) await place(p);
      mine.push(c);
    };
    await place(head.oid);
    if (theirs.has(head.oid) && head.oid === onto) return { status: 0, stdout: `Current branch ${branch_of(head)} is up to date.\n` };
    const [, committer] = await identities(ctx);
    let tip = onto, tree = (await git.read_commit(repo, onto)).tree;
    for (const c of mine) {
      if (c.parents.length > 1) continue;
      const before = c.parents.length ? (await git.read_commit(repo, c.parents[0])).tree : null;
      const merged = await merge_trees(repo, before, tree, c.tree, { ours: "HEAD", theirs: `${await abbreviate(repo, c.oid, 0)} (${message_parts(c.message).subject})` });
      if (merged.conflicts.size) throw new Fatal(`error: could not apply ${await abbreviate(repo, c.oid, 0)}... ${message_parts(c.message).subject}`, 1, merged.said.map((line) => line + "\n").join(""));
      if (merged.tree === tree) continue;
      tip = await git.write_commit(repo, { tree: merged.tree, parents: [tip], author: c.author, committer, message: c.message });
      tree = merged.tree;
    }
    const index = await read_index(repo), files = await head_files(ctx), changes = await tree_changes(repo, (await git.read_commit(repo, head.oid)).tree, tree);
    await refuse_dirty(ctx, index, files, changes.keys(), "rebase");
    await write_changes(ctx, index, changes);
    await write_own(py.path.join(repo.gitdir, "ORIG_HEAD"), head.oid + "\n");
    await git.update_ref(repo, "HEAD", tip);
    return { status: 0, stdout: `Successfully rebased and updated ${head.ref}.\n` };
  };

  // ---------------------------------------------------------------- another copy: GitHub
  // A remote is kept in .git/config as git keeps it ([remote "origin"] url, fetch; [branch "main"] remote, merge),
  // and what it has is refs/remotes/<remote>/<branch>, so real git finds its way in a library made here. Talking
  // to it is app/server/github.js (GitHub's web API: the only remote a page of a browser may reach): ls-remote,
  // fetch and push hand over to it, with the objects of this repository. Any other address is refused in words.
  /** What the branch (the checked-out one when not named) follows: {remote, branch, ref: "refs/remotes/origin/main"}. */
  const upstream_of = async (repo, branch) => {
    if (!branch || branch === "HEAD" || branch === "@") {
      const head = await head_of(repo);
      if (!head.ref) throw new Fatal("fatal: HEAD does not point to a branch");
      branch = branch_of(head);
    }
    const remote = await config_get({ repo }, `branch.${branch}.remote`), merge = await config_get({ repo }, `branch.${branch}.merge`);
    if (!remote || !merge) throw new Fatal(`fatal: no upstream configured for branch '${branch}'`);
    const theirs = merge.replace(/^refs\/heads\//, "");
    return { remote, branch: theirs, ref: `refs/remotes/${remote}/${theirs}` };
  };
  git.upstream = async (repo) => { try { return await upstream_of(await git.repo(repo), ""); } catch (e) { if (e instanceof Fatal) return null; throw e; } };
  const github = (work) => work().catch((e) => { if (S.github && e instanceof S.github.Refused) throw new Fatal(`fatal: GitHub: ${e.message}`); throw e; });
  /** The account to ask GitHub as (github.js, acting): the one this repository records for the remote
   *  ([remote "origin"] slidekit-account), else the one found for the address, which is then recorded when the
   *  remote is one of this repository's. → its id */
  const acting = async (ctx, name, url) => {
    const key = S.github.account_key(name), mine = ctx.repo && (await config_get({ repo: ctx.repo }, `remote.${name}.url`)) !== null;
    const found = await github(async () => S.github.acting(url, (ctx.repo && await config_get(ctx, key)) || ""));
    if (found.remember && mine) await config_set(ctx.repo, key, found.id);
    return found.id;
  };
  const remote_url = async (ctx, name) => {
    const url = await config_get(ctx, `remote.${name}.url`);
    if (url === null) throw new Fatal(`fatal: '${name}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`);
    return url;
  };

  commands.remote = async (ctx, args) => {
    const [what, name, url] = args, key = `remote.${name}.url`;
    if (!["get-url", "add", "set-url"].includes(what) || args.length !== (what === "get-url" ? 2 : 3) || args.some((a) => a.startsWith("-"))) throw new Unsupported(`remote ${args.join(" ")}`);
    const now = await config_get({ repo: ctx.repo }, key);
    if (what === "add") {
      if (now !== null) throw new Fatal(`error: remote ${name} already exists.`, 3);
      await config_set(ctx.repo, key, url);
      await config_set(ctx.repo, `remote.${name}.fetch`, `+refs/heads/*:refs/remotes/${name}/*`);
      return { status: 0 };
    }
    if (now === null) throw new Fatal(`error: No such remote '${name}'`, 2);
    if (what === "set-url") { await config_set(ctx.repo, key, url); return { status: 0 }; }
    return { status: 0, stdout: now + "\n" };
  };

  commands["ls-remote"] = async (ctx, args) => {
    const named = args.filter((a) => a !== "--heads");
    if (named.length !== 1 || named[0].startsWith("-")) throw new Unsupported(`ls-remote ${args.join(" ")}`);
    const kept = await config_get(ctx, `remote.${named[0]}.url`), url = kept || named[0];
    // (an address that is no remote yet, tried before it becomes "origin": asked as the account origin records)
    const as = await acting(ctx, kept ? named[0] : "origin", url);
    const heads = await github(() => S.github.heads(url, as));
    return { status: 0, stdout: heads.map((head) => `${head.sha}\trefs/heads/${head.name}\n`).join("") };
  };

  /** `git fetch <remote>`: the branch this one follows there (else the branch of the same name) is brought here
   *  with everything it stands on, and refs/remotes/<remote>/<branch> says where it is. (git brings every branch
   *  of the remote; the tool looks at this one only.) */
  commands.fetch = async (ctx, args) => {
    if (args.length !== 1 || args[0].startsWith("-")) throw new Unsupported(`fetch ${args.join(" ")}`);
    const repo = ctx.repo, name = args[0], url = await remote_url(ctx, name), head = await head_of(repo);
    const follows = await git.upstream(repo), branch = follows && follows.remote === name ? follows.branch : head.ref ? branch_of(head) : null;
    if (!branch) throw new Unsupported("fetch without a branch checked out");
    const as = await acting(ctx, name, url);
    const found = await github(() => S.github.fetch(repo, url, branch, as));
    if (found.sha) await write_own(py.path.join(repo.gitdir, "refs", "remotes", name, branch), found.sha + "\n");
    await write_own(py.path.join(repo.gitdir, "FETCH_HEAD"), found.sha ? `${found.sha}\t\tbranch '${branch}' of ${url}\n` : "");
    return { status: 0 };
  };

  /** `git push` (to what the branch follows) and `git push -u <remote> HEAD:refs/heads/<branch>`. */
  commands.push = async (ctx, args) => {
    let track = false;
    const named = [];
    for (const a of args) { if (a === "-u" || a === "--set-upstream") track = true; else if (a.startsWith("-")) throw new Unsupported(`push ${a}`); else named.push(a); }
    const repo = ctx.repo, head = await head_of(repo);
    if (!head.oid || !head.ref) throw new Fatal("error: src refspec HEAD does not match any\nerror: failed to push some refs");
    let remote, branch;
    if (!named.length) {
      const follows = await upstream_of(repo, "").catch((e) => { if (e instanceof Fatal) throw new Fatal(`fatal: The current branch ${branch_of(head)} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream origin ${branch_of(head)}\n`); throw e; });
      [remote, branch] = [follows.remote, follows.branch];
    } else {
      const m = /^(?:HEAD|@|([^:]+)):(?:refs\/heads\/)?(.+)$/.exec(named[1] || `HEAD:${branch_of(head)}`);
      if (named.length > 2 || !m || (m[1] && m[1] !== branch_of(head))) throw new Unsupported(`push ${args.join(" ")}`);
      [remote, branch] = [named[0], m[2]];
    }
    const url = await remote_url(ctx, remote);
    const as = await acting(ctx, remote, url);
    const done = await github(() => S.github.push(repo, url, branch, head.oid, as));
    if (done.rejected) {
      throw new Fatal(`To ${url}\n ! [rejected]        ${branch_of(head)} -> ${branch} (${done.rejected})\nerror: failed to push some refs to '${url}'\nhint: Updates were rejected because the remote contains work that you do not\nhint: have locally. Integrate the remote changes (e.g. 'git pull ...') before pushing again.`, 1);
    }
    await write_own(py.path.join(repo.gitdir, "refs", "remotes", remote, branch), head.oid + "\n");
    if (track) { await config_set(repo, `branch.${branch_of(head)}.remote`, remote); await config_set(repo, `branch.${branch_of(head)}.merge`, `refs/heads/${branch}`); }
    return { status: 0, stderr: `To ${url}\n   ${branch_of(head)} -> ${branch}\n` };
  };

  // ---------------------------------------------------------------- running a command
  const READS = new Set(["rev-parse", "rev-list", "cat-file", "show", "check-ignore", "ls-files", "diff", "status", "log", "merge-base", "ls-tree"]);
  // What talks to GitHub does not wait its turn, nor make others wait: it reads objects and adds objects, which no
  // other command minds, and names where the remote stands at its end (a status asked meanwhile is answered).
  const ELSEWHERE = new Set(["fetch", "push", "ls-remote"]);
  let turn = Promise.resolve();

  const execute = async (directory, args) => {
    const given = [];
    args = args.map(String);
    while (args.length) {
      if (args[0] === "-c" && args.length > 1) { const cut = args[1].indexOf("="); given.push(cut < 0 ? [args[1], "true"] : [args[1].slice(0, cut), args[1].slice(cut + 1)]); args = args.slice(2); }
      else if (args[0] === "--no-pager" || args[0] === "--no-optional-locks") args = args.slice(1);
      else break;
    }
    const command = args[0], rest = args.slice(1);
    if (!command || !Object.hasOwn(commands, command)) throw new Unsupported(String(command || ""));
    const cwd = py.path.normpath(String(directory));
    if (!(await fs.isdir(cwd))) throw new Fatal(`fatal: cannot change to '${directory}': No such file or directory`);
    const repo = await git.repo(cwd);
    if (!repo && command !== "init") throw new Fatal(NOT_A_REPOSITORY);
    fresh();
    const key = READS.has(command) || (command === "config" && rest.filter((a) => !a.startsWith("-")).length < 2) ? JSON.stringify([cwd, given, args]) : null;
    if (key && KEPT.answers.has(key)) return KEPT.answers.get(key);
    const answer = await commands[command]({ repo, cwd, given, command }, rest);
    const out = { status: answer.status || 0, stdout: answer.stdout || "", stderr: answer.stderr || "" };
    fresh();
    if (key) KEPT.answers.set(key, out);
    return out;
  };

  /** Run git in a folder, as the tool runs it: {status (git's exit status), stdout, stderr}. One command at a time. */
  git.exec = (directory, ...args) => {
    const run = async () => {
      try { return await execute(directory, args); }
      catch (e) {
        if (e instanceof Fatal) return { status: e.status, stdout: e.stdout || "", stderr: e.message ? e.message + "\n" : "" };
        if (e instanceof Unsupported) return { status: 129, stdout: "", stderr: e.message };
        if (e instanceof Missing) return { status: 128, stdout: "", stderr: e.message + "\n" };
        if (e instanceof S.OSError) return { status: 128, stdout: "", stderr: `fatal: ${e.message}\n` };
        throw e;
      }
    };
    if (ELSEWHERE.has(String(args.find((a, i) => !String(a).startsWith("-") && args[i - 1] !== "-c")))) return run();
    const mine = turn.then(run, run);
    turn = mine.catch(() => {});
    return mine;
  };
  /** Python's deck.git(directory, *arguments): [it worked, what it printed; when it failed, its error]. */
  git.run = async (directory, ...args) => {
    const done = await git.exec(directory, ...args);
    return [done.status === 0, done.status === 0 ? done.stdout : done.stderr];
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over (asked for, each answers "git: '<what>' is not supported in the browser"): pull, clone, revert,
// diff-tree, stash; of the commands
// that are here, every option the tool does not pass (log without --format, commit without --quiet and -m, status
// without --porcelain, diff other than --cached --quiet, show of anything but <commit>:<file>, …).
