// End-to-end encryption. The password never leaves the device:
//   PBKDF2-SHA256 (600k rounds) -> master secret -> HKDF -> authKey (sent, server stores scrypt of it)
//                                                      -> vault key (AES-256-GCM, never leaves the browser)
const enc = new TextEncoder(), dec = new TextDecoder();
const ITER = 600000;

export const toB64 = buf => {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

export const newSalt = () => toB64(crypto.getRandomValues(new Uint8Array(16)));

export async function deriveKeys(password, saltB64) {
  if (!crypto?.subtle) throw new Error('This browser blocks encryption here. Open Multiflow over https or on localhost.');
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations: ITER }, base, 256);
  const hk = await crypto.subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const info = s => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(s) });
  const authKey = hex(await crypto.subtle.deriveBits(info('multiflow/auth/v1'), hk, 256));
  const vaultKey = await crypto.subtle.deriveKey(info('multiflow/vault/v1'), hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { authKey, vaultKey };
}

export async function seal(obj, key, username) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('mf:' + username) }, key, enc.encode(JSON.stringify(obj)));
  return { iv: toB64(iv), ct: toB64(ct) };
}
export async function open(box, key, username) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(box.iv), additionalData: enc.encode('mf:' + username) }, key, fromB64(box.ct));
  return JSON.parse(dec.decode(pt));
}

/* files: 12-byte iv, then the AES-GCM ciphertext; the type is sealed with it */
export async function sealBytes(blob, key, username) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), type = enc.encode((blob.type || '').slice(0, 100));
  const body = new Uint8Array(1 + type.length + blob.size); body[0] = type.length; body.set(type, 1); body.set(new Uint8Array(await blob.arrayBuffer()), 1 + type.length);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('mf-file:' + username) }, key, body);
  return new Blob([iv, ct], { type: 'application/octet-stream' });
}
export async function openBytes(blob, key, username) {
  const all = new Uint8Array(await blob.arrayBuffer());
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12), additionalData: enc.encode('mf-file:' + username) }, key, all.subarray(12)));
  return new Blob([pt.subarray(1 + pt[0])], { type: dec.decode(pt.subarray(1, 1 + pt[0])) });
}

export function strength(pw) {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 10) s++;
  if (pw.length >= 14) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  if (/^(.)\1+$/.test(pw) || /password|qwerty|123456|heslo/i.test(pw)) s = 1;
  return Math.max(1, Math.min(4, s));
}
