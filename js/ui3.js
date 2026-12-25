/* Redesign 3 helpers: the word-by-word title reveal, two-tone page titles and the one shared 3D crystal.
   The crystal is one fixed canvas for the whole app. A view tells it where to sit (a rect on screen),
   what colour to be and how visible, every frame, through stage.pose(fn). It draws below native
   resolution (0.8 of the pixel ratio, capped at 1.5), only while a view uses it and the tab is visible,
   and with reduced motion it stands still and redraws only when its place changes. */
import { h } from './dom.js';
import { VS, FS, geometry, mul, persp, rotX, rotY, move, hslToLinear } from './crystal.js';

const reduced = () => document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/* a heading whose words rise in one by one; screen readers get the plain sentence */
export function words(text, cls = 'w3') {
  const parts = String(text).split(/\s+/).filter(Boolean);
  return [h('span.sr-only', text), h('span', { 'aria-hidden': 'true' }, parts.flatMap((w, i) => [h('span.' + cls, { style: { '--i': i } }, w), i < parts.length - 1 ? ' ' : null]))];
}
/* muted first line, full-strength second line */
export function title3(muted, strong, tag = 'h1') {
  const el = h(tag + '.title3.reveal', h('span.muted', muted), h('span.strong', words(strong)));
  el.setStrong = t => { const s = el.querySelector('.strong'); s.replaceChildren(...words(t)); };
  return el;
}

/* ---------------- the shared crystal ---------------- */
const SIZE = 320; // css px of the canvas backing; the canvas is scaled to the pose with a transform
let gl, cv, shadow, prog, uMvp, uModel, uBase, count = 0, ready = false, failed = false;
let poseFn = null, raf = 0, t0 = performance.now();
let hue = 255, alpha = 0, rect = null;
const lean = { x: 0, y: 0 }, aim = { x: 0, y: 0 };

function setup() {
  if (ready || failed) return ready;
  cv = h('canvas.stage3d', { 'aria-hidden': 'true' });
  gl = cv.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) { failed = true; return false; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { failed = true; return false; }
  gl.useProgram(prog);
  const geo = geometry(); count = geo.count;
  for (const [data, name] of [[geo.pos, 'p'], [geo.nor, 'nm']]) {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
  }
  uMvp = gl.getUniformLocation(prog, 'mvp'); uModel = gl.getUniformLocation(prog, 'model'); uBase = gl.getUniformLocation(prog, 'base');
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.clearColor(0, 0, 0, 0);
  const px = Math.round(SIZE * Math.min(window.devicePixelRatio || 1, 1.5) * 0.8);
  cv.width = cv.height = px; gl.viewport(0, 0, px, px);
  Object.assign(cv.style, { width: SIZE + 'px', height: SIZE + 'px', inset: 'auto', left: '0', top: '0', transformOrigin: '0 0', opacity: '0' });
  shadow = h('div.stage3d-shadow', { 'aria-hidden': 'true' });
  document.body.append(shadow, cv);
  document.addEventListener('visibilitychange', () => wake());
  addEventListener('scroll', () => wake(true), { passive: true });
  addEventListener('resize', () => wake(true));
  if (matchMedia('(pointer: fine)').matches) addEventListener('pointermove', e => {
    if (!rect) return;
    aim.x = Math.max(-1, Math.min(1, (e.clientX - (rect.x + rect.w / 2)) / 600));
    aim.y = Math.max(-1, Math.min(1, (e.clientY - (rect.y + rect.w / 2)) / 600));
    if (!reduced()) wake();
  }, { passive: true });
  ready = true;
  return true;
}

function frame(now) {
  raf = 0;
  if (!poseFn) return;
  const p = poseFn();
  const still = reduced();
  if (!p || !p.rect || p.rect.w < 8) { alpha = 0; cv.style.opacity = '0'; shadow.style.opacity = '0'; rect = null; }
  else {
    rect = p.rect;
    /* hue takes the short way round the colour wheel */
    const target = p.hue ?? hue, d = ((target - hue + 540) % 360) - 180;
    hue = still ? target : (hue + d * 0.08 + 360) % 360;
    alpha = p.alpha ?? 1;
    const s = rect.w / SIZE;
    cv.style.transform = `translate(${rect.x}px, ${rect.y}px) scale(${s})`;
    cv.style.opacity = String(alpha);
    Object.assign(shadow.style, { opacity: String(alpha * .9), width: rect.w * .7 + 'px', height: rect.w * .12 + 'px',
      transform: `translate(${rect.x + rect.w * .15}px, ${rect.y + rect.w * .9}px)` });
    const t = (now - t0) / 1000;
    if (!still) { lean.x += (aim.x - lean.x) * .06; lean.y += (aim.y - lean.y) * .06; }
    const model = mul(rotX(.32 + lean.y * .25 + (still ? 0 : Math.sin(t * .7) * .04)), rotY(.6 + (still ? 0 : t * .35) + lean.x * .4));
    const view = move(0, still ? 0 : Math.sin(t * .9) * .05, -5.3);
    gl.uniform3fv(uBase, hslToLinear(hue, .38, .6));
    gl.uniformMatrix4fv(uModel, false, model);
    gl.uniformMatrix4fv(uMvp, false, mul(persp(.62, 1, .1, 50), mul(view, model)));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }
  if (!still && !document.hidden && alpha > 0) wake();
}
function wake() {
  if (!ready || !poseFn || raf || document.hidden) return;
  raf = requestAnimationFrame(frame);
}

/* rect of an element as { x, y, w } (square, w = its width) */
export const rectOf = el => { if (!el?.isConnected) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.left, y: r.top, w: r.width } : null; };
export const lerpRect = (a, b, k) => !a ? b : !b ? a : { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k };

export const stage = {
  /* fn() → { rect, hue, alpha } | null, called every frame while the view is open */
  pose(fn) { if (!setup()) return; poseFn = fn; wake(true); },
  kick() { wake(true); },
  clear() { poseFn = null; if (ready) { cancelAnimationFrame(raf); raf = 0; cv.style.opacity = '0'; shadow.style.opacity = '0'; alpha = 0; rect = null; } }
};
