// All file access happens here, off the main thread.
import { createStore } from './fs-core.js';

const storeP = createStore();

// One operation at a time: OPFS sync access handles are exclusive per file.
let chain = Promise.resolve();
onmessage = (e) => {
  const { id, op, args } = e.data;
  chain = chain.then(async () => {
    try {
      const store = await storeP;
      const result = op === 'kind' ? store.kind : await store.ops[op](...args);
      postMessage({ id, result }, result instanceof ArrayBuffer ? [result] : []);
    } catch (err) {
      postMessage({ id, error: `${err.name}: ${err.message}`, name: err.name });
    }
  });
};
