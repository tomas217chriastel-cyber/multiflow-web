// Search everything from the top bar (Ctrl K / ⌘K): projects, apps, pages, recent commits.
import { h, clear, icon } from './dom.js';
import { getProjects } from './data.js';
import { projIcon } from './views/projects.js';
import { CLOUD } from './mode.js';

const PAGES = [
  ['Home', '#/home', 'home'], ['Projects', '#/projects', 'folder'], ['Mail', '#/mail', 'mail'],
  ['Changes', '#/changes', 'commit', true], ['GitHub', '#/github', 'github'],
  ['Profile', '#/profile', 'user'], ['Settings', '#/settings', 'settings']
].filter(p => !(p[3] && CLOUD));

let open = null;

export function searchButton() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const b = h('button.search-pill', { type: 'button', 'aria-label': 'Search', 'aria-keyshortcuts': mac ? 'Meta+K' : 'Control+K', onclick: () => openSearch() },
    icon('search'), h('span.search-word', 'Search'), h('kbd', mac ? '⌘K' : 'Ctrl K'));
  return b;
}

export function wireSearchKey() {
  window.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); open ? open.close() : openSearch(); }
  });
}

function items(projects) {
  const out = PAGES.map(([t, href, ic]) => ({ t, w: 'Page', href, ic }));
  for (const p of projects) {
    out.push({ t: p.name, w: p.app ? 'App · ' + (p.note || '') : 'Project · ' + (p.note || ''), href: '#/projects/' + p.id + (p.app && p.app.kind !== 'desktop' ? '/app' : ''), p });
    if (p.git?.last) out.push({ t: p.git.last.subject, w: 'Latest commit in ' + p.name, href: '#/projects/' + p.id + '/git', ic: 'commit' });
    if (p.git?.branch) out.push({ t: p.git.branch, w: 'Branch in ' + p.name, href: '#/projects/' + p.id + '/git', ic: 'branch' });
  }
  return out;
}

function score(it, q) {
  const t = it.t.toLowerCase(), w = it.w.toLowerCase();
  if (t.startsWith(q)) return 3;
  if (t.split(/[\s/._-]+/).some(x => x.startsWith(q))) return 2;
  if (t.includes(q)) return 1.5;
  if (w.includes(q)) return 1;
  return 0;
}

export async function openSearch() {
  if (open) return open.input.focus();
  const before = document.activeElement;
  const input = h('input.search-input', { type: 'search', placeholder: 'Search projects, apps, commits and pages', 'aria-label': 'Search', autocomplete: 'off', spellcheck: false, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'search-list' });
  const list = h('div.search-list', { id: 'search-list', role: 'listbox', 'aria-label': 'Results' });
  const box = h('div.search-box', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search' },
    h('label.search-field', icon('search'), input, h('kbd', 'Esc')), list);
  const scrim = h('div.scrim.search-scrim', { onclick: e => { if (e.target === scrim) close(); } }, box);
  document.body.append(scrim);
  let all = items([]), shown = [], cur = 0;
  const close = () => {
    if (!open) return;
    open = null; scrim.remove(); window.removeEventListener('hashchange', close);
    before?.focus?.();
  };
  open = { close, input };
  window.addEventListener('hashchange', close);
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    shown = q ? all.map(it => [score(it, q), it]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, 8).map(x => x[1]) : all.filter(it => it.p).slice(0, 6).concat(all.filter(it => it.w === 'Page').slice(0, 3));
    cur = Math.min(cur, Math.max(0, shown.length - 1));
    clear(list, shown.length ? shown.map((it, i) => h('a.search-item', { href: it.href, role: 'option', id: 'sr-' + i, 'aria-selected': String(i === cur), onmousemove: () => { if (cur !== i) { cur = i; mark(); } } },
      h('span.search-ic', it.p ? projIcon(it.p, 'sm') : icon(it.ic)),
      h('span.search-txt', h('span.t-clip', it.t), h('span.t-hint.t-clip', it.w)))) : h('p.t-caption.search-none', 'Nothing matches “' + input.value.trim() + '”.'));
    input.setAttribute('aria-activedescendant', shown.length ? 'sr-' + cur : '');
  };
  const mark = () => {
    list.querySelectorAll('.search-item').forEach((a, i) => a.setAttribute('aria-selected', String(i === cur)));
    input.setAttribute('aria-activedescendant', 'sr-' + cur);
    list.querySelector('#sr-' + cur)?.scrollIntoView({ block: 'nearest' });
  };
  input.addEventListener('input', () => { cur = 0; draw(); });
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); cur = (cur + 1) % Math.max(1, shown.length); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); cur = (cur - 1 + shown.length) % Math.max(1, shown.length); mark(); }
    else if (e.key === 'Enter' && shown[cur]) { e.preventDefault(); location.hash = shown[cur].href.slice(1); close(); }
    else if (e.key === 'Tab') { e.preventDefault(); input.focus(); }
  });
  draw();
  input.focus();
  try { all = items((await getProjects()).projects); if (open) draw(); } catch {}
}
