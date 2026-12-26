// The files, as the backend sees them: one tree of "/"-separated paths, each top folder kept by a store.
//   /tool    the tool's own files (app/, format/, templates/, the example slides and presentations, vendor/):
//            read only, fetched from where the tool is hosted (HttpStore; build.js lists them)
//   /lib     the libraries, one folder each: the person's slides and presentations, in the browser's own storage
//   /config  the person's settings (what ~/.config/slide-deck/ was)
//   /data    what the tool keeps for itself (what ~/.local/share/slide-deck/ was)
// A store keeps files by a path relative to its top folder. The browser's stores are the origin's private file
// system (OpfsStore) and, where that cannot be written from a service worker, IndexedDB (IdbStore); MemoryStore is
// the last resort and what checks use. tests/server/ has a store over real folders for Node.
// Every function here is async and named after what Python called: S.fs.read_text(path), S.fs.isdir(path) …
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  const fs = S.fs = { mounts: [], generation: 0 };
  const parts_of = (path) => path.split("/").filter((p) => p && p !== ".");

  // ---------------------------------------------------------------- stores
  // A store: get(rel) → {data: Uint8Array | Blob, mtime} | null · put(rel, bytes) · del(rel) (a file or a tree) ·
  // list(rel) → [{name, dir}] | null (not a folder) · stat(rel) → {dir, size, mtime} | null · mkdir(rel).

  class MemoryStore {
    constructor() { this.files = new Map(); this.dirs = new Set([""]); }
    async get(rel) { return this.files.get(rel) || null; }
    async mkdir(rel) { const p = parts_of(rel); for (let i = 1; i <= p.length; i++) this.dirs.add(p.slice(0, i).join("/")); }
    async put(rel, bytes) { await this.mkdir(py.path.dirname(rel)); this.files.set(rel, { data: bytes, mtime: py.time() }); }
    async del(rel) {
      this.files.delete(rel); this.dirs.delete(rel);
      for (const key of [...this.files.keys()]) if (key.startsWith(rel + "/")) this.files.delete(key);
      for (const key of [...this.dirs]) if (key.startsWith(rel + "/")) this.dirs.delete(key);
    }
    async stat(rel) {
      if (this.dirs.has(rel)) return { dir: true, size: 0, mtime: 0 };
      const file = this.files.get(rel);
      return file ? { dir: false, size: file.data.size === undefined ? file.data.length : file.data.size, mtime: file.mtime } : null;
    }
    async list(rel) {
      if (!this.dirs.has(rel)) return null;
      const under = rel ? rel + "/" : "", out = new Map();
      for (const key of this.dirs) if (key && key.startsWith(under) && !key.slice(under.length).includes("/")) out.set(key.slice(under.length), true);
      for (const key of this.files.keys()) if (key.startsWith(under) && !key.slice(under.length).includes("/")) out.set(key.slice(under.length), false);
      return [...out].map(([name, dir]) => ({ name, dir }));
    }
  }

  // The origin's private file system, through the calls a service worker has (no sync handles there).
  // Each call to it takes milliseconds, and a folder is found by walking down from the top, one call a level: the
  // folders' handles are kept (`dirs`, by path) once found, and forgotten when the folder or one above it is removed.
  class OpfsStore {
    constructor(top) { this.top = top; this.dirs = new Map(); }
    static async usable() {
      try {
        if (!root.navigator || !navigator.storage || !navigator.storage.getDirectory) return false;
        const dir = await navigator.storage.getDirectory();
        const probe = await dir.getFileHandle(".probe", { create: true });
        if (!probe.createWritable) return false;
        const out = await probe.createWritable(); await out.write(new Uint8Array([1])); await out.close();
        await dir.removeEntry(".probe");
        return true;
      } catch (e) { return false; }
    }
    async dir(parts, create) {
      const key = parts.join("/"), kept = this.dirs.get(key);
      if (kept) return kept;
      let at;
      if (parts.length) at = await (await this.dir(parts.slice(0, -1), create)).getDirectoryHandle(parts[parts.length - 1], { create: !!create });
      else {
        at = await navigator.storage.getDirectory();
        for (const part of parts_of(this.top)) at = await at.getDirectoryHandle(part, { create: !!create });
      }
      this.dirs.set(key, at);
      return at;
    }
    async handle(rel, create) {
      const p = parts_of(rel);
      return (await this.dir(p.slice(0, -1), create)).getFileHandle(p[p.length - 1], { create: !!create });
    }
    async get(rel) {
      try { const file = await (await this.handle(rel)).getFile(); return { data: file, mtime: file.lastModified / 1000 }; }
      catch (e) { return null; }
    }
    async mkdir(rel) { await this.dir(parts_of(rel), true); }
    async put(rel, bytes) {
      const out = await (await this.handle(rel, true)).createWritable();
      await out.write(bytes); await out.close();
    }
    async del(rel) {
      const p = parts_of(rel);
      try { await (await this.dir(p.slice(0, -1))).removeEntry(p[p.length - 1], { recursive: true }); } catch (e) { /* not there */ }
      const gone = p.join("/");
      for (const key of [...this.dirs.keys()]) if (key === gone || key.startsWith(gone + "/")) this.dirs.delete(key);
    }
    async stat(rel) {
      const p = parts_of(rel);
      if (!p.length) { await this.dir(p, true); return { dir: true, size: 0, mtime: 0 }; }
      if (this.dirs.has(p.join("/"))) return { dir: true, size: 0, mtime: 0 };
      // A file is asked for first: the browser's answer says whether nothing is there (NotFoundError) or a folder is.
      let parent;
      try { parent = await this.dir(p.slice(0, -1)); } catch (e) { return null; }
      try { const file = await (await parent.getFileHandle(p[p.length - 1])).getFile(); return { dir: false, size: file.size, mtime: file.lastModified / 1000 }; }
      catch (e) { if (e && e.name === "NotFoundError") return null; }
      try { await this.dir(p); return { dir: true, size: 0, mtime: 0 }; } catch (e) { return null; }
    }
    async list(rel) {
      let dir;
      try { dir = await this.dir(parts_of(rel), !parts_of(rel).length); } catch (e) { return null; }
      const out = [];
      for await (const [name, handle] of dir.entries()) out.push({ name, dir: handle.kind === "directory" });
      return out;
    }
  }

  // IndexedDB: one record per file or folder, keyed by its path. For browsers whose service worker cannot write the
  // private file system. Folders are records too, so an empty one is kept.
  class IdbStore {
    constructor(name) { this.name = name; this.db = null; }
    open() {
      if (!this.db) this.db = new Promise((done, fail) => {
        const ask = indexedDB.open(this.name, 1);
        ask.onupgradeneeded = () => ask.result.createObjectStore("files");
        ask.onsuccess = () => done(ask.result);
        ask.onerror = () => fail(new S.OSError("the browser's storage could not be opened"));
      });
      return this.db;
    }
    async run(mode, work) {
      const db = await this.open();
      return new Promise((done, fail) => {
        const tx = db.transaction("files", mode), result = work(tx.objectStore("files"));
        tx.oncomplete = () => done(result && "result" in result ? result.result : undefined);
        tx.onerror = tx.onabort = () => fail(new S.OSError("the browser's storage refused: " + (tx.error && tx.error.message || "")));
      });
    }
    async get(rel) { const rec = await this.run("readonly", (s) => s.get(rel)); return rec && !rec.dir ? { data: rec.data, mtime: rec.mtime } : null; }
    async mkdir(rel) {
      const p = parts_of(rel);
      await this.run("readwrite", (s) => { for (let i = 1; i <= p.length; i++) { const key = p.slice(0, i).join("/"); const ask = s.get(key); ask.onsuccess = () => { if (!ask.result) s.put({ dir: true }, key); }; } });
    }
    async put(rel, bytes) {
      await this.mkdir(py.path.dirname(rel));
      await this.run("readwrite", (s) => s.put({ data: bytes, mtime: py.time(), size: bytes.size === undefined ? bytes.length : bytes.size }, rel));
    }
    async del(rel) { await this.run("readwrite", (s) => { s.delete(rel); s.delete(IDBKeyRange.bound(rel + "/", rel + "/\uffff")); }); }
    async stat(rel) {
      if (rel === "") return { dir: true, size: 0, mtime: 0 };
      const rec = await this.run("readonly", (s) => s.get(rel));
      return rec ? { dir: !!rec.dir, size: rec.size || 0, mtime: rec.mtime || 0 } : null;
    }
    async list(rel) {
      const here = await this.stat(rel);
      if (!here || !here.dir) return null;
      const under = rel ? rel + "/" : "", out = [];
      await this.run("readonly", (s) => {
        const walk = s.openCursor(under ? IDBKeyRange.bound(under, under + "\uffff") : undefined);
        walk.onsuccess = () => {
          const at = walk.result;
          if (!at) return;
          const name = at.key.slice(under.length);
          if (name && !name.includes("/")) out.push({ name, dir: !!at.value.dir });
          at.continue();
        };
      });
      return out;
    }
  }

  // The tool's own files, read only: fetched from `base` (the address the tool is hosted at); `files` maps each
  // path to its size (build.js). What was fetched is kept for as long as this worker lives.
  class HttpStore {
    constructor(base, files, stamp, fetcher) {
      this.base = base; this.files = files; this.stamp = stamp || 0; this.fetcher = fetcher || ((url) => fetch(url));
      this.kept = new Map(); this.dirs = new Set([""]);
      for (const path of Object.keys(files)) { const p = path.split("/"); for (let i = 1; i < p.length; i++) this.dirs.add(p.slice(0, i).join("/")); }
    }
    async get(rel) {
      if (!(rel in this.files)) return null;
      if (!this.kept.has(rel)) {
        const answer = await this.fetcher(this.base + rel.split("/").map(encodeURIComponent).join("/"));
        if (!answer.ok) return null;
        const data = new Uint8Array(await answer.arrayBuffer());
        if (data.length > 2 * 1024 * 1024) return { data, mtime: this.stamp };  // (a large file is not kept twice)
        this.kept.set(rel, data);
      }
      return { data: this.kept.get(rel), mtime: this.stamp };
    }
    refuse() { throw Object.assign(new S.OSError("the tool's own files are read only"), { code: "EROFS" }); }
    async put() { this.refuse(); }
    async del() { this.refuse(); }
    async mkdir() { this.refuse(); }
    async stat(rel) { return this.dirs.has(rel) ? { dir: true, size: 0, mtime: this.stamp } : rel in this.files ? { dir: false, size: this.files[rel], mtime: this.stamp } : null; }
    async list(rel) {
      if (!this.dirs.has(rel)) return null;
      const under = rel ? rel + "/" : "", out = new Map();
      for (const key of this.dirs) if (key && key.startsWith(under) && !key.slice(under.length).includes("/")) out.set(key.slice(under.length), true);
      for (const key of Object.keys(this.files)) if (key.startsWith(under) && !key.slice(under.length).includes("/")) out.set(key.slice(under.length), false);
      return [...out].map(([name, dir]) => ({ name, dir }));
    }
  }
  Object.assign(fs, { MemoryStore, OpfsStore, IdbStore, HttpStore });

  // ---------------------------------------------------------------- the tree
  /** Put a store at a top folder ("/lib"). Later mounts of the same folder replace earlier ones. */
  fs.mount = (at, store) => { fs.mounts = fs.mounts.filter((m) => m.at !== at).concat({ at, store }).sort((a, b) => b.at.length - a.at.length); };
  const find = (path) => {
    const clean = py.path.normpath("/" + path);
    for (const m of fs.mounts) if (clean === m.at || clean.startsWith(m.at + "/")) return [m.store, clean.slice(m.at.length + 1), clean];
    return [null, "", clean];
  };
  const tops = () => fs.mounts.map((m) => m.at.slice(1));
  const changed = () => { fs.generation += 1; };
  const as_bytes = async (data) => data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());

  fs.stat = async (path) => {
    const [store, rel, clean] = find(path);
    if (!store) { if (clean === "/") return { dir: true, size: 0, mtime: 0 }; throw S.not_found(path); }
    const found = await store.stat(rel);
    if (!found) throw S.not_found(path);
    return found;
  };
  const stat_or_null = async (path) => { try { return await fs.stat(path); } catch (e) { if (e instanceof S.OSError) return null; throw e; } };
  fs.exists = async (path) => !!(await stat_or_null(path));
  fs.isfile = async (path) => { const s = await stat_or_null(path); return !!s && !s.dir; };
  fs.isdir = async (path) => { const s = await stat_or_null(path); return !!s && s.dir; };
  fs.getmtime = async (path) => (await fs.stat(path)).mtime;
  fs.getsize = async (path) => (await fs.stat(path)).size;

  /** The file's bytes. OSError when it is not there. */
  fs.read = async (path) => {
    const [store, rel] = find(path);
    // (The browser's file system hands out a file that can no longer be read once it is written again: a read
    // that meets a save asks for the file once more.)
    for (let attempt = 0; ; attempt++) {
      const found = store && await store.get(rel);
      if (!found) throw S.not_found(path);
      try { return await as_bytes(found.data); }
      catch (e) { if (e instanceof S.PyError || attempt >= 4) throw e; await py.sleep(0.01 * (attempt + 1)); }
    }
  };
  /** The file as a Blob, for an answer that sends a large file or a part of it without reading it all. */
  fs.blob = async (path) => {
    const [store, rel] = find(path), found = store && await store.get(rel);
    if (!found) throw S.not_found(path);
    return found.data instanceof Uint8Array ? new Blob([found.data]) : found.data;
  };
  /** The file as text. OSError when it is not there, UnicodeError when it is not UTF-8. */
  // (Line ends are made "\n", as Python's text mode did: a file written on Windows reads the same.)
  fs.read_text = async (path) => py.text(await fs.read(path)).replace(/\r\n?/g, "\n");
  /** Write a file (text, bytes or a Blob), making its folders. `quiet`: fs.generation stays, for a file that
   *  nothing kept in memory is made from (a slide's picture: pictures.js, keep). */
  fs.write = async (path, data, quiet = false) => {
    const [store, rel] = find(path);
    if (!store || !rel) throw new S.OSError(`cannot write ${path}`);
    await store.put(rel, typeof data === "string" ? py.utf8(data) : data);
    if (!quiet) changed();
  };
  fs.makedirs = async (path) => { const [store, rel] = find(path); if (!store) throw new S.OSError(`cannot make ${path}`); if (rel) await store.mkdir(rel); changed(); };
  /** os.listdir: the names in a folder, sorted. OSError when it is not a folder. */
  fs.listdir = async (path) => (await fs.scandir(path)).map((entry) => entry.name);
  /** os.scandir: [{name, is_dir, is_file, path}], sorted by name. */
  fs.scandir = async (path) => {
    const [store, rel, clean] = find(path);
    const found = store ? await store.list(rel) : clean === "/" ? tops().map((name) => ({ name, dir: true })) : null;
    if (!found) throw S.not_found(path);
    return found.sort((a, b) => py.cmp(a.name, b.name)).map((e) => ({ name: e.name, is_dir: e.dir, is_file: !e.dir, path: py.path.join(clean, e.name) }));
  };
  /** os.walk(top), top down, names sorted: [[folder, [folder names], [file names]], …]. [] when top is no folder.
   *  `prune(name, folder)` true leaves a folder out (what Python did by changing the names list in place). */
  fs.walk = async (top, prune) => {
    const out = [], todo = [py.path.normpath(top)];
    while (todo.length) {
      const folder = todo.shift();
      let entries;
      try { entries = await fs.scandir(folder); } catch (e) { continue; }
      const dirs = entries.filter((e) => e.is_dir && !(prune && prune(e.name, folder))).map((e) => e.name);
      out.push([folder, dirs, entries.filter((e) => e.is_file).map((e) => e.name)]);
      todo.unshift(...dirs.map((name) => py.path.join(folder, name)));
    }
    return out;
  };
  /** os.remove: a file. OSError when it is not there. */
  fs.remove = async (path) => {
    const [store, rel] = find(path);
    if (!store || !(await fs.isfile(path))) throw S.not_found(path);
    await store.del(rel); changed();
  };
  /** shutil.rmtree(path, ignore_errors=True): a folder and all in it; nothing when it is not there. */
  fs.rmtree = async (path) => { const [store, rel] = find(path); if (store && rel && await fs.exists(path)) { await store.del(rel); changed(); } };
  /** os.rmdir: an empty folder. OSError when it has something in it. */
  fs.rmdir = async (path) => {
    if ((await fs.listdir(path)).length) throw new S.OSError(`Directory not empty: '${path}'`);
    const [store, rel] = find(path); await store.del(rel); changed();
  };
  fs.copyfile = async (source, target) => { await fs.write(target, await fs.blob(source)); };
  /** shutil.copytree(source, target): OSError when target is there already (unless dirs_exist_ok). */
  fs.copytree = async (source, target, dirs_exist_ok) => {
    if (!dirs_exist_ok && await fs.exists(target)) throw new S.OSError(`File exists: '${target}'`);
    if (!(await fs.isdir(source))) throw S.not_found(source);
    for (const [folder, , files] of await fs.walk(source)) {
      const to = py.path.join(target, py.path.relpath(folder, source) === "." ? "" : py.path.relpath(folder, source));
      await fs.makedirs(to);
      for (const name of files) await fs.copyfile(py.path.join(folder, name), py.path.join(to, name));
    }
  };
  /** os.rename / os.replace / shutil.move: a file or a folder to a new place (a file there is replaced). */
  fs.rename = async (source, target) => {
    const s = await fs.stat(source);
    if (s.dir) { await fs.copytree(source, target, true); await fs.rmtree(source); }
    else { await fs.copyfile(source, target); await fs.remove(source); }
  };
})(typeof self !== "undefined" ? self : globalThis);
