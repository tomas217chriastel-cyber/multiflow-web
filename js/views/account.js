import { h, clear, icon, btn, busy, avatarEl, toast, dialog, confirmDialog, fmtDate, relTime } from '../dom.js';
import { title3 } from '../ui3.js';
import { S, update, changePassword, deleteAccount, signOut } from '../session.js';
import { applyTheme, applyMotion } from '../theme.js';
import { pickAvatar } from '../avatar.js';
import { ACCENTS } from '../auth.js';
import { strength } from '../crypto.js';
import { mailState } from './mail.js';
import { google, prepare, connect, disconnect, syncProfile, granted, SCOPES } from '../google.js';
import { cloud, onCloud, enableCloud, disableCloud, syncNow, prepareGoogle, googleEmail } from '../cloud.js';
import { CLOUD } from '../mode.js';
import { getProjects } from '../data.js';
import { projIcon } from './projects.js';

const save = (fn, ok) => update(fn).then(() => ok && toast(ok, { type: 'success' }), e => toast(e.message, { type: 'error' }));

export async function profileView(view) {
  const draw = () => {
    const p = S.vault.profile;
    const draft = { ...p };
    const avatarBox = h('div');
    const drawAvatar = () => clear(avatarBox, avatarEl({ ...draft, username: S.user.username }));
    drawAvatar();
    const name = h('input.input', { id: 'pf-name', value: draft.displayName, maxlength: 40 });
    const pron = h('input.input', { id: 'pf-pron', value: draft.pronouns || '', maxlength: 24, placeholder: 'optional' });
    const bio = h('textarea.textarea', { id: 'pf-bio', value: draft.bio || '', maxlength: 190, rows: 3, placeholder: 'A line about you' });
    const accents = h('div.accent-row');
    const drawAccents = () => clear(accents, ACCENTS.map(c => h('button', { type: 'button', style: { '--c': c }, 'aria-label': 'Accent ' + c, 'aria-pressed': String(c === draft.accent), onclick: () => { draft.accent = c; drawAccents(); drawAvatar(); banner.style.setProperty('--pc', c); } })));
    drawAccents();
    const banner = h('div.profile-banner', { style: { '--pc': draft.accent } });
    const saveBtn = btn('Save profile', { variant: 'primary', icon: 'save', type: 'submit' });
    clear(view,
      h('div.page-head', h('div', title3('Account', 'Profile'))),
      h('div.settings',
        h('div.card.profile-head.enter', banner, avatarBox,
          h('div.grow.profile-who', h('h2.t-h1.t-clip', p.displayName || S.user.username),
            h('p.t-caption', '@' + S.user.username + (p.pronouns ? ' · ' + p.pronouns : '') + ' · this picture and name are used by every app'),
            p.bio ? h('p.t-body', p.bio) : null),
          h('div.row.wrap',
            btn('Change picture', { icon: 'camera', size: 'sm', onClick: async () => { const u = await pickAvatar(); if (u) { draft.avatar = u; drawAvatar(); } } }),
            draft.avatar ? btn('Remove picture', { variant: 'ghost', size: 'sm', onClick: () => { draft.avatar = ''; drawAvatar(); } }) : null)),
        appsBox,
        h('form.card.stack.enter', { style: { gap: '16px' }, onsubmit: async e => {
          e.preventDefault();
          Object.assign(draft, { displayName: name.value.trim() || S.user.username, pronouns: pron.value.trim(), bio: bio.value.trim() });
          await busy(saveBtn, () => save(v => { v.profile = { ...v.profile, ...draft }; }, google() ? 'Profile saved for Multiflow and your apps' : 'Profile saved'));
          if (google()) syncProfile().catch(e => toast('Orbit profile not updated: ' + e.message, { type: 'error' }));
          draw();
        } },
          h('h2.t-h2', 'Edit profile'),
          h('div.field', h('label', { for: 'pf-name' }, 'Display name'), name),
          h('div.field', h('label', { for: 'pf-pron' }, 'Pronouns'), pron),
          h('div.field', h('label', { for: 'pf-bio' }, 'About you'), bio, h('span.t-hint', 'Up to 190 characters.')),
          h('div.field', h('span.label', 'Accent colour'), accents, h('span.t-hint', 'Used for your avatar, highlights and focus rings.')),
          h('dl.kv', h('dt', 'Member since'), h('dd', fmtDate(S.user.created)), h('dt', 'Storage'), h('dd', 'Encrypted on your Multiflow server'), h('dt', 'Encryption'), h('dd', 'AES-256-GCM, key from your password')),
          h('div.row', saveBtn))));
  };
  const appsBox = h('section.profile-apps');
  draw();
  getProjects().then(({ projects }) => {
    const apps = projects.filter(x => x.app && x.app.kind !== 'link');
    if (!apps.length) return;
    clear(appsBox, h('div.block-head', h('h2.t-h2', 'Your apps'), h('p.t-hint', 'Each app can keep its own picture; what you earn and save in it stays with your Multiflow account on every device.')),
      h('div.profile-app-grid', apps.map(x => h('a.card.profile-app', { href: '#/projects/' + x.id + (x.app.kind === 'desktop' ? '' : '/app') },
        projIcon(x), h('div.grow', h('b.t-clip', x.name), h('p.t-hint', x.app.kind === 'desktop' ? 'Desktop app on this PC' : x.app.store ? 'Uses this profile · data synced' : 'Uses this profile'))))));
  }).catch(() => {});
}

export async function settingsView(view, _ctx, { lock, signOutAll }) {
  const st = S.vault.settings;
  const themeSeg = h('div.seg', { role: 'group', 'aria-label': 'Theme' });
  const drawTheme = () => clear(themeSeg, [['system', 'monitor', 'System'], ['light', 'sun', 'Light'], ['dark', 'moon', 'Dark']].map(([v, ic, l]) =>
    h('button', { type: 'button', 'aria-pressed': String((S.vault.settings.theme || 'system') === v), onclick: () => { applyTheme(v); save(x => { x.settings.theme = v; }); drawTheme(); } }, icon(ic), l)));
  drawTheme();
  const motion = h('input.switch', { type: 'checkbox', checked: st.motion !== 'reduced', 'aria-label': 'Animations', onchange: () => { const m = motion.checked ? 'full' : 'reduced'; applyMotion(m); save(x => { x.settings.motion = m; }); } });
  const cid = h('input.input', { id: 'set-cid', value: S.vault.gmail?.clientId || '', placeholder: '1234567890-abc.apps.googleusercontent.com', spellcheck: false });

  clear(view,
    h('div.page-head', h('div', title3('Settings', 'Sync, sign-in and look'), h('p.t-caption', 'Cloud sync, connections and how Multiflow looks.'))),
    h('div.settings',
      h('div.stack',
        cloudCard(_ctx),
        googleCard(view, _ctx, lock, cid, save),
        h('section.card.enter', h('h2.t-h2', 'Look'),
          h('div.set-row', h('div', h('p.t-h3', 'Theme'), h('p.t-hint', 'System follows your device.')), themeSeg),
          h('div.set-row', h('div', h('p.t-h3', 'Animations'), h('p.t-hint', 'Hover, tap and page motion.')), motion))),
      h('div.stack',
        h('section.card.enter', h('h2.t-h2', 'Security'),
          h('div.set-row.pc-only', h('div', h('p.t-h3', 'Password'), h('p.t-hint', 'Re-encrypts all your data with a new key.')), btn('Change', { size: 'sm', icon: 'key', onClick: passwordDialog })),
          h('div.set-row', h('div', h('p.t-h3', 'Sign out'), h('p.t-hint', 'Forgets this device.')), btn('Sign out', { size: 'sm', icon: 'logout', onClick: signOutAll })),
          h('div.set-row.pc-only', h('div', h('p.t-h3.t-danger', 'Delete account'), h('p.t-hint', 'Removes your account and encrypted data from the server.')), btn('Delete', { size: 'sm', variant: 'danger', icon: 'trash', onClick: () => deleteDialog(lock) }))),
        h('section.card.enter', h('h2.t-h2', 'How your data is protected'),
          h('ul.t-caption', { style: { paddingLeft: '18px', display: 'grid', gap: '6px', marginBottom: 0 } },
            h('li', 'Your password is stretched with PBKDF2 (600,000 rounds) on this device and never sent.'),
            h('li', 'Profile, picture, settings and the Gmail client ID are encrypted with AES-256-GCM before they reach the server.'),
            h('li', 'The server only stores a scrypt hash of a separate sign-in key, and limits wrong tries to 5 per 15 minutes.'),
            h('li', 'Connect with Google: your Orbit relay keeps the Google sign-in (encrypted) so every device signed in to Multiflow can use Gmail, Drive and Calendar without signing in again. The short-lived Google tokens stay in the tab.'),
            h('li', 'Apps opened inside Multiflow (Orbit, Reps) run on their own origin and only get your profile, plus the Orbit account token for Orbit.'),
            h('li', 'Cloud sync keeps your account and project list in Google Drive’s hidden app storage, encrypted with your password the same way.'),
            h('li', 'Project files are your real folders on this PC. With Cloud sync on, a plain copy goes to the Multiflow folder in your Google Drive, without node_modules, backups, .env and key files.')))))
  );
}

/* your account and project files in your Google Drive, so the cloud version can open them anywhere */
const WEB = 'https://tomas217chriastel-cyber.github.io/multiflow-web/';
function cloudCard(ctx) {
  const card = h('section.card.enter');
  const draw = () => {
    card.classList.toggle('band3', !CLOUD && !S.vault.cloud);
    if (CLOUD) return clear(card, h('h2.t-h2', 'Cloud'),
      h('div.set-row', h('div', h('p.t-h3', 'Reading from Google Drive'), h('p.t-hint', (googleEmail() || 'Google') + (cloud.last ? ' · copied from your PC ' + relTime(cloud.last) : ''))), h('span.badge.badge-success', icon('cloud'), 'Cloud')),
      h('p.t-hint', { style: { marginTop: '8px' } }, 'Profile and settings changes save to Drive and reach your PC. Files, git and desktop apps can only be changed on the PC.'));
    const c = S.vault.cloud;
    if (!c) {
      const on = btn('Turn on', { variant: 'primary', icon: 'cloud', onClick: () => busy(on, () => enableCloud().then(() => { toast('Cloud sync is on', { type: 'success' }); draw(); }, e => { toast(e.message, { type: 'error' }); draw(); })) });
      on.disabled = true;
      prepareGoogle().then(() => { on.disabled = false; }, e => toast(e.message, { type: 'error' }));
      on.lastChild.textContent = 'Turn on cloud sync';
      return clear(card, h('h2.t-h2', 'Cloud sync is off.'),
        h('p.lede3', { style: { margin: '14px 0 24px' } }, 'Copies your account (encrypted) and your projects to your own Google Drive, so you can open Multiflow on your phone and see every app and file, even when this PC is off.'),
        on);
    }
    const st = cloud.status, running = st === 'syncing';
    const progress = cloud.total ? ' ' + cloud.done + '/' + cloud.total : '';
    const now = btn(running ? 'Syncing…' : 'Sync now', { size: 'sm', variant: 'soft', icon: 'refresh', disabled: running, onClick: () => syncNow({ interactive: true }).then(() => toast('Synced', { type: 'success' }), e => toast(e.message, { type: 'error' })) });
    const off = btn('Turn off', { size: 'sm', variant: 'ghost', onClick: async () => {
      if (!(await confirmDialog({ title: 'Turn off Cloud sync?', body: 'Multiflow stops updating your Google Drive. What is already there stays; delete the Multiflow folder in Drive if you want it gone.', ok: 'Turn off', danger: true }))) return;
      await disableCloud(); draw();
    } });
    clear(card, h('h2.t-h2', 'Cloud sync'),
      h('div.set-row',
        h('div', h('p.t-h3', running ? (cloud.msg || 'Syncing…') + progress : st === 'error' || st === 'paused' ? cloud.msg : 'On'),
          h('p.t-hint', c.email + (cloud.last ? ' · last sync ' + relTime(cloud.last) : ''))),
        h('div.row', now, off)),
      spaceMeter(),
      h('div.set-row', h('div', h('p.t-h3', 'On your phone'), h('p.t-hint', 'Open this address and sign in with ' + c.email + ' and your Multiflow password. Add it to your home screen to use it like an app.')),
        btn('Copy link', { size: 'sm', icon: 'copy', onClick: () => navigator.clipboard.writeText(WEB).then(() => toast('Link copied', { type: 'success' })) })));
  };
  draw();
  const unsub = onCloud(draw);
  ctx?.onCleanup?.(unsub);
  return card;
}

/* one Google connection for Multiflow and its apps: sign-in, Orbit, Gmail, Drive and Calendar */
const USES = [
  ['user', 'Orbit account', 'Notes, friends and shared boards; your Multiflow profile is your Orbit profile', () => true],
  ['mail', 'Gmail', 'Read and clean up your inbox in Mail', () => granted(SCOPES.gmail)],
  ['cloud', 'Google Drive', 'Cloud sync and synced app data', () => granted(SCOPES.drive)],
  ['calendar', 'Google Calendar', 'Orbit reminders and events', () => granted(SCOPES.calendar)]
];
function googleCard(view, ctx, lock, cid, save) {
  const card = h('section.card.enter');
  const go = (label, variant = 'primary') => {
    const c = btn(label, { variant, icon: 'link', onClick: () => busy(c, async () => {
      try {
        await connect();
        await syncProfile().catch(e => toast('Connected, but the profile did not sync: ' + e.message, { type: 'error' }));
        toast('Connected with Google', { type: 'success' }); draw();
      } catch (e) { toast(e.message, { type: 'error' }); }
    }) });
    c.disabled = true;
    prepare().then(() => { c.disabled = false; }, e => toast(e.message, { type: 'error' }));
    return c;
  };
  const uses = on => h('ul.g-uses', USES.map(([ic, name, what, ok]) => {
    const has = on && ok();
    return h('li', h('span.g-use-ic', icon(ic)), h('div.grow', h('b', name), h('span.t-hint', what)), on ? h('span.badge' + (has ? '.badge-success' : ''), has ? 'On' : 'Not allowed') : null);
  }));
  const advanced = () => h('details.adv', h('summary.t-caption', 'Use your own Google client for Gmail instead'),
    h('div.field', { style: { marginTop: '12px' } }, h('label', { for: 'set-cid' }, 'Google OAuth client ID'), cid,
      h('span.t-hint', 'Leave empty to use Connect with Google. Stored encrypted in your vault.')),
    h('div.row.wrap', { style: { marginTop: '12px' } },
      btn('Save client ID', { variant: 'soft', icon: 'save', onClick: () => { mailState.reset(); save(x => { x.gmail = { ...x.gmail, clientId: cid.value.trim() }; }, 'Saved'); } })));
  const draw = () => {
    const g = google();
    if (!g) return clear(card, h('h2.t-h2', 'Connections'),
      h('div.set-row', h('div.stack', { style: { gap: '4px' } }, h('p.t-h3', 'Not connected'),
        h('p.t-hint', 'Connect once and Multiflow and its apps use your Google account on every device you sign in to.')), go('Connect with Google')),
      uses(false), advanced());
    const missing = USES.some(u => !u[3]());
    const sync = btn('Sync profile', { size: 'sm', variant: 'soft', icon: 'refresh', onClick: () => busy(sync, () => syncProfile().then(() => toast('Profile sent to Orbit', { type: 'success' }), e => toast(e.message, { type: 'error' }))) });
    clear(card, h('h2.t-h2', 'Connections'),
      h('div.set-row',
        h('div.row', { style: { gap: '12px' } },
          g.picture ? h('img.g-pic', { src: g.picture, alt: '', referrerpolicy: 'no-referrer', width: 36, height: 36 }) : icon('user'),
          h('div', h('p.t-h3', g.name || 'Google'), h('p.t-hint', g.email + (g.offline ? ' · stays connected on all your devices' : ' · this device only, until the tab closes')))),
        h('div.row', sync, btn('Disconnect', { size: 'sm', variant: 'ghost', onClick: async () => {
          if (!(await confirmDialog({ title: 'Disconnect Google?', body: 'Orbit, Gmail, Drive sync and Calendar stop working in Multiflow until you connect again. Your notes, mail and files stay in your Google and Orbit accounts.', ok: 'Disconnect', danger: true }))) return;
          await disconnect(); mailState.disconnect(); toast('Google disconnected', { type: 'success' }); draw();
        } }))),
      missing ? h('div.set-row', h('div', h('p.t-h3', 'Allow the rest'), h('p.t-hint', 'This connection was made before Multiflow asked for everything. Connect again once and allow all.')), go('Allow everything', 'soft')) : null,
      uses(true), advanced());
  };
  draw();
  return card;
}

function passwordDialog() {
  return dialog(close => {
    const cur = h('input.input', { type: 'password', id: 'pw-cur', autocomplete: 'current-password' });
    const nw = h('input.input', { type: 'password', id: 'pw-new', autocomplete: 'new-password' });
    const nw2 = h('input.input', { type: 'password', id: 'pw-new2', autocomplete: 'new-password' });
    const err = h('p.t-caption.t-danger', { hidden: true, role: 'alert' });
    const ok = btn('Change password', { variant: 'primary', type: 'submit' });
    return h('form.stack', { style: { gap: '14px' }, onsubmit: async e => {
      e.preventDefault(); err.hidden = true;
      const fail = m => { err.textContent = m; err.hidden = false; };
      if (nw.value.length < 10 || strength(nw.value) < 2) return fail('Pick a stronger password (10+ characters, mixed).');
      if (nw.value !== nw2.value) return fail('The new passwords are different.');
      await busy(ok, () => changePassword(cur.value, nw.value).then(() => { toast('Password changed. Other devices were signed out.', { type: 'success' }); close(true); }, x => fail(x.message)));
    } },
      h('h2.t-h2', 'Change password'),
      h('div.field', h('label', { for: 'pw-cur' }, 'Current password'), cur),
      h('div.field', h('label', { for: 'pw-new' }, 'New password'), nw),
      h('div.field', h('label', { for: 'pw-new2' }, 'Repeat new password'), nw2),
      err, h('div.dialog-actions', btn('Cancel', { variant: 'ghost', onClick: () => close(false) }), ok));
  }, { label: 'Change password' });
}

async function deleteDialog(lock) {
  if (!(await confirmDialog({ title: 'Delete your account?', body: 'Your profile, picture and settings are removed from the server and cannot be recovered. Your project folders and Gmail are not touched.', ok: 'Continue', danger: true }))) return;
  await dialog(close => {
    const pw = h('input.input', { type: 'password', id: 'del-pw', autocomplete: 'current-password' });
    const err = h('p.t-caption.t-danger', { hidden: true, role: 'alert' });
    const ok = btn('Delete forever', { variant: 'danger', type: 'submit', icon: 'trash' });
    return h('form.stack', { style: { gap: '14px' }, onsubmit: async e => {
      e.preventDefault();
      await busy(ok, () => deleteAccount(pw.value).then(() => { close(true); mailState.reset(); toast('Account deleted', { type: 'success' }); location.hash = ''; lock(); }, x => { err.textContent = x.message; err.hidden = false; }));
    } }, h('h2.t-h2', 'Confirm with your password'), h('div.field', h('label', { for: 'del-pw' }, 'Password'), pw), err,
      h('div.dialog-actions', btn('Cancel', { variant: 'ghost', onClick: () => close(false) }), ok));
  }, { label: 'Delete account' });
}

/* how full your Google Drive is; Multiflow warns once a day from 85% */
const gb = n => (n / 1073741824).toFixed(n < 10737418240 ? 1 : 0) + ' GB';
function spaceMeter() {
  const sp = cloud.space;
  if (!sp) return null;
  const pc = Math.round(sp.share * 100), tone = pc >= 95 ? 'bad' : pc >= 85 ? 'warn' : 'ok';
  return h('div.space', { 'data-tone': tone },
    h('div.row.between', h('p.t-h3', 'Google Drive space'), h('span.space-num', `${gb(sp.used)} of ${gb(sp.limit)} · ${pc}%` + (tone === 'bad' ? ' · almost full' : tone === 'warn' ? ' · running low' : ''))),
    h('div.space-bar', { role: 'meter', 'aria-label': 'Google Drive space used', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pc) }, h('span', { style: { width: Math.min(100, pc) + '%' } })),
    h('p.t-hint', 'Multiflow warns you once a day from 85% full.'));
}
