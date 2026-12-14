const CACHE = 'kitchen-core-v15';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './js/state.js',
  './js/native.js',
  './js/views/inventory.js',
  './js/views/menu.js',
  './js/views/eod.js',
  './js/views/tags_waste.js',
  './js/views/temps.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).catch(() => caches.match(e.request))
  );
});
