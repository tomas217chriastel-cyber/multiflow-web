// Changes: every uncommitted change in every project, in one place. Read-only: pick a file to see its diff.
import { h, clear, icon, btn, busy, skeleton, toast, dialog } from '../dom.js';
import { invalidateProjects } from '../data.js';
import { api } from '../api.js';
import { CLOUD } from '../mode.js';
import { title3 } from '../ui3.js';

const KIND = { M: ['Modified', 'mod'], A: ['Added', 'add'], D: ['Deleted', 'del'], R: ['Renamed', 'mod'], C: ['Copied', 'add'], U: ['Conflict', 'del'], '?': ['New', 'add'] };
const kindOf = code => KIND[(code.trim() || 'M')[0]] || KIND.M;

export async function changesView(view, ctx) {
  const title = title3('Changes', CLOUD ? 'On your PC' : 'Everything not committed');
  const head = h('header.page-head',
    h('div.grow', title, h('p.t-caption', 'Everything not committed yet, in every project. Pick a file to see what changed.')));
  if (CLOUD) return clear(view, head, h('div.card.empty.enter', icon('monitor'), h('p.t-h3', 'Changes are on your PC'), h('p.t-caption', 'Open Multiflow on your PC to see uncommitted changes.')));
  const refresh = btn('Refresh', { variant: 'ghost', icon: 'refresh', onClick: () => changesView(view, ctx) });
  head.append(refresh);
  const body = h('div.changes');
  clear(view, head, body);
  clear(body, skeleton('100%', 80), skeleton('100%', 80));
  let data;
  try { data = await api('/changes'); } catch (e) { return clear(body, h('div.card.empty', icon('alert'), h('p.t-h3', 'Could not read changes'), h('p.t-caption', e.message))); }
  if (!data.projects.length) title.setStrong('All committed');
  if (!data.projects.length) return clear(body, h('div.card.empty.enter', icon('check'), h('p.t-h3', 'All committed'), h('p.t-caption', 'No project has uncommitted changes.')));
  const sum = data.projects.reduce((n, p) => n + p.total, 0);
  title.setStrong(sum + (sum === 1 ? ' file waiting' : ' files waiting'));
  head.querySelector('.t-caption').textContent = `${sum} ${sum === 1 ? 'file' : 'files'} not committed in ${data.projects.length} ${data.projects.length === 1 ? 'project' : 'projects'}. Pick a file to see what changed.`;
  clear(body, data.projects.map((p, i) => projectCard(p, i, ctx)));
}

function projectCard(p, i, ctx) {
  const list = h('ul.chg-files');
  for (const f of p.files) list.append(fileRow(p, f, ctx));
  if (p.total > p.files.length) list.append(h('li.chg-more.t-caption', `and ${p.total - p.files.length} more`));
  return h('section.card.chg-card.enter', { style: { animationDelay: i * 40 + 'ms' } },
    h('div.chg-head',
      p.icon ? h('img.chg-ic', { src: p.icon, alt: '' }) : h('span.chg-ic', icon('folder')),
      h('div.grow', h('h2.t-h3', p.name), h('p.t-hint', icon('branch'), ' ', p.branch, ' · ', p.total + (p.total === 1 ? ' file' : ' files'))),
      btn('Open project', { size: 'sm', variant: 'soft', onClick: () => ctx.go('#/projects/' + p.id + '/git') })),
    list);
}

function fileRow(p, f, ctx) {
  const [label, cls] = kindOf(f.code);
  const slash = f.file.lastIndexOf('/');
  const out = h('div.chg-diff', { hidden: true });
  const row = h('button.chg-row', { type: 'button', 'aria-expanded': 'false' },
    h('span.chg-kind.' + cls, label),
    h('span.chg-name.grow', slash >= 0 ? h('span.chg-dir', f.file.slice(0, slash + 1)) : null, f.file.slice(slash + 1)),
    f.add || f.del ? h('span.chg-num', f.add ? h('b.add', '+' + f.add) : null, f.del ? h('b.del', '−' + f.del) : null) : null,
    icon('chevron', 'chg-chev'));
  let loaded = false;
  row.addEventListener('click', async () => {
    const open = out.hidden;
    out.hidden = !open; row.setAttribute('aria-expanded', String(open));
    if (!open || loaded) return;
    loaded = true;
    clear(out, skeleton('100%', 60));
    try { clear(out, renderDiff(await api(`/projects/${p.id}/diff?f=${encodeURIComponent(f.file)}`)), fileActions(p, f, ctx)); }
    catch (e) { loaded = false; clear(out, h('p.t-caption', e.message)); toast(e.message, { type: 'error' }); }
  });
  return h('li', row, out);
}

/* under an open change: ask Claude about it, or commit just this file */
function fileActions(p, f, ctx) {
  const name = f.file.includes(' -> ') ? f.file.split(' -> ')[1] : f.file;
  return h('div.chg-acts',
    btn('Ask Claude about this', { size: 'sm', variant: 'soft', icon: 'sparkle', onClick: () => {
      sessionStorage.setItem('mf-ask', JSON.stringify({ project: p.id, text: 'Look at my uncommitted change in ' + name + ' and tell me what it does and whether it should be committed.' }));
      ctx.go('#/projects/' + p.id + '/claude');
    } }),
    btn('Commit…', { size: 'sm', variant: 'primary', icon: 'check', onClick: () => commitDialog(p, name, ctx) }));
}
function commitDialog(p, name, ctx) {
  return dialog(close => {
    const msg = h('input.input', { id: 'cm-msg', maxlength: 200, value: 'Update ' + name.split('/').pop(), autocomplete: 'off' });
    const err = h('p.t-caption.t-danger', { hidden: true, role: 'alert' });
    const ok = btn('Commit', { variant: 'primary', type: 'submit', icon: 'check' });
    return h('form.stack', { style: { gap: '14px' }, onsubmit: async e => {
      e.preventDefault(); err.hidden = true;
      if (!msg.value.trim()) { err.textContent = 'Write what this change does.'; err.hidden = false; return; }
      await busy(ok, () => api('/projects/' + p.id + '/git/commit', { method: 'POST', body: { message: msg.value.trim(), files: [name] } }).then(() => {
        close(true); invalidateProjects(); toast('Committed ' + name + ' in ' + p.name, { type: 'success' }); location.hash = '#/changes?' + Date.now();
      }, x => { err.textContent = x.message; err.hidden = false; }));
    } },
      h('h2.t-h2', 'Commit ' + name.split('/').pop()),
      h('p.t-caption', 'Only this file is committed, on ' + p.branch + ' in ' + p.name + '. Nothing is pushed.'),
      h('div.field', h('label', { for: 'cm-msg' }, 'What does this change do?'), msg), err,
      h('div.dialog-actions', btn('Cancel', { variant: 'ghost', onClick: () => close(false) }), ok));
  }, { label: 'Commit' });
}

function renderDiff(d) {
  if (d.binary) return h('p.t-caption.chg-note', 'Binary file, no text to show.');
  if (d.tooBig) return h('p.t-caption.chg-note', 'Too large to show here.');
  const text = d.diff.replace(/\r?\n$/, '');
  const lines = d.added ? text.split('\n').map(l => '+' + l) : text.split('\n');
  const pre = h('pre.chg-code');
  let shown = 0;
  for (const l of lines) {
    if (/^(diff --git|index |--- |\+\+\+ |new file mode|deleted file mode|similarity index|rename (from|to))/.test(l)) continue;
    if (++shown > 1500) { pre.append(h('span.ln.hunk', '… more lines not shown')); break; }
    const cls = l.startsWith('@@') ? 'hunk' : l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : '';
    pre.append(h('span.ln' + (cls ? '.' + cls : ''), l.startsWith('@@') ? l.replace(/^@@ [^@]+ @@ ?/, '··· ') : l || ' '));
  }
  if (!shown) return h('p.t-caption.chg-note', d.code.includes('D') ? 'File deleted.' : 'Only the file mode changed.');
  return pre;
}
