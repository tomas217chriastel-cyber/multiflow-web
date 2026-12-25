// Applied before first paint so there is no light/dark flash.
export function applyTheme(pref = localStorage.getItem('mf-theme') || 'system') {
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0a0912' : '#f4f2fb');
  localStorage.setItem('mf-theme', pref);
}
export function applyMotion(m = localStorage.getItem('mf-motion') || 'full') {
  document.documentElement.dataset.motion = m; localStorage.setItem('mf-motion', m);
}
export function applyAccent(c) {
  const r = document.documentElement.style;
  if (!c) { r.removeProperty('--accent'); r.removeProperty('--accent-soft'); return; }
  r.setProperty('--accent', c); r.setProperty('--accent-soft', c + '29');
}
applyTheme(); applyMotion();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());
