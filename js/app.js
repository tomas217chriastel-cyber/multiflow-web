// App entry: auth gate, top bar with tabs, hash router.
import './theme.js';
import { applyTheme, applyMotion, applyAccent } from './theme.js';
import { h, clear, icon, btn, openMenu, avatarEl, toast } from './dom.js';
import { onSignedOut, setApiHandler } from './api.js';
import { S, resume, signOut, onVault, useCloudPush, cloudDevice, openCloud, forgetCloud } from './session.js';
import { renderAuth } from './auth.js';
import { renderCloudAuth } from './cloudauth.js';
import { CLOUD, DESKTOP } from './mode.js';
import { cloud, onCloud, cloudApi, pushFromCloud, startPcSync, syncNow, googleToken, googleEmail, googleForget, readAccount, openAccount, loadSnapshot } from './cloud.js';
import { relTime } from './dom.js';
import { homeView } from './views/home.js';
import { projectsView, projectView, dropParkedApps } from './views/projects.js';
import { mailView, mailState } from './views/mail.js';
import { githubView } from './views/github.js';
import { changesView } from './views/changes.js';
import { profileView, settingsView } from './views/account.js';
import { buildDock, glassFilter } from './dock.js';
import { searchButton, wireSearchKey, openSearch } from './search.js';

const root = document.getElementById('app');
/* inside the Multiflow desktop app (Electron): the top bar doubles as the window's title bar */
if (DESKTOP) document.documentElement.classList.add('is-desktop');
const TABS = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'projects', label: 'Projects', icon: 'folder' },
  { id: 'mail', label: 'Mail', icon: 'mail' },
  { id: 'changes', label: 'Changes', icon: 'commit', pc: true },
  { id: 'github', label: 'GitHub', icon: 'github' }
].filter(t => !(t.pc && CLOUD));
let shell = null, cleanup = null, lastKey = '';

async function boot() {
  if ('serviceWorker' in navigator && location.hostname !== '') navigator.serviceWorker.register('sw.js').catch(() => {});
  onSignedOut(() => { if (S.user) { toast('You were signed out.', { type: 'info' }); lock(); } });
  if (CLOUD) {
    setApiHandler(cloudApi); useCloudPush(pushFromCloud);
    if (await cloudResume()) return enter();
    return lock();
  }
  if (await resume()) return enter();
  lock();
}
/* cloud version: a remembered device with a Google sign-in still fresh in this tab opens straight away */
async function cloudResume() {
  const d = await cloudDevice();
  if (!d?.key) return false;
  try {
    await googleToken();
    const a = await readAccount();
    if (!a || a.username !== d.username) return false;
    await openCloud({ username: a.username, key: d.key, vault: await openAccount(a, d.key), remember: true, email: googleEmail() });
    return true;
  } catch { return false; }
}
async function signOutAll() {
  if (CLOUD) { await forgetCloud(); googleForget(); } else await signOut();
  mailState.reset(); location.hash = ''; lock();
}
function lock() {
  cleanup?.(); cleanup = null; dropParkedApps();
  shell = null; applyAccent(null);
  if (CLOUD) return renderCloudAuth(root, enter);
  renderAuth(root, enter, location.hash === '#/signup' ? 'signup' : 'signin');
}
function enter() {
  const st = S.vault.settings || {};
  applyTheme(st.theme || localStorage.getItem('mf-theme') || 'system');
  applyMotion(st.motion || 'full');
  applyAccent(S.vault.profile.accent);
  buildShell();
  if (!CLOUD) startPcSync();
  else loadSnapshot().then(x => { cloud.last = x.at; drawCloud(); }).catch(() => {});
  if (!location.hash || location.hash === '#/signup') location.hash = '#/home';
  route();
}

function buildShell() {
  const dock = buildDock(TABS);
  glassFilter();
  const me = h('button.me-btn', { type: 'button', 'aria-label': 'Account menu', onclick: () => openMenu(me, [
    { icon: 'user', label: 'Profile', run: () => go('#/profile') },
    { icon: 'settings', label: 'Settings', run: () => go('#/settings') },
    '-',
    { icon: 'logout', label: 'Sign out', danger: true, run: signOutAll }
  ]) });
  const themeBtn = btn('Switch light / dark', { variant: 'ghost', iconOnly: true, icon: 'moon', onClick: toggleTheme });
  const main = h('main.main', { id: 'main', tabindex: '-1' });
  const cloudBtn = h('button.btn.btn-ghost.btn-icon.cloud-btn', { type: 'button', onclick: cloudClick });
  const syncNote = h('span.sync-note', { 'aria-hidden': 'true' });
  /* phones: one pill. Search and your account sit at the end of the dock and the top bar goes away,
     so nothing has to be reached up by the clock */
  const phoneMe = h('button.dock-tab.dock-x.dock-me', { type: 'button', 'aria-label': 'You: profile, settings, theme and sync', onclick: () => openMenu(phoneMe, [
    { icon: 'user', label: 'Profile', run: () => go('#/profile') },
    { icon: 'settings', label: 'Settings', run: () => go('#/settings') },
    { icon: 'moon', label: 'Light or dark', run: toggleTheme },
    { icon: 'cloud', label: CLOUD ? 'Reload from Drive' : 'Cloud sync', run: cloudClick },
    '-',
    { icon: 'logout', label: 'Sign out', danger: true, run: signOutAll }
  ]) });
  dock.el.append(
    h('button.dock-tab.dock-x', { type: 'button', 'aria-label': 'Search', onclick: () => openSearch() }, h('span.dock-ic', icon('search')), h('span.dock-lb', 'Search')),
    phoneMe);
  shell = { dock, me, themeBtn, main, cloudBtn, phoneMe, syncNote };
  drawMe(); drawThemeBtn(); drawCloud();
  clear(root, h('div.shell',
    h('a.sr-only', { href: '#main' }, 'Skip to content'),
    h('header.topbar', h('div.topbar-inner.glass',
      h('a.brand', { href: '#/home', 'aria-label': 'Multiflow home' }, h('span.logo', icon('flow')), h('span.word', h('b', 'Multi'), h('span', 'flow'))),
      searchButton(),
      h('div.top-actions', syncNote, cloudBtn, themeBtn, me))),
    main,
    dock.el));
  if (wired) return;
  wired = true;
  wireSearchKey();
  onCloud(drawCloud);
  onVault(() => { if (shell && S.vault) { drawMe(); applyAccent(S.vault.profile.accent); } });
  mailState.onUnread(n => shell?.dock.setCount(n));
}
let wired = false;
function drawMe() {
  const p = S.vault.profile;
  if (shell.phoneMe) clear(shell.phoneMe, h('span.dock-ic', avatarEl({ ...p, username: S.user.username })), h('span.dock-lb', 'You'));
  clear(shell.me, avatarEl({ ...p, username: S.user.username }), h('span.who', h('b', p.displayName || S.user.username), h('span', '@' + S.user.username)));
}
/* the small cloud button: sync state on the PC, "copied from your PC" age in the cloud version */
function drawCloud() {
  if (!shell) return;
  const b = shell.cloudBtn;
  let label, state;
  if (CLOUD) { label = cloud.last ? 'Copied from your PC ' + relTime(cloud.last) + ' · tap to reload' : 'Reload from Google Drive'; state = 'idle'; }
  else if (!S.vault?.cloud) { label = 'Cloud sync is off · open Settings to turn it on'; state = 'off'; }
  else if (cloud.status === 'syncing') { label = cloud.msg + (cloud.total ? ` ${cloud.done}/${cloud.total}` : ''); state = 'syncing'; }
  else if (cloud.status === 'paused' || cloud.status === 'error') { label = cloud.msg; state = cloud.status; }
  else { label = 'Synced to Google Drive' + (cloud.last ? ' ' + relTime(cloud.last) : '') + ' · click to sync now'; state = 'idle'; }
  b.dataset.state = state; b.title = label; b.setAttribute('aria-label', label);
  const short = CLOUD ? (cloud.last ? 'Copied ' + relTime(cloud.last) : 'From Google Drive') : !S.vault?.cloud ? 'Sync off' : cloud.status === 'syncing' ? 'Syncing…' : state === 'idle' ? (cloud.last ? 'Synced ' + relTime(cloud.last) : 'Sync on') : 'Sync stopped';
  shell.syncNote.dataset.state = state; shell.syncNote.replaceChildren(h('i'), short);
  b.replaceChildren(icon('cloud'), h('span.cloud-dot'));
}
async function cloudClick() {
  if (CLOUD) { try { await googleToken({ interactive: true, hint: googleEmail() }); const s = await loadSnapshot(true); cloud.last = s.at; drawCloud(); toast('Up to date with your PC', { type: 'success' }); route(); } catch (e) { toast(e.message, { type: 'error' }); } return; }
  if (!S.vault?.cloud) return go('#/settings');
  syncNow({ interactive: true }).then(() => toast('Synced to Google Drive', { type: 'success' }), e => toast(e.message, { type: 'error' }));
}
function drawThemeBtn() {
  const dark = document.documentElement.dataset.theme === 'dark';
  shell.themeBtn.replaceChildren(icon(dark ? 'sun' : 'moon'));
  shell.themeBtn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  shell.themeBtn.title = shell.themeBtn.getAttribute('aria-label');
}
async function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  const swap = () => { applyTheme(next); drawThemeBtn(); };
  if (document.startViewTransition && document.documentElement.dataset.motion !== 'reduced') document.startViewTransition(swap); else swap();
  const { update } = await import('./session.js');
  update(v => { v.settings.theme = next; }).catch(e => toast(e.message, { type: 'error' }));
}
export const go = hash => { location.hash = hash; };

async function route() {
  if (!shell) return;
  const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').map(decodeURIComponent);
  const [section = 'home', id, sub] = parts;
  shell.dock.setCurrent(section);
  cleanup?.(); cleanup = null;
  const key = section + '/' + (id || '');
  if (key !== lastKey) window.scrollTo({ top: 0 });
  lastKey = key;
  const view = h('div.view');
  clear(shell.main, view);
  const fns = [];
  cleanup = () => fns.forEach(f => { try { f(); } catch {} });
  const ctx = { go, onCleanup: fn => { fns.push(fn); } };
  try {
    if (section === 'home') await homeView(view, ctx);
    else if (section === 'projects' && id) await projectView(view, id, sub || 'overview', ctx);
    else if (section === 'projects') await projectsView(view, ctx);
    else if (section === 'mail') await mailView(view, ctx);
    else if (section === 'changes') await changesView(view, ctx);
    else if (section === 'github') await githubView(view, id, ctx);
    else if (section === 'profile') await profileView(view, ctx);
    else if (section === 'settings') await settingsView(view, ctx, { lock, signOutAll });
    else go('#/home');
  } catch (e) {
    if (e.status === 401) return;
    if (e.needsClick) return clear(view, h('div.card.empty', icon('cloud'), h('p.t-h3', 'Sign in to Google again'), h('p.t-caption', 'Google sign-ins last an hour. One tap and you are back.'), btn('Continue', { variant: 'primary', icon: 'link', onClick: () => googleToken({ interactive: true, hint: googleEmail() }).then(route, x => toast(x.message, { type: 'error' })) })));
    clear(view, h('div.card.empty', icon('alert'), h('p.t-h3', 'Something went wrong'), h('p.t-caption', e.message), btn('Try again', { icon: 'refresh', onClick: route })));
  }
  document.title = (TABS.find(t => t.id === section)?.label || section[0].toUpperCase() + section.slice(1)) + ' · Multiflow';
}
window.addEventListener('hashchange', route);
boot();
