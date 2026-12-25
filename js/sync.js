// Multiflow sync: an app's documents and photos on your own small server (sync/worker.js) instead of Google Drive.
// Everything is sealed here first, with a key made on your first device. The server only keeps that key wrapped with your
// vault key, so a new password wraps it again and nothing has to be sent twice.
// An app uses it when its config has a "sync" address. Until the space is opened (on the PC), Drive is used as before.
import { S } from './session.js';
import { seal, open, toB64, fromB64 } from './crypto.js';
import { api, kvGet, kvSet, kvDel } from './api.js';
import { CLOUD } from './mode.js';

const enc = new TextEncoder(), dec = new TextDecoder();
const urls = new Map(); // store -> address
export const useSync = (store, url) => { if (url && /^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url)) urls.set(store, url.replace(/\/$/, '')); };
export const hasSync = store => urls.has(store);

/* the pass is made from the vault key, so a remembered device does not need the password again */
async function tokenFrom(key) {
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: new Uint8Array(12), additionalData: enc.encode('multiflow/sync/token/v1') }, key, enc.encode('multiflow/sync/token/v1'));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', ct))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const err = (message, status, data) => Object.assign(new Error(message), { status, data });
const WHY = { today: 'The free sync limit for today is reached. The rest follows tomorrow', full: 'The sync space is full', size: 'Too large' };
async function call(url, token, path, { method = 'GET', body, headers } = {}) {
  const r = await fetch(url + path, { method, body, headers: { authorization: 'Bearer ' + token, ...headers }, signal: AbortSignal.timeout(60e3) }).catch(() => { throw err('The sync server is not reachable', 0); });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw err(WHY[d.why] || 'Sync: ' + (d.why || r.status), r.status, d); }
  return r;
}
const post = (url, token, method, o) => call(url, token, '/space', { method, body: JSON.stringify(o), headers: { 'content-type': 'application/json' } }).then(r => r.json());

const conns = new Map(); // address + person -> { at, p }
const pendKey = () => 'syncRekey:' + S.user.username, wrapKey = () => 'syncWrap:' + S.user.username;
async function join(url) {
  const user = S.user.username, vault = S.key, token = await tokenFrom(vault);
  // the wrapped key is kept here too (it is sealed), so a new password can be prepared without a connection
  const unwrap = async w => { const k = await unseal(w); await kvSet(wrapKey(), w).catch(() => {}); return k; };
  const unseal = async w => crypto.subtle.importKey('raw', fromB64((await open(JSON.parse(w), vault, user)).k), 'AES-GCM', false, ['encrypt', 'decrypt']);
  try { return { url, token, key: await unwrap((await (await call(url, token, '/space')).json()).wrap) }; }
  catch (e) { if (e.status !== 401) throw e; }
  // the password changed while there was no connection: finish that first
  const p = await kvGet(pendKey()).catch(() => null);
  if (p) try { await post(url, p.old, 'PUT', { token, wrap: p.wrap }); await kvDel(pendKey()); return { url, token, key: await unwrap(p.wrap) }; } catch (e) { if (e.status !== 401) throw e; }
  if (CLOUD) return null; // only the PC can open the space
  const code = (await api('/sync/code').catch(() => null))?.code;
  if (!code) return null;
  const fresh = toB64(crypto.getRandomValues(new Uint8Array(32)));
  const r = await post(url, token, 'POST', { code, wrap: JSON.stringify(await seal({ k: fresh }, vault, user)) }).catch(e => { if (e.status === 403) return null; throw e; });
  return r && { url, token, key: await unwrap(r.wrap) };
}
/* the connection for a store, or null when it has none (then Drive is used). Throws when the server cannot be reached */
export async function connect(store) {
  const url = urls.get(store);
  if (!url || !S.key || !S.user) return null;
  const k = url + ' ' + S.user.username, c = conns.get(k);
  if (c && c.vault === S.key && (c.ok || Date.now() - c.at < 30e3)) return c.p;
  const n = { at: Date.now(), vault: S.key, ok: false, p: join(url).then(x => { n.ok = !!x; return x; }) };
  conns.set(k, n);
  n.p.catch(() => { if (conns.get(k) === n) conns.delete(k); });
  return n.p;
}
/* a new password: wrap the same key with the new vault key. If the server cannot be reached, the next connection does it */
export async function rekey(oldKey, newKey) {
  const user = S.user.username;
  for (const url of new Set(urls.size ? urls.values() : (await kvGet('syncUrls').catch(() => null)) || [])) {
    const old = await tokenFrom(oldKey), token = await tokenFrom(newKey);
    try {
      const wrap = (await kvGet(wrapKey()).catch(() => null)) || (await (await call(url, old, '/space')).json()).wrap, mine = JSON.stringify(await seal(await open(JSON.parse(wrap), oldKey, user), newKey, user));
      await kvSet(pendKey(), { old: (await kvGet(pendKey()).catch(() => null))?.old || old, wrap: mine });
      await kvSet(wrapKey(), mine);
      await post(url, (await kvGet(pendKey())).old, 'PUT', { token, wrap: mine });
      await kvDel(pendKey());
    } catch (e) { if (e.status === 401) continue; if (e.status !== 0) throw e; }
  }
  conns.clear();
}
export const rememberSync = () => kvSet('syncUrls', [...new Set(urls.values())]).catch(() => {});

/* ---- sealing. What it is and where it belongs is part of the seal, so the server cannot swap two things ---- */
const gz = async (b, how) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(how)).arrayBuffer());
async function lock(bytes, key, about) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(about) }, key, bytes);
  const out = new Uint8Array(12 + ct.byteLength); out.set(iv); out.set(new Uint8Array(ct), 12); return out;
}
const unlock = async (all, key, about) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: enc.encode(about) }, key, all.subarray(12)));

export const docHeads = async (c, store) => (await (await call(c.url, c.token, '/docs/' + store)).json()).docs;
export async function docGet(c, store, k) {
  for (let n = 0; ; n++) try {
    const r = await call(c.url, c.token, `/docs/${store}/${k}`), t = Number(r.headers.get('x-t'));
    return { t, d: JSON.parse(dec.decode(await gz(await unlock(fromB64(await r.text()), c.key, `doc:${store}:${k}:${t}`), new DecompressionStream('gzip')))) };
  } catch (e) { if (e.status !== 409 || n > 2) throw e; }
}
/* prev: the time of the document this one replaces (0 = none). Another device was faster -> status 409 */
export async function docPut(c, store, k, d, t, prev) {
  const box = await lock(await gz(enc.encode(JSON.stringify(d)), new CompressionStream('gzip')), c.key, `doc:${store}:${k}:${t}`);
  await call(c.url, c.token, `/docs/${store}/${k}`, { method: 'PUT', body: toB64(box), headers: { 'content-type': 'text/plain', 'x-prev': String(prev), 'x-t': String(t) } });
}
export const fileList = async (c, store) => (await call(c.url, c.token, '/files/' + store)).json();
export async function fileGet(c, store, id) {
  let r; try { r = await call(c.url, c.token, `/files/${store}/${id}`); } catch (e) { if (e.status === 404) return null; throw e; }
  const b = await unlock(new Uint8Array(await r.arrayBuffer()), c.key, `file:${store}:${id}`);
  return new Blob([b.subarray(1 + b[0])], { type: dec.decode(b.subarray(1, 1 + b[0])) });
}
export async function filePut(c, store, id, blob) {
  const type = enc.encode((blob.type || '').slice(0, 100)), body = new Uint8Array(1 + type.length + blob.size);
  body[0] = type.length; body.set(type, 1); body.set(new Uint8Array(await blob.arrayBuffer()), 1 + type.length);
  await call(c.url, c.token, `/files/${store}/${id}`, { method: 'PUT', body: new Blob([await lock(body, c.key, `file:${store}:${id}`)]), headers: { 'content-type': 'application/octet-stream' } });
}
/* a shop page or one of its photos, fetched by the server because a browser may not open other sites. kind: 'page' or 'img', ref: the page a photo is on */
export async function readWeb(c, kind, u, ref) {
  const r = await call(c.url, c.token, '/read', { method: 'POST', body: JSON.stringify({ kind, u, ref }), headers: { 'content-type': 'application/json' } });
  return { blob: await r.blob(), final: r.headers.get('x-final') || u, type: r.headers.get('x-type') || r.headers.get('content-type') || '' };
}
/* a few at a time */
export async function each(list, fn, wide = 5) { const q = [...list]; await Promise.all(Array.from({ length: Math.min(wide, q.length) }, async () => { while (q.length) await fn(q.shift()); })); }
