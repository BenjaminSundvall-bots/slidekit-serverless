import { h, toast, askText, askConfirm } from './util.js';
import { fs } from './fs.js';
import * as P from './projects.js';
import * as GH from './github.js';
import { openCloneDialog } from './github-ui.js';

export async function openHome(app, open) {
  const grid = h('div', { class: 'cards' });
  const storage = h('p', { class: 'hint' });
  const urls = [];

  async function refresh() {
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    const projects = await P.listProjects();
    const cards = await Promise.all(projects.map(async (p) => {
      const img = h('img', { alt: '' });
      try {
        const deck = await P.loadDeck(p.id);
        const bytes = await fs.read(`${P.slideDir(p.id, deck.slides[0])}/thumb.jpg`);
        img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
        urls.push(img.src);
      } catch { /* no thumbnail yet */ }
      return h('div', { class: 'card' },
        h('button', { class: 'card-open', onclick: () => open(p.id) }, img,
          h('strong', null, p.name),
          h('small', null, p.github ? `${p.github.owner}/${p.github.repo}` : 'On this device only')),
        h('button', {
          class: 'ghost small', title: 'Remove local copy',
          onclick: async () => {
            const st = await GH.status(p.id).catch(() => null);
            const warn = !st ? 'It only exists on this device.'
              : st.count ? `It has ${st.count} change(s) that are not saved to GitHub.` : 'It is saved on GitHub.';
            if (!(await askConfirm(`Remove "${p.name}" from this device? ${warn}`, 'Remove'))) return;
            await P.deleteProject(p.id);
            refresh();
          },
        }, '🗑'));
    }));
    grid.replaceChildren(...cards);
    if (!cards.length) grid.append(h('p', { class: 'hint' }, 'No decks yet. Create one or add one from GitHub.'));

    const { kind } = await fs.info();
    if (kind === 'memory') {
      storage.textContent = 'This viewer does not allow saving files, so decks last only until the page is closed or reloaded.';
    } else {
      try {
        const persisted = await navigator.storage.persisted();
        const est = await navigator.storage.estimate();
        storage.textContent = `Storage on this device: ${(est.usage / 1048576).toFixed(1)} MB used. `
          + (persisted ? 'Protected from automatic clean-up.' : 'The browser may clear it if space runs low, so keep decks saved to GitHub.');
      } catch { storage.textContent = 'Decks are stored in this browser.'; }
    }
  }

  app.replaceChildren(h('div', { class: 'home' },
    h('header', null, h('h1', null, 'Slide Editor'),
      h('div', { class: 'row' },
        h('button', {
          class: 'primary',
          onclick: async () => {
            const name = await askText('New deck', { label: 'Name of the deck', value: 'My presentation', ok: 'Create' });
            if (!name) return;
            const p = await P.createProject(name);
            open(p.id);
          },
        }, 'New deck'),
        h('button', { onclick: () => openCloneDialog((p) => { toast('Added ' + p.name); open(p.id); }) }, 'Add from GitHub'))),
    grid, storage));
  await refresh();
}
