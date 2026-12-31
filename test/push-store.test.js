'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pushStore = require('../lib/push-store.js');

test('local push storage persists private keys and subscriptions without exposing them', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'aso-push-store-'));
  const oldDataDir = process.env.ASO_PUSH_DATA_DIR;
  const oldPostgres = process.env.POSTGRES_URL;
  const oldDatabase = process.env.DATABASE_URL;
  const oldSupabaseUrl = process.env.SUPABASE_URL;
  const oldSupabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const oldSupabaseDb = process.env.SUPABASE_DB_URL;
  const oldStorage = process.env.ASO_PUSH_STORAGE;
  process.env.ASO_PUSH_DATA_DIR = directory;
  process.env.ASO_PUSH_STORAGE = 'local';
  delete process.env.POSTGRES_URL;
  delete process.env.DATABASE_URL;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_DB_URL;
  t.after(() => {
    if (oldDataDir === undefined) delete process.env.ASO_PUSH_DATA_DIR;
    else process.env.ASO_PUSH_DATA_DIR = oldDataDir;
    if (oldPostgres === undefined) delete process.env.POSTGRES_URL;
    else process.env.POSTGRES_URL = oldPostgres;
    if (oldDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabase;
    if (oldSupabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = oldSupabaseUrl;
    if (oldSupabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = oldSupabaseKey;
    if (oldSupabaseDb === undefined) delete process.env.SUPABASE_DB_URL;
    else process.env.SUPABASE_DB_URL = oldSupabaseDb;
    if (oldStorage === undefined) delete process.env.ASO_PUSH_STORAGE;
    else process.env.ASO_PUSH_STORAGE = oldStorage;
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const keys = await pushStore.vapidKeys();
  assert.ok(keys.publicKey.length > 20);
  assert.ok(keys.privateKey.length > 20);
  const subscription = {
    endpoint: 'https://fcm.googleapis.com/fcm/send/local-test',
    keys: { p256dh: Buffer.alloc(65, 2).toString('base64url'), auth: Buffer.alloc(16, 3).toString('base64url') },
    lang: 'ar',
  };
  await pushStore.saveSubscription(subscription);
  assert.deepEqual(await pushStore.listSubscriptions(), [subscription]);
  const privateFile = path.join(directory, 'push-vapid.json');
  assert.equal(fs.statSync(privateFile).mode & 0o077, 0);
  const publicView = JSON.stringify(await pushStore.listSubscriptions());
  assert.ok(!publicView.includes(keys.privateKey));
  await pushStore.deleteSubscription(subscription.endpoint);
  assert.deepEqual(await pushStore.listSubscriptions(), []);
});
