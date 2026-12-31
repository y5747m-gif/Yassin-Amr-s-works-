'use strict';

const webPush = require('web-push');
const pushStore = require('./push-store.js');
const { allowedAppForUrl, isAllowedAppUrl, parseHttpUrl } = require('./catalog-policy.js');

const configuredStoreUrl = parseHttpUrl(process.env.PUBLIC_STORE_URL) || parseHttpUrl('https://yassin-amr-s-works.vercel.app/');
const STORE_ORIGIN = configuredStoreUrl.origin;
const STORE_URL = `${STORE_ORIGIN}/store/`;
const PUSH_SUBJECT = STORE_ORIGIN;
const MAX_ENDPOINT_LENGTH = 2048;
const PUSH_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'web.push.apple.com',
  'push.apple.com',
]);

let vapidConfiguration = null;
let vapidConfigurationKey = '';

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function allowedPushHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  return PUSH_HOSTS.has(host) || host === 'notify.windows.com' || host.endsWith('.notify.windows.com');
}

function decodeKey(value, expectedLength, field) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) {
    throw httpError(400, `Invalid ${field}`);
  }
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.length !== expectedLength) throw httpError(400, `Invalid ${field}`);
  return value;
}

function parseEndpoint(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_ENDPOINT_LENGTH) {
    throw httpError(400, 'Invalid push endpoint');
  }
  const url = parseHttpUrl(raw);
  if (!url || url.protocol !== 'https:' || url.port || !allowedPushHost(url.hostname)) {
    // parseHttpUrl accepts an explicit default port; Web Push endpoints should
    // not carry one, and unknown hosts are rejected to prevent an open relay.
    throw httpError(400, 'Push endpoint is not allowed');
  }
  return url.toString();
}

function validateSubscription(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const endpoint = parseEndpoint(source.endpoint);
  const keys = source.keys && typeof source.keys === 'object' ? source.keys : {};
  const p256dh = decodeKey(keys.p256dh, 65, 'p256dh');
  const auth = decodeKey(keys.auth, 16, 'auth');
  return {
    endpoint,
    keys: { p256dh, auth },
    lang: source.lang === 'en' ? 'en' : 'ar',
  };
}

async function getVapidConfiguration() {
  const keys = await pushStore.vapidKeys();
  const cacheKey = `${keys.publicKey}:${keys.privateKey}`;
  if (!vapidConfiguration || vapidConfigurationKey !== cacheKey) {
    webPush.setVapidDetails(PUSH_SUBJECT, keys.publicKey, keys.privateKey);
    vapidConfiguration = keys;
    vapidConfigurationKey = cacheKey;
  }
  return vapidConfiguration;
}

async function publicConfig() {
  try {
    const keys = await getVapidConfiguration();
    return { ok: true, enabled: true, publicKey: keys.publicKey, storeUrl: STORE_URL };
  } catch (error) {
    // Configuration errors are deliberately not exposed to visitors. The UI
    // can still load the catalog and asks the owner to check push storage.
    console.error('ASO Store push configuration unavailable:', error.message);
    return { ok: true, enabled: false, storeUrl: STORE_URL };
  }
}

async function subscribe(input) {
  const subscription = validateSubscription(input);
  const existing = await pushStore.listSubscriptions();
  if (!existing.some((item) => item.endpoint === subscription.endpoint) && existing.length >= pushStore.MAX_SUBSCRIPTIONS) {
    throw httpError(429, 'Push subscription limit reached');
  }
  await pushStore.saveSubscription(subscription);
  return { ok: true };
}

async function unsubscribe(input) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const endpoint = parseEndpoint(source.endpoint);
  await pushStore.deleteSubscription(endpoint);
  return { ok: true };
}

function cleanText(value, maxLength) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function notificationFor(item, lang) {
  const allowed = item && allowedAppForUrl(item.url);
  if (!allowed) throw httpError(400, 'App URL is not allowed');
  const arabic = lang === 'ar';
  const appName = cleanText(
    arabic ? (item.titleAr || item.title) : (item.title || item.titleAr),
    120,
  ) || cleanText(allowed.title || allowed.host, 120);
  // Always use the allowlisted root URL, never an arbitrary database link.
  const safeUrl = allowed.url;
  const siteName = cleanText(item.siteName || item.host || allowed.host, 120) || allowed.host;
  const title = arabic ? `ASO Store · تحديث ${appName}` : `ASO Store · ${appName} updated`;
  const body = arabic
    ? `${appName} — ${siteName}\n${safeUrl}`
    : `${appName} was updated on ${siteName}.\n${safeUrl}`;
  return {
    title: cleanText(title, 180),
    body: cleanText(body, 1800),
    icon: `${STORE_ORIGIN}/store/assets/store-icon-192.png`,
    badge: `${STORE_ORIGIN}/store/assets/store-icon-192.png`,
    tag: `aso-store-${allowed.id}`,
    data: {
      url: safeUrl,
      storeUrl: STORE_URL,
      appId: allowed.id,
      appName,
      siteName,
    },
  };
}

async function notifyAppUpdate(item) {
  if (!item || !isAllowedAppUrl(item.url)) return { ok: true, sent: 0, failed: 0 };
  const subscriptions = await pushStore.listSubscriptions();
  if (!subscriptions.length) return { ok: true, sent: 0, failed: 0 };
  await getVapidConfiguration();

  let sent = 0;
  let failed = 0;
  // Keep the fan-out bounded: one slow push provider must not stall an owner
  // update or create an unbounded burst of concurrent requests.
  for (let start = 0; start < subscriptions.length; start += 5) {
    const batch = subscriptions.slice(start, start + 5);
    const results = await Promise.all(batch.map(async (subscription) => {
      try {
        const payload = notificationFor(item, subscription.lang);
        await webPush.sendNotification(
          { endpoint: subscription.endpoint, keys: subscription.keys },
          JSON.stringify(payload),
          { TTL: 7 * 24 * 60 * 60, urgency: 'high' },
        );
        return { subscription, ok: true };
      } catch (error) {
        return { subscription, ok: false, status: error && error.statusCode };
      }
    }));
    for (const result of results) {
      if (result.ok) sent += 1;
      else {
        failed += 1;
        if (result.status === 404 || result.status === 410) {
          await pushStore.deleteSubscription(result.subscription.endpoint).catch(() => {});
        }
      }
    }
  }
  return { ok: true, sent, failed };
}

module.exports = {
  MAX_ENDPOINT_LENGTH,
  STORE_ORIGIN,
  STORE_URL,
  allowedPushHost,
  cleanText,
  getVapidConfiguration,
  notificationFor,
  notifyAppUpdate,
  parseEndpoint,
  publicConfig,
  subscribe,
  unsubscribe,
  validateSubscription,
};
