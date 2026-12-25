// Offline shell: the app's own files are cached; API and Google traffic always go to the network.
const VERSION = 'mf-v15';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/design.css', 'css/app.css', 'css/redesign2.css', 'css/redesign3.css', 'fonts/instrument-sans/font.css', 'fonts/instrument-sans/latin.woff2',
  'js/app.js', 'js/theme.js', 'js/dom.js', 'js/api.js', 'js/crypto.js', 'js/session.js', 'js/auth.js', 'js/avatar.js', 'js/data.js', 'js/google.js', 'js/mode.js', 'js/cloud.js', 'js/cloudauth.js', 'js/appdata.js', 'js/appfiles.js', 'js/sync.js', 'js/dock.js', 'js/search.js', 'js/art.js', 'js/crystal.js', 'js/ui3.js',
  'js/views/home.js', 'js/views/projects.js', 'js/views/mail.js', 'js/views/github.js', 'js/views/account.js', 'js/views/changes.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png'
];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('index.html')));
    return;
  }
  // network first (the server is on this PC, so it is fast); the cache is the offline fallback
  e.respondWith(caches.open(VERSION).then(c =>
    fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; })
      .catch(async () => (await c.match(e.request)) || Response.error())));
});
