const CACHE_NAME = 'kaya-go-offline-v1';
const ASSETS = [
  './',
  './index.html',
  './favicon.ico',
  './manifest.webmanifest',
  './css/style.css',
  './js/engine.js',
  './js/sound.js',
  './js/ai.js',
  './js/tutorial.js',
  './js/renderer.js',
  './js/app.js',
  './icons/icon-180.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
