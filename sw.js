// Saved copy first, so the app opens without signal. Raise VERSION with every change to the app.
const VERSION = 'v26';
const FILES = ['./', 'style.css', 'app.js', 'view.js', 'suggest.js', 'notation.js', 'store.js', 'timer.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-full.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))));
});
self.addEventListener('fetch', e => {
  e.respondWith(caches.match(e.request).then(saved => saved ?? fetch(e.request)));
});
