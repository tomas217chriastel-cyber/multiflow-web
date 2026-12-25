import { h, clear, icon, btn, busy, toast, relTime, fmtDate, fmtSize, hueFor, skeleton, confirmDialog } from '../dom.js';
import { api } from '../api.js';
import { S, update, onVault } from '../session.js';
import { getProjects, invalidateProjects } from '../data.js';
import { google, sessionFor } from '../google.js';
import { CLOUD } from '../mode.js';
import { getDoc, setDoc, isShared, onDocs, pull, listDocs } from '../appdata.js';
import { getFile, putFile, syncFiles } from '../appfiles.js';
import { useSync, rememberSync } from '../sync.js';
import * as Sync from '../sync.js'; // right after an update a phone may still hold the older sync.js, without readWeb: the page has to start all the same
import { title3, words, stage, rectOf } from '../ui3.js';

export const isPinned = p => p.pinned || S.vault.pins?.includes(p.id);
export const projIcon = (p, size) => {
  if (p.icon) return h('img.proj-icon.has-img' + (size ? '.' + size : ''), { src: p.icon, alt: '', 'aria-hidden': 'true', decoding: 'async' });
  const hue = hueFor(p.name);
  return h('span.proj-icon' + (size ? '.' + size : ''), { 'aria-hidden': 'true', style: { '--ph': hue } }, p.name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?');
};
function badges(p) {
  const b = [];
  if (!p.exists) b.push(h('span.badge.badge-danger', icon('alert'), 'Folder missing'));
  if (p.git) b.push(h('span.badge', icon('branch'), p.git.branch));
  if (p.git?.changes) b.push(h('span.badge.badge-warning', p.git.changes + ' changed'));
  if (p.git?.behind) b.push(h('span.badge.badge-warning', p.git.behind + ' behind'));
  if (p.git?.ahead) b.push(h('span.badge.badge-accent', p.git.ahead + ' to push'));
  if (p.cloud || p.cloudSessions.length) b.push(h('span.badge.badge-accent', icon('cloud'), 'Cloud'));
  return b;
}

/* the few facts worth a glance on a card; the project page has the rest */
function cardBadges(p) {
  const b = [];
  if (!p.exists) b.push(h('span.badge.badge-danger', 'Folder missing'));
  if (p.app) b.push(h('span.badge.badge-accent', icon(p.app.kind === 'desktop' ? 'monitor' : 'play'), p.app.kind === 'desktop' ? 'Desktop app' : 'App'));
  if (p.git?.changes) b.push(h('span.badge.badge-warning', p.git.changes + ' changed'));
  if (p.cloud || p.cloudSessions.length) b.push(h('span.badge', icon('cloud'), 'Cloud'));
  return b;
}
export function projectCard(p, go, i = 0) {
  return h('article.card.card-hover.proj-card', { style: { '--i': i }, dataset: { id: p.id }, tabindex: 0, role: 'link', 'aria-label': 'Open ' + p.name, title: p.path,
    onclick: () => go('#/projects/' + p.id), onkeydown: e => { if (e.key === 'Enter') go('#/projects/' + p.id); } },
    h('div.top', projIcon(p), h('div.grow', h('h3.t-h3.t-clip', p.name), h('p.t-hint', relTime(p.lastActivity) || 'No activity'))),
    h('p.t-caption.clamp-2', p.note || p.git?.last?.subject || p.lastSessionTitle || (p.exists ? '' : 'This folder is not on this PC.')),
    h('div.meta', cardBadges(p)));
}

export async function projectsView(view, ctx) {
  const { go } = ctx;
  const filter = { q: '', kind: 'all' };
  const grid = h('div.grid.cols-3.proj-list.enter-stagger', [0, 1, 2, 3, 4, 5].map(() => h('div.card', skeleton('100%', 130))));
  const search = h('input.input.has-icon', { type: 'search', placeholder: 'Search projects', 'aria-label': 'Search projects', oninput: () => { filter.q = search.value.toLowerCase(); draw(); } });
  const seg = h('div.seg', { role: 'group', 'aria-label': 'Filter' });
  const filters = [['all', 'All'], ['pinned', 'Pinned'], ['git', 'Git'], ['cloud', 'Cloud'], ['changes', 'Changes']];
  const drawSeg = () => clear(seg, filters.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(filter.kind === k), onclick: () => { filter.kind = k; drawSeg(); draw(); } }, l)));
  drawSeg();
  const refresh = btn('Refresh', { icon: 'refresh', variant: 'ghost', onClick: () => busy(refresh, () => load(true)) });
  const title = title3('Claude Code worked in', 'Your projects');
  const record = h('aside.record3', { 'aria-live': 'polite' });
  clear(view,
    h('div.page-head', h('div', title, h('p.t-caption', 'On this PC and in the cloud.'))),
    h('div.toolbar', h('div.input-wrap', icon('search', 'lead-icon'), search), seg, refresh),
    h('div.dir3', grid, record));
  let list = [], sel = null, anchor = null;
  const showRecord = p => {
    if (!p || p === sel) return;
    sel = p;
    grid.querySelectorAll('.proj-card').forEach(c => c.setAttribute('aria-current', String(c.dataset.id === p.id)));
    anchor = h('div.anchor3', { 'aria-hidden': 'true' });
    clear(record, recordView(p, anchor));
    stage.kick();
  };
  const pickFrom = e => { const c = e.target.closest('.proj-card'); if (c) showRecord(list.find(p => p.id === c.dataset.id)); };
  grid.addEventListener('pointerover', pickFrom);
  grid.addEventListener('focusin', pickFrom);
  const wide = matchMedia('(min-width: 1101px)');
  stage.pose(() => wide.matches && sel ? { rect: rectOf(anchor), hue: hueFor(sel.name) } : null);
  ctx.onCleanup?.(() => stage.clear());
  async function load(force) {
    list = (await getProjects(force)).projects;
    title.setStrong(list.length + (list.length === 1 ? ' project' : ' projects'));
    draw();
    const last = localStorage.getItem('mf-last-app');
    sel = null; showRecord(list.find(p => p.id === last) || list[0]);
  }
  function draw() {
    const shown = list.filter(p =>
      (!filter.q || (p.name + ' ' + p.path + ' ' + p.note).toLowerCase().includes(filter.q)) &&
      (filter.kind === 'all' || (filter.kind === 'pinned' && isPinned(p)) || (filter.kind === 'git' && p.git) ||
        (filter.kind === 'cloud' && (p.cloud || p.cloudSessions.length)) || (filter.kind === 'changes' && p.git?.changes)));
    clear(grid, shown.length ? shown.map((p, i) => projectCard(p, go, i)) : h('div.card.empty', { style: { gridColumn: '1 / -1' } }, icon('search'), h('p.t-h3', 'No projects match'), h('p.t-caption', 'Try another search or filter.')));
    grid.classList.remove('enter-stagger'); void grid.offsetWidth; grid.classList.add('enter-stagger');
  }
  await load();
}

/* the selected project, set large beside the list */
function recordView(p, anchor) {
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const facts = [
    ['Last change', p.git?.last ? relTime(Date.parse(p.git.last.date)) : p.lastActivity ? relTime(p.lastActivity) : 'None yet'],
    !CLOUD && p.git ? ['To commit', p.git.changes ? plural(p.git.changes, 'change', 'changes') : 'Nothing'] : null,
    ['Claude Code', p.sessionCount ? plural(p.sessionCount, 'session', 'sessions') : 'No sessions'],
    ['Folder', p.exists ? (p.git ? 'Git, ' + p.git.branch : 'On this PC') : 'Missing']
  ].filter(Boolean);
  return [anchor,
    h('h2.display3.reveal', words(p.name)),
    h('p.lede3', p.note || p.git?.last?.subject || p.lastSessionTitle || (p.exists ? 'No notes yet.' : 'This folder is not on this PC.')),
    h('dl.facts3', facts.flatMap(([k, v]) => [h('dt', k), h('dd', { title: v }, v)])),
    h('div.acts',
      p.app ? h('a.btn.btn-primary.btn3', { href: '#/projects/' + p.id + '/app' }, projIcon(p), h('span', (p.app.kind === 'desktop' ? 'Start ' : 'Open ') + p.name)) : null,
      h('a.btn.btn-secondary.btn3', { href: '#/projects/' + p.id }, 'Project page'))];
}

/* ---------------- one project ---------------- */
const SUBS = [['overview', 'Overview', 'info'], ['files', 'Files', 'file'], ['git', 'Git', 'branch'], ['sessions', 'Sessions', 'chat'], ['claude', 'Ask Claude', 'sparkle']];

export async function projectView(view, id, sub, ctx) {
  clear(view, skeleton('40%', 36), h('br'), skeleton('100%', 240));
  const { project: p, readme } = await api('/projects/' + id);
  const { claude } = await getProjects();
  const pinBtn = p.pinned ? null : btn(isPinned(p) ? 'Pinned' : 'Pin', { size: 'sm', variant: isPinned(p) ? 'soft' : 'secondary', icon: 'star',
    onClick: () => update(v => { v.pins = v.pins || []; v.pins = v.pins.includes(p.id) ? v.pins.filter(x => x !== p.id) : [...v.pins, p.id]; })
      .then(() => { const on = isPinned(p); pinBtn.className = 'btn btn-sm ' + (on ? 'btn-soft' : 'btn-secondary'); pinBtn.lastChild.textContent = on ? 'Pinned' : 'Pin'; }, e => toast(e.message, { type: 'error' })) });
  const local = !CLOUD && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const body = h('div');
  const anchor = h('div.anchor3', { 'aria-hidden': 'true' });
  /* the crystal sits beside the name, in this project's colour; an open app gets the whole screen */
  if (sub === 'app' && p.app) stage.clear();
  else { stage.pose(() => ({ rect: rectOf(anchor), hue: hueFor(p.name) })); ctx.onCleanup?.(() => stage.clear()); }
  clear(view,
    h('a.btn.btn-ghost.btn-sm', { href: '#/projects', style: { marginBottom: '14px' } }, icon('back'), 'Projects'),
    h('div.proj-hero3' + (sub === 'app' ? '.compact' : ''), anchor,
      h('h1.display3.reveal', words(p.name)), h('p.path', p.path),
      h('div.row.wrap',
        pinBtn,
        local && p.exists ? btn('Open folder', { size: 'sm', icon: 'folder-open', onClick: () => api('/projects/' + p.id + '/open', { method: 'POST', body: { target: 'folder' } }).catch(e => toast(e.message, { type: 'error' })) }) : null,
        btn('Copy path', { size: 'sm', icon: 'copy', onClick: () => navigator.clipboard.writeText(p.path).then(() => toast('Path copied', { type: 'success' })) }),
        p.git?.remote?.startsWith('https://') ? btn('GitHub', { size: 'sm', icon: 'github', href: p.git.remote, target: '_blank', rel: 'noopener' }) : null)),
    (b => b.length ? h('div.meta.row.wrap', { style: { marginTop: '14px' } }, b) : null)(badges(p)),
    h('nav.subtabs', h('div.seg', { role: 'tablist' }, (p.app ? [['app', 'Open app', 'play'], ...SUBS] : SUBS).filter(([k]) => !CLOUD || k !== 'claude').map(([k, l, ic]) => h('button', { type: 'button', role: 'tab', 'aria-pressed': String(sub === k), 'aria-selected': String(sub === k), onclick: () => ctx.go(`#/projects/${p.id}/${k}`) }, icon(ic), l)))),
    body);
  /* on a phone the tabs scroll sideways: keep the open one in view */
  requestAnimationFrame(() => { const nav = view.querySelector('.subtabs'), on = nav?.querySelector('[aria-pressed="true"]'); if (on && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2; });
  if (sub === 'app' && p.app) return appTab(body, p, ctx);
  if (sub === 'files') return filesTab(body, p, ctx);
  if (sub === 'git') return gitTab(body, p, ctx);
  if (sub === 'sessions') return sessionsTab(body, p, ctx);
  if (sub === 'claude') return claudeTab(body, p, ctx, claude);
  return overviewTab(body, p, readme, ctx);
}

function overviewTab(body, p, readme, ctx) {
  const links = [];
  for (const d of p.desktopSessions) links.push(h('a.link-row', { href: d.link }, icon('chat'), h('div.grow', h('p.t-body.t-clip', d.title), h('p.t-hint', 'Opens in the Claude desktop app')), icon('external')));
  for (const c of p.cloudSessions.slice(0, 6)) links.push(h('a.link-row', { href: c.url, target: '_blank', rel: 'noopener' }, icon('cloud'), h('div.grow', h('p.t-body.t-clip', 'Cloud session ' + c.url.split('_').pop().slice(0, 8)), h('p.t-hint', 'Last commit from it ' + relTime(c.date))), icon('external')));
  clear(body, h('div.two-col.enter',
    h('div.card.stack', h('div.row.between', h('h2.t-h2', readme ? 'README' : 'About'), h('span.t-hint', p.exists ? '' : 'Folder missing')),
      readme ? h('div.readme', readme) : h('p.t-caption', p.note || 'This project has no README.')),
    h('div.stack',
      h('div.card.stack', h('h2.t-h2', 'Details'), h('dl.kv',
        h('dt', 'Folder'), h('dd.t-mono', p.path),
        h('dt', 'Branch'), h('dd', p.git ? p.git.branch + (p.git.upstream ? ' → ' + p.git.upstream : '') : 'Not a git repository'),
        p.git?.last ? [h('dt', 'Last commit'), h('dd', p.git.last.subject, h('br'), h('span.t-hint', fmtDate(p.git.last.date)))] : null,
        h('dt', 'Remote'), h('dd', p.git?.remote || '—'),
        h('dt', 'Sessions'), h('dd', `${p.sessionCount} on this PC · ${p.cloudSessions.length} in the cloud`),
        h('dt', 'Last activity'), h('dd', relTime(p.lastActivity)))),
      h('div.card.stack', h('div.row.between', h('h2.t-h2', 'Claude'), CLOUD ? null : btn('Ask Claude', { size: 'sm', variant: 'primary', icon: 'sparkle', onClick: () => ctx.go(`#/projects/${p.id}/claude`) })),
        links.length ? h('div', links) : h('p.t-caption', 'No saved session links. Local transcripts are in the Sessions tab.'),
        p.sessionCount ? btn(`Read ${p.sessionCount} saved session${p.sessionCount > 1 ? 's' : ''}`, { variant: 'ghost', size: 'sm', icon: 'chat', onClick: () => ctx.go(`#/projects/${p.id}/sessions`) }) : null))));
}

/* Lets an app marked "claude" (Sketchsite) have Claude Code design a page: the app sends mf:claude:design, hears
   mf:claude:progress while it works, then mf:claude:done with the page, or mf:claude:error. */
function appDesigns(p, post, onEnd = () => {}) {
  const jobs = new Map(); // the app's request id -> server job id, or null until it has started
  const kill = job => job && api('/claude/' + job, { method: 'DELETE' }).catch(() => {});
  const PART = { styles: 'the styles', content: 'the text and layout', code: 'the motion and 3D code' };
  /* one short line about this second: from the live stream, or from the last finished step */
  const now = (live, wrote) => {
    if (!live) return null;
    if (live.step !== 'tool') return (wrote ? 'checking the page' : 'planning the design') + (live.step === 'thinking' && live.size > 199 ? `, about ${(Math.round(live.size * .075) * 10).toLocaleString('en')} words of thinking so far` : '');
    if (live.tool === 'Skill') return 'loading a design skill';
    if (/^(Read|Glob|Grep)$/.test(live.tool)) return wrote ? 'reading the page again' : 'reading';
    if (live.tool === 'Write') return `writing ${PART[live.part] || 'the page'}${live.size > 999 ? `, ${Math.round(live.size / 1000)} KB so far` : ''}`;
    return /Edit$/.test(live.tool) ? 'polishing details' : 'working';
  };
  async function run(m) {
    jobs.set(m.id, null);
    try {
      const { job } = await api(`/projects/${p.id}/design`, { method: 'POST', body: { site: m.site, file: m.file, prompt: m.prompt, image: m.image, current: m.current } });
      if (!jobs.has(m.id)) return kill(job); // stopped while it was starting
      jobs.set(m.id, job);
      for (let from = 0, r, wrote = false, last = ''; ;) {
        r = await api(`/claude/${job}?from=${from}`); from = r.next;
        wrote ||= r.events.some(e => e.kind === 'assistant' && e.tools.some(t => t.name === 'Write'));
        const text = now(r.live, wrote);
        if (!jobs.has(m.id)) return;
        if (text && text !== last) post({ type: 'mf:claude:progress', id: m.id, text: last = text });
        if (!r.running) break;
        await new Promise(ok => setTimeout(ok, 1200));
      }
      const { html } = await api(`/claude/${job}/page`);
      if (jobs.has(m.id)) { post({ type: 'mf:claude:done', id: m.id, html }); onEnd(null); }
    } catch (x) { if (jobs.has(m.id)) { post({ type: 'mf:claude:error', id: m.id, error: x.message }); onEnd(x.message); } }
    finally { jobs.delete(m.id); }
  }
  const stop = id => { const job = jobs.get(id); jobs.delete(id); kill(job); };
  return {
    on(m) { if (m.type === 'mf:claude:design') run(m); else if (m.type === 'mf:claude:stop') stop(m.id); else return false; return true; },
    stop() { for (const id of [...jobs.keys()]) stop(id); },
    get busy() { return jobs.size > 0; }
  };
}

/* ---------- apps still working out of sight ----------
   Leaving the screen would destroy the app's frame and the page Claude is designing for it. While it is busy
   the frame is moved aside instead (moveBefore keeps it running, a plain move would reload it). */
const parked = new Map(); // project id -> { wrap, end(), attach(ctx) }
const canPark = () => !!Element.prototype.moveBefore;
function lot() {
  let el = document.getElementById('app-parking');
  if (!el) { el = h('div#app-parking', { inert: '', 'aria-hidden': 'true' }); el.style.cssText = 'position:fixed;left:-20000px;top:0;width:1200px;height:800px;overflow:hidden'; document.body.append(el); }
  return el;
}
/* signing out ends them: the frame holds the signed-in session */
export function dropParkedApps() { for (const a of [...parked.values()]) a.end(); }

/* ---------- the project's own app, signed in with Multiflow ----------
   It runs in a frame. When it says hello, Multiflow answers with your profile (and, for Orbit, the
   account token from Settings > Google). Apps with a store also save and load their data through
   Multiflow, so it is the same on every device you sign in to (see appdata.js). */
async function appTab(body, p, ctx) {
  if (p.app.kind === 'desktop') return desktopApp(body, p);
  const waiting = parked.get(p.id);
  if (waiting) return waiting.attach(body, ctx);
  if (p.app.kind === 'link') return clear(body, h('div.card.empty.enter', icon('external'), h('h2.t-h2', p.name + ' opens on the web'), btn('Open ' + p.name, { variant: 'primary', icon: 'external', href: p.app.web, target: '_blank', rel: 'noopener' })));
  let url, label;
  if (CLOUD && p.app.kind === 'local') {
    if (p.app.cloud === 'drive') {
      // the app's own page from your Drive copy (it runs as part of this page's site)
      clear(body, skeleton('100%', 320));
      const f = await api(`/projects/${p.id}/file?p=${encodeURIComponent(p.app.page || 'index.html')}`).catch(() => null);
      if (!f?.content) return clear(body, h('div.card.launch.enter', h('span.launch-ic', icon('monitor')), h('div.grow', h('h2.t-h3', p.name + ' is not in your Drive yet'), h('p.t-caption', 'Open Multiflow on your PC with Cloud sync on, and it copies the app here.'))));
      url = new URL(URL.createObjectURL(new Blob([f.content], { type: 'text/html' })));
      ctx.onCleanup(() => URL.revokeObjectURL(url.href));
      label = 'from your Google Drive';
    } else if (p.app.cloud === 'web' && p.app.web) { url = new URL(p.app.web); label = url.host; }
    else return clear(body, h('div.card.launch.enter', h('span.launch-ic', icon('monitor')), h('div.grow', h('h2.t-h3', p.name + ' runs on your PC'), h('p.t-caption', 'It has no online version yet. Its files are in the Files tab.'))));
  } else {
    url = new URL(p.app.url);
    if (p.app.kind === 'local') {
      if (!['localhost', '127.0.0.1'].includes(location.hostname)) url.hostname = p.app.slug + '.localhost';
      url.port = location.port;
    }
    label = url.host;
  }
  const origin = url.origin;
  const frame = h('iframe.app-frame', { src: url.href, title: p.name, allow: 'clipboard-write; fullscreen; local-fonts', referrerpolicy: 'no-referrer' });
  const post = m => { try { frame.contentWindow.postMessage(m, origin); } catch {} };
  const send = () => post({ ...sessionFor(p.app), claude: !CLOUD && !!p.app.claude, read: !!(p.app.store && p.app.sync && Sync.readWeb) });
  const designs = appDesigns(p, post, error => {
    if (!parked.has(p.id)) return;
    toast(error ? `${p.name}: ${error}` : `${p.name}: your page is ready`, { type: error ? 'error' : 'success', duration: 12000, action: { label: 'Open', run: () => { location.hash = `#/projects/${p.id}/app`; } } });
  });
  const store = p.app.store;
  if (store && p.app.sync) { useSync(store, p.app.sync); rememberSync(); }
  const onMsg = async e => {
    if (e.source !== frame.contentWindow || e.origin !== origin || !e.data || typeof e.data !== 'object') return;
    const m = e.data;
    if (m.type === 'mf:hello') send();
    if (m.type === 'mf:open-settings') ctx.go('#/settings');
    if (m.type === 'mf:open-profile') ctx.go('#/profile');
    if (p.app.claude && !CLOUD && typeof m.id === 'string' && designs.on(m)) return;
    if (!store || typeof m.id !== 'string' || typeof m.key !== 'string') return;
    try {
      if (m.type === 'mf:data:get') { const doc = await getDoc(store, m.key); post({ type: 'mf:data:value', id: m.id, key: m.key, d: doc?.d ?? null, t: doc?.t || 0 }); }
      if (m.type === 'mf:data:set') post({ type: 'mf:data:ok', id: m.id, key: m.key, t: await setDoc(store, m.key, m.d ?? null, typeof m.base === 'number' ? m.base : undefined), shared: await isShared(store) });
      if (m.type === 'mf:data:list') post({ type: 'mf:data:value', id: m.id, key: m.key, list: await listDocs(store, m.key) });
      // the app's private photos (see appfiles.js)
      if (m.type === 'mf:file:get') post({ type: 'mf:data:value', id: m.id, key: m.key, blob: await getFile(store, m.key, p.app.photos ? p.id : null) });
      if (m.type === 'mf:file:put') { await putFile(store, m.key, m.blob, p.app.photos ? p.id : null); post({ type: 'mf:data:ok', id: m.id, key: m.key }); }
      // a shop page or a photo of it, through your sync server
      if (m.type === 'mf:read') {
        try {
          const c = await Sync.connect(store), r = c && await Sync.readWeb(c, m.kind === 'img' ? 'img' : 'page', m.key, typeof m.ref === 'string' ? m.ref : undefined);
          if (!r) throw new Error('fail');
          post({ type: 'mf:data:value', id: m.id, key: m.key, blob: r.blob, final: r.final, rtype: r.type });
        } catch (x) { post({ type: 'mf:data:error', id: m.id, key: m.key, error: x.status === 0 ? 'offline' : x.data?.why || 'fail' }); }
      }
    } catch (x) { post({ type: 'mf:data:error', id: m.id, key: m.key, error: x.message }); }
  };
  window.addEventListener('message', onMsg);
  const unsub = onVault(() => send());
  // while the app is open, pick up what your other devices save
  const unsubDocs = store ? onDocs(store, keys => post({ type: 'mf:data:changed', keys })) : () => {};
  const poll = store ? setInterval(() => document.hidden || pull(store).catch(() => {}), p.app.sync ? 15e3 : 60e3) : null;
  // on the PC, copy the app's photos to and from your Drive while it is open
  if (store && !CLOUD && p.app.photos) syncFiles(store, p.id).then(r => { if (!r) return; if (r.up || r.down) toast(`${p.name}: ${r.up} photos backed up, ${r.down} downloaded${r.failed && !r.stop ? ', ' + r.failed + ' failed' : ''}`); if (r.stop) toast(`${p.name}: ${r.stop}`, { type: 'error' }); else if (r.full && r.bytes > r.full * .85) toast(`${p.name}: ${Math.round(r.bytes / r.full * 100)}% of the photo space is used`, { type: 'error', duration: 12000 }); }).catch(e => console.warn('photo sync', e));
  const onFocus = () => store && pull(store).catch(() => {});
  window.addEventListener('focus', onFocus);
  const end = () => { parked.delete(p.id); designs.stop(); window.removeEventListener('message', onMsg); window.removeEventListener('focus', onFocus); unsub(); unsubDocs(); clearInterval(poll); wrap.remove(); };
  let wrap;
  const leave = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    root.classList.remove('app-maxed'); wrap.classList.remove('app-max');
    if (!designs.busy || !canPark() || !wrap.isConnected) return end();
    parked.set(p.id, { end, attach });
    lot().moveBefore(wrap, null);
    toast(`${p.name} keeps designing. Multiflow will tell you when the page is ready.`, { duration: 6000 });
  };
  const attach = (into, next) => {
    parked.delete(p.id); into.replaceChildren(); into.moveBefore(wrap, null);
    next.onCleanup(leave); open(next);
  };
  ctx.onCleanup(leave);
  const g = google();
  const note = p.app.slug === 'notesino' && !g
    ? h('div.app-note', icon('info'), h('span.grow', 'Connect with Google in Settings so Orbit signs in with your Multiflow account.'), btn('Connect', { size: 'sm', variant: 'soft', onClick: () => ctx.go('#/settings') }))
    : p.app.note && !CLOUD ? h('div.app-note', icon('info'), h('span.grow', p.app.note), p.app.web ? btn('Open claude.ai version', { size: 'sm', variant: 'soft', icon: 'external', href: p.app.web, target: '_blank', rel: 'noopener' }) : null) : null;
  wrap = h('div.app-wrap.enter',
    h('div.app-bar',
      h('span.t-hint.t-clip.grow', icon('lock'), ' Signed in as ', h('b', S.vault.profile.displayName || S.user.username), ' · ', label, store ? ' · data synced' : ''),
      btn('Reload', { size: 'sm', variant: 'ghost', iconOnly: true, icon: 'refresh', onClick: () => { frame.src = url.href; } }),
      btn('Full screen', { size: 'sm', variant: 'ghost', iconOnly: true, icon: 'expand', onClick: () => toggleFull() }),
      url.protocol === 'blob:' ? null : btn('New window', { size: 'sm', variant: 'ghost', iconOnly: true, icon: 'external', title: 'Opens without the Multiflow sign-in', href: url.href, target: '_blank', rel: 'noopener' })),
    note, frame);
  clear(body, wrap);
  /* full screen: the browser's own where it exists; on iPhone (no full screen for pages) the app fills the
     whole page instead, over the dock, with the bar's button to come back */
  function toggleFull() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    if (wrap.classList.contains('app-max')) { wrap.classList.remove('app-max'); root.classList.remove('app-maxed'); return requestAnimationFrame(fit); }
    const req = wrap.requestFullscreen || wrap.webkitRequestFullscreen;
    const pseudo = () => { wrap.classList.add('app-max'); root.classList.add('app-maxed'); frame.style.removeProperty('height'); };
    if (!req) return pseudo();
    // some browsers have the call but refuse it without a word: if nothing went full screen, fill the page
    try { const r = req.call(wrap); if (r && r.catch) r.catch(() => {}); } catch {}
    setTimeout(() => { if (!(document.fullscreenElement || document.webkitFullscreenElement)) pseudo(); }, 350);
  }
  /* the app fills the window down to just above the (now smaller) dock, so the two never overlap */
  const root = document.documentElement;
  const fit = () => { if (document.fullscreenElement || wrap.classList.contains('app-max')) return frame.style.removeProperty('height'); const top = frame.getBoundingClientRect().top + scrollY; frame.style.height = Math.max(420, innerHeight - top - 84) + 'px'; };
  /* what only holds while the app is on screen */
  function open(at) {
    root.classList.add('app-open');
    localStorage.setItem('mf-last-app', p.id); // Home's spotlight shows the app you used last
    requestAnimationFrame(fit);
    window.addEventListener('resize', fit);
    at.onCleanup(() => { root.classList.remove('app-open'); window.removeEventListener('resize', fit); });
  }
  open(ctx);
}

/* desktop programs (Electron apps) start in their own window on this PC */
function desktopApp(body, p) {
  if (CLOUD) return clear(body, h('div.card.launch.enter', h('span.launch-ic', icon('monitor')), h('div.grow', h('h2.t-h3', p.name + ' is a desktop app'), h('p.t-caption', 'Open it from Multiflow on your PC. Its files are in the Files tab.')), p.app.web ? btn('Open on the web', { variant: 'soft', icon: 'external', href: p.app.web, target: '_blank', rel: 'noopener' }) : null));
  const go = btn('Open ' + p.name, { variant: 'primary', icon: 'play', onClick: () => busy(go, () =>
    api('/projects/' + p.id + '/launch', { method: 'POST' }).then(r => toast(r.already ? p.name + ' is already open' : p.name + ' is starting on your PC', { type: 'success' }), e => toast(e.message, { type: 'error' }))) });
  clear(body, h('div.card.launch.enter', h('span.launch-ic', icon('monitor')),
    h('div.grow', h('h2.t-h3', p.name + ' is a desktop app'), h('p.t-caption', 'It opens in its own window on this PC.')), go));
}

/* ---------- files ---------- */
function filesTab(body, p, ctx) {
  if (!p.exists) return clear(body, h('div.card.empty', icon('folder'), h('p.t-h3', 'This folder is not on this PC')));
  const st = { dir: '', file: null, data: null, dirty: false, editing: false };
  const tree = h('div.card.tree');
  const editor = h('div.card.editor');
  clear(body, h('div.files.enter', tree, editor));
  const guard = async () => !st.dirty || confirmDialog({ title: 'Discard changes?', body: 'You have unsaved edits in ' + st.file + '.', ok: 'Discard', danger: true });
  ctx.onCleanup(() => { window.onbeforeunload = null; });
  window.onbeforeunload = e => { if (st.dirty) { e.preventDefault(); return ''; } };

  async function openDir(rel) {
    st.dir = rel;
    clear(tree, skeleton('100%', 14), h('br'), skeleton('80%', 14));
    const r = await api(`/projects/${p.id}/tree?p=` + encodeURIComponent(rel)).catch(e => (toast(e.message, { type: 'error' }), null));
    if (!r) return;
    const parts = rel ? rel.split('/') : [];
    clear(tree,
      h('div.crumbs', h('button', { onclick: () => openDir('') }, p.name), parts.map((x, i) => [h('span.t-faint', '/'), h('button', { onclick: () => openDir(parts.slice(0, i + 1).join('/')) }, x)])),
      r.items.length ? r.items.map(it => h('button.tree-item', { class: (it.dir ? 'dir' : '') + (it.heavy ? ' heavy' : ''), 'aria-current': String(it.path === st.file),
        onclick: async () => { if (it.dir) openDir(it.path); else if (await guard()) openFile(it.path); } },
        icon(it.dir ? 'folder' : 'file'), h('span.t-clip', it.name), it.dir ? null : h('span.size', fmtSize(it.size)))) : h('p.t-hint', { style: { padding: '8px' } }, 'Empty folder'));
  }
  async function openFile(rel) {
    st.file = rel; st.dirty = false; st.editing = false;
    tree.querySelectorAll('.tree-item').forEach(b => b.setAttribute('aria-current', 'false'));
    clear(editor, h('div.editor-bar', skeleton('40%', 16)));
    st.data = await api(`/projects/${p.id}/file?p=` + encodeURIComponent(rel)).catch(e => (toast(e.message, { type: 'error' }), null));
    drawEditor();
    openDir(st.dir);
  }
  function drawEditor() {
    if (!st.file) return clear(editor, h('div.empty', icon('code'), h('p.t-h3', 'Pick a file'), h('p.t-caption', CLOUD ? 'A copy from your Google Drive. Change files on your PC.' : 'Files open read-only. Press Edit to change them.')));
    const d = st.data;
    if (!d) return clear(editor, h('div.empty', icon('alert'), h('p.t-caption', 'Could not open this file.')));
    const driveBtn = d.drive ? btn('Open in Drive', { size: 'sm', variant: 'ghost', icon: 'external', href: d.drive, target: '_blank', rel: 'noopener' }) : null;
    if (d.image) return clear(editor, h('div.editor-bar', icon('file'), h('span.t-h3.grow.t-clip', st.file), h('span.t-hint', fmtSize(d.size)), driveBtn), h('div.img-view', h('img', { src: d.image, alt: st.file })));
    if (d.binary) return clear(editor, h('div.editor-bar', icon('file'), h('span.t-h3.grow.t-clip', st.file), driveBtn), h('div.empty', icon('file'), h('p.t-caption', d.tooBig ? `Too big to show here (${fmtSize(d.size)}).` : 'Binary file — not shown.')));
    const area = h('textarea.code', { value: d.content, readOnly: !st.editing, spellcheck: false, 'aria-label': 'File contents', wrap: 'off' });
    const dot = h('span.unsaved', { hidden: true, title: 'Unsaved changes' });
    const saveBtn = btn('Save', { size: 'sm', variant: 'primary', icon: 'save', hidden: !st.editing, onClick: () => saveFile() });
    const editBtn = btn(st.editing ? 'Stop editing' : 'Edit', { size: 'sm', icon: 'edit', variant: st.editing ? 'ghost' : 'soft', onClick: async () => {
      if (st.editing && !(await guard())) return;
      if (st.editing) { st.editing = false; st.dirty = false; } else st.editing = true;
      drawEditor(); if (st.editing) editor.querySelector('textarea').focus();
    } });
    area.oninput = () => { st.dirty = area.value !== d.content; dot.hidden = !st.dirty; };
    area.onkeydown = e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (st.editing) saveFile(); }
      if (e.key === 'Tab' && st.editing) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); area.oninput(); }
    };
    async function saveFile() {
      if (!st.dirty) return toast('No changes to save');
      await busy(saveBtn, async () => {
        try {
          const r = await api(`/projects/${p.id}/file`, { method: 'PUT', body: { p: st.file, content: area.value, mtime: d.mtime } });
          d.content = area.value; d.mtime = r.mtime; st.dirty = false; dot.hidden = true; invalidateProjects();
          toast('Saved ' + st.file.split('/').pop(), { type: 'success' });
        } catch (e) { toast(e.message, { type: 'error' }); }
      });
    }
    clear(editor,
      h('div.editor-bar', icon('file'), h('span.t-h3.t-clip.grow', { title: st.file }, st.file), dot, h('span.t-hint', fmtSize(d.size)), CLOUD ? driveBtn : editBtn, CLOUD ? null : saveBtn),
      area,
      st.editing ? h('p.t-hint', { style: { padding: '8px 16px', borderTop: '1px solid var(--border)' } }, 'Editing the real file on your PC · Ctrl+S saves · Git can undo it') : null);
  }
  openDir(''); drawEditor();
}

/* ---------- git ---------- */
async function gitTab(body, p) {
  if (!p.git) return clear(body, h('div.card.empty', icon('branch'), h('p.t-h3', 'Not a git repository')));
  clear(body, skeleton('100%', 200));
  const g = await api(`/projects/${p.id}/git`);
  const act = (label, action, ic, extra) => { if (CLOUD) return null; const b = btn(label, { size: 'sm', icon: ic, onClick: () => busy(b, async () => {
    try { const r = await api(`/projects/${p.id}/git/${action}`, { method: 'POST', body: extra || {} }); toast(r.output?.split('\n').pop() || 'Done', { type: 'success' }); invalidateProjects(); location.hash = `#/projects/${p.id}/git?` + Date.now(); }
    catch (e) { toast(e.message, { type: 'error', duration: 8000 }); }
  }) }); return b; };
  const codeColor = c => /M/.test(c) ? 'var(--warning)' : /D/.test(c) ? 'var(--danger)' : /\?|A/.test(c) ? 'var(--success)' : 'var(--text-2)';
  clear(body, h('div.two-col.enter',
    h('div.stack',
      h('div.card.stack', h('div.row.between.wrap', h('div', h('h2.t-h2', 'On ', h('span.t-grad', p.git.branch)), h('p.t-hint', p.git.upstream ? `Tracks ${p.git.upstream}${p.git.behind ? ` · ${p.git.behind} behind` : ''}${p.git.ahead ? ` · ${p.git.ahead} ahead` : ''}` : 'No upstream branch')),
          h('div.row', act('Fetch', 'fetch', 'download'), p.git.upstream ? act('Pull', 'pull', 'refresh') : null)),
        g.status.length ? h('div', g.status.slice(0, 200).map(s => h('div.git-row', h('span.status-code', { style: { color: codeColor(s.code) } }, s.code.trim() || '·'), h('span.t-mono.t-clip', s.file))))
          : h('p.t-caption', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, icon('check'), 'Working tree clean — nothing to commit.')),
      h('div.card.stack', h('h2.t-h2', 'Recent commits'),
        h('div', g.log.map(c => h('div.git-row', h('span.hash', c.hash), h('div.grow', h('p.t-body.t-clip', c.subject), h('p.t-hint', c.author + ' · ' + relTime(c.date)))))))),
    h('div.card.stack', h('div.row.between', h('h2.t-h2', 'Branches'), h('span.t-hint', g.branches.length + ' · newest first')), p.git.changes && !CLOUD ? h('p.switch-note', icon('info'), `Switching is off while ${p.name} has ${p.git.changes} uncommitted ${p.git.changes === 1 ? 'change' : 'changes'}. Commit or stash ${p.git.changes === 1 ? 'it' : 'them'} first.`) : h('p.t-hint', 'Switching changes the files in the folder.'),
      h('div', g.branches.map((b, bi) => h('div.git-row.lane-row', h('span.lane', { style: { '--lane': LANES[bi % LANES.length] }, 'aria-hidden': 'true' }),
        h('div.grow', h('p.t-body.t-clip', { style: { fontWeight: b.current ? 700 : 400 } }, b.name), h('p.t-hint.t-clip', relTime(b.date) + ' · ' + b.subject)),
        b.current ? h('span.badge.badge-success', 'current') : CLOUD ? null : btn('Switch', { size: 'sm', variant: 'ghost', disabled: !!p.git.changes, onClick: async e => {
          if (!(await confirmDialog({ title: 'Switch to ' + b.name + '?', body: 'The files in ' + p.name + ' will change to that branch.' + (b.local ? '' : ' A local copy of the branch is created from origin.'), ok: 'Switch' }))) return;
          try { await api(`/projects/${p.id}/git/switch`, { method: 'POST', body: { branch: b.name } }); toast('Switched to ' + b.name, { type: 'success' }); invalidateProjects(); location.hash = `#/projects/${p.id}/git?` + Date.now(); }
          catch (x) { toast(x.message, { type: 'error', duration: 8000 }); }
        } })))))));
}

/* ---------- sessions ---------- */
async function sessionsTab(body, p, ctx) {
  clear(body, skeleton('100%', 200));
  const { sessions } = await api(`/projects/${p.id}/sessions`);
  const list = h('div.card.stack');
  const reader = h('div.card.stack');
  clear(body, h('div.two-col.enter', reader, list));
  const cloud = p.cloudSessions.map(c => h('a.link-row', { href: c.url, target: '_blank', rel: 'noopener' }, icon('cloud'), h('div.grow', h('p.t-body', 'Cloud session'), h('p.t-hint', relTime(c.date))), icon('external')));
  const desk = p.desktopSessions.map(d => h('a.link-row', { href: d.link }, icon('chat'), h('div.grow', h('p.t-body.t-clip', d.title), h('p.t-hint', 'Claude desktop app')), icon('external')));
  clear(list, h('h2.t-h2', 'Sessions'),
    sessions.length ? h('div', sessions.map(s => h('button.tree-item', { style: { padding: '10px' }, onclick: () => read(s) }, icon('chat'), h('div.grow', h('p.t-body.t-clip', s.title), h('p.t-hint', relTime(s.mtime)))))) : h('p.t-caption', 'No transcripts saved on this PC.'),
    cloud.length || desk.length ? [h('p.t-overline', { style: { marginTop: '8px' } }, 'Open in Claude'), desk, cloud] : null);
  clear(reader, h('div.empty', icon('chat'), h('p.t-h3', 'Pick a session'), h('p.t-caption', 'Read what you and Claude did, or continue it with Ask Claude.')));
  async function read(s) {
    if (CLOUD) return clear(reader, h('h2.t-h3', s.title), h('p.t-caption', s.first || ''), h('p.t-hint', relTime(s.mtime) + ' · The full conversation stays on your PC.'));
    clear(reader, skeleton('60%', 20), skeleton('100%', 200));
    const { messages } = await api(`/projects/${p.id}/sessions/${s.id}`);
    const chat = h('div.chat', messages.map(m => h('div.msg', { class: m.role },
      m.text ? h('div.bubble', m.text) : null,
      m.tools.length ? h('div.tools', [...new Set(m.tools)].slice(0, 8).map(t => h('span.badge', icon('terminal'), t))) : null,
      m.time ? h('p.t-hint', new Date(m.time).toLocaleString()) : null)));
    clear(reader, h('div.row.between.wrap', h('div', h('h2.t-h2.t-clip', s.title), h('p.t-hint', messages.length + ' messages · ' + fmtDate(s.mtime))),
      btn('Continue with Claude', { size: 'sm', variant: 'soft', icon: 'sparkle', onClick: () => { sessionStorage.setItem('mf-resume', JSON.stringify({ project: p.id, id: s.id, title: s.title })); ctx.go(`#/projects/${p.id}/claude`); } })), chat);
    chat.scrollTop = chat.scrollHeight;
  }
}

/* ---------- Ask Claude ---------- */
const LANES = ['#a78bfa', '#22d3ee', '#f472b6', '#34d399', '#fbbf24', '#60a5fa'];
function claudeTab(body, p, ctx, available) {
  if (!available) return clear(body, h('div.card.empty', icon('sparkle'), h('p.t-h3', 'Claude Code CLI not found'), h('p.t-caption', 'Install Claude Code on this PC to ask Claude from here.')));
  if (!p.exists) return clear(body, h('div.card.empty', icon('folder'), h('p.t-h3', 'Folder missing on this PC')));
  let resume = null;
  try { const r = JSON.parse(sessionStorage.getItem('mf-resume') || 'null'); if (r?.project === p.id) resume = r; } catch {}
  let mode = 'acceptEdits';
  const seg = h('div.seg', { role: 'group', 'aria-label': 'Mode' });
  const drawSeg = () => clear(seg, [['acceptEdits', 'edit', 'Make changes'], ['plan', 'eye', 'Plan only']].map(([k, ic, l]) => h('button', { type: 'button', 'aria-pressed': String(mode === k), onclick: () => { mode = k; drawSeg(); } }, icon(ic), l)));
  drawSeg();
  let ask = '';
  try { const a = JSON.parse(sessionStorage.getItem('mf-ask') || 'null'); if (a?.project === p.id) { ask = a.text; sessionStorage.removeItem('mf-ask'); } } catch {}
  const prompt = h('textarea.textarea', { id: 'ask', value: ask, placeholder: `What should Claude do in ${p.name}? e.g. "Fix the outdated test in edupage-relay/test/relay.test.mjs"`, rows: 5 });
  const resumeRow = h('div');
  const drawResume = () => clear(resumeRow, resume ? h('div.lock-note', icon('chat'), h('span.grow', 'Continuing ', h('b', resume.title)), btn('Start fresh', { size: 'sm', variant: 'ghost', onClick: () => { resume = null; sessionStorage.removeItem('mf-resume'); drawResume(); } })) : null);
  drawResume();
  const log = h('div.claude-log', { 'aria-live': 'polite' });
  const status = h('div.row');
  let timer = null, lastText = '';
  ctx.onCleanup(() => clearTimeout(timer));
  const run = btn('Ask Claude', { variant: 'primary', icon: 'sparkle', onClick: async () => {
    const text = prompt.value.trim(); if (!text) return prompt.focus();
    run.disabled = true; clear(log); clear(status, h('span.pulse'), h('span.t-caption', 'Claude is working…'));
    log.append(h('div.ev', { style: { background: 'var(--accent-soft)' } }, text));
    try {
      const { job } = await api(`/projects/${p.id}/claude`, { method: 'POST', body: { prompt: text, mode, resume: resume?.id } });
      poll(job, 0);
    } catch (e) { run.disabled = false; clear(status); toast(e.message, { type: 'error' }); }
  } });
  async function poll(job, from) {
    try {
      const r = await api('/claude/' + job + '?from=' + from);
      for (const ev of r.events) {
        if (ev.kind === 'init' && ev.session) { resume = { project: p.id, id: ev.session, title: 'this conversation' }; }
        if (ev.kind === 'assistant') {
          if (ev.text) { log.append(h('div.ev', ev.text)); lastText = ev.text; }
          for (const t of ev.tools) log.append(h('div.ev.tool', '⚙ ' + t.name + (t.target ? '  ' + t.target : '')));
        }
        if (ev.kind === 'result') {
          const last = log.querySelector('.ev:last-of-type');
          if (ev.text && ev.text === lastText && last) last.classList.add('result');
          else log.append(h('div.ev.result', ev.text || (ev.error ? 'Claude stopped with an error.' : 'Done.')));
          if (ev.session) { resume = { project: p.id, id: ev.session, title: 'this conversation' }; sessionStorage.setItem('mf-resume', JSON.stringify(resume)); drawResume(); }
          if (ev.cost != null) log.append(h('p.t-hint', `${ev.turns} turns · $${ev.cost.toFixed(3)}`));
        }
        if (ev.kind === 'error') log.append(h('div.ev.error', ev.text));
        log.scrollTop = log.scrollHeight;
      }
      if (r.running) timer = setTimeout(() => poll(job, r.next), 1000);
      else { run.disabled = false; clear(status, icon('check'), h('span.t-caption', r.code === 0 ? 'Finished. Check the Git tab to see what changed.' : 'Claude exited with code ' + r.code)); invalidateProjects(); prompt.value = ''; }
    } catch (e) { run.disabled = false; clear(status); toast(e.message, { type: 'error' }); }
  }
  clear(body, h('div.two-col.enter',
    h('div.card.ask',
      h('div.row.between.wrap', h('h2.t-h2', 'Ask Claude'), seg),
      resumeRow,
      h('div.field', h('label', { for: 'ask' }, 'Your request'), prompt),
      h('div.row.between.wrap', status, run),
      log),
    h('div.card.stack', h('h2.t-h2', 'How this works'),
      h('ul.t-caption', { style: { paddingLeft: '18px', display: 'grid', gap: '8px', margin: 0 } },
        h('li', 'Runs Claude Code on your PC inside ', h('span.t-mono', p.path), '.'),
        h('li', h('b', 'Make changes'), ' lets Claude edit files in this folder. It cannot run commands, so it will not commit, push or install anything.'),
        h('li', h('b', 'Plan only'), ' reads the code and answers without changing anything.'),
        h('li', 'Uses your Claude Code account and plan, like any session.'),
        h('li', 'Review what changed in the Git tab; git can undo any edit.')),
      p.desktopSessions[0] ? btn('Open full session in Claude app', { variant: 'ghost', size: 'sm', icon: 'external', href: p.desktopSessions[0].link }) : null)));
}
