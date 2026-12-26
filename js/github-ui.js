import { h, openDialog, toast, store, askConfirm } from './util.js';
import * as GH from './github.js';

// Opens GitHub's new-token form with the name, expiry and permissions filled in.
// Which repositories the token covers still has to be chosen on that page.
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
  name: 'Slide Editor',
  description: 'Lets the slide editor read and save decks in the repositories selected below.',
  expires_in: '90',
  contents: 'write',
}).toString();

export const autoBackupOn = () => store.get('auto-backup') !== 'off';

function tokenRow(onChange) {
  const input = h('input', { type: 'password', placeholder: 'github_pat_…', value: GH.getToken(), autocomplete: 'off' });
  return h('div', { class: 'block' },
    h('label', null, 'GitHub token'),
    h('div', { class: 'row' }, input,
      h('button', { onclick: () => { GH.setToken(input.value); toast('Token saved on this device'); onChange && onChange(); } }, 'Save')),
    h('p', { class: 'hint' }, 'Create a fine-grained token: under "Repository access" pick the repositories you want. The "Contents: Read and write" permission is filled in for you. ',
      h('a', { href: TOKEN_URL, target: '_blank', rel: 'noopener' }, 'Create one on GitHub'),
      ' · ', h('a', { href: 'https://github.com/settings/personal-access-tokens', target: '_blank', rel: 'noopener' }, 'Change which repositories it covers')));
}

async function busy(button, fn) {
  const label = button.textContent;
  button.disabled = true;
  try { await fn((done, total) => { button.textContent = `${done} / ${total}`; }); } catch (e) {
    console.error(e);
    toast(e.message, 'error');
  } finally { button.disabled = false; button.textContent = label; }
}

export function openCloneDialog(onDone) {
  const body = h('div');
  let close = () => {};
  const render = async () => {
    const manual = h('input', { placeholder: 'owner/repository' });
    const list = h('div', { class: 'list' }, GH.getToken() ? 'Loading repositories…' : '');
    const clone = (full, btn) => busy(btn, async (progress) => {
      const project = await GH.cloneRepo(full, progress);
      close();
      onDone(project);
    });
    body.replaceChildren(tokenRow(render),
      h('div', { class: 'block' }, h('label', null, 'Repository'),
        h('div', { class: 'row' }, manual, h('button', { class: 'primary', onclick: (e) => clone(manual.value, e.target) }, 'Add'))),
      list);
    if (!GH.getToken()) return;
    try {
      const repos = await GH.listRepos();
      list.replaceChildren(...repos.map((r) => h('div', { class: 'item' },
        h('span', null, r.full, r.private ? h('small', null, ' private') : null),
        h('button', { onclick: (e) => clone(r.full, e.target) }, 'Add'))));
      if (!repos.length) list.textContent = 'No repositories found for this token.';
    } catch (e) { list.textContent = e.message; }
  };
  ({ close } = openDialog('Add project from GitHub', body));
  render();
}

// hooks: { beforeSync(): Promise, afterPull(): Promise, onChanged() }
export function openSyncDialog(pid, hooks) {
  const body = h('div');
  const render = async () => {
    await hooks.beforeSync();
    const st = GH.getToken() || (await GH.loadSync(pid)) ? await GH.status(pid) : null;
    const parts = [tokenRow(render)];

    if (!st) {
      const repo = h('input', { placeholder: 'owner/repository' });
      parts.push(h('div', { class: 'block' }, h('label', null, 'Connect this deck to a repository'),
        h('div', { class: 'row' }, repo, h('button', {
          class: 'primary',
          onclick: (e) => busy(e.target, async (progress) => {
            await GH.connectRepo(pid, repo.value, progress);
            await hooks.afterPull();
            render();
          }),
        }, 'Connect')),
        h('p', { class: 'hint' }, 'Use an existing repository, ideally an empty one. Files already there are downloaded.')));
    } else {
      const s = st.sync;
      const msg = h('input', { placeholder: 'What changed?', value: 'Update slides' });
      const rows = [...st.added.map((p) => ['new', p]), ...st.modified.map((p) => ['changed', p]), ...st.deleted.map((p) => ['deleted', p])];
      const auto = h('input', {
        type: 'checkbox', checked: autoBackupOn(),
        onchange: (e) => { store.set('auto-backup', e.target.checked ? 'on' : 'off'); hooks.onChanged(); },
      });
      const historyBox = h('div', { class: 'list' });
      parts.push(
        h('div', { class: 'block' }, h('label', null, `Connected to ${s.owner}/${s.repo} (${s.branch})`),
          h('div', { class: 'list changes' }, rows.length
            ? rows.map(([kind, p]) => h('div', { class: 'item' }, h('span', null, p), h('small', { class: kind }, kind)))
            : 'No local changes.')),
        h('div', { class: 'block' }, h('div', { class: 'row' }, msg,
          h('button', {
            class: 'primary', disabled: !rows.length,
            onclick: (e) => busy(e.target, async () => {
              const r = await GH.commit(pid, msg.value || 'Update slides');
              toast(r.nothing ? 'Nothing to save' : `Saved version with ${r.count} file(s)`);
              hooks.onChanged();
              render();
            }),
          }, 'Save version'),
          h('button', {
            onclick: (e) => busy(e.target, async (progress) => {
              const r = await GH.pull(pid, progress);
              if (r.upToDate) toast('Already up to date');
              else {
                await hooks.afterPull(r.updated);
                toast(`Pulled: ${r.updated.length} updated, ${r.removed.length} removed`
                  + (r.conflicts.length ? `, ${r.conflicts.length} conflict(s) kept as your local version` : ''),
                r.conflicts.length ? 'error' : '');
              }
              render();
            }),
          }, 'Pull'))),
        h('div', { class: 'block' },
          h('label', { class: 'check' }, auto, ` Back up unsaved changes automatically to the branch backup/${GH.deviceId()}`),
          s.backupAt ? h('p', { class: 'hint' }, 'Last backup: ' + new Date(s.backupAt).toLocaleString()) : null),
        h('div', { class: 'block' },
          h('div', { class: 'row' }, h('label', null, 'History'),
            h('button', {
              onclick: (e) => busy(e.target, async () => {
                const list = await GH.history(pid);
                historyBox.replaceChildren(...list.map((c) => h('div', { class: 'item' },
                  h('span', null, c.message), h('small', null, `${c.author} · ${new Date(c.date).toLocaleString()}`))));
                if (!list.length) historyBox.textContent = 'No versions yet.';
              }),
            }, 'Show'),
            h('button', {
              class: 'ghost',
              onclick: async () => {
                if (!(await askConfirm('Disconnect this deck from GitHub? Local files are kept.', 'Disconnect'))) return;
                await GH.disconnect(pid);
                hooks.onChanged();
                render();
              },
            }, 'Disconnect')),
          historyBox));
    }
    body.replaceChildren(...parts);
  };
  openDialog('GitHub', body, { onClose: hooks.onChanged });
  render().catch((e) => { body.textContent = e.message; });
}
