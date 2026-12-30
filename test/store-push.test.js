'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync('public/store/push.js', 'utf8');
const publicKey = Buffer.alloc(65, 4).toString('base64url');
const keys = { p256dh: Buffer.alloc(65, 5).toString('base64url'), auth: Buffer.alloc(16, 6).toString('base64url') };

async function bootPush(t, { optedOut = false } = {}) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://store.example/store/', runScripts: 'outside-only', pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  Object.defineProperty(w, 'isSecureContext', { value: true });
  w.PushManager = class {};
  w.Notification = { permission: 'granted', requestPermission: async () => 'granted' };
  let subscription = null;
  const calls = { subscribe: 0, save: 0, unsubscribe: 0 };
  const makeSubscription = () => ({
    endpoint: 'https://fcm.googleapis.com/fcm/send/browser-test',
    toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/browser-test', keys }),
    unsubscribe: async () => { subscription = null; calls.unsubscribe += 1; return true; },
  });
  const pushManager = {
    getSubscription: async () => subscription,
    subscribe: async () => { calls.subscribe += 1; subscription = makeSubscription(); return subscription; },
  };
  Object.defineProperty(w.navigator, 'serviceWorker', {
    value: { register: async () => ({ pushManager }) },
  });
  w.fetch = async (url, options = {}) => {
    if (url === '/api/push/config') {
      return { ok: true, json: async () => ({ ok: true, enabled: true, publicKey }) };
    }
    if (url === '/api/push/subscribe') {
      calls.save += 1;
      return { ok: true, json: async () => ({ ok: true }) };
    }
    if (url === '/api/push/unsubscribe') {
      calls.unsubscribe += 1;
      return { ok: true, json: async () => ({ ok: true }) };
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  if (optedOut) w.localStorage.setItem('aso-store-push-opt-out', '1');
  w.eval(script);
  await w.ASOPush.init({ lang: 'en' });
  return { w, calls, getSubscription: () => subscription };
}

test('browser push can be enabled and explicitly disabled without auto-resubscribing', async (t) => {
  const first = await bootPush(t);
  assert.equal(first.w.ASOPush.getState().enabled, true);
  assert.equal(first.calls.subscribe, 1);
  assert.equal(first.calls.save, 1);
  await first.w.ASOPush.toggle();
  assert.equal(first.w.ASOPush.getState().enabled, false);
  assert.equal(first.w.localStorage.getItem('aso-store-push-opt-out'), '1');
  assert.equal(first.calls.unsubscribe >= 1, true);

  const second = await bootPush(t, { optedOut: true });
  assert.equal(second.w.ASOPush.getState().enabled, false);
  assert.equal(second.calls.subscribe, 0, 'an opted-out device is not subscribed on reload');
  assert.equal(second.calls.save, 0);
  await second.w.ASOPush.toggle();
  assert.equal(second.w.ASOPush.getState().enabled, true);
  assert.equal(second.calls.subscribe, 1);
  assert.equal(second.w.localStorage.getItem('aso-store-push-opt-out'), null);
});
