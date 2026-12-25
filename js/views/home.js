import { h, clear, icon, relTime, skeleton, hueFor } from '../dom.js';
import { S } from '../session.js';
import { getProjects } from '../data.js';
import { projIcon, isPinned } from './projects.js';
import { mailState } from './mail.js';
import { CLOUD } from '../mode.js';
import { cloud, onCloud } from '../cloud.js';
import { streams } from '../art.js';
import { words, stage, rectOf, lerpRect } from '../ui3.js';

const KIND = { local: CLOUD ? 'Web app' : 'Opens inside Multiflow', web: 'Web app', desktop: 'Desktop app', link: 'Opens on the web' };
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
const clamp01 = x => Math.max(0, Math.min(1, x));

/* Home (redesign 3): one subject, the project you are about to continue.
   A full-screen hero pins while the apps chapter slides over it; the crystal travels from the hero to the apps
   heading and fades out before Latest changes. */
export async function homeView(view, ctx) {
  const rail = h('nav.rail3', { 'aria-label': 'Projects and what needs you' }, skeleton('100%', 44), skeleton('100%', 44), skeleton('100%', 44));
  const kase = h('div.case3', skeleton('70%', 120), skeleton('40%', 20));
  const track = h('div.track3', { tabindex: 0, role: 'region', 'aria-label': 'Your apps, scroll sideways' });
  const appsAnchor = h('div.anchor3', { 'aria-hidden': 'true' });
  const apps = h('section.chapter3.apps3', { 'aria-labelledby': 'apps-h' },
    h('div.ch-head3', h('h2#apps-h.h2-3', 'Your apps'),
      h('div.ctrls3',
        h('button.round3', { type: 'button', 'aria-label': 'Previous app', onclick: () => step(-1) }, icon('chevron', 'flip')),
        h('button.round3', { type: 'button', 'aria-label': 'Next app', onclick: () => step(1) }, icon('chevron'))),
      appsAnchor),
    track);
  const log = h('ul.log3', [0, 1, 2].map(() => h('li', skeleton('100%', 40))));
  const foot = h('div.foot3');
  const changes = h('section.changes3', { 'aria-labelledby': 'log-h' }, h('h2#log-h.h2-3', 'Latest changes'), log, foot);
  const stg = h('div.stage3', rail, kase);
  const pin = h('div.pin3', stg);
  clear(view, h('div.home3', pin, apps, changes));

  let projects = [], subject = null, focusHue = null, nameEl = null, heroAnchor = null, phAnchor = null;
  const drawRail = () => clear(rail, railParts(projects, subject, pick));
  const unsub = [onCloud(() => { drawRail(); drawFoot(); }), mailState.onUnread?.(drawRail)].filter(f => typeof f === 'function');

  ({ projects } = await getProjects());
  projects = [...projects].sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
  const withApp = projects.filter(x => x.app && x.exists !== false);
  const lastId = localStorage.getItem('mf-last-app');
  subject = withApp.find(x => x.id === lastId) || withApp.find(isPinned) || withApp[0] || projects[0] || null;

  function pick(x) {
    subject = x; drawRail(); drawCase();
    rail.querySelector(`[data-id="${CSS.escape(x.id)}"]`)?.focus();
  }
  function drawCase() {
    if (!subject) { clear(kase, h('h1.display3', 'No projects yet'), h('p.lede3', 'Projects appear here once Claude Code has worked in a folder on this PC.')); nameEl = null; return; }
    const x = subject, hue = hueFor(x.name), used = x.id === lastId;
    stg.style.setProperty('--sh', hue);
    const appHref = '#/projects/' + x.id + (x.app ? '/app' : '');
    const verb = !x.app ? 'View' : x.app.kind === 'desktop' ? 'Start' : 'Open';
    const terms = [x.git?.changes ? plural(x.git.changes, 'change', 'changes') + ' to commit' : x.git ? 'Nothing to commit' : null,
      x.lastActivity ? 'last worked on ' + relTime(x.lastActivity) : null].filter(Boolean).join(', ');
    const facts = [
      ['Last change', x.git?.last ? relTime(Date.parse(x.git.last.date)) : x.lastActivity ? relTime(x.lastActivity) : 'None yet'],
      !CLOUD && x.git ? ['To commit', x.git.changes ? plural(x.git.changes, 'change', 'changes') : 'Nothing'] : null,
      ['Claude Code', x.sessionCount ? plural(x.sessionCount, 'session', 'sessions') : 'No sessions'],
      ['Kind', x.app ? KIND[x.app.kind] || 'App' : x.git ? 'Code project' : 'Project']
    ].filter(Boolean);
    heroAnchor = h('div.anchor3', { 'aria-hidden': 'true' });
    phAnchor = h('div.anchor3', { 'aria-hidden': 'true' });
    nameEl = h('h1.display3.reveal', h('span.muted', used ? 'Continue in' : 'Open'), h('span', words(x.name)));
    clear(kase, heroAnchor, h('div.ph-space3', phAnchor), nameEl,
      h('p.lede3', x.note || x.git?.last?.subject || x.lastSessionTitle || (used ? 'You used it last.' : isPinned(x) ? 'Pinned to Home.' : 'Your most recent project.')),
      h('div.acts',
        h('a.btn.btn-primary.btn3', { href: appHref }, projIcon(x), h('span', verb + ' ' + x.name), h('kbd', 'Enter')),
        h('a.btn.btn-secondary.btn3', { href: '#/projects/' + x.id }, 'Project page')),
      terms ? h('p.terms', terms) : null,
      h('dl.facts3', facts.flatMap(([k, v]) => [h('dt', k), h('dd', { title: v }, v)])));
    scrub(); stage.kick();
  }
  drawRail(); drawCase();

  /* apps: pinned projects, or every app when nothing is pinned */
  const shown = (projects.filter(isPinned).length ? projects.filter(isPinned) : withApp);
  const light = document.documentElement.dataset.theme === 'light';
  clear(track, shown.length ? shown.map(x => appCard(x, light)) : h('p.lede3', { style: { padding: '0 0 24px' } }, 'Pin a project to put it here.'));
  const cards = [...track.querySelectorAll('.card3')];
  let focusIdx = 0;
  const focusCard = i => {
    focusIdx = i;
    cards.forEach((c, j) => { c.dataset.dim = String(j !== i); });
    const x = shown[i]; if (!x) return;
    focusHue = hueFor(x.name); apps.style.setProperty('--fh', focusHue); stage.kick();
  };
  const io = new IntersectionObserver(es => {
    const best = es.filter(e => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (best) focusCard(cards.indexOf(best.target));
  }, { root: track, threshold: [.6, .9] });
  cards.forEach(c => io.observe(c));
  if (cards.length) focusCard(0);
  function step(d) { const i = Math.max(0, Math.min(cards.length - 1, focusIdx + d)); cards[i]?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', inline: 'start', block: 'nearest' }); focusCard(i); }
  track.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1); } });

  /* latest changes: whatever happened most recently in each project */
  const rows = projects.map(x => {
    const c = x.git?.last ? { t: Date.parse(x.git.last.date), what: x.git.last.subject, to: '/git' } : null;
    const s = x.lastSession ? { t: x.lastSession, what: x.lastSessionTitle || 'Claude Code session', to: '/sessions' } : null;
    const last = [c, s].filter(Boolean).sort((a, b) => b.t - a.t)[0];
    return last && { x, ...last };
  }).filter(Boolean).sort((a, b) => b.t - a.t).slice(0, 8);
  clear(log, rows.length ? rows.map(r => h('li', h('a', { href: '#/projects/' + r.x.id + r.to },
    projIcon(r.x, 'sm'), h('span.p', r.x.name), h('span.m', r.what), h('span.t', relTime(r.t))))) : h('li', h('p.lede3', 'Nothing has changed yet.')));
  function drawFoot() {
    const sessions = projects.reduce((n, x) => n + (x.sessionCount || 0), 0);
    clear(foot, h('span', plural(projects.length, 'project', 'projects') + ', ' + plural(sessions, 'Claude Code session', 'Claude Code sessions')),
      h('span', CLOUD ? (cloud.last ? 'Copied from your PC ' + relTime(cloud.last) : 'From Google Drive') : !S.vault?.cloud ? 'Cloud sync is off' : cloud.last ? 'Synced to Google Drive ' + relTime(cloud.last) : 'Cloud sync is on'));
  }
  drawFoot();

  /* scroll: the name settles back, the crystal moves from the hero to the apps heading */
  function scrub() {
    if (!nameEl || reducedMotion()) { if (nameEl) nameEl.style.transform = ''; return; }
    const r = pin.getBoundingClientRect(), p = clamp01(-r.top / Math.max(1, r.height - innerHeight));
    nameEl.style.transform = `translateY(${-p * 4}%) scale(${1 - p * .1})`;
  }
  addEventListener('scroll', scrub, { passive: true });
  const phone = matchMedia('(max-width: 600px)');
  stage.pose(() => {
    if (!subject) return null;
    const vh = innerHeight;
    const from = rectOf(phone.matches ? phAnchor : heroAnchor), to = rectOf(appsAnchor);
    const at = apps.getBoundingClientRect().top, k = clamp01((vh - at) / (vh * .85));
    const ease = k < .5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2;
    const ct = changes.getBoundingClientRect().top;
    return { rect: lerpRect(from, to, ease), hue: k > .5 && focusHue != null ? focusHue : hueFor(subject.name), alpha: clamp01((ct - vh * .25) / (vh * .3)) };
  });
  ctx?.onCleanup?.(() => { unsub.forEach(f => f()); io.disconnect(); removeEventListener('scroll', scrub); stage.clear(); });
}

const reducedMotion = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

function appCard(x, light) {
  const hue = hueFor(x.name);
  const kind = x.app ? KIND[x.app.kind] : x.git ? 'Code project' : 'Project';
  const note = !x.exists ? 'Folder missing' : x.git?.changes ? plural(x.git.changes, 'change', 'changes') + ' to commit' : kind;
  return h('a.card3', { href: '#/projects/' + x.id + (x.app ? '/app' : ''), style: { '--h': hue } },
    h('img.art', { src: streams(x.name, { hue, light: false, w: 480, h: 480 }), alt: '', 'aria-hidden': 'true', decoding: 'async' }),
    projIcon(x),
    h('h3', x.name),
    h('p', x.note || x.git?.last?.subject || x.lastSessionTitle || ''),
    h('div.row3', h('span.go', (x.app?.kind === 'desktop' ? 'Start ' : 'Open ') + x.name), h('span', note)));
}

/* left rail: what is waiting on you, then every project (arrow keys move through them) */
function railParts(projects, subject, pick) {
  const wait = [];
  const row = (tone, label, value, href) => wait.push(h('li', h('a', { href }, h('i.tone', { 'data-tone': tone }), h('span.nm', label), h('span.meta', value))));
  if (mailState.connected()) { const n = mailState.unread(); if (n) row('mail', 'Mail', plural(n, 'unread email', 'unread emails'), '#/mail'); }
  else row('off', 'Mail', 'Google not connected', '#/mail');
  if (!CLOUD) {
    const dirty = projects.filter(x => x.git?.changes);
    if (dirty.length === 1) row('warn', dirty[0].name, plural(dirty[0].git.changes, 'change', 'changes') + ' to commit', '#/changes');
    else if (dirty.length) row('warn', 'Changes', dirty.reduce((n, x) => n + x.git.changes, 0) + ' to commit in ' + dirty.length + ' projects', '#/changes');
    if (S.vault?.cloud && (cloud.status === 'error' || cloud.status === 'paused')) row('bad', 'Google Drive', 'Sync stopped', '#/settings');
  }
  if (cloud.space && cloud.space.share >= .85) row(cloud.space.share >= .95 ? 'bad' : 'warn', 'Drive space', Math.round(cloud.space.share * 100) + '% used', '#/settings');
  const list = h('ul', projects.map(x => h('li', h('button', { type: 'button', 'data-id': x.id, 'aria-current': String(x === subject), onclick: () => pick(x),
    onkeydown: e => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const i = projects.indexOf(x) + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1);
      if (projects[i]) pick(projects[i]);
    } }, projIcon(x, 'sm'), h('span.nm', x.name), h('span.meta', x.lastActivity ? relTime(x.lastActivity) : '')))));
  return [
    h('section.wait', h('h2', 'Waiting on you'), wait.length ? h('ul', wait) : h('p.calm', 'Nothing is waiting.')),
    h('section', h('h2', 'Projects'), list)
  ];
}
