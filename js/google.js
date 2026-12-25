// One Google connection for everything: "Connect with Google" signs in once (with the Orbit relay's
// client) and asks for every permission Multiflow and its apps use: your account, Calendar, Gmail and
// Drive. The relay keeps the sign-in (encrypted) and hands back an account token, kept in the encrypted
// vault, so it syncs to all your devices. Gmail, Drive and Calendar then get short-lived Google tokens
// through the relay with googleAccess(), without asking again, on every device you are signed in to.
import { S, update } from './session.js';

export const DEFAULT_RELAY = 'https://notesino-edupage-relay.tomas217-notes.workers.dev';
const G = 'https://www.googleapis.com/auth/';
export const SCOPES = { calendar: G + 'calendar.events', gmail: G + 'gmail.modify', drive: [G + 'drive.appdata', G + 'drive.file'] };
const SCOPE = ['openid', 'email', 'profile', SCOPES.calendar, SCOPES.gmail, ...SCOPES.drive].join(' ');
let cfg = null;

export const google = () => S.vault?.google || null;
export const relayUrl = () => google()?.relayUrl || DEFAULT_RELAY;

export async function relayConfig() {
  if (cfg) return cfg;
  const r = await fetch(relayUrl() + '/config').catch(() => null);
  const d = r && await r.json().catch(() => null);
  if (!d?.googleClientId) throw new Error('The Orbit relay is not reachable or has no Google client set up.');
  return (cfg = d);
}
/* the Google client Gmail uses: the one typed in Settings, else the relay's */
export async function gmailClientId() {
  if (S.vault?.gmail?.clientId) return S.vault.gmail.clientId;
  try { return (await relayConfig()).googleClientId; } catch { return ''; }
}

export function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('Could not load Google sign-in. Are you online?'));
    document.head.append(s);
  });
}
/* call prepare() when the screen opens, so connect() can open Google's popup straight from the click */
let client = null, pending = null;
export async function prepare() {
  const c = await relayConfig(); await loadGis();
  const offline = (c.features || []).includes('gcal-offline');
  const opts = { client_id: c.googleClientId, scope: SCOPE, callback: r => pending?.ok(r), error_callback: e => pending?.no(e) };
  client = offline
    ? { kind: 'code', c: window.google.accounts.oauth2.initCodeClient({ ...opts, ux_mode: 'popup', select_account: true }) }
    : { kind: 'token', c: window.google.accounts.oauth2.initTokenClient(opts) };
}

export function connect() {
  if (!client) return Promise.reject(new Error('Google is still loading. Try again in a second.'));
  return new Promise((resolve, reject) => {
    pending = {
      ok: async r => {
        pending = null;
        try {
          if (r.error) throw new Error(r.error_description || r.error);
          const body = client.kind === 'code' ? { code: r.code, label: 'Multiflow' } : { accessToken: r.access_token, label: 'Multiflow' };
          if (client.kind === 'token') keep(r.access_token, r.expires_in, r.scope);
          const res = await fetch(relayUrl() + '/profile/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
          const d = await res.json().catch(() => null);
          if (!d?.ok) throw new Error(d?.error || 'The Orbit relay did not accept the sign-in.');
          if (d.google?.accessToken) keep(d.google.accessToken, d.google.expiresIn, d.google.scope);
          await update(v => {
            v.google = { relayUrl: relayUrl(), token: d.token, id: d.profile.id, name: d.profile.name, email: d.profile.email, picture: d.profile.picture, offline: !!d.google?.offline, scope: access?.scope || d.google?.scope || '', connectedAt: Date.now() };
          });
          resolve(d);
        } catch (e) { reject(e); }
      },
      no: e => { pending = null; reject(new Error(e?.type === 'popup_closed' ? 'The Google window was closed.' : 'Google sign-in could not open. Allow pop-ups and try again.')); }
    };
    if (client.kind === 'code') client.c.requestCode(); else client.c.requestAccessToken({ prompt: 'select_account' });
  });
}

export async function disconnect() {
  const g = google();
  forgetAccess();
  if (g?.token) fetch(g.relayUrl + '/me/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + g.token } }).catch(() => {});
  await update(v => { delete v.google; });
}

/* ---------- Google tokens for Gmail, Drive and Calendar ----------
   A short-lived token is kept for this tab. When it runs out, a new one comes from the relay
   (which holds the sign-in), so nothing asks you again. need: the scopes the caller must have. */
const AK = 'mf-gaccess';
let access = (() => { try { return JSON.parse(sessionStorage.getItem(AK)); } catch { return null; } })();
function keep(token, expiresIn, scope) {
  if (!token) return;
  access = { token, exp: Date.now() + ((+expiresIn || 3600) - 60) * 1000, scope: scope || access?.scope || '' };
  try { sessionStorage.setItem(AK, JSON.stringify(access)); } catch {}
}
export function forgetAccess() { access = null; try { sessionStorage.removeItem(AK); } catch {} }
const covers = (scope, need) => need.every(n => (scope || '').split(' ').includes(n));
/* does the connection include these permissions? (false for a connection made before they were asked for) */
export const granted = (...need) => covers(google()?.scope || access?.scope || '', need.flat());
let refreshing = null;
export async function googleAccess(need = []) {
  need = need.flat();
  const g = google();
  if (!g?.token) throw Object.assign(new Error('Connect with Google in Settings first.'), { needsConnect: true });
  if (access && access.exp > Date.now() && covers(access.scope, need)) return access.token;
  if (!g.offline) throw Object.assign(new Error('Your Google sign-in ran out. Connect with Google again in Settings.'), { needsConnect: true });
  refreshing ||= fetch(g.relayUrl + '/me/google/token', { method: 'POST', headers: { Authorization: 'Bearer ' + g.token } })
    .then(r => r.json()).catch(() => null).finally(() => { refreshing = null; });
  const d = await refreshing;
  if (!d?.ok) throw Object.assign(new Error(d?.error || 'Google is not reachable. Are you online?'), { needsConnect: /revoked|none|again/i.test((d?.step || '') + (d?.error || '')) });
  keep(d.accessToken, d.expiresIn, d.scope);
  if (d.scope && g.scope !== d.scope) update(v => { if (v.google) v.google.scope = d.scope; }).catch(() => {});
  if (!covers(access.scope, need)) throw Object.assign(new Error('Google did not give Multiflow this permission. Connect with Google again and allow everything.'), { needsConnect: true });
  return access.token;
}

/* send the Multiflow profile (name, pronouns, bio, picture) to the Orbit relay, keeping the
   Orbit-only parts (banner, decorations, effects) as they are. Picks the Multiflow username as the
   Orbit username when there is none yet. */
export async function syncProfile() {
  const g = google(); if (!g?.token) return null;
  const auth = { Authorization: 'Bearer ' + g.token };
  const cur = await fetch(g.relayUrl + '/me/profile', { headers: auth }).then(r => r.json()).catch(() => null);
  if (!cur?.ok) throw new Error(cur?.error || 'Could not reach your Orbit account.');
  const p = S.vault.profile, prev = cur.profile || {};
  const profile = { ...prev, name: (p.displayName || S.user.username).slice(0, 40), pronouns: (p.pronouns || '').slice(0, 24), bio: (p.bio || '').slice(0, 300) };
  if (!prev.handle) profile.handle = S.user.username.replace(/[^a-z0-9._]/g, '').slice(0, 32); else delete profile.handle;
  const body = { profile };
  const avSig = sig(p.avatar || '');
  if (avSig !== (g.syncedAvatar || sig(''))) body.avatar = p.avatar || '';
  const put = b => fetch(g.relayUrl + '/me/profile', { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(r => r.json()).catch(() => null);
  let d = await put(body);
  if (d?.step === 'handle-taken') { delete body.profile.handle; d = await put(body); }
  if (!d?.ok) throw new Error(d?.error || 'Orbit did not take the profile.');
  if ('avatar' in body) await update(v => { if (v.google) v.google.syncedAvatar = avSig; });
  return d.profile;
}
function sig(s) { let a = 0; for (let i = 0; i < s.length; i++) a = (a * 31 + s.charCodeAt(i)) | 0; return s.length + ':' + (a >>> 0).toString(36); }

/* what an app opened inside Multiflow receives */
export function sessionFor(app) {
  const p = S.vault.profile, g = google();
  const out = {
    type: 'mf:session', v: 1, data: !!app.store,
    profile: { username: S.user.username, displayName: p.displayName || S.user.username, pronouns: p.pronouns || '', bio: p.bio || '', accent: p.accent || '', avatar: p.avatar || '', email: g?.email || '' }
  };
  if (app.slug === 'notesino' && g?.token) out.notesino = { relayUrl: g.relayUrl, token: g.token, account: { id: g.id, name: g.name, email: g.email, picture: g.picture }, offline: !!g.offline };
  return out;
}
