// An app's own files (Reps' photos, Lector's tracks, renders and fonts): kept private, never in a public place.
// On the PC, an app with a photos folder keeps its photos there; in your Google Drive's hidden app storage each one is
// a separate file, "mf-file-<store>-<id>", encrypted with your vault key before it leaves the device.
// The PC copies new ones both ways whenever the app is open and Cloud sync is on.
// An app with a "sync" address keeps them on that server instead (see sync.js); Drive is then only read, for older ones.
import { S } from './session.js';
import { sealBytes, openBytes } from './crypto.js';
import { apiBlob, apiPutBlob, api } from './api.js';
import { listAppFiles, readAppBlob, writeAppBlob, driveReady } from './cloud.js';
import { CLOUD } from './mode.js';
import { connect, fileList, fileGet, filePut, each } from './sync.js';

export const FILE_RE = /^[0-9a-f]{32}$/;
export const MAX_FILE = 25 * 1024 * 1024;
const TYPES = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm)|application\/octet-stream)$/;
const name = (store, id) => `mf-file-${store}-${id}`;

export async function getFile(store, id, pid) {
  if (!FILE_RE.test(id)) throw new Error('Bad file name');
  if (!CLOUD && pid) { const b = await apiBlob(`/projects/${pid}/photos/${id}`).catch(() => null); if (b) return b; }
  const c = await connect(store), b = c && await fileGet(c, store, id);
  if (b) return b;
  if (!(await driveReady())) throw new Error(c ? 'Not found' : 'Google Drive is not connected');
  const box = await readAppBlob(name(store, id));
  if (!box) throw new Error('Not found');
  return openBytes(box, S.key, S.user.username);
}

/* pid: only for an app with a photos folder on the PC (photos and videos only there); any other app's
   files go straight to Drive, so they need Cloud sync on the PC */
export async function putFile(store, id, blob, pid) {
  if (!FILE_RE.test(id)) throw new Error('Bad file name');
  if (!(blob instanceof Blob) || blob.size > MAX_FILE || !blob.size) throw new Error('Not a file under 25 MB');
  if (pid && !TYPES.test(blob.type)) throw new Error('Not a photo or video');
  if (!CLOUD && pid) await apiPutBlob(`/projects/${pid}/photos/${id}`, blob);
  const c = await connect(store).catch(e => { if (CLOUD || !pid) throw e; }); // on the PC it is kept here and sent later
  if (c) return filePut(c, store, id, blob).catch(e => { if (CLOUD || !pid) throw e; });
  if (await driveReady()) await writeAppBlob(name(store, id), await sealBytes(blob, S.key, S.user.username));
  else if (CLOUD || !pid) throw new Error('Google Drive is not connected: turn on Cloud sync in Settings');
}

/* PC only: copy what is missing on either side. fn(done, total) reports progress */
const running = new Map();
export function syncFiles(store, pid, fn) {
  if (CLOUD || !pid) return Promise.resolve(null);
  if (!running.has(store)) running.set(store, (async () => {
    const c = await connect(store);
    if (c) {
      const [mine, r] = await Promise.all([api(`/projects/${pid}/photos`).then(r => r.photos), fileList(c, store)]);
      const there = new Set(r.files), here = new Set(mine), up = mine.filter(id => !there.has(id)), down = r.files.filter(id => !here.has(id));
      let done = 0, sent = 0, got = 0, failed = 0, stop = '';
      const step = f => async id => { if (stop) return; try { await f(id); } catch (e) { failed++; console.warn('photo sync', id, e.message); if ([0, 429, 507].includes(e.status)) stop = e.message; } fn?.(++done, up.length + down.length); };
      await each(down, step(async id => { const b = await fileGet(c, store, id); if (b) { await apiPutBlob(`/projects/${pid}/photos/${id}`, b); got++; } }));
      await each(up, step(async id => { await filePut(c, store, id, await apiBlob(`/projects/${pid}/photos/${id}`)); sent++; }));
      return { up: sent, down: got, failed, stop, bytes: r.bytes, full: r.full, sync: true };
    }
    if (!(await driveReady())) return null;
    const [mine, theirs] = await Promise.all([api(`/projects/${pid}/photos`).then(r => r.photos), listAppFiles(`mf-file-${store}-`)]);
    const remote = new Set(theirs.map(f => f.name.slice(`mf-file-${store}-`.length)));
    const local = new Set(mine);
    const up = mine.filter(id => !remote.has(id)), down = [...remote].filter(id => FILE_RE.test(id) && !local.has(id));
    const total = up.length + down.length; let done = 0, failed = 0;
    const jobs = [...up.map(id => async () => writeAppBlob(name(store, id), await sealBytes(await apiBlob(`/projects/${pid}/photos/${id}`), S.key, S.user.username))),
                  ...down.map(id => async () => apiPutBlob(`/projects/${pid}/photos/${id}`, await openBytes(await readAppBlob(name(store, id)), S.key, S.user.username)))];
    const worker = async () => { for (let j; (j = jobs.shift());) { try { await j(); } catch (e) { failed++; console.warn('photo sync', e); } fn?.(++done, total); } };
    await Promise.all([worker(), worker(), worker()]);
    return { up: up.length, down: down.length, failed };
  })().finally(() => running.delete(store)));
  return running.get(store);
}
