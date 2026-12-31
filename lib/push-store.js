'use strict';

/**
 * Server-only storage for ASO Store Web Push.
 *
 * Production uses a direct Postgres connection when supplied, or the existing
 * Supabase service-role connection. Direct Postgres tables are created
 * idempotently on first use; Supabase tables are applied by `npm run migrate`
 * from the checked-in schema. Local development uses private JSON files under
 * the git-ignored data/ directory. No subscription or VAPID private key is ever
 * returned to a browser.
 */
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const webPush = require('web-push');

const ROOT_DIR = path.resolve(__dirname, '..');
const CONFIG_ID = 1;
const MAX_SUBSCRIPTIONS = 100;

const POSTGRES_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS public.aso_push_subscriptions (
    endpoint text PRIMARY KEY,
    p256dh text NOT NULL,
    auth text NOT NULL,
    lang text NOT NULL DEFAULT 'ar',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS aso_push_subscriptions_updated_idx
    ON public.aso_push_subscriptions (updated_at DESC)`,
  `CREATE TABLE IF NOT EXISTS public.aso_push_config (
    id integer PRIMARY KEY,
    public_key text NOT NULL,
    private_key text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE public.aso_push_subscriptions ENABLE ROW LEVEL SECURITY`,
  `ALTER TABLE public.aso_push_config ENABLE ROW LEVEL SECURITY`,
];

let pgDriver = null;
let supabaseClient = null;
let supabaseConfigKey = '';
let postgresSchemaPromise = null;

function dataDir() {
  return String(process.env.ASO_PUSH_DATA_DIR || path.join(ROOT_DIR, 'data')).trim();
}

function postgresUrl() {
  return String(process.env.POSTGRES_URL || process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || '').trim();
}

function getSupabase() {
  const url = String(process.env.SUPABASE_URL || '').trim();
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  // Subscription encryption keys and VAPID private keys are server-only. Never
  // fall back to the public anon key for these private tables.
  if (!url || !key) {
    supabaseClient = null;
    supabaseConfigKey = '';
    return null;
  }
  const configKey = `${url}:${key}`;
  if (supabaseClient && supabaseConfigKey === configKey) return supabaseClient;
  try {
    const { createClient } = require('@supabase/supabase-js');
    supabaseClient = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    supabaseConfigKey = configKey;
  } catch {
    supabaseClient = null;
    supabaseConfigKey = '';
  }
  return supabaseClient;
}

function getPgDriver() {
  if (pgDriver) return pgDriver;
  try {
    pgDriver = require('pg');
  } catch {
    pgDriver = null;
  }
  return pgDriver;
}

function isPostgresConfigured() {
  return process.env.ASO_PUSH_STORAGE !== 'local' && Boolean(postgresUrl() && getPgDriver());
}

function isSupabaseConfigured() {
  return process.env.ASO_PUSH_STORAGE !== 'local' && Boolean(getSupabase());
}

function readJsonFile(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function atomicWriteJson(filePath, value) {
  const directory = path.dirname(filePath);
  await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
  const payload = JSON.stringify(value, null, 2);
  const temp = path.join(
    directory,
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );
  try {
    await fsp.writeFile(temp, payload, { encoding: 'utf8', mode: 0o600 });
    await fsp.rename(temp, filePath);
    await fsp.chmod(filePath, 0o600).catch(() => {});
  } catch (error) {
    await fsp.unlink(temp).catch(() => {});
    throw error;
  }
}

function validKeys(keys) {
  return keys && typeof keys.publicKey === 'string' && typeof keys.privateKey === 'string' &&
    keys.publicKey.length > 20 && keys.privateKey.length > 20;
}

async function localVapidKeys() {
  const filePath = path.join(dataDir(), 'push-vapid.json');
  const existing = readJsonFile(filePath, null);
  if (validKeys(existing)) return { publicKey: existing.publicKey, privateKey: existing.privateKey };
  const generated = webPush.generateVAPIDKeys();
  const keys = { publicKey: generated.publicKey, privateKey: generated.privateKey };
  await atomicWriteJson(filePath, keys);
  return keys;
}

async function ensurePostgresSchema(client) {
  if (!postgresSchemaPromise) {
    postgresSchemaPromise = (async () => {
      for (const statement of POSTGRES_SCHEMA) await client.query(statement);
    })().catch((error) => {
      postgresSchemaPromise = null;
      throw error;
    });
  }
  return postgresSchemaPromise;
}

async function withPostgres(operation) {
  const Driver = getPgDriver();
  if (!postgresUrl() || !Driver) return null;
  const connectionString = postgresUrl();
  const ssl = /sslmode=disable/i.test(connectionString)
    ? undefined
    : (/supabase\.co|sslmode=require/i.test(connectionString) ? { rejectUnauthorized: true } : undefined);
  const client = new Driver.Client({
    connectionString,
    ssl,
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
    statement_timeout: 8000,
  });
  await client.connect();
  try {
    await ensurePostgresSchema(client);
    return await operation(client);
  } finally {
    await client.end().catch(() => {});
  }
}

async function withSupabase(operation) {
  const client = getSupabase();
  if (!client) return null;
  // The SQL schema is applied by `npm run migrate` (or supabase/schema.sql).
  // Keeping this backend explicit avoids silently writing serverless-local files
  // when a deployment has Supabase credentials but no persistent disk.
  return operation(client);
}

async function supabaseVapidKeys(client) {
  const existing = await client.from('aso_push_config')
    .select('public_key, private_key').eq('id', CONFIG_ID).maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return { publicKey: existing.data.public_key, privateKey: existing.data.private_key };
  const generated = webPush.generateVAPIDKeys();
  const inserted = await client.from('aso_push_config').upsert({
    id: CONFIG_ID,
    public_key: generated.publicKey,
    private_key: generated.privateKey,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'id', ignoreDuplicates: true });
  if (inserted.error) throw inserted.error;
  const saved = await client.from('aso_push_config')
    .select('public_key, private_key').eq('id', CONFIG_ID).maybeSingle();
  if (saved.error) throw saved.error;
  if (!saved.data) throw new Error('push-config-unavailable');
  return { publicKey: saved.data.public_key, privateKey: saved.data.private_key };
}

async function vapidKeys() {
  if (isPostgresConfigured()) {
    return withPostgres(async (client) => {
      const existing = await client.query(
        'SELECT public_key, private_key FROM public.aso_push_config WHERE id = $1',
        [CONFIG_ID],
      );
      if (existing.rows[0]) {
        return { publicKey: existing.rows[0].public_key, privateKey: existing.rows[0].private_key };
      }
      const generated = webPush.generateVAPIDKeys();
      await client.query(
        `INSERT INTO public.aso_push_config (id, public_key, private_key, updated_at)
         VALUES ($1, $2, $3, now()) ON CONFLICT (id) DO NOTHING`,
        [CONFIG_ID, generated.publicKey, generated.privateKey],
      );
      // Another serverless instance may have won the insert. Read the row that
      // actually won instead of returning a key pair that cannot sign pushes.
      const saved = await client.query(
        'SELECT public_key, private_key FROM public.aso_push_config WHERE id = $1',
        [CONFIG_ID],
      );
      if (!saved.rows[0]) throw new Error('push-config-unavailable');
      return { publicKey: saved.rows[0].public_key, privateKey: saved.rows[0].private_key };
    });
  }
  if (isSupabaseConfigured()) return withSupabase(supabaseVapidKeys);
  return localVapidKeys();
}

function normalizeStoredSubscription(row) {
  if (!row || typeof row.endpoint !== 'string') return null;
  const keys = row.keys || row;
  if (typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') return null;
  return {
    endpoint: row.endpoint,
    keys: { p256dh: keys.p256dh, auth: keys.auth },
    lang: row.lang === 'en' ? 'en' : 'ar',
  };
}

async function localSubscriptions() {
  const filePath = path.join(dataDir(), 'push-subscriptions.json');
  const value = readJsonFile(filePath, []);
  return Array.isArray(value) ? value.map(normalizeStoredSubscription).filter(Boolean) : [];
}

async function saveLocalSubscription(subscription) {
  const filePath = path.join(dataDir(), 'push-subscriptions.json');
  const subscriptions = await localSubscriptions();
  const index = subscriptions.findIndex((item) => item.endpoint === subscription.endpoint);
  if (index >= 0) subscriptions[index] = subscription;
  else subscriptions.push(subscription);
  if (subscriptions.length > MAX_SUBSCRIPTIONS) {
    const error = new Error('push-subscription-limit');
    error.status = 429;
    throw error;
  }
  await atomicWriteJson(filePath, subscriptions);
}

async function deleteLocalSubscription(endpoint) {
  const filePath = path.join(dataDir(), 'push-subscriptions.json');
  const subscriptions = await localSubscriptions();
  await atomicWriteJson(filePath, subscriptions.filter((item) => item.endpoint !== endpoint));
}

async function supabaseSaveSubscription(client, subscription) {
  const existing = await client.from('aso_push_subscriptions')
    .select('endpoint').eq('endpoint', subscription.endpoint).maybeSingle();
  if (existing.error) throw existing.error;
  if (!existing.data) {
    const count = await client.from('aso_push_subscriptions').select('endpoint', { count: 'exact', head: true });
    if (count.error) throw count.error;
    if ((count.count || 0) >= MAX_SUBSCRIPTIONS) {
      const error = new Error('push-subscription-limit');
      error.status = 429;
      throw error;
    }
  }
  const saved = await client.from('aso_push_subscriptions').upsert({
    endpoint: subscription.endpoint,
    p256dh: subscription.keys.p256dh,
    auth: subscription.keys.auth,
    lang: subscription.lang,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'endpoint' });
  if (saved.error) throw saved.error;
  return { ok: true };
}

async function supabaseListSubscriptions(client) {
  const result = await client.from('aso_push_subscriptions')
    .select('endpoint, p256dh, auth, lang').order('created_at', { ascending: true });
  if (result.error) throw result.error;
  return (result.data || []).map(normalizeStoredSubscription).filter(Boolean);
}

async function supabaseDeleteSubscription(client, endpoint) {
  const result = await client.from('aso_push_subscriptions').delete().eq('endpoint', endpoint);
  if (result.error) throw result.error;
  return { ok: true };
}

async function saveSubscription(subscription) {
  if (isPostgresConfigured()) {
    return withPostgres(async (client) => {
      const count = await client.query('SELECT count(*)::int AS count FROM public.aso_push_subscriptions');
      const exists = await client.query('SELECT 1 FROM public.aso_push_subscriptions WHERE endpoint = $1', [subscription.endpoint]);
      if (!exists.rowCount && count.rows[0].count >= MAX_SUBSCRIPTIONS) {
        const error = new Error('push-subscription-limit');
        error.status = 429;
        throw error;
      }
      await client.query(
        `INSERT INTO public.aso_push_subscriptions (endpoint, p256dh, auth, lang, updated_at)
         VALUES ($1, $2, $3, $4, now())
         ON CONFLICT (endpoint) DO UPDATE SET
           p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
           lang = EXCLUDED.lang, updated_at = now()`,
        [subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth, subscription.lang],
      );
      return { ok: true };
    });
  }
  if (isSupabaseConfigured()) {
    return withSupabase((client) => supabaseSaveSubscription(client, subscription));
  }
  await saveLocalSubscription(subscription);
  return { ok: true };
}

async function listSubscriptions() {
  if (isPostgresConfigured()) {
    const result = await withPostgres(async (client) => {
      const rows = await client.query(
        'SELECT endpoint, p256dh, auth, lang FROM public.aso_push_subscriptions ORDER BY created_at ASC',
      );
      return rows.rows.map(normalizeStoredSubscription).filter(Boolean);
    });
    return result || [];
  }
  if (isSupabaseConfigured()) {
    const result = await withSupabase(supabaseListSubscriptions);
    return result || [];
  }
  return localSubscriptions();
}

async function deleteSubscription(endpoint) {
  if (isPostgresConfigured()) {
    await withPostgres(async (client) => {
      await client.query('DELETE FROM public.aso_push_subscriptions WHERE endpoint = $1', [endpoint]);
    });
    return { ok: true };
  }
  if (isSupabaseConfigured()) {
    return withSupabase((client) => supabaseDeleteSubscription(client, endpoint));
  }
  await deleteLocalSubscription(endpoint);
  return { ok: true };
}

module.exports = {
  MAX_SUBSCRIPTIONS,
  deleteSubscription,
  isPostgresConfigured,
  isSupabaseConfigured,
  listSubscriptions,
  saveSubscription,
  vapidKeys,
};
