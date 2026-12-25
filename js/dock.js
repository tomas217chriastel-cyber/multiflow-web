/* The floating glass pill at the bottom of the screen: Multiflow's main navigation.
   Tap a tab to go there, or press and slide along the pill: the highlight follows your finger
   like a drop of glass, and what sits under its edges splits into colour and softens a little.
   Let go and it settles on the nearest tab. */
import { h, icon } from './dom.js';

const reduced = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

export function buildDock(tabs) {
  const lens = h('span.dock-lens', { 'aria-hidden': 'true' });
  const links = tabs.map(t => h('a.dock-tab', { href: '#/' + t.id, dataset: { tab: t.id }, draggable: 'false' },
    h('span.dock-ic', icon(t.icon)), h('span.dock-lb', t.label), t.id === 'mail' ? h('span.count', { hidden: true }) : null));
  const nav = h('nav.dock', { 'aria-label': 'Sections', style: { '--n': tabs.length } }, h('span.dock-glass', { 'aria-hidden': 'true' }), lens, links);

  let drag = null, swallow = false;
  const place = (x, w) => { lens.style.width = w + 'px'; lens.style.transform = `translateX(${x}px)`; };

  /* sit on the current tab */
  function settle() {
    const cur = nav.querySelector('.dock-tab[aria-current="page"]');
    nav.classList.toggle('has-current', !!cur);
    if (cur) place(cur.offsetLeft, cur.offsetWidth);
  }

  /* how strongly each tab's icon and label split: strongest right under the lens's edges */
  function fringe(left, width, speed) {
    const edges = [left, left + width];
    const boost = Math.min(.75, .4 + speed / 2);
    for (const a of links) {
      const ic = a.firstChild, mid = a.offsetLeft + ic.offsetLeft + ic.offsetWidth / 2;
      const d = Math.min(...edges.map(e => Math.abs(e - mid)));
      const k = Math.max(0, 1 - d / (a.offsetWidth * .55)) * boost;
      a.style.setProperty('--ca', k.toFixed(3));
      a.classList.toggle('under', mid > left && mid < left + width);
    }
  }
  function clearFringe() { for (const a of links) { a.style.removeProperty('--ca'); a.classList.remove('under'); } }

  nav.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    const box = nav.getBoundingClientRect();
    const cur = nav.querySelector('.dock-tab[aria-current="page"]') || links[0];
    drag = { id: e.pointerId, x0: e.clientX, box, w: cur.offsetWidth, moved: false, lastX: e.clientX, lastT: performance.now(), speed: 0 };
  });
  nav.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) {
      if (Math.abs(e.clientX - drag.x0) < 6) return;
      drag.moved = true;
      nav.setPointerCapture(e.pointerId);
      nav.classList.add('is-dragging');
    }
    const now = performance.now(), dt = Math.max(1, now - drag.lastT);
    drag.speed = drag.speed * .6 + (Math.abs(e.clientX - drag.lastX) / dt) * .4;
    drag.lastX = e.clientX; drag.lastT = now;
    const inner = nav.clientWidth, pad = 6;
    const x = Math.min(inner - pad - drag.w, Math.max(pad, e.clientX - drag.box.left - drag.w / 2));
    place(x, drag.w);
    if (!reduced()) fringe(x, drag.w, drag.speed);
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const was = drag; drag = null;
    if (!was.moved) return;
    nav.classList.remove('is-dragging');
    clearFringe();
    swallow = true; setTimeout(() => { swallow = false; }, 0);
    const x = e.clientX - was.box.left;
    const near = links.reduce((b, a) => Math.abs(a.offsetLeft + a.offsetWidth / 2 - x) < Math.abs(b.offsetLeft + b.offsetWidth / 2 - x) ? a : b);
    if (location.hash.split('/')[1] !== near.dataset.tab || location.hash.split('/').length > 2) location.hash = near.getAttribute('href');
    else settle();
  };
  nav.addEventListener('pointerup', end);
  nav.addEventListener('pointercancel', e => { if (drag?.id === e.pointerId) { const m = drag.moved; drag = null; if (m) { nav.classList.remove('is-dragging'); clearFringe(); settle(); } } });
  /* a slide ends with a click on whatever was under the finger: it already navigated */
  nav.addEventListener('click', e => { if (swallow) { e.preventDefault(); e.stopPropagation(); } }, true);

  new ResizeObserver(settle).observe(nav);
  document.fonts?.ready.then(settle);
  window.addEventListener('resize', settle);

  return {
    el: nav,
    setCurrent(id) {
      for (const a of links) { if (a.dataset.tab === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
      requestAnimationFrame(settle);
    },
    setCount(n) { const c = nav.querySelector('.count'); if (c) { c.hidden = !n; c.textContent = n > 99 ? '99+' : n; } }
  };
}

/* the glass bends what is behind it a touch (Chromium draws SVG filters behind glass; others get plain blur) */
export function glassFilter() {
  const ua = navigator.userAgent;
  const chromium = /Chrome\/|Chromium\/|Edg\//.test(ua) && !/Firefox\//.test(ua);
  if (!chromium || document.getElementById('mf-refract')) return;
  document.documentElement.classList.add('can-refract');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden');
  svg.innerHTML = `
    <filter id="mf-refract" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.008 0.03" numOctaves="2" seed="7" result="n"/>
      <feGaussianBlur in="n" stdDeviation="2" result="nb"/>
      <feDisplacementMap in="SourceGraphic" in2="nb" scale="38" xChannelSelector="R" yChannelSelector="G"/>
    </filter>
    <filter id="mf-lens" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
      <feTurbulence type="fractalNoise" baseFrequency="0.02 0.06" numOctaves="1" seed="3" result="n"/>
      <feGaussianBlur in="n" stdDeviation="1.5" result="nb"/>
      <feDisplacementMap in="SourceGraphic" in2="nb" scale="22" xChannelSelector="R" yChannelSelector="G" result="d"/>
      <feColorMatrix in="d" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r"/>
      <feOffset in="r" dx="-1.5" result="ro"/>
      <feColorMatrix in="d" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="g"/>
      <feColorMatrix in="d" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="b"/>
      <feOffset in="b" dx="1.5" result="bo"/>
      <feBlend in="ro" in2="g" mode="screen" result="rg"/>
      <feBlend in="rg" in2="bo" mode="screen"/>
    </filter>`;
  document.body.append(svg);
}
