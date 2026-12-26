// Main-thread client for file storage. Normally talks to the storage worker; if a worker
// cannot be started here, the same storage code runs on the page instead.
import { createStore } from './fs-core.js';

async function connect() {
  try {
    const worker = new Worker(new URL('./fs-worker.js', import.meta.url), { type: 'module' });
    const pending = new Map();
    let seq = 0;
    worker.onmessage = (e) => {
      const { id, result, error, name } = e.data;
      const p = pending.get(id);
      pending.delete(id);
      if (error) { const err = new Error(error); err.name = name; p.reject(err); } else p.resolve(result);
    };
    const call = (op, ...args) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      worker.postMessage({ id, op, args });
    });
    const kind = await new Promise((ok, fail) => {
      worker.onerror = () => fail(new Error('worker failed to start'));
      setTimeout(() => fail(new Error('worker did not answer')), 5000);
      call('kind').then(ok, fail);
    });
    worker.onerror = null;
    return { call, kind, where: 'worker' };
  } catch (e) {
    console.warn('Storage worker unavailable, using the page thread:', e.message);
    const store = await createStore();
    let chain = Promise.resolve();
    const call = (op, ...args) => {
      const p = chain.then(() => (op === 'kind' ? store.kind : store.ops[op](...args)));
      chain = p.catch(() => {});
      return p;
    };
    return { call, kind: store.kind, where: 'page' };
  }
}

const conn = connect();
const call = async (op, ...args) => (await conn).call(op, ...args);
const writeListeners = new Set();
const changed = (path) => writeListeners.forEach((fn) => fn(path));

export const fs = {
  read: async (path) => new Uint8Array(await call('read', path)),
  readText: (path) => call('readText', path),
  write: async (path, data) => { await call('write', path, data); changed(path); },
  exists: (path) => call('exists', path),
  remove: async (path) => { await call('remove', path); changed(path); },
  walk: (path) => call('walk', path),
  onChange: (fn) => { writeListeners.add(fn); return () => writeListeners.delete(fn); },
  // { kind: 'opfs' | 'indexeddb' | 'memory', where: 'worker' | 'page' }
  info: async () => { const c = await conn; return { kind: c.kind, where: c.where }; },
};
