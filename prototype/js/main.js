import { openHome } from './home.js';
import { openEditor } from './editor.js';
import { toast } from './util.js';

const app = document.getElementById('app');
let teardown = null;
let current;
let routing = Promise.resolve();

// A deck is addressed as #p-xxxxxxxx; no hash means the project list.
const fromHash = () => (/^#(p-\w+)$/.exec(location.hash) || [])[1] || null;

async function show(pid) {
  if (teardown) { await teardown(); teardown = null; }
  try {
    if (pid) teardown = await openEditor(app, pid, () => go(null));
    else await openHome(app, go);
  } catch (e) {
    console.error(e);
    toast(e.message, 'error');
    if (pid) go(null);
  }
}

function go(pid) {
  if (pid === current) return;
  current = pid;
  try { if (fromHash() !== pid) location.hash = pid || ''; } catch { /* hash not available here */ }
  routing = routing.then(() => show(pid));
}

window.addEventListener('hashchange', () => go(fromHash()));
go(fromHash());

// Ask the browser not to clear our files automatically, and enable offline use.
try { navigator.storage.persist().catch(() => {}); } catch { /* not supported */ }
try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch { /* not allowed here */ }
// Warm up the download permission when running as a Claude artifact.
try { if (window.claude && window.claude.use) window.claude.use('downloads'); } catch { /* not there */ }
