import { h, openDialog, toast, store, askConfirm } from './util.js';
import * as GH from './github.js';

// Opens GitHub's new-token form with the name, expiry and permissions filled in.
// Which repositories the token covers still has to be chosen on that page.
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
  name: 'Slide Editor',
  description: 'For Slide Editor. Steps: 1) Under "Repository access" choose "Only select repositories" and pick your slide libraries. '
    + '2) Leave "Contents" on "Read and write". 3) Click "Generate token", copy it and paste it into Slide Editor.',
  expires_in: '90',
  contents: 'write',
}).toString();

export const autoBackupOn = () => store.get('auto-backup') !== 'off';

const TOKEN_SETTINGS = 'https://github.com/settings/personal-access-tokens';
const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);

// One token serves the whole app on this device. Without one, offer to create it; with
// one, offer to edit it on GitHub (for example to change its repositories) or swap it.
function tokenRow(onChange) {
  const box = h('div', { class: 'block' });
  const entry = (swapping) => {
    const input = h('input', { type: 'password', placeholder: 'github_pat_…', autocomplete: 'off' });
    const save = () => {
      if (!input.value.trim()) { toast('Paste a token first', 'error'); return; }
      GH.setToken(input.value);
      toast('Token saved on this device');
      onChange ? onChange() : show();
    };
    box.replaceChildren(...[
      h('label', null, swapping ? 'New GitHub token' : 'GitHub token'),
      h('div', { class: 'row' }, input, h('button', { class: 'primary', onclick: save }, 'Save'),
        swapping ? h('button', { onclick: show }, 'Cancel') : null),
      h('p', { class: 'hint' },
        swapping ? 'Paste the replacement token. ' : 'No token is saved on this device yet. ',
        link(TOKEN_URL, swapping ? 'Create a new token on GitHub' : 'Create a token on GitHub'),
        '. Under "Repository access" choose "Only select repositories" and pick your libraries; the permission is filled in for you.'),
      swapping ? h('p', { class: 'hint' }, h('button', {
        class: 'ghost small danger',
        onclick: () => { GH.setToken(''); toast('Token removed from this device'); onChange ? onChange() : show(); },
      }, 'Remove the token from this device')) : null].filter(Boolean));
    input.focus();
  };
  const show = () => {
    const token = GH.getToken();
    if (!token) { entry(false); return; }
    box.replaceChildren(
      h('label', null, 'GitHub token'),
      h('p', { class: 'token-line' }, `A token ending in …${token.slice(-4)} is saved on this device.`),
      h('p', { class: 'hint' },
        link(TOKEN_SETTINGS, 'Edit the token on GitHub'), ' to add or remove repositories or renew it · ',
        h('a', { href: '#', onclick: (e) => { e.preventDefault(); entry(true); } }, 'Swap it for another token')));
  };
  show();
  return box;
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
