// Gmail in the browser: mail goes straight between this page and Google. The permission comes from
// "Connect with Google" (google.js); a client ID typed in Settings still works the old way.
import { h, clear, icon, btn, busy, toast, relTime, fmtDate, initials, hueFor, skeleton, confirmDialog, dialog } from '../dom.js';
import { title3 } from '../ui3.js';
import { S, update } from '../session.js';
import { gmailClientId, loadGis, google as gAccount, googleAccess, granted, SCOPES, prepare, connect, syncProfile } from '../google.js';

const SCOPE = 'https://www.googleapis.com/auth/gmail.modify';
const G = 'https://gmail.googleapis.com/gmail/v1/users/me/';
let tok = null, tokExp = 0, client = null, unread = 0;
const unreadSubs = new Set();
const setUnread = n => { unread = n; unreadSubs.forEach(f => f(n)); };

/* Gmail through "Connect with Google" whenever that connection includes Gmail; a client ID saved in
   Settings is only used when it does not */
const viaGoogle = () => !!gAccount()?.token && granted(SCOPES.gmail);
export const mailState = {
  connected: () => viaGoogle() || (!!tok && Date.now() < tokExp),
  unread: () => unread,
  onUnread: fn => { unreadSubs.add(fn); return () => unreadSubs.delete(fn); },
  disconnect() { if (tok && window.google) google.accounts.oauth2.revoke(tok, () => {}); tok = null; tokExp = 0; setUnread(0); },
  reset() { tok = null; tokExp = 0; client = null; setUnread(0); }
};

async function token(interactive) {
  if (viaGoogle()) return googleAccess([SCOPES.gmail]);
  if (!!tok && Date.now() < tokExp) return tok;
  const cid = await gmailClientId();
  if (!cid) throw new Error('No Google client is available. Add a client ID in Settings.');
  await loadGis();
  return new Promise((res, rej) => {
    client = google.accounts.oauth2.initTokenClient({
      client_id: cid, scope: SCOPE, login_hint: gAccount()?.email || undefined,
      callback: r => { if (r.error) return rej(new Error(r.error_description || r.error)); tok = r.access_token; tokExp = Date.now() + (r.expires_in - 60) * 1000; res(tok); },
      error_callback: e => rej(new Error(e.type === 'popup_closed' ? 'Google sign-in was closed.' : e.message || 'Google sign-in failed'))
    });
    client.requestAccessToken({ prompt: interactive ? 'consent' : '' });
  });
}
/* Gmail allows each person only so much per second: at most 4 requests run at once, and a
   "too many requests" answer waits and tries again (1, 2, 4, 8 s) instead of showing an error */
const LANES = 4; let running = 0; const waiting = [];
const lane = () => running < LANES ? (running++, Promise.resolve()) : new Promise(r => waiting.push(r));
const free = () => { const next = waiting.shift(); next ? next() : running--; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
/* write and send a new email from your Gmail */
const b64u = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const mimeWord = s => /^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + btoa(unescape(encodeURIComponent(s))) + '?=';
export function composeDialog(pre = {}) {
  return dialog(close => {
    const to = h('input.input', { id: 'cp-to', type: 'email', multiple: true, value: pre.to || '', autocomplete: 'email', placeholder: 'name@example.com' });
    const subj = h('input.input', { id: 'cp-subj', value: pre.subject || '', maxlength: 200 });
    const body = h('textarea.textarea', { id: 'cp-body', rows: 8, value: pre.body || '' });
    const err = h('p.t-caption.t-danger', { hidden: true, role: 'alert' });
    const ok = btn('Send', { variant: 'primary', type: 'submit', icon: 'mail' });
    return h('form.stack', { style: { gap: '14px', minWidth: 'min(520px, 80vw)' }, onsubmit: async e => {
      e.preventDefault(); err.hidden = true;
      const fail = m => { err.textContent = m; err.hidden = false; };
      if (!to.value.trim() || !to.checkValidity()) return fail('Add who it goes to, as an email address.');
      const raw = ['To: ' + to.value.trim(), 'Subject: ' + mimeWord(subj.value.trim()), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: 8bit', '', body.value].join('\r\n');
      await busy(ok, () => gmail('messages/send', { method: 'POST', body: JSON.stringify({ raw: b64u(raw) }) }).then(() => { close(true); toast('Sent to ' + to.value.trim(), { type: 'success' }); }, x => fail(x.message)));
    } },
      h('h2.t-h2', 'Write an email'),
      h('div.field', h('label', { for: 'cp-to' }, 'To'), to),
      h('div.field', h('label', { for: 'cp-subj' }, 'Subject'), subj),
      h('div.field', h('label', { for: 'cp-body' }, 'Message'), body), err,
      h('div.dialog-actions', btn('Cancel', { variant: 'ghost', onClick: () => close(false) }), ok));
  }, { label: 'Write an email' });
}

async function gmail(path, opts = {}) {
  const t = await token(false);
  for (let tries = 0; ; tries++) {
    await lane();
    let r; try { r = await fetch(G + path, { ...opts, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' } }); } finally { free(); }
    if (r.status === 401) { tok = null; if (viaGoogle()) { const { forgetAccess } = await import('../google.js'); forgetAccess(); } throw new Error('Gmail sign-in expired. Try again.'); }
    if (r.ok) return r.status === 204 ? {} : r.json();
    const err = (await r.json().catch(() => ({}))).error || {};
    const limited = r.status === 429 || (r.status === 403 && /rate|quota|limit/i.test((err.errors?.[0]?.reason || '') + ' ' + (err.message || '')));
    if (limited && tries < 4) { await sleep(1000 * 2 ** tries + Math.random() * 300); continue; }
    throw new Error(limited ? 'Gmail is busy: too many requests in a short time. Wait a minute and try again.' : err.message || 'Gmail request failed');
  }
}

const FOLDERS = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox', q: { labelIds: 'INBOX' } },
  { id: 'unread', label: 'Unread', icon: 'mail', q: { labelIds: 'INBOX', q: 'is:unread' } },
  { id: 'starred', label: 'Starred', icon: 'star', q: { labelIds: 'STARRED' } },
  { id: 'trash', label: 'Trash', icon: 'trash', q: { labelIds: 'TRASH' } }
];

export async function mailView(view, ctx) {
  const head = h('div.page-head', h('div', title3('Mail', 'Inbox')));
  if (!(await gmailClientId())) return clear(view, head, setupCard(() => mailView(view, ctx)));
  if (!mailState.connected()) {
    // custom client ID: the old per-tab Gmail sign-in
    if (S.vault?.gmail?.clientId) {
      const c = btn('Connect Gmail', { variant: 'primary', size: 'lg', icon: 'mail', onClick: () => busy(c, () => token(true).then(() => mailView(view, ctx), e => toast(e.message, { type: 'error' }))) });
      return clear(view, head, h('div.card.empty.enter', icon('mail'), h('h2.t-h2', 'Connect your Gmail'),
        h('p.t-caption', { style: { maxWidth: '420px' } }, 'Uses the client ID from Settings. The sign-in stays in this tab only.'), c));
    }
    const c = btn('Connect with Google', { variant: 'primary', size: 'lg', icon: 'link', disabled: true, onClick: () => busy(c, async () => {
      try { await connect(); await syncProfile().catch(() => {}); mailView(view, ctx); } catch (e) { toast(e.message, { type: 'error' }); }
    }) });
    prepare().then(() => { c.disabled = false; }, e => toast(e.message, { type: 'error' }));
    return clear(view, head, h('div.card.empty.enter', icon('mail'), h('h2.t-h2', gAccount()?.token ? 'Allow Gmail' : 'Connect with Google'),
      h('p.t-caption', { style: { maxWidth: '440px' } }, gAccount()?.token
        ? 'Your Google connection was made before Multiflow asked for Gmail. Connect again and allow everything, once, for all your devices.'
        : 'One sign-in for Multiflow and its apps: your Orbit account, Gmail, Google Drive and Calendar. You do it once and every device signed in to Multiflow can use it.'), c));
  }
  const st = { folder: 'inbox', q: '', items: [], selected: new Set(), open: null, next: null };
  const items = h('div.mail-items');
  const reader = h('div.card.reader');
  const wrap = h('div.mail.enter');
  const search = h('input.input.has-icon', { type: 'search', placeholder: 'Search mail', 'aria-label': 'Search mail', onkeydown: e => { if (e.key === 'Enter') { st.q = search.value.trim(); load(); } } });
  const seg = h('div.seg', { role: 'group', 'aria-label': 'Folder', style: { overflowX: 'auto', maxWidth: '100%' } });
  const bulk = h('div.row');
  const drawSeg = () => clear(seg, FOLDERS.map(f => h('button', { type: 'button', 'aria-pressed': String(st.folder === f.id), onclick: () => { st.folder = f.id; drawSeg(); load(); } }, icon(f.icon), f.label)));
  drawSeg();
  const refresh = btn('Refresh', { variant: 'ghost', iconOnly: true, icon: 'refresh', onClick: () => busy(refresh, load) });
  const unreadTag = h('span.badge.badge-accent', { hidden: !unread }, unread + ' unread');
  ctx.onCleanup?.(mailState.onUnread(n => { unreadTag.hidden = !n; unreadTag.textContent = n + ' unread'; }));
  clear(view, h('div.page-head', h('div.row.wrap', { style: { gap: '12px', alignItems: 'flex-end' } }, title3('Mail', 'Inbox'), unreadTag, btn('Write an email', { size: 'sm', variant: 'primary', icon: 'edit', onClick: () => composeDialog() })),
    viaGoogle() ? btn('Google settings', { variant: 'ghost', size: 'sm', icon: 'settings', onClick: () => ctx.go('#/settings') }) : btn('Disconnect', { variant: 'ghost', size: 'sm', onClick: () => { mailState.disconnect(); mailView(view, ctx); } })),
    wrap);
  wrap.append(h('div.card.mail-list', h('div.head', h('div.row', h('div.input-wrap.grow', icon('search', 'lead-icon'), search), refresh), seg, bulk), items), reader);
  drawReader();

  async function load(more) {
    if (!more) { st.items = []; st.selected.clear(); st.next = null; clear(items, [0, 1, 2, 3, 4].map(() => h('div.mail-item', skeleton('34px', 34), h('span'), h('div.lines', skeleton('60%', 12), skeleton('90%', 12))))); }
    try {
      const f = FOLDERS.find(x => x.id === st.folder);
      const params = new URLSearchParams({ maxResults: '30', labelIds: f.q.labelIds });
      const q = [f.q.q, st.q].filter(Boolean).join(' '); if (q) params.set('q', q);
      if (more && st.next) params.set('pageToken', st.next);
      const list = await gmail('messages?' + params);
      st.next = list.nextPageToken || null;
      const metas = await Promise.all((list.messages || []).map(m => gmail(`messages/${m.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`)));
      st.items.push(...metas.map(meta));
      drawList();
      gmail('labels/INBOX').then(l => setUnread(l.messagesUnread || 0)).catch(() => {});
    } catch (e) { clear(items, h('div.empty', icon('alert'), h('p.t-caption', e.message), btn('Try again', { size: 'sm', onClick: () => load() }))); }
  }
  function drawBulk() {
    const n = st.selected.size, all = st.items.length > 0 && n === st.items.length;
    if (!st.items.length) return clear(bulk, null);
    const sel = [...st.selected];
    // one box selects or clears every mail shown; Load more adds more to pick from
    const allBox = h('input', { type: 'checkbox', checked: all, 'aria-label': all ? 'Clear selection' : 'Select all shown mail',
      onchange: () => { if (all) st.selected.clear(); else st.items.forEach(m => st.selected.add(m.id)); drawList(); } });
    allBox.indeterminate = n > 0 && !all;
    clear(bulk, h('label.check', allBox),
      h('span.t-caption.grow', n ? n + ' selected' : 'Select all'),
      n ? [
        st.folder === 'trash' ? btn('Restore', { size: 'sm', icon: 'undo', onClick: () => move(sel, 'untrash') }) : btn('Move to trash', { size: 'sm', variant: 'danger', icon: 'trash', onClick: () => move(sel, 'trash') }),
        btn('Mark read', { size: 'sm', variant: 'ghost', icon: 'mailopen', iconOnly: true, onClick: e => busy(e.currentTarget, () => markRead(sel, true)) }),
        btn('Mark unread', { size: 'sm', variant: 'ghost', icon: 'mail', iconOnly: true, onClick: e => busy(e.currentTarget, () => markRead(sel, false)) }),
        btn('Clear', { size: 'sm', variant: 'ghost', onClick: () => { st.selected.clear(); drawList(); } })] : null);
  }
  let lastPick = -1;
  function drawList() {
    drawBulk();
    if (!st.items.length) return clear(items, h('div.empty', icon('inbox'), h('p.t-h3', st.q ? 'Nothing found' : 'All clear'), h('p.t-caption', st.q ? 'Try different words.' : 'No mail here.')));
    clear(items, st.items.map((m, i) => {
      // Shift-click a second box to pick every mail in between
      const cb = h('input', { type: 'checkbox', checked: st.selected.has(m.id), 'aria-label': 'Select ' + m.subject,
        onclick: e => { e.stopPropagation(); if (e.shiftKey && lastPick >= 0 && lastPick !== i) { const [a, b] = [Math.min(lastPick, i), Math.max(lastPick, i)]; st.items.slice(a, b + 1).forEach(x => cb.checked ? st.selected.add(x.id) : st.selected.delete(x.id)); lastPick = i; drawList(); } else lastPick = i; },
        onchange: () => { cb.checked ? st.selected.add(m.id) : st.selected.delete(m.id); drawBulk(); } });
      return h('div.mail-item', { class: m.unread ? 'unread' : '', dataset: { id: m.id }, 'aria-current': String(st.open?.id === m.id), tabindex: 0, onclick: () => openMail(m), onkeydown: e => { if (e.key === 'Enter') openMail(m); } },
        h('label.check', { onclick: e => e.stopPropagation() }, cb),
        h('div.avatar', { style: { background: `hsl(${hueFor(m.fromEmail)} 60% 50%)` } }, initials(m.fromName)),
        h('div.lines', h('div.from', h('b.t-clip', m.fromName), h('span.t-hint', { style: { flex: 'none' } }, relTime(m.date))), h('div.subject.t-clip', m.subject || '(no subject)'), h('div.snippet.t-clip', m.snippet)));
    }), st.next ? h('div', { style: { padding: '12px', textAlign: 'center' } }, btn('Load more', { size: 'sm', variant: 'ghost', onClick: e => busy(e.currentTarget, () => load(true)) })) : null);
  }
  async function openMail(m) {
    st.open = m; wrap.classList.add('reading');
    items.querySelectorAll('.mail-item').forEach(el => el.setAttribute('aria-current', String(el.dataset.id === m.id)));
    clear(reader, h('div.reader-head', skeleton('70%', 20), skeleton('40%', 14)));
    try {
      const full = await gmail(`messages/${m.id}?format=full`);
      m.body = extract(full.payload);
      if (m.unread) { gmail(`messages/${m.id}/modify`, { method: 'POST', body: JSON.stringify({ removeLabelIds: ['UNREAD'] }) }).then(() => { m.unread = false; setUnread(Math.max(0, unread - 1)); drawList(); }).catch(() => {}); }
      drawReader();
    } catch (e) { clear(reader, h('div.empty', icon('alert'), h('p.t-caption', e.message))); }
  }
  function drawReader(showImages = false) {
    const m = st.open;
    if (!m) return clear(reader, h('div.empty', { style: { flex: 1 } }, icon('mailopen'), h('p.t-h3', 'Pick a message'), h('p.t-caption', 'Select mails with the boxes to trash several at once.')));
    const { html, blocked } = render(m.body, showImages);
    const frame = h('iframe', { title: 'Message', sandbox: 'allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer', srcdoc: html });
    const inTrash = st.folder === 'trash';
    clear(reader,
      h('div.reader-head',
        h('div.row', btn('Back', { variant: 'ghost', size: 'sm', icon: 'back', class: 'mail-back', onClick: () => { wrap.classList.remove('reading'); st.open = null; drawReader(); } }), h('span.grow'),
          inTrash ? btn('Restore', { size: 'sm', icon: 'undo', onClick: () => move([m.id], 'untrash') }) : btn('Trash', { size: 'sm', variant: 'danger', icon: 'trash', onClick: () => move([m.id], 'trash') }),
          btn('Mark unread', { size: 'sm', variant: 'ghost', icon: 'mail', iconOnly: true, onClick: () => gmail(`messages/${m.id}/modify`, { method: 'POST', body: JSON.stringify({ addLabelIds: ['UNREAD'] }) }).then(() => { m.unread = true; setUnread(unread + 1); drawList(); toast('Marked as unread'); }) }),
          btn('Open in Gmail', { size: 'sm', variant: 'ghost', icon: 'external', iconOnly: true, href: 'https://mail.google.com/mail/u/0/#all/' + m.threadId, target: '_blank', rel: 'noopener' })),
        h('h2.t-h2', m.subject || '(no subject)'),
        h('div.row', h('div.avatar', { style: { '--size': '36px', borderRadius: '50%', background: `hsl(${hueFor(m.fromEmail)} 60% 50%)` } }, initials(m.fromName)),
          h('div.grow', h('p.t-body.t-strong.t-clip', m.fromName), h('p.t-hint.t-clip', m.fromEmail)), h('span.t-hint', fmtDate(m.date))),
        blocked ? h('div.lock-note', icon('eye-off'), h('span.grow', `${blocked} remote image${blocked > 1 ? 's' : ''} blocked to stop tracking.`), btn('Show images', { size: 'sm', variant: 'ghost', onClick: () => drawReader(true) })) : null),
      frame);
  }
  async function move(ids, action) {
    if (ids.length > 1 && action === 'trash' && !(await confirmDialog({ title: `Move ${ids.length} messages to trash?`, body: 'Gmail keeps them in Trash for 30 days, so you can restore them.', ok: 'Move to trash', danger: true }))) return;
    try {
      // a few at a time, so a big selection doesn't hit Gmail's rate limit; only mails Gmail accepted leave the list
      const done = [], queue = [...ids];
      await Promise.all(Array.from({ length: Math.min(LANES, ids.length) }, async () => {
        for (let id; (id = queue.shift());) { try { await gmail(`messages/${id}/${action}`, { method: 'POST' }); done.push(id); } catch (_) {} }
      }));
      if (!done.length) throw new Error('Gmail did not accept the change. Try again.');
      if (done.length < ids.length) toast(`${ids.length - done.length} of ${ids.length} could not be moved. They are still selected.`, { type: 'error' });
      ids = done;
      for (const id of ids) items.querySelector(`[data-id="${id}"]`)?.classList.add('leaving');
      setTimeout(() => {
        st.items = st.items.filter(x => !ids.includes(x.id)); ids.forEach(id => st.selected.delete(id));
        if (st.open && ids.includes(st.open.id)) { st.open = null; wrap.classList.remove('reading'); drawReader(); }
        drawList();
      }, 230);
      const undo = action === 'trash' ? 'untrash' : 'trash';
      toast(action === 'trash' ? `${ids.length > 1 ? ids.length + ' messages' : 'Message'} moved to trash` : 'Restored to inbox', { type: 'success',
        action: { label: 'Undo', run: () => Promise.all(ids.map(id => gmail(`messages/${id}/${undo}`, { method: 'POST' }))).then(() => load(), e => toast(e.message, { type: 'error' })) } });
      gmail('labels/INBOX').then(l => setUnread(l.messagesUnread || 0)).catch(() => {});
    } catch (e) { toast(e.message, { type: 'error' }); }
  }
  async function markRead(ids, read) {
    try {
      await gmail('messages/batchModify', { method: 'POST', body: JSON.stringify({ ids, [read ? 'removeLabelIds' : 'addLabelIds']: ['UNREAD'] }) });
      st.items.forEach(m => { if (ids.includes(m.id)) m.unread = !read; });
      st.selected.clear(); drawList();
      toast(`${ids.length > 1 ? ids.length + ' messages' : 'Message'} marked as ${read ? 'read' : 'unread'}`, { type: 'success' });
      gmail('labels/INBOX').then(l => setUnread(l.messagesUnread || 0)).catch(() => {});
    } catch (e) { toast(e.message, { type: 'error' }); }
  }
  load();
}

function meta(m) {
  const hd = n => m.payload?.headers?.find(x => x.name.toLowerCase() === n)?.value || '';
  const from = hd('from'); const mm = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(from);
  return { id: m.id, threadId: m.threadId, subject: hd('subject'), fromName: (mm?.[1] || from).trim() || mm?.[2] || from, fromEmail: mm?.[2] || from, date: +m.internalDate, snippet: decodeEntities(m.snippet || ''), unread: (m.labelIds || []).includes('UNREAD') };
}
function decodeEntities(s) { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; }
function b64url(data) {
  const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
}
function extract(payload) {
  let html = '', text = '';
  (function walk(p) {
    if (!p) return;
    if (p.mimeType === 'text/html' && p.body?.data && !html) html = b64url(p.body.data);
    else if (p.mimeType === 'text/plain' && p.body?.data && !text) text = b64url(p.body.data);
    (p.parts || []).forEach(walk);
  })(payload);
  return { html, text };
}
function render(body, showImages) {
  const doc = new DOMParser().parseFromString(body.html || '', 'text/html');
  if (!body.html) { const pre = doc.createElement('pre'); pre.textContent = body.text || '(empty message)'; pre.style.cssText = 'white-space:pre-wrap;font:14px/1.6 system-ui,sans-serif;margin:0'; doc.body.append(pre); }
  doc.querySelectorAll('script, iframe, object, embed, form, meta[http-equiv], link[rel="import"]').forEach(n => n.remove());
  let blocked = 0;
  doc.querySelectorAll('img').forEach(img => {
    const src = img.getAttribute('src') || '';
    if (/^https?:/i.test(src) && !showImages) { img.removeAttribute('src'); img.removeAttribute('srcset'); img.alt ||= '[image]'; blocked++; }
  });
  const base = doc.createElement('base'); base.target = '_blank'; doc.head.prepend(base);
  const style = doc.createElement('style'); style.textContent = 'body{margin:0;padding:20px;font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1a1530;background:#fff;word-wrap:break-word}img{max-width:100%;height:auto}a{color:#6d28d9}';
  doc.head.prepend(style);
  return { html: '<!doctype html>' + doc.documentElement.outerHTML, blocked };
}

function setupCard(done) {
  const cid = h('input.input', { id: 'gm-cid', placeholder: '1234567890-abc123.apps.googleusercontent.com', spellcheck: false });
  const origin = location.origin;
  const save = btn('Save and continue', { variant: 'primary', icon: 'check', onClick: () => {
    const v = cid.value.trim();
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(v)) return toast('That does not look like a Google client ID.', { type: 'error' });
    busy(save, () => update(x => { x.gmail = { ...x.gmail, clientId: v }; }).then(done, e => toast(e.message, { type: 'error' })));
  } });
  return h('div.two-col.enter',
    h('div.card.stack.mail-setup', h('h2.t-h2', 'Set up Gmail'),
      h('p.t-caption', 'Google needs a free “client ID” that says this app may ask for access to your mail. You create it once:'),
      h('ol',
        h('li', 'Open ', h('a', { href: 'https://console.cloud.google.com/projectcreate', target: '_blank', rel: 'noopener' }, 'Google Cloud console'), ' and create a project (any name).'),
        h('li', 'Enable the ', h('a', { href: 'https://console.cloud.google.com/apis/library/gmail.googleapis.com', target: '_blank', rel: 'noopener' }, 'Gmail API'), '.'),
        h('li', 'Under ', h('b', 'Google Auth Platform → Audience'), ', choose External and add your Gmail address as a test user.'),
        h('li', 'Under ', h('b', 'Clients'), ', create a ', h('b', 'Web application'), ' client with this authorised JavaScript origin: ', h('code', origin)),
        h('li', 'Copy the client ID and paste it here.')),
      h('div.field', h('label', { for: 'gm-cid' }, 'Client ID'), cid, h('span.t-hint', 'Saved encrypted in your vault.')),
      h('div.row', save)),
    h('div.card.stack', h('h2.t-h2', 'What Multiflow can do'),
      h('ul.t-caption', { style: { paddingLeft: '18px', display: 'grid', gap: '8px', margin: 0 } },
        h('li', 'Read, search and open your mail.'),
        h('li', 'Move mail to trash and restore it (Gmail empties trash after 30 days).'),
        h('li', 'Mark mail read or unread.'),
        h('li', 'It cannot send mail or delete it instantly.'),
        h('li', 'Mail goes directly between this page and Google — never through the Multiflow server.'),
        h('li', 'Remote images are blocked until you choose to show them.'))));
}
