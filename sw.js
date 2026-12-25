// Saved copy first, so the app opens without signal. Raise VERSION here and in app.js with every change to the app.
const VERSION = 'v30';
const FILES = ['./', 'style.css', 'app.js', 'view.js', 'suggest.js', 'notation.js', 'store.js', 'timer.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-full.png'];

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))));
});
// The message that a rest is over leads back to the app
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(([app]) => app ? app.focus() : self.clients.openWindow('./')));
});
self.addEventListener('fetch', e => {
  e.respondWith(caches.match(e.request).then(saved => saved ?? fetch(e.request)));
});
