// Talks to the Multiflow server; remembers the device (token + non-extractable key) in IndexedDB.
let token = null;
const listeners = new Set();
export const onSignedOut = fn => listeners.add(fn);
export const setToken = t => { token = t; };
/* the cloud version answers requests from your Google Drive instead of the PC */
let handler = null;
export const setApiHandler = fn => { handler = fn; };

export async function api(path, { method = 'GET', body } = {}) {
  if (handler) return handler(path, { method, body });
  const res = await fetch('/api' + path, {
    method, headers: Object.assign({ 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {}),
    body: body ? JSON.stringify(body) : undefined
  }).catch(() => { throw Object.assign(new Error('Multiflow server is not reachable. Is it running on your PC?'), { status: 0 }); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token && !path.startsWith('/auth/login')) listeners.forEach(f => f());
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status, data });
  return data;
}

export async function apiPutBlob(path, blob) {
  const res = await fetch('/api' + path, { method: 'PUT', body: blob, headers: Object.assign({ 'Content-Type': blob.type || 'application/octet-stream' }, token ? { Authorization: 'Bearer ' + token } : {}) })
    .catch(() => { throw Object.assign(new Error('Multiflow server is not reachable. Is it running on your PC?'), { status: 0 }); });
  if (!res.ok) throw Object.assign(new Error((await res.json().catch(() => ({}))).error || 'Upload failed'), { status: res.status });
}

export async function apiBlob(path) {
  const res = await fetch('/api' + path, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
  if (!res.ok) throw Object.assign(new Error('Could not read ' + path), { status: res.status });
  return res.blob();
}

/* tiny IndexedDB key/value store; CryptoKey objects are stored as-is and stay non-extractable */
const DB = 'multiflow', STORE = 'kv';
const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function tx(mode, fn) { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode); const r = fn(t.objectStore(STORE)); t.oncomplete = () => res(r?.result); t.onerror = () => rej(t.error); }); }
export const kvGet = k => tx('readonly', s => s.get(k));
export const kvSet = (k, v) => tx('readwrite', s => s.put(v, k));
export const kvKeys = () => tx('readonly', s => s.getAllKeys());
export const kvDel = k => tx('readwrite', s => s.delete(k));
