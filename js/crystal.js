/* One real 3D object for Home: a faceted crystal in the colour of the app you are about to open.
   Plain WebGL (no library to download, works offline): real geometry, a perspective camera, a key light,
   fill and a rim. It turns slowly and leans a little towards the pointer.
   Performance budget: one small canvas, pixel ratio capped at 1.75, drawing only while it is on screen
   and the tab is visible. With reduced motion it draws one still frame and stops. */

export const VS = `attribute vec3 p; attribute vec3 nm; uniform mat4 mvp; uniform mat4 model; varying vec3 vn; varying vec3 vp;
void main(){ vn = mat3(model) * nm; vec4 w = model * vec4(p,1.0); vp = w.xyz; gl_Position = mvp * vec4(p,1.0); }`;
export const FS = `precision mediump float; varying vec3 vn; varying vec3 vp; uniform vec3 base;
void main(){
  vec3 n = normalize(vn), v = normalize(vec3(0.0,0.0,5.0) - vp);
  vec3 key = normalize(vec3(0.55,0.85,0.6)), fill = normalize(vec3(-0.7,-0.2,0.4));
  float d = max(dot(n,key),0.0), f = max(dot(n,fill),0.0)*0.28;
  float sp = pow(max(dot(n, normalize(key+v)),0.0), 42.0)*0.75;
  float rim = pow(1.0 - max(dot(n,v),0.0), 3.0)*0.45;
  vec3 c = base*(0.16 + d*0.9 + f) + vec3(sp) + base*rim;
  gl_FragColor = vec4(pow(c, vec3(0.4545)), 1.0);
}`;

export function geometry() {
  const t = (1 + Math.sqrt(5)) / 2;
  const V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, (y / l) * 1.28, z / l]; });
  const F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const pos = [], nor = [];
  for (const [a, b, c] of F) {
    const A = V[a], B = V[b], C = V[c];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n); n = n.map(x => x / l);
    const mid = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3, (A[2] + B[2] + C[2]) / 3];
    if (n[0] * mid[0] + n[1] * mid[1] + n[2] * mid[2] < 0) n = n.map(x => -x);
    pos.push(...A, ...B, ...C); nor.push(...n, ...n, ...n);
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), count: F.length * 3 };
}

export const mul = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; };
export const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]); };
export const rotY = a => new Float32Array([Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, 0, 1]);
export const rotX = a => new Float32Array([1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 0, 1]);
export const move = (x, y, z) => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);

export function hslToLinear(h, s, l) {
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map(c => Math.pow(c, 2.2));
}

/* mounts into `host`; returns a stop function that frees the GPU context */
export function crystal(host, { hue = 255 } = {}) {
  const reduced = document.documentElement.dataset.motion === 'reduced' || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const cv = document.createElement('canvas');
  cv.setAttribute('aria-hidden', 'true');
  const gl = cv.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
  if (!gl) return () => {};
  host.append(cv);
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { cv.remove(); return () => {}; }
  gl.useProgram(pr);
  const geo = geometry();
  const buf = (data, name) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); const loc = gl.getAttribLocation(pr, name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0); return b; };
  const bufs = [buf(geo.pos, 'p'), buf(geo.nor, 'nm')];
  const uMvp = gl.getUniformLocation(pr, 'mvp'), uModel = gl.getUniformLocation(pr, 'model');
  gl.uniform3fv(gl.getUniformLocation(pr, 'base'), hslToLinear(hue, 0.38, 0.6));
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE);
  gl.clearColor(0, 0, 0, 0);

  let w = 0, h = 0;
  const size = () => {
    const r = host.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    if (W !== w || H !== h) { w = cv.width = W; h = cv.height = H; gl.viewport(0, 0, w, h); }
  };
  let lean = { x: 0, y: 0 }, aim = { x: 0, y: 0 }, t0 = performance.now(), spin = 0.6, raf = 0, visible = false;
  const draw = now => {
    size();
    const t = (now - t0) / 1000;
    lean.x += (aim.x - lean.x) * 0.06; lean.y += (aim.y - lean.y) * 0.06;
    const model = mul(rotX(0.32 + lean.y * 0.25 + Math.sin(t * 0.7) * 0.04), rotY(spin + t * 0.35 + lean.x * 0.4));
    const view = move(0, Math.sin(t * 0.9) * 0.05, -5.3);
    gl.uniformMatrix4fv(uModel, false, model);
    gl.uniformMatrix4fv(uMvp, false, mul(persp(0.62, w / h, 0.1, 50), mul(view, model)));
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, geo.count);
  };
  const loop = now => { draw(now); raf = visible && !document.hidden ? requestAnimationFrame(loop) : 0; };
  const wake = () => { if (!raf && visible && !document.hidden && !reduced) raf = requestAnimationFrame(loop); };
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (reduced) { if (visible) draw(performance.now()); } else wake(); });
  io.observe(host);
  const onVis = () => wake();
  document.addEventListener('visibilitychange', onVis);
  const onMove = e => { const r = host.getBoundingClientRect(); aim.x = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / 600)); aim.y = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / 600)); };
  if (!reduced && matchMedia('(pointer: fine)').matches) window.addEventListener('pointermove', onMove, { passive: true });
  const ro = new ResizeObserver(() => { if (reduced) draw(performance.now()); });
  ro.observe(host);

  return () => {
    cancelAnimationFrame(raf); raf = 0; io.disconnect(); ro.disconnect();
    document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pointermove', onMove);
    bufs.forEach(b => gl.deleteBuffer(b)); gl.deleteProgram(pr);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cv.remove();
  };
}
