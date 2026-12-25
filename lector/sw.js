// Lector service worker: works offline and keeps the installed app up to date.
// Pages: network first (always the newest version online), cache when offline.
// Built files have hashed names, so they are cached once and never go stale.
const CACHE = 'lector-v2';
const SHELL = ['./', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const put = (req, res) => { if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; };

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const fonts = url.host === 'fonts.googleapis.com' || url.host === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !fonts) return; // YouTube, Claude API…: straight to the network

  if (req.mode === 'navigate') {
    // Only the app itself is cached as the offline page; other pages (e.g. /preview/) just load.
    const root = new URL('./', self.registration.scope).pathname;
    const isApp = url.pathname === root || url.pathname === root + 'index.html';
    if (!isApp) return;
    e.respondWith(fetch(req).then((res) => put('./', res)).catch(() => caches.match('./')));
    return;
  }
  if (fonts) { // stale while revalidate
    e.respondWith(caches.match(req).then((hit) => { const net = fetch(req).then((res) => put(req, res)).catch(() => hit); return hit || net; }));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => put(req, res))));
});
