// File storage. Uses the Origin Private File System where the browser allows it; where
// it does not (some embedded viewers), falls back to IndexedDB and finally to memory.
// The same code runs in the storage worker and, if workers are unavailable, on the page.
const split = (p) => p.split('/').filter(Boolean);
const toBytes = (data) => (typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data));
function notFound(path) {
  const e = new Error('No such file: ' + path);
  e.name = 'NotFoundError';
  return e;
}

function opfsOps(rootDir) {
  async function dirHandle(parts, create) {
    let d = rootDir;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create });
    return d;
  }
  async function fileHandle(path, create) {
    const parts = split(path);
    const name = parts.pop();
    return (await dirHandle(parts, create)).getFileHandle(name, { create });
  }
  async function walkDir(dir, prefix, out) {
    for await (const [name, handle] of dir.entries()) {
      const p = prefix ? `${prefix}/${name}` : name;
      if (handle.kind === 'directory') await walkDir(handle, p, out);
      else {
        const f = await handle.getFile();
        out.push({ path: p, size: f.size, mtime: f.lastModified });
      }
    }
    return out;
  }
  return {
    async read(path) { return (await (await fileHandle(path, false)).getFile()).arrayBuffer(); },
    async readText(path) { return (await (await fileHandle(path, false)).getFile()).text(); },
    async write(path, data) {
      const bytes = toBytes(data);
      const handle = await fileHandle(path, true);
      if (handle.createSyncAccessHandle) {
        const a = await handle.createSyncAccessHandle();
        try { a.truncate(0); a.write(bytes, { at: 0 }); a.flush(); } finally { a.close(); }
      } else {
        const w = await handle.createWritable();
        await w.write(bytes);
        await w.close();
      }
    },
    async exists(path) {
      const parts = split(path);
      const name = parts.pop();
      try {
        const d = await dirHandle(parts, false);
        try { await d.getFileHandle(name); } catch { await d.getDirectoryHandle(name); }
        return true;
      } catch { return false; }
    },
    async remove(path) {
      const parts = split(path);
      const name = parts.pop();
      try { await (await dirHandle(parts, false)).removeEntry(name, { recursive: true }); } catch (e) {
        if (e.name !== 'NotFoundError') throw e;
      }
    },
    async walk(path) {
      try { return await walkDir(await dirHandle(split(path), false), '', []); } catch (e) {
        if (e.name === 'NotFoundError') return [];
        throw e;
      }
    },
  };
}

const request = (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
async function openDb() {
  const r = indexedDB.open('slide-editor-files', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('files');
  const db = await request(r);
  const all = [];
  await new Promise((ok, fail) => {
    const c = db.transaction('files').objectStore('files').openCursor();
    c.onsuccess = () => { const cur = c.result; if (!cur) { ok(); return; } all.push([cur.key, cur.value]); cur.continue(); };
    c.onerror = () => fail(c.error);
  });
  return { db, all };
}

// Whole store held in memory, written through to IndexedDB when there is one.
function kvOps(mem, db) {
  const key = (p) => split(p).join('/');
  const persist = (fn) => (db ? request(fn(db.transaction('files', 'readwrite').objectStore('files'))).catch(() => {}) : null);
  const under = (p) => [...mem.keys()].filter((k) => k === p || k.startsWith(p + '/'));
  return {
    async read(path) {
      const v = mem.get(key(path));
      if (!v) throw notFound(path);
      return v.bytes.slice().buffer;
    },
    async readText(path) {
      const v = mem.get(key(path));
      if (!v) throw notFound(path);
      return new TextDecoder().decode(v.bytes);
    },
    async write(path, data) {
      const v = { bytes: toBytes(data).slice(), mtime: Date.now() };
      mem.set(key(path), v);
      await persist((s) => s.put(v, key(path)));
    },
    async exists(path) { return under(key(path)).length > 0; },
    async remove(path) {
      for (const k of under(key(path))) { mem.delete(k); await persist((s) => s.delete(k)); }
    },
    async walk(path) {
      const prefix = key(path) + '/';
      return [...mem.entries()].filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => ({ path: k.slice(prefix.length), size: v.bytes.length, mtime: v.mtime }));
    },
  };
}

// Returns { kind: 'opfs' | 'indexeddb' | 'memory', ops }.
export async function createStore() {
  try {
    const rootDir = await navigator.storage.getDirectory();
    return { kind: 'opfs', ops: opfsOps(rootDir) };
  } catch { /* not allowed here */ }
  const mem = new Map();
  let db = null;
  try {
    const opened = await openDb();
    db = opened.db;
    for (const [k, v] of opened.all) mem.set(k, v);
  } catch { db = null; }
  return { kind: db ? 'indexeddb' : 'memory', ops: kvOps(mem, db) };
}
