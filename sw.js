'use strict';
// Newest version first; the saved copy only when the network is slow or missing.
const CACHE = 'quanta-v15';
const SHELL = ['./', 'app.js', 'config.js', 'tickers.js', 'account.js', 'stats.js', 'settings.js', 'layout.css', 'theme-gold-glass.css', 'manifest.webmanifest', 'news.json',
  'fonts/gabarito-latin-wght-normal.woff2', 'fonts/gabarito-latin-ext-wght-normal.woff2', 'icons/icon-180.png', 'icons/icon-192.png'];
const WAIT = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('quanta-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function fromNetwork(req) {
  const res = await fetch(req, { cache: 'no-cache' });
  if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
  return res;
}
async function saved(req) {
  const hit = await (await caches.open(CACHE)).match(req, { ignoreSearch: true });
  if (!hit) return null;
  const headers = new Headers(hit.headers);
  headers.set('X-Quanta-Saved', '1');
  return new Response(hit.body, { status: hit.status, headers });
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const network = fromNetwork(e.request);
    network.catch(() => {});
    e.waitUntil(network.catch(() => {}));
    const first = await Promise.race([network.catch(() => null), new Promise((r) => setTimeout(r, WAIT, null))]);
    if (first && first.ok) return first;
    return (await saved(e.request)) || network;
  })());
});
