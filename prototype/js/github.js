// GitHub sync straight from the browser through GitHub's REST API (no proxy, no git library).
// The local copy remembers which commit it is based on and the content hash of every file
// in that commit; anything that differs is a local change.
import { fs } from './fs.js';
import { root, registerProject, updateProject, deleteProject, hasDeck, initDeck } from './projects.js';
import { bytesToBase64, base64ToBytes, mapLimit, uid, store } from './util.js';

const API = 'https://api.github.com';

export const getToken = () => store.get('gh-token') || '';
export const setToken = (t) => (t && t.trim() ? store.set('gh-token', t.trim()) : store.del('gh-token'));
export function deviceId() {
  let id = store.get('device-id');
  if (!id) { id = uid(6); store.set('device-id', id); }
  return id;
}

async function gh(path, { method = 'GET', body } = {}) {
  const token = getToken();
  if (!token) throw new Error('No GitHub token set');
  let res;
  try {
    res = await fetch(API + path, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Could not reach GitHub. You may be offline, or this viewer blocks outside connections.');
  }
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).message || msg; } catch { /* no body */ }
    const err = new Error(`GitHub ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return res.status === 204 ? null : res.json();
}

const repoPath = (s) => `/repos/${s.owner}/${s.repo}`;
const refPath = (branch) => branch.split('/').map(encodeURIComponent).join('/');
const syncFile = (pid) => `meta/${pid}.sync.json`;

export async function loadSync(pid) {
  try { return JSON.parse(await fs.readText(syncFile(pid))); } catch { return null; }
}
const saveSync = (pid, s) => fs.write(syncFile(pid), JSON.stringify(s));

// Same hash git gives a file, so local files can be compared with GitHub without downloading.
async function blobSha(bytes) {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

const shaCache = new Map();
async function localShas(pid) {
  const out = {};
  for (const f of await fs.walk(root(pid))) {
    const key = `${pid}:${f.path}:${f.size}:${f.mtime}`;
    if (!shaCache.has(key)) shaCache.set(key, await blobSha(await fs.read(`${root(pid)}/${f.path}`)));
    out[f.path] = shaCache.get(key);
  }
  return out;
}

async function remoteTree(s, commitSha) {
  const commit = await gh(`${repoPath(s)}/git/commits/${commitSha}`);
  const tree = await gh(`${repoPath(s)}/git/trees/${commit.tree.sha}?recursive=1`);
  if (tree.truncated) throw new Error('Repository is too large for this prototype');
  const files = {};
  for (const t of tree.tree) if (t.type === 'blob') files[t.path] = t.sha;
  return { treeSha: commit.tree.sha, files };
}

async function downloadFiles(pid, s, entries, onProgress) {
  let done = 0;
  await mapLimit(entries, 6, async ([path, sha]) => {
    const blob = await gh(`${repoPath(s)}/git/blobs/${sha}`);
    await fs.write(`${root(pid)}/${path}`, base64ToBytes(blob.content));
    onProgress && onProgress(++done, entries.length);
  });
}

export async function listRepos() {
  const repos = await gh('/user/repos?per_page=100&sort=updated');
  return repos.map((r) => ({ full: r.full_name, branch: r.default_branch, private: r.private }));
}

// Downloads a repository into a new local project.
export async function cloneRepo(full, onProgress) {
  const [owner, repo] = full.trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '').split('/');
  if (!owner || !repo) throw new Error('Use the form owner/repository');
  const info = await gh(`/repos/${owner}/${repo}`);
  const s = { owner, repo, branch: info.default_branch, commit: null, files: {} };
  let head = null;
  try { head = (await gh(`${repoPath(s)}/git/ref/heads/${refPath(s.branch)}`)).object.sha; } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e;
  }
  const project = await registerProject(repo, { github: { owner, repo, branch: s.branch } });
  try {
    if (head) {
      const tree = await remoteTree(s, head);
      await downloadFiles(project.id, s, Object.entries(tree.files), onProgress);
      s.commit = head;
      s.files = tree.files;
    }
    await saveSync(project.id, s);
    if (!(await hasDeck(project.id))) await initDeck(project.id, repo, { sample: false });
    return project;
  } catch (e) {
    await deleteProject(project.id);
    throw e;
  }
}

// Links an existing local project to a repository. Files that only exist on GitHub are
// downloaded; where both sides have a file, the local one wins and shows up as a change.
export async function connectRepo(pid, full, onProgress) {
  const [owner, repo] = full.trim().split('/');
  if (!owner || !repo) throw new Error('Use the form owner/repository');
  const info = await gh(`/repos/${owner}/${repo}`);
  const s = { owner, repo, branch: info.default_branch, commit: null, files: {} };
  let head = null;
  try { head = (await gh(`${repoPath(s)}/git/ref/heads/${refPath(s.branch)}`)).object.sha; } catch (e) {
    if (e.status !== 404 && e.status !== 409) throw e;
  }
  if (head) {
    const tree = await remoteTree(s, head);
    const local = await localShas(pid);
    await downloadFiles(pid, s, Object.entries(tree.files).filter(([p]) => !(p in local)), onProgress);
    s.commit = head;
    s.files = tree.files;
  }
  await saveSync(pid, s);
  await updateProject(pid, { github: { owner, repo, branch: s.branch } });
  return s;
}

export async function status(pid) {
  const s = await loadSync(pid);
  if (!s) return null;
  const local = await localShas(pid);
  const added = [], modified = [], deleted = [];
  for (const [p, sha] of Object.entries(local)) {
    if (!(p in s.files)) added.push(p); else if (s.files[p] !== sha) modified.push(p);
  }
  for (const p of Object.keys(s.files)) if (!(p in local)) deleted.push(p);
  return { added, modified, deleted, count: added.length + modified.length + deleted.length, local, sync: s };
}

const uploaded = new Set();
async function buildCommit(pid, s, st, message) {
  let parents = [], baseTree;
  if (s.commit) {
    parents = [s.commit];
    baseTree = (await gh(`${repoPath(s)}/git/commits/${s.commit}`)).tree.sha;
  }
  const entries = [];
  await mapLimit([...st.added, ...st.modified], 4, async (path) => {
    const sha = st.local[path];
    if (!uploaded.has(`${s.owner}/${s.repo}:${sha}`)) {
      const bytes = await fs.read(`${root(pid)}/${path}`);
      await gh(`${repoPath(s)}/git/blobs`, { method: 'POST', body: { content: bytesToBase64(bytes), encoding: 'base64' } });
      uploaded.add(`${s.owner}/${s.repo}:${sha}`);
    }
    entries.push({ path, mode: '100644', type: 'blob', sha });
  });
  for (const path of st.deleted) entries.push({ path, mode: '100644', type: 'blob', sha: null });
  const tree = await gh(`${repoPath(s)}/git/trees`, { method: 'POST', body: { base_tree: baseTree, tree: entries } });
  return gh(`${repoPath(s)}/git/commits`, { method: 'POST', body: { message, tree: tree.sha, parents } });
}

// A brand-new repository has no commits and rejects the low-level calls, so the first
// file goes in through the simple "create file" call to give it a first commit.
async function seedEmptyRepo(pid, s) {
  const path = 'deck.json';
  const bytes = await fs.read(`${root(pid)}/${path}`);
  const res = await gh(`${repoPath(s)}/contents/${path}`, {
    method: 'PUT', body: { message: 'Create deck', content: bytesToBase64(bytes), branch: s.branch },
  });
  s.commit = res.commit.sha;
  s.files = { [path]: res.content.sha };
  await saveSync(pid, s);
}

// "Save version": one commit on the project's branch with every local change.
export async function commit(pid, message) {
  let st = await status(pid);
  if (!st) throw new Error('Project is not connected to GitHub');
  const s = st.sync;
  if (!s.commit) {
    await seedEmptyRepo(pid, s);
    st = await status(pid);
  } else {
    const head = (await gh(`${repoPath(s)}/git/ref/heads/${refPath(s.branch)}`)).object.sha;
    if (head !== s.commit) throw new Error('GitHub has newer changes. Pull first, then save again.');
  }
  if (!st.count) return { nothing: true };
  const c = await buildCommit(pid, s, st, message);
  await gh(`${repoPath(s)}/git/refs/heads/${refPath(s.branch)}`, { method: 'PATCH', body: { sha: c.sha, force: false } });
  s.commit = c.sha;
  for (const p of [...st.added, ...st.modified]) s.files[p] = st.local[p];
  for (const p of st.deleted) delete s.files[p];
  s.backupKey = null;
  await saveSync(pid, s);
  return { sha: c.sha, count: st.count };
}

// Automatic safety copy: the same changes, pushed to a separate per-device branch so the
// real history stays clean.
export async function backup(pid) {
  const st = await status(pid);
  if (!st || !st.sync.commit || !st.count) return { skipped: true };
  const s = st.sync;
  const key = [...st.added, ...st.modified].map((p) => st.local[p]).concat(st.deleted).sort().join(',');
  if (s.backupKey === key) return { skipped: true };
  const branch = `backup/${deviceId()}`;
  const c = await buildCommit(pid, s, st, `Automatic backup from device ${deviceId()}`);
  try {
    await gh(`${repoPath(s)}/git/refs/heads/${refPath(branch)}`, { method: 'PATCH', body: { sha: c.sha, force: true } });
  } catch (e) {
    if (e.status !== 404 && e.status !== 422) throw e;
    await gh(`${repoPath(s)}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: c.sha } });
  }
  const fresh = await loadSync(pid);
  fresh.backupKey = key;
  fresh.backupAt = Date.now();
  await saveSync(pid, fresh);
  return { branch, sha: c.sha };
}

// Brings in changes from GitHub. Files changed on both sides are left as the local
// version and reported as conflicts.
export async function pull(pid, onProgress) {
  const s = await loadSync(pid);
  if (!s) throw new Error('Project is not connected to GitHub');
  const head = (await gh(`${repoPath(s)}/git/ref/heads/${refPath(s.branch)}`)).object.sha;
  if (head === s.commit) return { upToDate: true };
  const remote = (await remoteTree(s, head)).files;
  const local = await localShas(pid);
  const fetchList = [], removed = [], conflicts = [];
  for (const [p, sha] of Object.entries(remote)) {
    if (local[p] === sha || s.files[p] === sha) continue;
    if (local[p] === s.files[p]) fetchList.push([p, sha]); else conflicts.push(p);
  }
  for (const p of Object.keys(s.files)) {
    if (p in remote || !(p in local)) continue;
    if (local[p] === s.files[p]) removed.push(p); else conflicts.push(p);
  }
  await downloadFiles(pid, s, fetchList, onProgress);
  for (const p of removed) await fs.remove(`${root(pid)}/${p}`);
  s.commit = head;
  s.files = remote;
  s.backupKey = null;
  await saveSync(pid, s);
  return { updated: fetchList.map(([p]) => p), removed, conflicts };
}

export async function history(pid) {
  const s = await loadSync(pid);
  if (!s || !s.commit) return [];
  const list = await gh(`${repoPath(s)}/commits?sha=${encodeURIComponent(s.branch)}&per_page=15`);
  return list.map((c) => ({
    sha: c.sha, message: c.commit.message.split('\n')[0], date: c.commit.author.date, author: c.commit.author.name,
  }));
}

export async function disconnect(pid) {
  await fs.remove(syncFile(pid));
  await updateProject(pid, { github: null });
}
