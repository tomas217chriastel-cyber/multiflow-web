// Pick an image, drag + zoom it inside a rounded square, export a 256px WebP data URL.
import { h, btn, dialog, toast } from './dom.js';

export function pickAvatar() {
  return new Promise(resolve => {
    const input = h('input', { type: 'file', accept: 'image/*' });
    input.onchange = async () => {
      const f = input.files[0]; if (!f) return resolve(null);
      if (f.size > 15 * 1024 * 1024) { toast('That image is over 15 MB.', { type: 'error' }); return resolve(null); }
      const url = URL.createObjectURL(f);
      try { resolve(await cropDialog(url)); } finally { URL.revokeObjectURL(url); }
    };
    input.click();
  });
}

function cropDialog(url) {
  return dialog(close => {
    const BOX = 240;
    const img = h('img', { src: url, alt: '', draggable: false });
    const box = h('div.crop-box', img);
    const range = h('input.range', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, 'aria-label': 'Zoom' });
    let nw = 1, nh = 1, base = 1, zoom = 1, x = 0, y = 0;
    const clamp = () => {
      const w = nw * base * zoom, hh = nh * base * zoom;
      x = Math.min(0, Math.max(BOX - w, x)); y = Math.min(0, Math.max(BOX - hh, y));
      Object.assign(img.style, { width: w + 'px', height: hh + 'px', left: x + 'px', top: y + 'px' });
    };
    img.onload = () => { nw = img.naturalWidth; nh = img.naturalHeight; base = BOX / Math.min(nw, nh); x = (BOX - nw * base) / 2; y = (BOX - nh * base) / 2; clamp(); };
    range.oninput = () => {
      const cx = BOX / 2, old = zoom; zoom = +range.value;
      x = cx - (cx - x) * zoom / old; y = cx - (cx - y) * zoom / old; clamp();
    };
    let drag = null;
    box.onpointerdown = e => { drag = { sx: e.clientX, sy: e.clientY, x, y }; box.setPointerCapture(e.pointerId); box.style.cursor = 'grabbing'; };
    box.onpointermove = e => { if (!drag) return; x = drag.x + e.clientX - drag.sx; y = drag.y + e.clientY - drag.sy; clamp(); };
    box.onpointerup = () => { drag = null; box.style.cursor = ''; };
    box.onwheel = e => { e.preventDefault(); range.value = Math.min(4, Math.max(1, zoom - e.deltaY * 0.002)); range.oninput(); };
    const save = () => {
      const c = h('canvas', { width: 256, height: 256 });
      const s = 256 / BOX;
      c.getContext('2d').drawImage(img, x * s, y * s, nw * base * zoom * s, nh * base * zoom * s);
      let out = c.toDataURL('image/webp', 0.86);
      if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', 0.86);
      close(out);
    };
    return [
      h('h2.t-h2', 'Profile picture'),
      h('p.t-caption', { style: { margin: '6px 0 18px' } }, 'Drag to move, use the slider or scroll to zoom.'),
      h('div.crop', box, range),
      h('div.dialog-actions', btn('Cancel', { variant: 'ghost', onClick: () => close(null) }), btn('Use picture', { variant: 'primary', icon: 'check', onClick: save }))
    ];
  }, { label: 'Crop profile picture' });
}
