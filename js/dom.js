// Small DOM toolkit: element builder (text is always escaped), icons, toasts, menus, dialogs.

export function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = name === 'svg' ? document.createElementNS('http://www.w3.org/2000/svg', 'svg') : document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = [el.className, v].filter(Boolean).join(' ');
    else if (k === 'style' && typeof v === 'object') for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; }
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'value') el.value = v;
    else if (k in el && k !== 'list' && k !== 'form' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}
export const clear = (el, ...kids) => { el.replaceChildren(); append(el, kids); return el; };
export const $ = (s, r = document) => r.querySelector(s);

/* ---------- icons (24px stroke set) ---------- */
const P = {
  home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  'folder-open': 'M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1M3 7v10a2 2 0 0 0 2 2h12.5a2 2 0 0 0 1.9-1.4L21.8 12a1 1 0 0 0-1-1.3H8.2a2 2 0 0 0-1.9 1.4L4 19',
  mail: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm-1 2 9 6 9-6',
  github: 'M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21',
  sun: 'M12 4V2m0 20v-2m8-8h2M2 12h2m13.7-5.7 1.4-1.4M4.9 19.1l1.4-1.4m0-11.4L4.9 4.9m14.2 14.2-1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
  monitor: 'M3 4h18v12H3zM8 20h8m-4-4v4',
  user: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zm-8 9a8 8 0 0 1 16 0',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.2-1.3L14.3 3h-4l-.4 2.5a7.6 7.6 0 0 0-2.2 1.3l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.6l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2.2 1.3l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 2.2-1.3l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.3z',
  logout: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5m5 5H3',
  refresh: 'M20 11a8 8 0 0 0-14.9-3.5M4 4v4h4m-4 5a8 8 0 0 0 14.9 3.5M20 20v-4h-4',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3',
  external: 'M14 4h6v6m0-6-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  branch: 'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm12-6a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 0a9 9 0 0 1-9 9',
  commit: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 12h6m6 0h6',
  code: 'm8 7-5 5 5 5m8-10 5 5-5 5',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zm0 0v5h5',
  chevron: 'm9 6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zm5-2 5 5',
  check: 'm5 12 5 5 9-10',
  x: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  'eye-off': 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',
  lock: 'M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zm2 0V7a4 4 0 1 1 8 0v4',
  shield: 'M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6zm-3 9 2 2 4-4',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zm8 9a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  inbox: 'M3 13h5l1.5 3h5L16 13h5M5.5 5h13L21 13v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-6z',
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  chat: 'M21 12a8 8 0 0 1-11.8 7L4 20l1.1-4.6A8 8 0 1 1 21 12z',
  cloud: 'M7 18a5 5 0 1 1 .9-9.9A6 6 0 0 1 19.5 10 4 4 0 0 1 18 18z',
  pin: 'M12 17v5M8 3h8l-1 6 3 4H6l3-4z',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  download: 'M12 4v12m-5-5 5 5 5-5M5 20h14',
  upload: 'M12 20V8m-5 5 5-5 5 5M5 4h14',
  pr: 'M6 3v12m0 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6zm0-12a3 3 0 1 0 0 6M18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0-6V9a3 3 0 0 0-3-3h-4m2-3-3 3 3 3',
  save: 'M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 0v5h8V3M7 21v-7h10v7',
  edit: 'M4 20h4L19 9l-4-4L4 16zm11-15 4 4',
  terminal: 'M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm3 5 3 2-3 2m5 1h5',
  info: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zm0-11v6m0-9.5v.5',
  alert: 'M12 9v4m0 4v.5M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  flow: 'M3 15.5c3.5 0 4.5-7 9-7s5.5 7 9 7',
  key: 'M14 10a5 5 0 1 0-4 4.9V17h2v2h2v2h4v-3.5l-4-4A5 5 0 0 0 14 10zm-6-1h.01',
  mailopen: 'M3 10 12 4l9 6v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zm0 0 9 6 9-6',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  calendar: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 2v4m8-4v4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  play: 'M7 4.5v15a.5.5 0 0 0 .8.4l11-7.5a.5.5 0 0 0 0-.8l-11-7.5a.5.5 0 0 0-.8.4z',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5m11-5v5h-5'
};
export function icon(name, cls) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.8'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
  if (cls) s.setAttribute('class', cls);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', P[name] || P.dots); s.append(p);
  return s;
}

/* ---------- buttons ---------- */
export function btn(label, opts = {}) {
  const { variant = 'secondary', size, icon: ic, onClick, title, type = 'button', block, iconOnly, href, class: extra, ...rest } = opts;
  const cls = ['btn', 'btn-' + variant, size && 'btn-' + size, block && 'btn-block', iconOnly && 'btn-icon', extra].filter(Boolean).join(' ');
  const tag = href ? 'a' : 'button';
  const el = h(tag, { class: cls, type: href ? null : type, title: title || (iconOnly ? label : null), 'aria-label': iconOnly ? label : null, href, onclick: onClick, ...rest },
    ic && icon(ic), iconOnly ? null : label);
  return el;
}
export async function busy(button, fn) {
  button.classList.add('is-loading'); button.disabled = true;
  try { return await fn(); } finally { button.classList.remove('is-loading'); button.disabled = false; }
}
// ripple position for every .btn
document.addEventListener('pointerdown', e => {
  const b = e.target.closest('.btn'); if (!b) return;
  const r = b.getBoundingClientRect();
  b.style.setProperty('--rx', e.clientX - r.left + 'px'); b.style.setProperty('--ry', e.clientY - r.top + 'px');
  b.classList.remove('rippling'); void b.offsetWidth; b.classList.add('rippling');
});

/* ---------- toasts ---------- */
let toastBox;
export function toast(text, { type = 'info', action, duration = 4200 } = {}) {
  toastBox ||= document.body.appendChild(h('div.toasts', { role: 'status', 'aria-live': 'polite' }));
  const ic = { success: 'check', error: 'alert', info: 'info' }[type];
  const t = h('div.toast.toast-' + type, icon(ic), h('span.grow', text));
  const close = () => { t.classList.add('leaving'); setTimeout(() => t.remove(), 260); };
  if (action) t.append(btn(action.label, { size: 'sm', variant: 'soft', onClick: () => { action.run(); close(); } }));
  toastBox.append(t);
  setTimeout(close, duration);
  return close;
}

/* ---------- menus ---------- */
export function openMenu(anchor, items) {
  document.querySelector('.menu')?.remove();
  const m = h('div.menu', { role: 'menu' });
  for (const it of items) {
    if (it === '-') { m.append(h('hr')); continue; }
    m.append(h('button', { role: 'menuitem', class: it.danger ? 'danger' : '', onclick: () => { close(); it.run(); } }, icon(it.icon), it.label));
  }
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth;
  // open upward when there is no room below (the account button in the phone's bottom pill)
  m.style.top = (r.bottom + 8 + m.offsetHeight > window.innerHeight - 8 ? Math.max(8, r.top - 8 - m.offsetHeight) : r.bottom + 8) + 'px';
  m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
  const off = e => { if (!m.contains(e.target) && !anchor.contains(e.target)) close(); };
  const esc = e => { if (e.key === 'Escape') close(); };
  function close() { m.remove(); document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); }
  setTimeout(() => { document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc); });
  m.querySelector('button')?.focus();
}

/* ---------- dialogs ---------- */
export function dialog(build, { label = 'Dialog' } = {}) {
  return new Promise(resolve => {
    const prev = document.activeElement;
    const scrim = h('div.scrim');
    const box = h('div.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label });
    const close = v => { scrim.classList.add('leaving'); setTimeout(() => { scrim.remove(); prev?.focus?.(); }, 220); document.removeEventListener('keydown', esc); resolve(v); };
    const esc = e => { if (e.key === 'Escape') close(undefined); };
    scrim.addEventListener('pointerdown', e => { if (e.target === scrim) close(undefined); });
    document.addEventListener('keydown', esc);
    box.append(...[build(close)].flat());
    scrim.append(box); document.body.append(scrim);
    setTimeout(() => (box.querySelector('[autofocus]') || box.querySelector('input, textarea, button'))?.focus(), 30);
  });
}
export function confirmDialog({ title, body, ok = 'Confirm', danger = false }) {
  return dialog(close => [
    h('h2.t-h2', title),
    h('p.t-body.t-muted', { style: { marginTop: '10px' } }, body),
    h('div.dialog-actions', btn('Cancel', { variant: 'ghost', onClick: () => close(false) }), btn(ok, { variant: danger ? 'danger' : 'primary', onClick: () => close(true), autofocus: true }))
  ], { label: title });
}

/* ---------- formatting ---------- */
export function relTime(t) {
  if (!t) return '—';
  const d = typeof t === 'number' ? t : Date.parse(t);
  const s = (Date.now() - d) / 1000;
  if (s < 45) return 'just now';
  const units = [[60, 'second'], [3600, 'minute'], [86400, 'hour'], [604800, 'day'], [2629800, 'week'], [31557600, 'month'], [Infinity, 'year']];
  const div = [1, 60, 3600, 86400, 604800, 2629800, 31557600];
  for (let i = 0; i < units.length; i++) if (Math.abs(s) < units[i][0]) return new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-Math.round(s / div[i]), units[i][1]);
}
export const fmtDate = t => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const fmtSize = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
export const initials = s => (String(s || '?').trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2) || '?').toUpperCase();
export function avatarEl(profile, size) {
  const a = h('div.avatar', { style: size ? { '--size': size + 'px' } : null });
  if (profile?.avatar) a.append(h('img', { src: profile.avatar, alt: '' }));
  else { a.textContent = initials(profile?.displayName || profile?.username); if (profile?.accent) a.style.background = `linear-gradient(135deg, ${profile.accent}, #4f46e5)`; }
  return a;
}
export function hueFor(s) { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) % 360; return x; }
export const skeleton = (w = '100%', hgt = 16) => h('div.skeleton', { style: { width: w, height: hgt + 'px' } });
