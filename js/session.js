// The signed-in user: account, vault key (memory or remembered device), decrypted vault data.
import { api, setToken, kvGet, kvSet, kvDel } from './api.js';
import { deriveKeys, seal, open, newSalt } from './crypto.js';

export const S = { user: null, key: null, vault: null, v: 0 };
const subs = new Set();
export const onVault = fn => { subs.add(fn); return () => subs.delete(fn); };
const emit = () => subs.forEach(f => f(S.vault));
/* after every successful save (the PC app uses this to copy the vault to Google Drive) */
const saved = new Set();
export const onSaved = fn => { saved.add(fn); return () => saved.delete(fn); };
const emitSaved = () => saved.forEach(f => { try { f(); } catch {} });
/* fn(oldKey, newKey) after a new password, so what is sealed with the old key can be sealed again */
const rekeyed = new Set();
export const onRekey = fn => { rekeyed.add(fn); return () => rekeyed.delete(fn); };
/* the cloud version saves to Google Drive instead of the PC server */
let cloudPush = null;
export const useCloudPush = fn => { cloudPush = fn; };

const blankVault = profile => ({
  profile: { displayName: '', bio: '', avatar: '', accent: '#8b5cf6', pronouns: '', ...profile },
  settings: { theme: 'system', motion: 'full' },
  gmail: { clientId: '' },
  github: { pinned: [] },
  created: Date.now()
});

export async function signUp({ username, password, profile, remember }) {
  username = username.toLowerCase();
  const salt = newSalt();
  const { authKey, vaultKey } = await deriveKeys(password, salt);
  const vault = blankVault(profile);
  const r = await api('/auth/signup', { method: 'POST', body: { username, salt, authKey, vault: await seal(vault, vaultKey, username) } });
  await finish(r, vaultKey, vault, 1, remember);
}

export async function signIn({ username, password, remember }) {
  username = username.toLowerCase().trim();
  const { salt } = await api('/auth/salt?u=' + encodeURIComponent(username));
  const { authKey, vaultKey } = await deriveKeys(password, salt);
  const r = await api('/auth/login', { method: 'POST', body: { username, authKey } });
  setToken(r.token);
  const box = await api('/vault');
  let vault;
  try { vault = await open(box, vaultKey, username); } catch { throw new Error('Signed in, but your data could not be decrypted.'); }
  await finish(r, vaultKey, vault, box.v, remember);
}

async function finish(r, key, vault, v, remember) {
  setToken(r.token);
  Object.assign(S, { user: r.user, key, vault: { ...blankVault(), ...vault, profile: { ...blankVault().profile, ...vault.profile } }, v });
  await kvSet('lastUser', r.user.username);
  if (remember) await kvSet('device', { token: r.token, key, username: r.user.username });
  else await kvDel('device');
  emit();
}

/* resume a remembered device: token + non-extractable key from IndexedDB */
export async function resume() {
  const d = await kvGet('device').catch(() => null);
  if (!d?.token || !d?.key) return false;
  setToken(d.token);
  try {
    const { user } = await api('/auth/me');
    const box = await api('/vault');
    const vault = await open(box, d.key, user.username);
    Object.assign(S, { user, key: d.key, vault: { ...blankVault(), ...vault }, v: box.v });
    emit(); return true;
  } catch { setToken(null); await kvDel('device'); return false; }
}

let saving = Promise.resolve();
export function update(mut) {
  mut(S.vault); emit();
  saving = saving.catch(() => {}).then(push);
  return saving;
}
async function push() {
  if (cloudPush) return cloudPush();
  const box = await seal(S.vault, S.key, S.user.username);
  try { const r = await api('/vault', { method: 'PUT', body: { ...box, v: S.v } }); S.v = r.v; emitSaved(); }
  catch (e) {
    if (e.status !== 409) throw e;
    // another device saved first: take theirs, then re-apply nothing (last writer of a field wins on next edit)
    const theirs = await open(e.data.vault, S.key, S.user.username); S.vault = { ...blankVault(), ...theirs }; S.v = e.data.vault.v; emit();
    throw new Error('Your data changed on another device, so this device reloaded it. Make the change again.');
  }
}

export async function changePassword(current, next) {
  const u = S.user.username;
  const { salt } = await api('/auth/salt?u=' + encodeURIComponent(u));
  const old = await deriveKeys(current, salt);
  const ns = newSalt();
  const fresh = await deriveKeys(next, ns);
  const r = await api('/auth/password', { method: 'POST', body: { authKey: old.authKey, newSalt: ns, newAuthKey: fresh.authKey, vault: await seal(S.vault, fresh.vaultKey, u) } });
  S.key = fresh.vaultKey; S.v = r.v;
  for (const fn of rekeyed) await fn(old.vaultKey, fresh.vaultKey).catch(e => console.warn('new password', e));
  const d = await kvGet('device'); if (d) await kvSet('device', { ...d, key: fresh.vaultKey });
  emitSaved();
}

export async function deleteAccount(password) {
  const { salt } = await api('/auth/salt?u=' + encodeURIComponent(S.user.username));
  const { authKey } = await deriveKeys(password, salt);
  await api('/auth/delete', { method: 'POST', body: { authKey } });
  await forget();
}

export async function signOut() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  await forget();
}
async function forget() {
  setToken(null); await kvDel('device');
  Object.assign(S, { user: null, key: null, vault: null, v: 0 });
}
export const lastUser = () => kvGet('lastUser').catch(() => null);

/* take a whole vault from elsewhere (your phone, through Google Drive); saved to this PC unless local */
export async function replaceVault(vault, local) {
  S.vault = { ...blankVault(), ...vault, profile: { ...blankVault().profile, ...vault.profile } }; emit();
  if (!local) await update(() => {});
}

/* the cloud version: an account opened from Google Drive with the password-derived key */
export async function openCloud({ username, key, vault, remember, email }) {
  Object.assign(S, { user: { username }, key, vault: { ...blankVault(), ...vault, profile: { ...blankVault().profile, ...vault.profile } }, v: 0, cloud: true });
  await kvSet('lastUser', username);
  if (remember) await kvSet('cloudDevice', { username, key, email }); else await kvDel('cloudDevice');
  emit();
}
export const cloudDevice = () => kvGet('cloudDevice').catch(() => null);
export async function forgetCloud() {
  await kvDel('cloudDevice');
  Object.assign(S, { user: null, key: null, vault: null, v: 0, cloud: false });
}
