import { h, clear, icon, btn, busy, relTime, skeleton, toast } from '../dom.js';
import { api } from '../api.js';
import { getProjects } from '../data.js';
import { title3 } from '../ui3.js';

const LANG = { JavaScript: '#f1e05a', TypeScript: '#3178c6', HTML: '#e34c26', CSS: '#663399', Python: '#3572A5', Java: '#b07219', Kotlin: '#A97BFF', Swift: '#F05138', Rust: '#dea584', Go: '#00ADD8', Shell: '#89e051', 'C#': '#178600' };

export async function githubView(view, selected, ctx) {
  const tab = selected === 'pulls' ? 'pulls' : 'repos';
  const repoName = tab === 'repos' ? selected : null;
  const list = h('div.repo-grid.enter-stagger', [0, 1, 2, 3, 4, 5].map(() => h('div.card', skeleton('100%', 90))));
  const panel = h('div.card.gh-panel', skeleton('50%', 22), h('br'), skeleton('100%', 200));
  const sub = h('p.t-caption', 'Your repositories and open pull requests.');
  const refresh = btn('Refresh', { variant: 'ghost', icon: 'refresh', onClick: () => busy(refresh, () => load(true)) });
  const tabs = h('div.seg', { role: 'tablist', 'aria-label': 'GitHub' }, [['repos', 'Repositories', 'folder'], ['pulls', 'Pull requests', 'pr']].map(([k, l, ic]) =>
    h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), 'aria-pressed': String(tab === k), onclick: () => ctx.go(k === 'repos' ? '#/github' : '#/github/pulls') }, icon(ic), l)));
  const title = title3('GitHub', tab === 'pulls' ? 'Pull requests' : 'Repositories');
  clear(view, h('div.page-head', h('div', title, sub), h('div.row.wrap', tabs, refresh)),
    repoName ? h('div.gh-one', h('a.back-link.t-caption', { href: '#/github' }, icon('chevron', 'flip'), 'All repositories'), panel) : tab === 'pulls' ? panel : list);
  let data;
  async function load(fresh) {
    try { data = await api('/github' + (fresh ? '?fresh' : '')); }
    catch (e) { clear(repoName || tab === 'pulls' ? panel : list, h('div.card.empty', icon('github'), h('p.t-h3', 'GitHub is not available'), h('p.t-caption', e.message))); return; }
    sub.textContent = 'Signed in as ' + data.user.login + '. Your repositories and open pull requests.';
    if (tab === 'repos' && !repoName) title.setStrong(data.repos.length + (data.repos.length === 1 ? ' repository' : ' repositories'));
    if (tab === 'pulls') return pulls(fresh);
    if (repoName) return repo(repoName, fresh);
    const { projects } = await getProjects();
    const repos = [...data.repos].sort((a, b) => Date.parse(b.pushedAt || b.updatedAt) - Date.parse(a.pushedAt || a.updatedAt));
    clear(list, repos.map((r, i) => {
      const local = projects.find(p => p.git?.remote?.toLowerCase().replace(/\.git$/, '').endsWith('/' + r.name.toLowerCase()));
      const open = () => ctx.go('#/github/' + r.name);
      return h('article.card.card-hover.repo', { style: { '--i': i }, tabindex: 0, role: 'link', 'aria-label': r.name, onclick: open, onkeydown: e => { if (e.key === 'Enter') open(); } },
        h('div.repo-top', local?.icon ? h('img.repo-ic', { src: local.icon, alt: '' }) : h('span.repo-ic', icon('github')), h('h3.t-h3.t-clip.grow', r.name),
          h('span.badge', { class: r.isPrivate ? '' : 'badge-warning' }, r.isPrivate ? 'Private' : 'Public')),
        h('p.t-caption.repo-desc', r.description || (local ? 'On this PC as ' + local.name : 'No description')),
        h('div.row.wrap.repo-meta',
          r.primaryLanguage ? h('span.t-hint.row', { style: { gap: '6px' } }, h('span.lang-dot', { style: { background: LANG[r.primaryLanguage.name] || 'var(--text-3)' } }), r.primaryLanguage.name) : null,
          h('span.t-hint', 'Pushed ' + relTime(r.pushedAt || r.updatedAt)),
          local ? h('a.t-hint', { href: '#/projects/' + local.id, onclick: e => e.stopPropagation() }, 'On this PC') : null));
    }));
  }
  async function pulls(fresh) {
    clear(panel, skeleton('40%', 22), h('br'), skeleton('100%', 120));
    let r;
    try { r = await api('/github-prs' + (fresh ? '?fresh' : '')); }
    catch (e) { return clear(panel, h('div.empty', icon('alert'), h('p.t-caption', e.message))); }
    if (!r.prs.length) return clear(panel, h('div.empty', icon('pr'), h('p.t-h3', 'No open pull requests'), h('p.t-caption', 'Everything is merged. New ones show up here.')));
    clear(panel, h('h2.t-h2', r.prs.length + (r.prs.length === 1 ? ' open pull request' : ' open pull requests')),
      h('div', r.prs.map(pr => h('a.git-row.link-row', { href: pr.url, target: '_blank', rel: 'noopener' }, icon('pr'),
        h('div.grow', h('p.t-body.t-clip', pr.title), h('p.t-hint.t-clip', (pr.repository?.name || '') + ' #' + pr.number + ' · ' + relTime(pr.updatedAt))),
        h('span.badge.badge-success', pr.isDraft ? 'Draft' : 'Open')))));
  }
  async function repo(name, fresh) {
    clear(panel, skeleton('50%', 22), h('br'), skeleton('100%', 240));
    let r;
    try { r = await api('/github/' + encodeURIComponent(name) + (fresh ? '?fresh' : '')); }
    catch (e) { return clear(panel, h('div.empty', icon('alert'), h('p.t-caption', e.message))); }
    const def = r.defaultBranchRef;
    const commits = def?.target?.history?.nodes || [];
    clear(panel,
      h('div.row.between.wrap', h('h2.t-h2', name), btn('Open', { size: 'sm', icon: 'external', href: r.url, target: '_blank', rel: 'noopener' })),
      h('p.t-overline', { style: { margin: '18px 0 6px' } }, `Branches · ${r.refs.nodes.length}`),
      h('div', r.refs.nodes.slice(0, 12).map(b => h('a.git-row.link-row', { href: r.url + '/tree/' + b.name, target: '_blank', rel: 'noopener' }, icon('branch'),
        h('div.grow', h('p.t-body.t-clip', { style: { fontWeight: b.name === def?.name ? 700 : 400 } }, b.name), h('p.t-hint.t-clip', b.target.messageHeadline)),
        b.name === def?.name ? h('span.badge.badge-success', 'default') : h('span.t-hint', relTime(b.target.committedDate))))),
      r.pullRequests.nodes.length ? [h('p.t-overline', { style: { margin: '18px 0 6px' } }, 'Pull requests'),
        h('div', r.pullRequests.nodes.slice(0, 8).map(pr => h('a.git-row.link-row', { href: pr.url, target: '_blank', rel: 'noopener' }, icon('pr'),
          h('div.grow', h('p.t-body.t-clip', `#${pr.number} ${pr.title}`), h('p.t-hint.t-clip', pr.headRefName + ' · ' + relTime(pr.updatedAt))),
          h('span.badge', { class: pr.state === 'OPEN' ? 'badge-success' : pr.state === 'MERGED' ? 'badge-accent' : '' }, pr.isDraft ? 'Draft' : pr.state.toLowerCase()))))] : null,
      h('p.t-overline', { style: { margin: '18px 0 6px' } }, `Latest on ${def?.name || 'default branch'}`),
      h('div', commits.map(c => h('a.git-row.link-row', { href: c.url, target: '_blank', rel: 'noopener' }, h('span.hash', c.oid.slice(0, 7)),
        h('div.grow', h('p.t-body.t-clip', c.messageHeadline), h('p.t-hint', (c.author?.name || '') + ' · ' + relTime(c.committedDate)))))));
  }
  await load();
}
