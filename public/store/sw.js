/* ASO Store offline shell + live-catalog fallback. */
'use strict';

const VERSION = 'aso-store-v2';
const SHELL_CACHE = `${VERSION}-shell`;
const API_CACHE = `${VERSION}-api`;
const API_KEY = new URL('/api/store', self.location.origin).href;
const SHELL = [
  '/store/',
  '/store/index.html',
  '/store/styles.css',
  '/store/app.js',
  '/store/push.js',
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
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('aso-store-') && key !== SHELL_CACHE && key !== API_CACHE).map((key) => caches.delete(key))))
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

const APP_URLS = new Set([
  'https://t-m-d-ai.vercel.app/',
  'https://nova-os-topaz-rho.vercel.app/',
  'https://muslim-wa-bas-ai-assistant-1.vercel.app/',
]);
const STORE_URL = new URL('/store/', self.location.origin).href;

function cleanNotificationText(value, maxLength) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function safeNotificationTarget(value) {
  try {
    const url = new URL(String(value || ''), self.location.origin);
    return url.protocol === 'https:' && APP_URLS.has(url.href) ? url.href : STORE_URL;
  } catch {
    return STORE_URL;
  }
}

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = JSON.parse(event.data ? event.data.text() : '{}'); } catch { payload = {}; }
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  const target = safeNotificationTarget(data.url);
  const title = cleanNotificationText(payload.title, 180) || 'ASO Store';
  const body = cleanNotificationText(payload.body, 1800) || 'An ASO Store app was updated.';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: `${self.location.origin}/store/assets/store-icon-192.png`,
    badge: `${self.location.origin}/store/assets/store-icon-192.png`,
    tag: cleanNotificationText(data.appId, 80) || 'aso-store-update',
    data: { ...data, url: target, storeUrl: STORE_URL },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = safeNotificationTarget(event.notification.data && event.notification.data.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (target.startsWith(self.location.origin)) {
      const client = windows.find((item) => {
        try { return new URL(item.url).origin === self.location.origin; } catch { return false; }
      });
      if (client) {
        await client.focus();
        if (client.url !== target) await client.navigate(target);
        return;
      }
    }
    const opened = await self.clients.openWindow(target);
    if (opened) await opened.focus();
  })().catch(() => self.clients.openWindow(STORE_URL)));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
