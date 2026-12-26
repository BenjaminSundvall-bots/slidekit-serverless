// Project registry and the on-disk deck format.
//
//   deck.json                 { format, title, width, height, slides: [id, ...] }
//   theme.css                 shared by every slide
//   slides/<id>/slide.html    one self-contained page per slide
//   slides/<id>/thumb.jpg     low-resolution thumbnail
//   slides/<id>/assets/...    images etc. used by that slide
import { fs } from './fs.js';
import { uid, escapeHtml } from './util.js';

const REG = 'meta/registry.json';
export const root = (pid) => `projects/${pid}`;
export const slideDir = (pid, sid) => `${root(pid)}/slides/${sid}`;

export async function listProjects() {
  try { return JSON.parse(await fs.readText(REG)); } catch { return []; }
}
const saveRegistry = (list) => fs.write(REG, JSON.stringify(list, null, 2));

export async function getProject(id) {
  return (await listProjects()).find((p) => p.id === id) || null;
}

export async function updateProject(id, patch) {
  const list = await listProjects();
  const p = list.find((x) => x.id === id);
  if (p) { Object.assign(p, patch); await saveRegistry(list); }
  return p;
}

export async function registerProject(name, extra = {}) {
  const list = await listProjects();
  const p = { id: 'p-' + uid(8), name, created: Date.now(), ...extra };
  list.push(p);
  await saveRegistry(list);
  return p;
}

export async function deleteProject(id) {
  await fs.remove(root(id));
  await fs.remove(`meta/${id}.sync.json`);
  await saveRegistry((await listProjects()).filter((p) => p.id !== id));
}

export async function loadDeck(pid) {
  const deck = JSON.parse(await fs.readText(`${root(pid)}/deck.json`));
  deck.width = deck.width || 1280;
  deck.height = deck.height || 720;
  deck.slides = Array.isArray(deck.slides) ? deck.slides : [];
  return deck;
}
export const hasDeck = (pid) => fs.exists(`${root(pid)}/deck.json`);
export const saveDeck = (pid, deck) => fs.write(`${root(pid)}/deck.json`, JSON.stringify(deck, null, 2) + '\n');

export const readSlide = (pid, sid) => fs.readText(`${slideDir(pid, sid)}/slide.html`);
export const writeSlide = (pid, sid, html) => fs.write(`${slideDir(pid, sid)}/slide.html`, html);

export async function addSlide(pid, deck, index, html) {
  const sid = 's-' + uid(6);
  await writeSlide(pid, sid, html);
  deck.slides.splice(index, 0, sid);
  await saveDeck(pid, deck);
  return sid;
}

export async function duplicateSlide(pid, deck, sid) {
  const copy = 's-' + uid(6);
  const from = slideDir(pid, sid);
  for (const f of await fs.walk(from)) await fs.write(`${slideDir(pid, copy)}/${f.path}`, await fs.read(`${from}/${f.path}`));
  deck.slides.splice(deck.slides.indexOf(sid) + 1, 0, copy);
  await saveDeck(pid, deck);
  return copy;
}

export async function deleteSlide(pid, deck, sid) {
  await fs.remove(slideDir(pid, sid));
  deck.slides = deck.slides.filter((s) => s !== sid);
  await saveDeck(pid, deck);
}

// ---------- templates ----------

export const slidePage = (body, { title = 'Slide', css = '' } = {}) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="../../theme.css">
<style>
${css}
</style>
</head>
<body>
${body}
</body>
</html>
`;

export const blankSlide = () => slidePage(
  '<h2 style="position: absolute; left: 80px; top: 60px; width: 1120px;">New slide</h2>');

export const embedSlide = (url) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Embedded page</title>
<meta name="slide-embed" content="${escapeHtml(url)}">
<style>html, body { margin: 0; height: 100%; } iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; }</style>
</head>
<body>
<iframe src="${escapeHtml(url)}"></iframe>
</body>
</html>
`;

const THEME = `:root {
  --bg: #0f172a;
  --fg: #f8fafc;
  --accent: #38bdf8;
  --muted: #94a3b8;
}
html, body { margin: 0; width: 1280px; height: 720px; overflow: hidden; }
body {
  position: relative;
  background: var(--bg);
  color: var(--fg);
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  font-size: 28px;
  line-height: 1.35;
}
h1 { font-size: 72px; line-height: 1.1; margin: 0; font-weight: 700; letter-spacing: -0.02em; }
h2 { font-size: 48px; line-height: 1.15; margin: 0; font-weight: 650; }
p, ul { margin: 0; }
li { margin: 0.3em 0; }
.accent { color: var(--accent); }
.muted { color: var(--muted); }
button {
  font: inherit; padding: 12px 28px; border-radius: 12px; cursor: pointer;
  border: 2px solid var(--accent); background: transparent; color: var(--fg);
}
button:hover, button.on { background: var(--accent); color: #0f172a; }
`;

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><circle cx="100" cy="100" r="90" fill="#38bdf8"/><path d="M60 105l28 28 54-62" fill="none" stroke="#0f172a" stroke-width="18" stroke-linecap="round" stroke-linejoin="round"/></svg>
`;

const SAMPLE = [
  {
    html: (title) => slidePage(`<div style="position: absolute; left: 80px; top: 250px; width: 120px; height: 8px; background: var(--accent); border-radius: 4px;"></div>
<h1 style="position: absolute; left: 80px; top: 280px; width: 1000px;">${escapeHtml(title)}</h1>
<p class="muted" style="position: absolute; left: 80px; top: 380px; width: 900px;">Click to select, drag to move, double-click to edit text.</p>`, { title: 'Title' }),
  },
  {
    files: { 'assets/logo.svg': LOGO },
    html: () => slidePage(`<h2 style="position: absolute; left: 80px; top: 60px; width: 1120px;">Plain HTML and CSS</h2>
<ul style="position: absolute; left: 80px; top: 170px; width: 700px;">
<li>Each slide is its own <span class="accent">slide.html</span></li>
<li>Styles come from a shared <span class="accent">theme.css</span></li>
<li>Images live in the slide's <span class="accent">assets</span> folder</li>
</ul>
<img src="assets/logo.svg" alt="" style="position: absolute; left: 900px; top: 220px; width: 260px;">`, { title: 'Content' }),
  },
  {
    html: () => slidePage(`<h2 style="position: absolute; left: 80px; top: 60px; width: 1120px;">Slides can run code</h2>
<p class="muted" style="position: absolute; left: 80px; top: 140px; width: 1120px;">Press Run, then pick an answer. The next slide reacts to it.</p>
<div id="choices" style="position: absolute; left: 80px; top: 230px; width: 520px; display: flex; flex-direction: column; gap: 20px;">
<button data-v="Tea">Tea</button>
<button data-v="Coffee">Coffee</button>
<button data-v="Water">Water</button>
</div>
<canvas id="chart" width="480" height="360" style="position: absolute; left: 720px; top: 230px; width: 480px; height: 360px;"></canvas>
<script>
(() => {
  const buttons = [...document.querySelectorAll('#choices button')];
  const mark = () => buttons.forEach((b) => b.classList.toggle('on', deck.get('drink') === b.dataset.v));
  buttons.forEach((b) => b.addEventListener('click', () => { deck.set('drink', b.dataset.v); mark(); }));
  mark();

  const c = document.getElementById('chart').getContext('2d');
  const data = [0.45, 0.8, 0.6, 0.95, 0.7];
  data.forEach((v, i) => {
    c.fillStyle = i === 3 ? '#38bdf8' : '#334155';
    c.fillRect(20 + i * 92, 340 - v * 320, 68, v * 320);
  });
})();
</script>`, { title: 'Code' }),
  },
  {
    html: () => slidePage(`<h2 style="position: absolute; left: 80px; top: 60px; width: 1120px;">Shared between slides</h2>
<p id="result" style="position: absolute; left: 80px; top: 260px; width: 1120px; font-size: 56px;"></p>
<script>
(() => {
  const show = () => {
    const drink = deck.get('drink');
    document.getElementById('result').innerHTML = drink
      ? 'You chose <span class="accent">' + drink + '</span>.'
      : '<span class="muted">No choice made on the previous slide yet.</span>';
  };
  deck.onChange(show);
  show();
})();
</script>`, { title: 'Result' }),
  },
];

// Writes a new deck into an existing (possibly empty) project folder.
export async function initDeck(pid, title, { sample = true } = {}) {
  const deck = { format: 1, title, width: 1280, height: 720, slides: [] };
  await fs.write(`${root(pid)}/theme.css`, THEME);
  for (const s of sample ? SAMPLE : [{ html: () => blankSlide() }]) {
    const sid = 's-' + uid(6);
    await writeSlide(pid, sid, s.html(title));
    for (const [name, data] of Object.entries(s.files || {})) await fs.write(`${slideDir(pid, sid)}/${name}`, data);
    deck.slides.push(sid);
  }
  await saveDeck(pid, deck);
  return deck;
}

export async function createProject(name) {
  const p = await registerProject(name);
  await initDeck(p.id, name);
  return p;
}
