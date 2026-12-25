// Cloud sync through your own Google Drive.
//
// Hidden app storage (only Multiflow can see it):
//   multiflow-account.json  username, password salt and your vault, encrypted with your password
//   multiflow-data.json     project list, READMEs, git history, sessions, GitHub, file index; encrypted the same way
// Visible folder "Multiflow" in your Drive: a copy of each project's files, kept up to date by the PC app.
//
// Nothing here goes through the Multiflow server: the browser talks to Google directly.
import { api, apiBlob, kvGet, kvSet } from './api.js';
import { S, update, onSaved, replaceVault } from './session.js';
import { seal, open } from './crypto.js';
import { relayConfig, loadGis, google as gConn, googleAccess, granted, SCOPES, forgetAccess } from './google.js';
import { CLOUD, DESKTOP } from './mode.js';
import { toast } from './dom.js';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3', UP = 'https://www.googleapis.com/upload/drive/v3';
const ACCOUNT = 'multiflow-account.json', DATA = 'multiflow-data.json', FOLDER = 'application/vnd.google-apps.folder';
const err = (msg, extra) => Object.assign(new Error(msg), extra);

/* ---------------- status, for the top bar and Settings ---------------- */
export const cloud = { status: 'off', msg: '', last: 0, done: 0, total: 0, email: '' };
const subs = new Set();
export const onCloud = fn => { subs.add(fn); return () => subs.delete(fn); };
const set = p => { Object.assign(cloud, p); subs.forEach(f => f(cloud)); };

/* ---------------- Google sign-in (token only, kept for this tab) ---------------- */
const TK = 'mf-gdrive';
let tok = (() => { try { return JSON.parse(sessionStorage.getItem(TK)); } catch { return null; } })();
const valid = () => !!tok && tok.exp > Date.now() + 60e3;
let client = null, waiting = null, inflight = null;
export const googleEmail = () => tok?.email || (S.vault && gConn()?.email) || '';

export async function prepareGoogle() {
  if (client) return;
  const c = await relayConfig(); await loadGis();
  client = window.google.accounts.oauth2.initTokenClient({ client_id: c.googleClientId, scope: SCOPE,
    callback: r => waiting?.ok(r), error_callback: e => waiting?.no(e) });
}
/* interactive: may show Google's window (call it from a click). Otherwise only the desktop app
   asks silently; a browser tab without a fresh token reports that it needs a click. */
export async function googleToken({ interactive = false, hint } = {}) {
  if (valid()) return tok.access;
  // signed in and connected with Google: the one connection covers Drive, no window needed
  if (S.vault && gConn()?.token && granted(SCOPES.drive)) {
    try {
      const t = await googleAccess([SCOPES.drive]);
      if (!tok?.email) tok = { ...tok, email: gConn().email, name: gConn().name, picture: gConn().picture };
      return t;
    } catch (e) { if (!e.needsConnect) throw e; }
  }
  if (!interactive && !DESKTOP) throw err('Google sign-in needed', { needsClick: true });
  if (inflight) return inflight;
  inflight = (async () => {
    await prepareGoogle();
    const r = await new Promise((ok, no) => {
      waiting = { ok, no };
      client.requestAccessToken({ prompt: interactive && !hint && !tok?.email ? 'select_account' : '', login_hint: hint || tok?.email || undefined });
    }).finally(() => { waiting = null; });
    if (r.error) throw err(r.error_description || r.error);
    if (!window.google.accounts.oauth2.hasGrantedAllScopes(r, ...SCOPE.split(' '))) throw err('Multiflow needs both Google Drive permissions to keep your copy. Sign in again and tick both boxes.');
    tok = { access: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000, email: tok?.email || '' };
    const me = await fetch(API + '/about?fields=user(emailAddress,displayName,photoLink)', { headers: { Authorization: 'Bearer ' + tok.access } }).then(x => x.json()).catch(() => null);
    tok.email = me?.user?.emailAddress || tok.email; tok.name = me?.user?.displayName || ''; tok.picture = me?.user?.photoLink || '';
    sessionStorage.setItem(TK, JSON.stringify(tok));
    return tok.access;
  })().catch(e => { throw e?.type ? err(e.type === 'popup_closed' ? 'The Google window was closed.' : 'Google sign-in could not open. Allow pop-ups and try again.', { needsClick: true }) : e; })
    .finally(() => { inflight = null; });
  return inflight;
}
export function googleForget() {
  if (tok?.access) try { window.google?.accounts?.oauth2?.revoke(tok.access); } catch {}
  tok = null; sessionStorage.removeItem(TK);
}

/* ---------------- Drive ---------------- */
async function drive(path, { method = 'GET', body, headers, raw, base = API } = {}) {
  const t = await googleToken();
  const r = await fetch(base + path, { method, body, headers: { Authorization: 'Bearer ' + t, ...headers } })
    .catch(() => { throw err('Google Drive is not reachable. Are you online?'); });
  if (r.status === 401) { tok = { ...tok, exp: 0 }; sessionStorage.removeItem(TK); forgetAccess(); throw err('Google sign-in expired', { needsClick: !DESKTOP }); }
  if (!r.ok) { const d = await r.json().catch(() => null); throw err(d?.error?.message || 'Google Drive said ' + r.status, { status: r.status }); }
  if (raw) return r;
  return r.status === 204 ? null : r.json();
}
const json = (o) => ({ body: JSON.stringify(o), headers: { 'Content-Type': 'application/json' } });
function multipart(meta, blob) {
  const b = 'mf' + crypto.getRandomValues(new Uint32Array(2)).join('');
  return { body: new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: application/octet-stream\r\n\r\n`, blob, `\r\n--${b}--`]),
    headers: { 'Content-Type': 'multipart/related; boundary=' + b } };
}
const q = s => encodeURIComponent(s);
async function appFile(name) {
  const r = await drive(`/files?spaces=appDataFolder&fields=files(id,modifiedTime)&pageSize=5&q=${q(`name='${name}' and trashed=false`)}`);
  return r.files?.[0] || null;
}
export async function readApp(name) {
  const f = await appFile(name); if (!f) return null;
  const r = await drive(`/files/${f.id}?alt=media`, { raw: true });
  return { id: f.id, data: await r.json() };
}
export async function writeApp(name, data, id) {
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  if (id) return drive(`/files/${id}?uploadType=media&fields=id`, { base: UP, method: 'PATCH', body: blob, headers: { 'Content-Type': 'application/json' } });
  return drive('/files?uploadType=multipart&fields=id', { base: UP, method: 'POST', ...multipart({ name, parents: ['appDataFolder'] }, blob) });
}

/* binary files in the hidden app storage (an app's photos, encrypted before they leave the device) */
export async function listAppFiles(prefix) {
  const out = []; let page = '';
  do {
    const r = await drive(`/files?spaces=appDataFolder&fields=nextPageToken,files(id,name)&pageSize=1000&q=${q(`name contains '${prefix}' and trashed=false`)}${page ? '&pageToken=' + page : ''}`);
    out.push(...(r.files || []).filter(f => f.name.startsWith(prefix))); page = r.nextPageToken;
  } while (page);
  return out;
}
export async function readAppBlob(name) {
  const f = await appFile(name); if (!f) return null;
  return (await drive(`/files/${f.id}?alt=media`, { raw: true })).blob();
}
export async function writeAppBlob(name, blob) {
  if (await appFile(name)) return;
  await drive('/files?uploadType=multipart&fields=id', { base: UP, method: 'POST', ...multipart({ name, parents: ['appDataFolder'] }, blob) });
}

/* can this device reach your Drive right now without asking? (the cloud version, or the PC with Cloud sync on) */
export async function driveReady() {
  if (!CLOUD && !S.vault?.cloud) return false;
  try { await googleToken(); return true; } catch { return false; }
}

/* ---------------- the account file ---------------- */
let acct = null; // last read or written: { id, data }
export async function readAccount() { acct = await readApp(ACCOUNT); return acct?.data || null; }
export async function openAccount(data, key) {
  return open(data.vault, key, data.username);
}

/* PC: write the vault (and the current salt) to Drive */
async function pushAccount() {
  const u = S.user.username;
  const { salt } = await api('/auth/salt?u=' + encodeURIComponent(u));
  const cur = acct?.id ? acct : await readApp(ACCOUNT);
  const rev = Math.max(cur?.data?.rev || 0, (await knownRev()) || 0) + 1;
  const data = { kind: 'multiflow-account', v: 1, username: u, salt, vault: await seal(S.vault, S.key, u), rev, updated: Date.now(), by: 'pc' };
  const r = await writeApp(ACCOUNT, data, cur?.id);
  acct = { id: r.id || cur?.id, data }; await setKnownRev(rev);
}
const knownRev = () => kvGet('cloudRev:' + S.user?.username).catch(() => 0);
const setKnownRev = r => kvSet('cloudRev:' + S.user.username, r).catch(() => {});

/* PC: take changes made on the phone */
async function pullAccount() {
  const cur = await readApp(ACCOUNT); if (!cur) return false;
  acct = cur;
  if (cur.data.username !== S.user.username || cur.data.by === 'pc' || cur.data.rev <= ((await knownRev()) || 0)) return false;
  let theirs; try { theirs = await open(cur.data.vault, S.key, S.user.username); } catch { return false; } // other password: the PC copy wins on the next save
  await setKnownRev(cur.data.rev);
  theirs.cloud = S.vault.cloud; // this PC's own sync setting stays
  await replaceVault(theirs);
  return true;
}

/* cloud version: save the vault straight to Drive */
export async function pushFromCloud() {
  const cur = await readApp(ACCOUNT);
  if (cur && acct && cur.data.rev !== acct.data.rev) {
    acct = cur;
    const theirs = await open(cur.data.vault, S.key, S.user.username);
    await replaceVault(theirs, true);
    throw err('Your data changed on another device, so this one reloaded it. Make the change again.');
  }
  const data = { ...(cur?.data || acct.data), vault: await seal(S.vault, S.key, S.user.username), rev: (cur?.data?.rev || 0) + 1, updated: Date.now(), by: 'web' };
  const r = await writeApp(ACCOUNT, data, cur?.id);
  acct = { id: r.id || cur?.id, data };
}

/* ---------------- the data snapshot ---------------- */
let snap = null, snapLoading = null; // decrypted
async function readData() {
  const r = await readApp(DATA); if (!r) return { id: null, data: null };
  try { return { id: r.id, data: await open(r.data, S.key, S.user.username) }; } catch { return { id: r.id, data: null }; }
}
export async function loadSnapshot(force) {
  if (snap && !force) return snap;
  if (!snapLoading) snapLoading = Promise.all([readData(), fetch('apps.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : [], () => [])])
    .then(([{ data }, apps]) => (snap = withApps(data || { at: 0, projects: [], details: {}, github: null, files: {} }, apps))).finally(() => { snapLoading = null; });
  return snapLoading;
}
/* the phone version ships with apps.json: each in-app app's name and web address, matched to a project
   by its GitHub repository, so a renamed or newly in-app app opens even when the PC's copy is older */
function withApps(s, apps) {
  if (!Array.isArray(apps)) return s;
  for (const p of s.projects || []) {
    const repo = (p.git?.remote || '').replace(/\.git$/, '').split('/').pop().toLowerCase();
    const c = repo && apps.find(x => x.repo.toLowerCase() === repo);
    if (!c) continue;
    p.name = c.name;
    p.app = { ...(p.app?.kind === 'local' ? p.app : {}), kind: 'local', slug: c.app.slug, url: p.app?.url || null, web: c.app.web, cloud: c.app.cloud, store: c.app.store, sync: c.app.sync || null, relay: c.app.relay || p.app?.relay || null, photos: c.app.photos, note: p.app?.note || null };
  }
  return s;
}
export const snapshotAge = () => snap?.at || 0;
export const setSnapshot = d => { snap = d; };

/* ---------------- PC: copy project files to the "Multiflow" folder ---------------- */
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }
/* reuse a folder Multiflow already made with this name in that place, so a sync that starts while
   another is still running (two windows, two devices) never makes a second "Multiflow" folder */
async function folder(name, parent) {
  const where = `'${parent || 'root'}' in parents`;
  const found = await drive(`/files?fields=files(id)&orderBy=createdTime&pageSize=1&q=${q(`name='${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and mimeType='${FOLDER}' and ${where} and trashed=false`)}`).catch(() => null);
  if (found?.files?.[0]) return found.files[0].id;
  const r = await drive('/files?fields=id', { method: 'POST', ...json({ name, mimeType: FOLDER, parents: parent ? [parent] : [] }) });
  return r.id;
}
async function alive(id) { if (!id) return false; try { const f = await drive(`/files/${id}?fields=id,trashed`); return !f.trashed; } catch { return false; } }

async function syncProject(p, prev, rootId) {
  const idx = prev && await alive(prev.folder) ? prev : { folder: await folder(p.name, rootId), files: {}, dirs: {} };
  idx.dirs = idx.dirs || {}; idx.files = idx.files || {};
  const { files, skipped } = await api(`/projects/${p.id}/manifest`);
  const want = new Set(files.map(f => f.path));
  const dirOf = async rel => {
    if (!rel) return idx.folder;
    if (idx.dirs[rel]) return idx.dirs[rel];
    const cut = rel.lastIndexOf('/');
    const parent = await dirOf(cut < 0 ? '' : rel.slice(0, cut));
    return (idx.dirs[rel] = idx.dirs[rel] || await folder(rel.slice(cut + 1), parent));
  };
  const todo = files.filter(f => idx.files[f.path]?.md5 !== f.md5);
  // folders one at a time so two uploads never create the same folder twice
  for (const f of todo) { const c = f.path.lastIndexOf('/'); await dirOf(c < 0 ? '' : f.path.slice(0, c)); }
  set({ total: cloud.total + todo.length });
  await pool(todo, 4, async f => {
    const blob = await apiBlob(`/projects/${p.id}/raw?p=` + q(f.path)).catch(() => null);
    if (!blob) return;
    const old = idx.files[f.path];
    let r = null;
    if (old?.id) r = await drive(`/files/${old.id}?uploadType=media&fields=id,md5Checksum`, { base: UP, method: 'PATCH', body: blob }).catch(e => e.status === 404 ? null : Promise.reject(e));
    if (!r) { const c = f.path.lastIndexOf('/'); r = await drive('/files?uploadType=multipart&fields=id,md5Checksum', { base: UP, method: 'POST', ...multipart({ name: f.path.slice(c + 1), parents: [await dirOf(c < 0 ? '' : f.path.slice(0, c))] }, blob) }); }
    idx.files[f.path] = { id: r.id, md5: r.md5Checksum || f.md5, size: f.size, mtime: f.mtime };
    set({ done: cloud.done + 1 });
  });
  // files gone from the PC go to the Drive bin (you can still restore them there for 30 days)
  for (const [path, f] of Object.entries(idx.files)) if (!want.has(path)) { await drive(`/files/${f.id}`, { method: 'PATCH', ...json({ trashed: true }) }).catch(() => {}); delete idx.files[path]; }
  idx.skipped = skipped;
  return idx;
}

async function iconData(src) {
  if (!src || src.startsWith('data:')) return src || null;
  const b = await fetch(src).then(r => r.ok ? r.blob() : null).catch(() => null); if (!b) return null;
  return new Promise(ok => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(null); fr.readAsDataURL(b); });
}

/* everything the cloud version shows, read from this PC's server */
export async function buildSnapshot(prev, files, root) {
  const { projects } = await api('/projects?fresh');
  const out = { at: Date.now(), root, projects: [], details: {}, github: null, files };
  for (const p of projects) {
    const x = { ...p, icon: await iconData(p.icon), exists: true };
    out.projects.push(x);
    const d = {};
    try { const r = await api('/projects/' + p.id); d.readme = r.readme; } catch {}
    if (p.git) try { d.git = await api(`/projects/${p.id}/git`); } catch {}
    try { d.sessions = (await api(`/projects/${p.id}/sessions`)).sessions.slice(0, 40); } catch {}
    out.details[p.id] = d;
  }
  try {
    const list = await api('/github');
    const repos = {};
    const recent = [...list.repos].sort((a, b) => Date.parse(b.pushedAt || b.updatedAt) - Date.parse(a.pushedAt || a.updatedAt)).slice(0, 12);
    for (const r of recent) try { repos[r.name] = await api('/github/' + encodeURIComponent(r.name)); } catch {}
    out.github = { list, repos };
  } catch { out.github = prev?.github || null; }
  return out;
}

let running = null;
export function syncNow({ interactive = false, files = true } = {}) {
  if (CLOUD || !S.vault?.cloud) return Promise.resolve();
  if (running) return running;
  running = (async () => {
    set({ status: 'syncing', msg: 'Connecting to Google Drive…', done: 0, total: 0 });
    try {
      await googleToken({ interactive, hint: S.vault.cloud.email });
      if (tok?.email && S.vault.cloud.email && tok.email !== S.vault.cloud.email) throw err(`Signed in to Google as ${tok.email}, but Cloud sync uses ${S.vault.cloud.email}.`);
      await pullAccount();
      await pushAccount();
      if (files) {
        set({ msg: 'Copying project files…' });
        const { id, data: prev } = await readData();
        const root = prev?.root && await alive(prev.root) ? prev.root : await folder('Multiflow');
        const { projects } = await api('/projects');
        const idx = {};
        for (const p of projects.filter(p => p.exists)) {
          set({ msg: 'Copying ' + p.name + '…' });
          try { idx[p.id] = await syncProject(p, prev?.root === root ? prev.files?.[p.id] : null, root); }
          catch (e) { if (e.needsClick) throw e; idx[p.id] = prev?.files?.[p.id]; console.warn('cloud sync', p.name, e); }
        }
        set({ msg: 'Saving the project list…' });
        const data = await buildSnapshot(prev, idx, root);
        await writeApp(DATA, await seal(data, S.key, S.user.username), id);
        snap = data;
      }
      set({ status: 'idle', msg: '', last: Date.now(), email: tok?.email || S.vault.cloud.email });
      checkSpace().catch(() => {});
      await kvSet('cloudLast:' + S.user.username, Date.now()).catch(() => {});
    } catch (e) {
      set(e.needsClick ? { status: 'paused', msg: 'Click to sign in to Google again and keep syncing.' } : { status: 'error', msg: e.message });
      throw e;
    } finally { running = null; }
  })();
  return running;
}

/* how full your Google Drive is; warns (at most once a day) when it passes 85% */
export async function checkSpace() {
  const t = await googleToken();
  const r = await fetch(API + '/about?fields=storageQuota', { headers: { Authorization: 'Bearer ' + t } }).then(x => x.ok ? x.json() : null);
  const q = r?.storageQuota;
  if (!q?.limit) return null; // unlimited plan
  const used = +q.usage, limit = +q.limit, share = used / limit;
  set({ space: { used, limit, share } });
  const day = new Date().toDateString();
  if (share >= .85 && localStorage.getItem('mf-space-warned') !== day) {
    localStorage.setItem('mf-space-warned', day);
    const gb = n => (n / 1024 ** 3).toFixed(n < 10 * 1024 ** 3 ? 1 : 0) + ' GB';
    toast(`Google Drive is ${Math.round(share * 100)}% full (${gb(used)} of ${gb(limit)}). Free some space so cloud sync keeps working.`, { type: share >= .95 ? 'error' : 'info', duration: 12000 });
  }
  return cloud.space;
}

/* PC: turn Cloud sync on (from a click) */
export async function enableCloud() {
  await googleToken({ interactive: true });
  const existing = await readAccount();
  if (existing && existing.username !== S.user.username) throw err(`This Google account already holds the Multiflow account @${existing.username}. Use another Google account, or sign in to Multiflow as @${existing.username}.`);
  await update(v => { v.cloud = { email: tok.email, since: Date.now() }; });
  return syncNow({ interactive: true });
}
export async function disableCloud() {
  await update(v => { delete v.cloud; });
  googleForget(); set({ status: 'off', msg: '' });
}

/* PC: keep the Drive copy current while the app is open */
let started = false;
export function startPcSync() {
  if (CLOUD || started) return; started = true;
  let vaultTimer = null;
  onSaved(() => {
    if (!S.vault?.cloud) return;
    clearTimeout(vaultTimer);
    vaultTimer = setTimeout(() => { if (!running) googleToken().then(async () => {
      // a change made on the phone comes first; this save then goes out on top of it
      if (await pullAccount()) return toast('Loaded a change you made on another device. If your last edit is missing, make it again.', { type: 'info', duration: 8000 });
      await pushAccount();
    }).catch(e => { if (e.needsClick) set({ status: 'paused', msg: 'Click to sign in to Google again and keep syncing.' }); }); }, 1500);
  });
  const tick = async () => {
    if (!S.vault?.cloud) return set({ status: 'off' });
    const last = (await kvGet('cloudLast:' + S.user.username).catch(() => 0)) || 0;
    set({ last, email: S.vault.cloud.email, status: cloud.status === 'off' ? 'idle' : cloud.status });
    syncNow({ files: Date.now() - last > 10 * 60e3 }).catch(() => {});
  };
  setTimeout(tick, 4000);
  setInterval(tick, 5 * 60e3);
  window.addEventListener('focus', () => { if (S.vault?.cloud && !running) googleToken().then(pullAccount).catch(() => {}); });
}

/* ---------------- the cloud version answers the screens' requests from the snapshot ---------------- */
const pcOnly = () => { throw err('That only works in Multiflow on your PC.', { status: 403 }); };
const blobs = new Map();
export async function cloudApi(path, { method = 'GET' } = {}) {
  const url = new URL(path, 'https://x'), parts = url.pathname.split('/').filter(Boolean), sp = url.searchParams;
  if (method !== 'GET') pcOnly();
  const s = await loadSnapshot(sp.has('fresh'));
  if (parts[0] === 'projects') {
    if (parts.length === 1) return { projects: s.projects, claude: false };
    const p = s.projects.find(x => x.id === parts[1]); if (!p) throw err('This project is not in your cloud copy yet.', { status: 404 });
    const d = s.details[p.id] || {}, idx = s.files?.[p.id];
    if (parts.length === 2) return { project: p, readme: d.readme || '' };
    if (parts[2] === 'git') { if (!d.git) throw err('No git history in the cloud copy.', { status: 404 }); return d.git; }
    if (parts[2] === 'sessions' && parts.length === 3) return { sessions: d.sessions || [] };
    if (parts[2] === 'tree') {
      if (!idx) throw err('The files of this project are not in your Drive yet. Open Multiflow on your PC to copy them.', { status: 404 });
      const rel = sp.get('p') || '', pre = rel ? rel + '/' : '', items = new Map();
      for (const [fp, f] of Object.entries(idx.files)) {
        if (!fp.startsWith(pre)) continue;
        const rest = fp.slice(pre.length), cut = rest.indexOf('/');
        if (cut < 0) items.set(rest, { name: rest, dir: false, size: f.size, mtime: f.mtime, path: fp });
        else { const n = rest.slice(0, cut); if (!items.has(n)) items.set(n, { name: n, dir: true, size: 0, mtime: 0, path: pre + n }); }
      }
      return { path: rel, items: [...items.values()].sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name)) };
    }
    if (parts[2] === 'file') {
      const f = idx?.files[sp.get('p')]; if (!f) throw err('No such file in the cloud copy.', { status: 404 });
      const out = { size: f.size, mtime: f.mtime, drive: 'https://drive.google.com/file/d/' + f.id + '/view' };
      const ext = (sp.get('p').split('.').pop() || '').toLowerCase();
      if (/^(png|jpe?g|gif|webp|svg|avif|ico)$/.test(ext) && f.size < 15e6) {
        if (!blobs.has(f.id)) blobs.set(f.id, URL.createObjectURL(await (await drive(`/files/${f.id}?alt=media`, { raw: true })).blob()));
        return { ...out, binary: true, image: blobs.get(f.id) };
      }
      if (f.size > 1024 * 1024) return { ...out, binary: true, tooBig: true };
      const buf = new Uint8Array(await (await drive(`/files/${f.id}?alt=media`, { raw: true })).arrayBuffer());
      const binary = buf.subarray(0, 8000).includes(0);
      return { ...out, binary, content: binary ? null : new TextDecoder().decode(buf) };
    }
    pcOnly();
  }
  if (parts[0] === 'github') {
    if (!s.github) throw err('GitHub is shown here after your PC copies it.', { status: 404 });
    if (parts.length === 1) return s.github.list;
    const r = s.github.repos[decodeURIComponent(parts[1])]; if (!r) throw err('Open this repo on GitHub; only the 12 newest are in the cloud copy.', { status: 404 });
    return r;
  }
  pcOnly();
}
