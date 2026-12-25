// Synced app data: the small documents apps save through Multiflow (Reps' lists, Lector's progress).
// Each app has its own store. It is kept on this device (IndexedDB, encrypted with your vault key)
// and, when this device can reach your Google Drive (the cloud version, or the PC with Cloud sync on),
// in one encrypted file per app in Drive's hidden app storage. Every document carries the time it
// was written; when two devices disagree, the newest write of that document wins.
// An app with a "sync" address keeps its documents on that server instead of in Drive (see sync.js). What Drive
// had is copied over once and stays there untouched.
import { S, onRekey } from './session.js';
import { seal, open } from './crypto.js';
import { kvGet, kvSet, kvKeys } from './api.js';
import { readApp, writeApp, driveReady } from './cloud.js';
import { connect, hasSync, docHeads, docGet, docPut, each, rekey } from './sync.js';

export const STORE_RE = /^[a-z0-9-]{2,30}$/;
export const KEY_RE = /^[a-z0-9:_-]{1,64}$/;
export const MAX_DOC = 5 * 1024 * 1024;

const stores = new Map(); // name -> { docs, loaded, pulledAt, pushT, subs }
const file = name => 'multiflow-app-' + name + '.json';
const local = name => 'appdata:' + S.user.username + ':' + name;

function store(name) {
  if (!STORE_RE.test(name)) throw new Error('Bad app store name');
  if (!stores.has(name)) stores.set(name, { docs: {}, loaded: null, pulledAt: 0, pushT: null, subs: new Set(), fileId: null });
  return stores.get(name);
}
async function loadLocal(name) {
  const st = store(name);
  if (!st.loaded) st.loaded = (async () => {
    const box = await kvGet(local(name)).catch(() => null);
    if (box) try { st.docs = (await open(box, S.key, S.user.username)).docs || {}; } catch { st.docs = {}; }
  })();
  return st.loaded;
}
async function saveLocal(name) {
  await kvSet(local(name), await seal({ docs: store(name).docs }, S.key, S.user.username)).catch(() => {});
}
/* newest of each document wins; returns the keys that changed here */
function merge(mine, theirs) {
  const changed = [];
  for (const [k, v] of Object.entries(theirs || {})) if (!mine[k] || (v.t || 0) > (mine[k].t || 0)) { mine[k] = v; changed.push(k); }
  return changed;
}

/* a new password: what this device keeps is sealed again */
onRekey(async (was, now) => {
  const me = 'appdata:' + S.user.username + ':';
  for (const k of await kvKeys()) if (typeof k === 'string' && k.startsWith(me)) try { await kvSet(k, await seal(await open(await kvGet(k), was, S.user.username), now, S.user.username)); } catch {}
  await rekey(was, now);
});

/* ---- the sync server ---- */
const importKey = name => 'syncImported:' + S.user.username + ':' + name;
async function syncPull(name, c) {
  const st = store(name);
  // the first time, take along what Drive has
  const first = !(await kvGet(importKey(name)).catch(() => 1));
  if (first && await driveReady().catch(() => false)) {
    const r = await readApp(file(name)); // a failure stops here and is tried again, so nothing is left behind
    if (r) merge(st.docs, (await open(r.data, S.key, S.user.username)).docs);
  }
  const heads = new Map((await docHeads(c, name)).map(h => [h.k, h.t])), changed = [];
  await each([...heads].filter(([k, t]) => t > (st.docs[k]?.t || 0)), async ([k]) => { const d = await docGet(c, name, k); if (d.t > (st.docs[k]?.t || 0)) { st.docs[k] = d; changed.push(k); } });
  if (changed.length || first) await saveLocal(name);
  if (changed.length) st.subs.forEach(f => f(changed));
  await each(Object.entries(st.docs).filter(([k, v]) => (v.t || 0) > (heads.get(k) || 0)), async ([k, v]) => { try { await docPut(c, name, k, v.d, v.t, heads.get(k) || 0); } catch (e) { if (e.status !== 409) throw e; } });
  if (first) await kvSet(importKey(name), Date.now()).catch(() => {});
  return changed;
}

/* read the Drive copy and take anything newer from it */
export async function pull(name, force) {
  const st = store(name);
  await loadLocal(name);
  if (!force && Date.now() - st.pulledAt < (hasSync(name) ? 8e3 : 20e3)) return st.pulling || [];
  st.pulledAt = Date.now();
  return st.pulling = pullNow(name, st).finally(() => { st.pulling = null; });
}
async function pullNow(name, st) {
  if (hasSync(name)) { const c = await connect(name); if (c) return syncPull(name, c); }
  if (!(await driveReady())) return [];
  const r = await readApp(file(name)).catch(() => null);
  if (!r) return [];
  st.fileId = r.id;
  let theirs; try { theirs = (await open(r.data, S.key, S.user.username)).docs; } catch { return []; }
  const changed = merge(st.docs, theirs);
  if (changed.length) { await saveLocal(name); st.subs.forEach(f => f(changed)); }
  // this device has something newer than Drive (it closed before sending it): send it now
  if (Object.entries(st.docs).some(([k, v]) => !theirs?.[k] || (v.t || 0) > (theirs[k].t || 0))) { clearTimeout(st.pushT); st.pushT = setTimeout(() => sendNow(name), 500); }
  return changed;
}
function sendNow(name) {
  const st = store(name); st.pushT = null;
  return push(name).catch(e => console.warn('app data sync', name, e));
}
/* closing or hiding Multiflow sends what is waiting at once; coming back, or every minute while an
   app is open, picks up what your other devices saved, so an open app keeps up with them */
if (typeof document !== 'undefined') {
  const flushAll = () => { for (const [name, st] of stores) if (st.pushT) { clearTimeout(st.pushT); sendNow(name); } };
  const pullOpen = () => { for (const [name, st] of stores) if (st.subs.size && S.user) pull(name, true).catch(() => {}); };
  addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => { document.hidden ? flushAll() : pullOpen(); });
  setInterval(() => { if (!document.hidden) pullOpen(); }, 60e3);
}
/* write this device's documents to Drive, merged with what is there */
async function push(name) {
  const st = store(name);
  if (hasSync(name)) { const c = await connect(name); if (c) return syncPull(name, c); }
  if (!(await driveReady())) return;
  const r = await readApp(file(name)).catch(() => null);
  if (r) {
    st.fileId = r.id;
    try { const changed = merge(st.docs, (await open(r.data, S.key, S.user.username)).docs); if (changed.length) { await saveLocal(name); st.subs.forEach(f => f(changed)); } } catch {}
  }
  const w = await writeApp(file(name), await seal({ docs: st.docs }, S.key, S.user.username), st.fileId);
  st.fileId = w?.id || st.fileId;
}

export async function getDoc(name, key) {
  await loadLocal(name);
  await pull(name).catch(() => {});
  return store(name).docs[key] || null;
}
/* do your other devices get what this app saves? */
export const isShared = async name => !!(hasSync(name) && await connect(name).catch(() => null)) || !!(await driveReady().catch(() => false));
/* base: the time of the version the app last saw. Then nothing is ever written over a version it did not see:
   it fails with "newer" when there is one, and with "offline" when that cannot be found out right now */
export async function setDoc(name, key, d, base) {
  if (!KEY_RE.test(key)) throw new Error('Bad key');
  if (d !== null && (typeof d !== 'string' || d.length > MAX_DOC)) throw new Error('Too large');
  await loadLocal(name);
  const st = store(name);
  if (typeof base === 'number') {
    const c = hasSync(name) ? await connect(name).catch(() => { throw new Error('offline'); }) : null;
    if (c) {
      const t = Math.max(Date.now(), base + 1);
      try { await docPut(c, name, key, d, t, base); }
      catch (e) { if (e.status === 409) { await pull(name, true).catch(() => {}); throw new Error('newer'); } throw new Error(e.status ? e.message : 'offline'); }
      st.docs[key] = { d, t };
      await saveLocal(name);
      return t;
    }
    await pull(name, true).catch(() => {});
    if ((st.docs[key]?.t || 0) !== base) throw new Error('newer');
  }
  const prev = st.docs[key];
  const t = Math.max(Date.now(), (prev?.t || 0) + 1);
  st.docs[key] = { d, t };
  await saveLocal(name);
  clearTimeout(st.pushT);
  st.pushT = setTimeout(() => sendNow(name), 2000);
  return t;
}
/* every live document whose key starts with prefix (deleted ones are saved as null and left out) */
export async function listDocs(name, prefix) {
  await loadLocal(name);
  await pull(name).catch(() => {});
  return Object.entries(store(name).docs).filter(([k, v]) => k.startsWith(prefix) && v.d != null).map(([key, v]) => ({ key, d: v.d, t: v.t }));
}
/* fn(keys) when documents changed because another device saved them */
export function onDocs(name, fn) { const st = store(name); st.subs.add(fn); return () => st.subs.delete(fn); }
