/* Astor Tanzeef offline shell + live-catalog fallback. */
'use strict';

const VERSION = 'astor-tanzeef-v1';
const SHELL_CACHE = `${VERSION}-shell`;
const API_CACHE = `${VERSION}-api`;
const API_KEY = new URL('/api/store', self.location.origin).href;
const SHELL = [
  '/store/',
  '/store/index.html',
  '/store/styles.css',
  '/store/app.js',
  '/store/catalog.json',
  '/store/manifest.webmanifest',
  '/store/assets/store-icon-192.png',
  '/store/assets/store-icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('astor-tanzeef-') && key !== SHELL_CACHE && key !== API_CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function networkFirst(request, cacheName, fallbackKey) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      try { await cache.put(fallbackKey || request, response.clone()); } catch { /* storage may be full */ }
    }
    return response;
  } catch (error) {
    const cached = await cache.match(fallbackKey || request);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never serve a stale live list while the network is available. The cached
  // response is only an offline fallback for an installed phone app/APK WebView.
  if (url.pathname === '/api/store') {
    event.respondWith(networkFirst(request, API_CACHE, API_KEY));
    return;
  }

  if (request.mode === 'navigate' && (url.pathname === '/store' || url.pathname === '/store/' || url.pathname === '/store/index.html')) {
    event.respondWith(networkFirst(request, SHELL_CACHE, '/store/index.html'));
    return;
  }

  if (url.pathname.startsWith('/store/')) {
    // Online requests refresh the shell too; the cache is only the offline
    // fallback, so a deployed store update is not hidden by an old worker cache.
    event.respondWith(networkFirst(request, SHELL_CACHE));
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
