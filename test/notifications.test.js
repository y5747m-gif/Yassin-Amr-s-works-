'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const webPush = require('web-push');
const notifications = require('../lib/notifications.js');
const pushStore = require('../lib/push-store.js');
const { ALLOWED_APPS } = require('../lib/catalog-policy.js');

const validKeys = () => ({
  p256dh: Buffer.alloc(65, 7).toString('base64url'),
  auth: Buffer.alloc(16, 9).toString('base64url'),
});
const validSubscription = (overrides = {}) => ({
  endpoint: 'https://fcm.googleapis.com/fcm/send/test-device',
  keys: validKeys(),
  lang: 'en',
  ...overrides,
});

test('notification payloads identify the app, site and canonical website link', () => {
  const item = { ...ALLOWED_APPS[0], title: 'Aso AI', titleAr: 'Aso AI العربي', host: ALLOWED_APPS[0].host };
  const english = notifications.notificationFor(item, 'en');
  assert.match(english.title, /Aso AI/);
  assert.match(english.body, /Aso AI/);
  assert.match(english.body, /t-m-d-ai\.vercel\.app/);
  assert.equal(english.data.url, ALLOWED_APPS[0].url);
  assert.equal(english.data.appName, 'Aso AI');
  assert.equal(english.data.siteName, ALLOWED_APPS[0].host);

  const arabic = notifications.notificationFor(item, 'ar');
  assert.match(arabic.title, /تحديث/);
  assert.match(arabic.body, /Aso AI العربي/);
  assert.equal(arabic.data.url, ALLOWED_APPS[0].url);
  assert.doesNotMatch(arabic.body, /[\u0000-\u001f]/);
});

test('notification links cannot be replaced by database paths, queries or other hosts', () => {
  for (const url of [
    'https://new-app.example.com/',
    'https://t-m-d-ai.vercel.app/other',
    'https://t-m-d-ai.vercel.app/?next=evil',
    'http://t-m-d-ai.vercel.app/',
    'javascript:alert(1)',
  ]) {
    assert.throws(() => notifications.notificationFor({ ...ALLOWED_APPS[0], url }, 'en'), /not allowed/);
  }
  const payload = notifications.notificationFor({
    ...ALLOWED_APPS[0],
    url: ALLOWED_APPS[0].url,
    title: 'Aso AI\n<script>alert(1)</script>',
  }, 'en');
  assert.doesNotMatch(payload.title, /[\u0000-\u001f]/);
  assert.equal(payload.data.url, ALLOWED_APPS[0].url);
});

test('push subscriptions accept only valid provider endpoints and encryption keys', () => {
  const subscription = notifications.validateSubscription(validSubscription());
  assert.equal(subscription.endpoint, validSubscription().endpoint);
  assert.equal(subscription.lang, 'en');
  for (const input of [
    validSubscription({ endpoint: 'http://fcm.googleapis.com/fcm/send/test' }),
    validSubscription({ endpoint: 'https://evil.example/fcm/send/test' }),
    validSubscription({ endpoint: 'https://fcm.googleapis.com:444/fcm/send/test' }),
    validSubscription({ endpoint: 'https://user:pass@fcm.googleapis.com/fcm/send/test' }),
    validSubscription({ keys: { p256dh: 'short', auth: validKeys().auth } }),
    validSubscription({ keys: { p256dh: validKeys().p256dh, auth: 'short' } }),
  ]) assert.throws(() => notifications.validateSubscription(input));
});

test('update fan-out sends localized payloads and removes expired subscriptions', async (t) => {
  const originals = {
    listSubscriptions: pushStore.listSubscriptions,
    vapidKeys: pushStore.vapidKeys,
    deleteSubscription: pushStore.deleteSubscription,
    sendNotification: webPush.sendNotification,
    setVapidDetails: webPush.setVapidDetails,
  };
  t.after(() => {
    pushStore.listSubscriptions = originals.listSubscriptions;
    pushStore.vapidKeys = originals.vapidKeys;
    pushStore.deleteSubscription = originals.deleteSubscription;
    webPush.sendNotification = originals.sendNotification;
    webPush.setVapidDetails = originals.setVapidDetails;
  });

  const endpoints = [
    'https://fcm.googleapis.com/fcm/send/one',
    'https://fcm.googleapis.com/fcm/send/two',
  ];
  pushStore.listSubscriptions = async () => endpoints.map((endpoint, index) => ({
    endpoint,
    keys: validKeys(),
    lang: index === 0 ? 'en' : 'ar',
  }));
  pushStore.vapidKeys = async () => webPush.generateVAPIDKeys();
  pushStore.deleteSubscription = async () => {};
  webPush.setVapidDetails = () => {};
  const sent = [];
  const deleted = [];
  webPush.sendNotification = async (subscription, payload) => {
    sent.push({ subscription, payload: JSON.parse(payload) });
    if (subscription.endpoint === endpoints[1]) {
      const error = new Error('expired');
      error.statusCode = 410;
      throw error;
    }
  };
  pushStore.deleteSubscription = async (endpoint) => { deleted.push(endpoint); };

  const result = await notifications.notifyAppUpdate({ ...ALLOWED_APPS[0], title: 'Aso AI' });
  assert.equal(result.sent, 1);
  assert.equal(result.failed, 1);
  assert.equal(sent.length, 2);
  assert.deepEqual(deleted, [endpoints[1]]);
  for (const message of sent) {
    const data = message.payload;
    assert.equal(data.data.url, ALLOWED_APPS[0].url);
    assert.match(data.body, /Aso AI/);
    assert.match(data.body, /t-m-d-ai\.vercel\.app/);
  }
  assert.match(sent[0].payload.title, /Aso AI/);
  assert.match(sent[1].payload.title, /تحديث/);
});
