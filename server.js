/**
 * Pixelio — official site server (Node 18.17+ & Vercel Serverless compatible)
 *
 *  - Serves the static site from ./public
 *  - GET    /api/analyze?url=...           → reads a website's public metadata (5s max timeout)
 *  - GET    /api/projects                  → the published portfolio (public)
 *  - GET    /api/store                     → fixed three-app ASO Store catalog (public)
 *  - GET    /api/push/config               → public Web Push configuration
 *  - POST   /api/push/subscribe            → subscribe a device to update alerts
 *  - POST   /api/push/unsubscribe          → unsubscribe a device
 *  - POST   /api/projects                  → add a project immediately to DB (owner only)
 *  - POST   /api/projects/:id/metadata     → background metadata enrichment (owner only)
 *  - PUT    /api/projects/:id (or ?id=...) → update a project in DB (owner only)
 *  - DELETE /api/projects/:id (or ?id=...) → remove a project from DB (owner only)
 *  - POST   /api/login                     → owner login  { username, password }
 *  - POST   /api/logout                    → ends the owner session
 *  - GET    /api/session                   → { owner: true|false }
 *  - GET    /api/content                   → every saved text/content override (public)
 *  - PUT    /api/content                   → save one override  { scope, path, value } (owner only)
 *  - DELETE /api/content?scope=&path=      → revert one override to its default (owner only)
 *
 * Run locally:  node server.js   (binds 0.0.0.0:3000, override with PORT env)
 */

'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const dns = require('node:dns').promises;
const net = require('node:net');
const { Agent } = require('undici');
const { parseSiteMeta } = require('./public/js/parse.js');
const db = require('./lib/db.js');
const store = require('./lib/store.js');
const notifications = require('./lib/notifications.js');
const { isAllowedAppUrl } = require('./lib/catalog-policy.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const FETCH_TIMEOUT_MS = 5000; // Strict 5-second max timeout for external metadata
const DNS_TIMEOUT_MS = 3500;
const MAX_BODY_BYTES = 512 * 1024;
const MAX_FETCH_REDIRECTS = 3;
const MAX_JSON_BODY = 256 * 1024;

// Never ship a known owner password or a predictable session-signing key.
// Local development can use a random per-process key; production should set all
// three environment variables so sessions survive serverless cold starts.
const OWNER_USER = String(process.env.OWNER_USER || '').trim();
const OWNER_PASS = process.env.OWNER_PASS || '';
const OWNER_CONFIGURED = Boolean(OWNER_USER && OWNER_PASS);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const COOKIE_NAME = 'twe_session';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.zip': 'application/zip',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

/* ---------------------------------- utils --------------------------------- */

function sendJson(res, status, obj, cacheControl = 'no-store') {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
  });
  res.end(body);
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_JSON_BODY) {
        reject(new Error('body-too-large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('bad-json'));
          return;
        }
        resolve(parsed);
      } catch {
        reject(new Error('bad-json'));
      }
    });
    req.on('error', reject);
  });
}

function timingSafeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/* --------------------------------- session --------------------------------- */

function sign(payload) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}

function makeSessionToken(user) {
  const payload = Buffer.from(
    JSON.stringify({ u: user, exp: Date.now() + SESSION_TTL_MS }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  if (!timingSafeEqual(sig, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || data.u !== OWNER_USER || typeof data.exp !== 'number' || data.exp <= Date.now()) return null;
    // Reject tokens with an unbounded lifetime even if a signing key is leaked.
    if (data.exp > Date.now() + SESSION_TTL_MS + 60_000) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(header) {
  const out = {};
  String(header || '')
    .split(';')
    .forEach((part) => {
      const i = part.indexOf('=');
      if (i < 0) return;
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
      }
    });
  return out;
}

function isOwner(req) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  return Boolean(verifySessionToken(token));
}

function setSessionCookie(req, res, token, maxAgeSec) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const isSecure =
    forwardedProto === 'https' ||
    process.env.VERCEL === '1' ||
    Boolean(req.socket && req.socket.encrypted);
  const secureFlag = isSecure ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secureFlag}`,
  );
}

/* ------------------------------ login throttle ----------------------------- */

const attempts = new Map(); // ip → { n, until }

function throttleCheck(ip) {
  const rec = attempts.get(ip);
  if (rec && rec.until > Date.now()) {
    return Math.ceil((rec.until - Date.now()) / 1000);
  }
  return 0;
}

function throttleFail(ip) {
  const rec = attempts.get(ip) || { n: 0, until: 0 };
  rec.n += 1;
  if (rec.n >= 5) {
    rec.until = Date.now() + Math.min(15 * 60_000, 30_000 * 2 ** (rec.n - 5));
  }
  attempts.set(ip, rec);
}

function throttleReset(ip) {
  attempts.delete(ip);
}

/* ------------------------------ site content ------------------------------- */

const CONTENT_SCOPES = new Set(['en', 'ar', 'site']);
const CONTENT_PATH_RE = /^[a-zA-Z][a-zA-Z0-9_.-]{0,140}$/;
const CONTENT_MAX_LEN = 6000;

function sanitizeContentValue(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .slice(0, CONTENT_MAX_LEN);
}

async function handleGetContent(res) {
  const content = await db.getContent();
  return sendJson(res, 200, { ok: true, content });
}

async function handleSetContent(req, res) {
  if (!isOwner(req)) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Sign in as owner first.' });
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad-json', message: 'Invalid JSON request body.' });
  }

  const scope = String(body.scope || '');
  const path_ = String(body.path || '');
  if (!CONTENT_SCOPES.has(scope)) return sendJson(res, 400, { ok: false, error: 'bad-scope' });
  if (!CONTENT_PATH_RE.test(path_)) return sendJson(res, 400, { ok: false, error: 'bad-path' });
  if (typeof body.value !== 'string') return sendJson(res, 400, { ok: false, error: 'bad-value' });

  const value = sanitizeContentValue(body.value);
  await db.setContentValue(scope, path_, value);
  return sendJson(res, 200, { ok: true, scope, path: path_, value });
}

async function handleDeleteContent(req, res, url) {
  if (!isOwner(req)) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Sign in as owner first.' });
  const scope = String(url.searchParams.get('scope') || '');
  const path_ = String(url.searchParams.get('path') || '');
  if (!CONTENT_SCOPES.has(scope)) return sendJson(res, 400, { ok: false, error: 'bad-scope' });
  if (!CONTENT_PATH_RE.test(path_)) return sendJson(res, 400, { ok: false, error: 'bad-path' });
  await db.deleteContentValue(scope, path_);
  return sendJson(res, 200, { ok: true });
}

/* ------------------------------ SSRF guards -------------------------------- */

function ipv4Number(ip) {
  const parts = String(ip).split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function isPrivateIpv4(ip) {
  const value = ipv4Number(ip);
  if (value === null) return true;
  const a = value >>> 24;
  const b = (value >>> 16) & 255;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51) ||
    (a === 203 && b === 0);
}

function ipv6Words(value) {
  if (!net.isIPv6(value)) return null;
  const halves = value.split('::');
  if (halves.length > 2) return null;
  const parseParts = (part) => {
    const words = [];
    if (!part) return words;
    for (const piece of part.split(':')) {
      if (piece.includes('.')) {
        const number = ipv4Number(piece);
        if (number === null) return null;
        words.push((number >>> 16) & 0xffff, number & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(piece)) return null;
        words.push(parseInt(piece, 16));
      }
    }
    return words;
  };
  const left = parseParts(halves[0]);
  const right = halves.length === 2 ? parseParts(halves[1]) : [];
  if (!left || !right) return null;
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const words = [...left, ...Array(missing).fill(0), ...right];
  return words.length === 8 ? words : null;
}

function isPrivateIp(ip) {
  const value = String(ip || '').trim().toLowerCase().split('%')[0];
  if (net.isIPv4(value)) return isPrivateIpv4(value);
  const words = ipv6Words(value);
  if (!words) return true;

  // The first 80 bits identify unspecified, loopback, IPv4-compatible and
  // IPv4-mapped addresses. Inspect mapped addresses instead of trusting their
  // textual representation.
  if (words.slice(0, 5).every((word) => word === 0)) {
    if (words[5] === 0xffff) {
      return isPrivateIpv4([
        words[6] >>> 8, words[6] & 255, words[7] >>> 8, words[7] & 255,
      ].join('.'));
    }
    return true;
  }
  // Block transition mechanisms as well as ordinary private ranges. In
  // particular, a NAT64 address can embed an IPv4 loopback/LAN destination.
  if (words.slice(0, 4).every((word) => word === 0) && words[4] === 0xffff && words[5] === 0) {
    return true; // IPv4-translated ::ffff:0:0/96
  }
  const first = words[0];
  if ((first & 0xfe00) === 0xfc00) return true; // unique local
  if ((first & 0xffc0) === 0xfe80) return true; // link local
  if ((first & 0xff00) === 0xff00) return true; // multicast/reserved
  if (first === 0x0064 || first === 0x2002) return true; // NAT64 and 6to4
  if (first === 0x2001 && (words[1] === 0x0db8 || words[1] === 0)) return true;
  return false;
}

function isPrivateHostLiteral(hostname) {
  let host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') ||
      host.endsWith('.internal') || host.endsWith('.home.arpa')) return true;
  return (net.isIP(host) !== 0) && isPrivateIp(host);
}

async function resolveFetchTarget(raw) {
  let url;
  try {
    url = new URL(String(raw || ''));
  } catch {
    return { error: 'invalid-url' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'bad-protocol' };
  if (url.username || url.password) return { error: 'blocked-host' };
  const defaultPort = url.protocol === 'https:' ? '443' : '80';
  if (url.port && url.port !== defaultPort) return { error: 'bad-port' };
  if (!url.hostname || isPrivateHostLiteral(url.hostname)) return { error: 'blocked-host' };
  let timer;
  try {
    const lookupPromise = dns.lookup(normalizeLookupHostname(url.hostname), { all: true, verbatim: true });
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('dns-timeout')), DNS_TIMEOUT_MS);
      if (timer.unref) timer.unref();
    });
    const ips = await Promise.race([lookupPromise, timeoutPromise]);
    if (!Array.isArray(ips) || !ips.length || ips.some((entry) => isPrivateIp(entry.address))) {
      return { error: 'blocked-host' };
    }
    return { url, ips };
  } catch {
    return { error: 'dns-failed' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeLookupHostname(hostname) {
  return String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function createPinnedDispatcher(hostname, ips) {
  const expectedHostname = normalizeLookupHostname(hostname);
  const addresses = ips.map((entry) => ({
    address: entry.address,
    family: Number(entry.family) || (net.isIPv6(entry.address) ? 6 : 4),
  }));
  // This dispatcher is created only after resolveFetchTarget has rejected every
  // private address. Its lookup never asks DNS again, so a rebinding response
  // cannot change the connection destination after validation.
  const lookup = (requestedHostname, options, callback) => {
    if (normalizeLookupHostname(requestedHostname) !== expectedHostname) {
      process.nextTick(() => callback(new Error('unexpected-connection-host')));
      return;
    }
    if (options && typeof options === 'object' && options.all) {
      process.nextTick(() => callback(null, addresses));
      return;
    }
    const selected = addresses[0];
    process.nextTick(() => callback(null, selected.address, selected.family));
  };
  return new Agent({ connect: { lookup } });
}

/* --------------------- Server-Side Metadata Extraction --------------------- */

async function readResponseTextLimited(response, maxBytes) {
  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    if (response.body && typeof response.body.cancel === 'function') await response.body.cancel().catch(() => {});
    const error = new Error('response-too-large');
    error.code = 'response-too-large';
    throw error;
  }
  if (!response.body) return '';
  if (typeof response.body.getReader !== 'function') {
    // Never fall back to response.text(): that would download an unlimited body
    // before the limit can be applied. Compatible runtimes must expose a stream.
    if (typeof response.body.cancel === 'function') await response.body.cancel().catch(() => {});
    const error = new Error('response-too-large');
    error.code = 'response-too-large';
    throw error;
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const chunk = Buffer.from(value);
      total += chunk.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        const error = new Error('response-too-large');
        error.code = 'response-too-large';
        throw error;
      }
      chunks.push(chunk);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    if (typeof reader.releaseLock === 'function') reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchSiteMetadataServerSide(rawUrl) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let currentUrl;
  try {
    currentUrl = new URL(String(rawUrl || ''));
  } catch {
    clearTimeout(timer);
    return { ok: false, error: 'invalid-url' };
  }

  const cancelResponse = async (response) => {
    if (response.body && typeof response.body.cancel === 'function') {
      await response.body.cancel().catch(() => {});
    }
  };

  try {
    for (let redirectCount = 0; ; redirectCount += 1) {
      // Validate every hop, not just the original URL. A public URL must not be
      // able to redirect the server to localhost or a private network address.
      const target = await resolveFetchTarget(currentUrl.href);
      if (target.error) return { ok: false, error: target.error };
      const dispatcher = createPinnedDispatcher(target.url.hostname, target.ips);
      try {
        const resp = await fetch(target.url.href, {
          signal: controller.signal,
          redirect: 'manual',
          dispatcher,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9,ar;q=0.8',
          },
        });

        if ([301, 302, 303, 307, 308].includes(resp.status)) {
          const location = resp.headers.get('location');
          if (!location || redirectCount >= MAX_FETCH_REDIRECTS) {
            await cancelResponse(resp);
            return { ok: false, error: 'fetch-failed' };
          }
          let nextUrl;
          try {
            nextUrl = new URL(location, currentUrl);
          } catch {
            await cancelResponse(resp);
            return { ok: false, error: 'invalid-url' };
          }
          await cancelResponse(resp);
          currentUrl = nextUrl;
          continue;
        }

        const finalUrl = resp.url || target.url.href;
        const type = resp.headers.get('content-type') || '';
        if (!resp.ok) {
          await cancelResponse(resp);
          return { ok: false, error: 'http-error', status: resp.status };
        }
        if (type && !/html|xml|text/i.test(type)) {
          await cancelResponse(resp);
          return { ok: false, error: 'not-html' };
        }
        const html = await readResponseTextLimited(resp, MAX_BODY_BYTES);
        const data = parseSiteMeta(html, finalUrl);
        return { ok: true, url: finalUrl, ...data };
      } finally {
        // Each hop has its own dispatcher. Destroy it after the body has been
        // consumed or cancelled so a slow peer cannot keep a serverless function alive.
        dispatcher.destroy();
      }
    }
  } catch (err) {
    const timedOut = err && (err.name === 'AbortError' || /timeout/i.test(String(err.message || '')));
    if (err && err.code === 'response-too-large') return { ok: false, error: 'response-too-large' };
    return { ok: false, error: timedOut ? 'timeout' : 'fetch-failed' };
  } finally {
    clearTimeout(timer);
  }
}

async function handleAnalyze(url, res) {
  const bad = (code, message) => sendJson(res, 400, { ok: false, error: code, message });

  const raw = url.searchParams.get('url');
  if (!raw) return bad('missing-url', 'Missing url parameter.');

  const result = await fetchSiteMetadataServerSide(raw);
  if (!result.ok) {
    const messages = {
      'invalid-url': 'That does not look like a valid link.',
      'bad-protocol': 'Only http/https links are supported.',
      'bad-port': 'Non-standard ports are not allowed.',
      'blocked-host': 'This address is not allowed.',
      'dns-failed': 'Could not resolve that host.',
      'http-error': `The site answered with status ${result.status || 'error'}.`,
      'not-html': 'That link does not point to a webpage.',
      'response-too-large': 'That page is too large to read safely.',
      'timeout': 'The site took too long to answer.',
      'fetch-failed': 'Could not reach that site.',
    };
    return bad(result.error, messages[result.error] || 'Could not read the page data.');
  }

  return sendJson(res, 200, result);
}

/* ------------------------------ push subscriptions ------------------------- */

async function handlePushSubscription(req, res, mode) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad-json', message: 'Invalid JSON request body.' });
  }
  try {
    const input = body.subscription && typeof body.subscription === 'object'
      ? { ...body.subscription, lang: body.lang || body.subscription.lang }
      : body;
    const result = mode === 'unsubscribe'
      ? await notifications.unsubscribe(input)
      : await notifications.subscribe(input);
    return sendJson(res, 200, result);
  } catch (error) {
    const status = Number(error && error.status) || 500;
    return sendJson(res, status, {
      ok: false,
      error: status === 500 ? 'push-unavailable' : 'invalid-subscription',
      message: status === 500 ? 'Push notifications are temporarily unavailable.' : error.message,
    });
  }
}

/* --------------------------------- routes ---------------------------------- */

async function handleLogin(req, res) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
             (req.socket && req.socket.remoteAddress) || 'unknown';

  const wait = throttleCheck(ip);
  if (wait) {
    return sendJson(res, 429, { ok: false, error: 'too-many', retryAfter: wait });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad-json', message: 'Invalid login payload.' });
  }

  const userOk = OWNER_CONFIGURED && timingSafeEqual(String(body.username || '').trim(), OWNER_USER);
  const passOk = OWNER_CONFIGURED && timingSafeEqual(String(body.password || ''), OWNER_PASS);

  // Constant-ish delay so failures cannot be timed.
  await new Promise((r) => setTimeout(r, 220));

  if (!userOk || !passOk) {
    throttleFail(ip);
    return sendJson(res, 401, { ok: false, error: 'bad-credentials' });
  }

  throttleReset(ip);
  setSessionCookie(req, res, makeSessionToken(OWNER_USER), Math.floor(SESSION_TTL_MS / 1000));
  return sendJson(res, 200, { ok: true, owner: true, user: OWNER_USER });
}

function handleLogout(req, res) {
  setSessionCookie(req, res, '', 0);
  return sendJson(res, 200, { ok: true, owner: false });
}

const PROJECT_NOTIFICATION_FIELDS = [
  'url', 'host', 'title', 'titleAr', 'description', 'descriptionAr',
  'image', 'favicon', 'category', 'tag', 'visible',
];

function projectContentChanged(before, after) {
  if (!before) return true;
  return PROJECT_NOTIFICATION_FIELDS.some((field) => before[field] !== after[field]);
}

async function notifyProjectChange(before, after) {
  if (!after || after.visible === false || !isAllowedAppUrl(after.url)) return;
  if (!projectContentChanged(before, after)) return;
  // A failed push provider must never roll back a successful owner edit.
  await notifications.notifyAppUpdate(after).catch((error) => {
    console.error('ASO Store update notification failed:', error.message);
  });
}

async function handleAddProject(req, res) {
  if (!isOwner(req)) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Sign in as owner first.' });
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad-json', message: 'Invalid JSON request body.' });
  }

  const created = await db.createProject(body);
  if (!created.ok) {
    return sendJson(res, created.status || 400, {
      ok: false,
      error: created.error || 'save-failed',
      message: created.message || 'Could not save project.',
    });
  }

  await notifyProjectChange(null, created.project);
  return sendJson(res, 200, { ok: true, project: created.project });
}

async function handleEnrichProjectMetadata(req, res, id) {
  if (!isOwner(req)) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Sign in as owner first.' });
  const existing = await db.getProjectById(id);
  if (!existing) return sendJson(res, 404, { ok: false, error: 'not-found' });

  const meta = await fetchSiteMetadataServerSide(existing.url);
  if (!meta.ok) {
    // Metadata failure never fails the saved project
    return sendJson(res, 200, { ok: true, updated: false, project: existing });
  }

  const enriched = await db.enrichProjectWithMetadata(id, meta);
  if (enriched.updated) await notifyProjectChange(existing, enriched.project || existing);
  return sendJson(res, 200, {
    ok: true,
    updated: Boolean(enriched.updated),
    project: enriched.project || existing,
  });
}

async function handleUpdateProject(req, res, id) {
  if (!isOwner(req)) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Sign in as owner first.' });
  if (!id) return sendJson(res, 400, { ok: false, error: 'missing-id' });

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'bad-json', message: 'Invalid JSON request body.' });
  }

  const existing = await db.getProjectById(id);
  const updated = await db.updateProject(id, body);
  if (!updated.ok) {
    return sendJson(res, updated.status || 400, {
      ok: false,
      error: updated.error || 'update-failed',
      message: updated.message || 'Could not update project.',
    });
  }

  await notifyProjectChange(existing, updated.project);
  return sendJson(res, 200, { ok: true, project: updated.project });
}

async function handleDeleteProject(req, res, id) {
  if (!isOwner(req)) return sendJson(res, 401, { ok: false, error: 'unauthorized', message: 'Sign in as owner first.' });
  if (!id) return sendJson(res, 400, { ok: false, error: 'missing-id' });

  const removed = await db.deleteProject(id);
  if (!removed.ok) {
    return sendJson(res, removed.status || 404, {
      ok: false,
      error: removed.error || 'delete-failed',
      message: removed.message || 'Could not remove project.',
    });
  }
  return sendJson(res, 200, { ok: true });
}

/* -------------------------------- static ----------------------------------- */

const COMPRESSIBLE_EXT = new Set(['.html', '.css', '.js', '.json', '.svg', '.txt']);
const staticCache = new Map(); // filePath -> { mtimeMs, size, etag, raw, gzip, br }

function getStaticEntry(filePath, stat, ext) {
  const cached = staticCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return cached;
  }
  if (!COMPRESSIBLE_EXT.has(ext) || stat.size > 2 * 1024 * 1024) {
    return null;
  }
  const raw = fs.readFileSync(filePath);
  const etag = `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
  const entry = {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    etag,
    raw,
    gzip: raw.length > 512 ? zlib.gzipSync(raw, { level: 6 }) : null,
    br: raw.length > 512 && typeof zlib.brotliCompressSync === 'function'
      ? zlib.brotliCompressSync(raw, {
          params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 },
        })
      : null,
  };
  staticCache.set(filePath, entry);
  return entry;
}

function serveStatic(req, res, pathname) {
  if (pathname === '/') pathname = '/index.html';
  // The request handler removes trailing slashes, so both /store and /store/
  // arrive here as /store. Serve the standalone app shell explicitly.
  if (pathname === '/store' || pathname === '/store/') pathname = '/store/index.html';
  if (pathname.includes('\0')) {
    res.writeHead(400);
    return res.end('Bad request');
  }
  const filePath = path.resolve(PUBLIC_DIR, pathname.replace(/^\/+/, ''));
  const relativePath = path.relative(PUBLIC_DIR, filePath);
  if (relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('404 — Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME[ext] || 'application/octet-stream';
    const isAppShell = ext === '.html' || ext === '.webmanifest' || path.basename(filePath) === 'sw.js';
    const cacheControl = isAppShell ? 'no-cache' : 'public, max-age=3600';

    try {
      const entry = getStaticEntry(filePath, stat, ext);
      if (entry) {
        if (req.headers['if-none-match'] === entry.etag) {
          res.writeHead(304, { ETag: entry.etag, 'Cache-Control': cacheControl });
          return res.end();
        }
        const accept = String(req.headers['accept-encoding'] || '');
        const headers = {
          'Content-Type': contentType,
          'Cache-Control': cacheControl,
          ETag: entry.etag,
          Vary: 'Accept-Encoding',
        };
        let payload = entry.raw;
        if (entry.br && /\bbr\b/.test(accept)) {
          payload = entry.br;
          headers['Content-Encoding'] = 'br';
        } else if (entry.gzip && /\bgzip\b/.test(accept)) {
          payload = entry.gzip;
          headers['Content-Encoding'] = 'gzip';
        }
        headers['Content-Length'] = payload.length;
        res.writeHead(200, headers);
        if (req.method === 'HEAD') return res.end();
        return res.end(payload);
      }
    } catch {
      /* fall through to stream */
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
}

/* --------------------------- rewrite repair (Vercel) -----------------------
 * A Vercel rewrite hands the serverless function its *destination* path, not
 * the one the visitor asked for: `{ "source": "/api/(.*)", "destination":
 * "/api/index.js?__path=/api/$1" }` reaches this handler as
 * `/api/index.js?__path=/api/session`. The real path travels in the `__path`
 * query parameter, so it is rebuilt here before routing. When the server runs
 * directly (`node server.js`) there is no rewrite and no `__path`, so this is
 * a no-op — the same routes keep working in both environments.
 */

const REWRITE_DESTINATIONS = new Set(['/api/index.js', '/api/index']);
const REWRITTEN_PATH_RE = /^\/(?:api|healthz)(?:\/|$)/;

function resolveRequestPath(url, pathname) {
  const rewritten = url.searchParams.get('__path');
  if (!rewritten || !REWRITE_DESTINATIONS.has(pathname)) return pathname;
  if (!REWRITTEN_PATH_RE.test(rewritten)) return pathname;
  return rewritten.replace(/\/+$/, '') || '/';
}

/* ----------------------------- request handler ----------------------------- */

function applySecurityHeaders(res) {
  if (res.headersSent) return;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

async function requestHandler(req, res) {
  applySecurityHeaders(res);
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }

  try {
    const p = resolveRequestPath(url, url.pathname.replace(/\/+$/, '') || '/');

    // A single live catalog feeds the website, the installable store and any
    // Android WebView wrapper. It is public read-only data; project writes stay
    // behind the existing owner-only routes.
    if (p === '/api/store') {
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      return sendJson(res, 200, await store.getStorePayload(db));
    }

    if (p === '/api/push/config') {
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      return sendJson(res, 200, await notifications.publicConfig());
    }

    if (p === '/api/push/subscribe') {
      if (req.method === 'POST') return await handlePushSubscription(req, res, 'subscribe');
      if (req.method === 'DELETE') return await handlePushSubscription(req, res, 'unsubscribe');
      res.writeHead(405);
      return res.end();
    }

    if (p === '/api/push/unsubscribe') {
      if (req.method !== 'POST' && req.method !== 'DELETE') { res.writeHead(405); return res.end(); }
      return await handlePushSubscription(req, res, 'unsubscribe');
    }

    if (p === '/api/analyze') {
      if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
      return await handleAnalyze(url, res);
    }

    if (p === '/api/session') {
      return sendJson(res, 200, { ok: true, owner: isOwner(req) });
    }

    if (p === '/api/login') {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      return await handleLogin(req, res);
    }

    if (p === '/api/logout') {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      return handleLogout(req, res);
    }

    // Match /api/projects, /api/projects/:id, and /api/projects/:id/metadata
    const projMetaMatch = p.match(/^\/api\/projects\/([^/]+)\/metadata$/);
    if (projMetaMatch) {
      if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
      return await handleEnrichProjectMetadata(req, res, decodeURIComponent(projMetaMatch[1]));
    }

    const projItemMatch = p.match(/^\/api\/projects\/([^/]+)$/);
    if (projItemMatch) {
      const id = decodeURIComponent(projItemMatch[1]);
      if (req.method === 'PUT') return await handleUpdateProject(req, res, id);
      if (req.method === 'DELETE') return await handleDeleteProject(req, res, id);
      res.writeHead(405);
      return res.end();
    }

    if (p === '/api/projects') {
      if (req.method === 'GET') {
        const projects = await db.listProjects();
        return sendJson(res, 200, { ok: true, owner: isOwner(req), projects });
      }
      if (req.method === 'POST') {
        const action = url.searchParams.get('action');
        const id = url.searchParams.get('id');
        if (action === 'metadata' && id) {
          return await handleEnrichProjectMetadata(req, res, id);
        }
        return await handleAddProject(req, res);
      }
      if (req.method === 'PUT') {
        return await handleUpdateProject(req, res, String(url.searchParams.get('id') || ''));
      }
      if (req.method === 'DELETE') {
        return await handleDeleteProject(req, res, String(url.searchParams.get('id') || ''));
      }
      res.writeHead(405);
      return res.end();
    }

    if (p === '/api/content') {
      if (req.method === 'GET') return await handleGetContent(res);
      if (req.method === 'PUT') return await handleSetContent(req, res);
      if (req.method === 'DELETE') return await handleDeleteContent(req, res, url);
      res.writeHead(405);
      return res.end();
    }

    if (p === '/healthz') {
      return sendJson(res, 200, {
        ok: true,
        storage: db.isSupabaseConfigured() ? 'supabase' : 'local',
        uptime: process.uptime(),
      });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(p);
    } catch {
      res.writeHead(400);
      return res.end('Bad request');
    }
    return serveStatic(req, res, decodedPath);
  } catch (err) {
    console.error('server error:', err);
    return sendJson(res, 500, {
      ok: false,
      error: 'server-error',
      message: 'An unexpected server error occurred. Please try again.',
    });
  }
}

/* --------------------------------- server ---------------------------------- */

db.migrateLegacyFilesToDatabase().catch((err) => {
  console.error('Initial migration check failed:', err.message);
});

if (require.main === module) {
  const server = http.createServer(requestHandler);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Pixelio → http://localhost:${PORT}`);
    console.log(
      `Storage: ${db.isSupabaseConfigured() ? 'Supabase Database' : 'Local Persistent Storage'}`,
    );
    console.log(OWNER_CONFIGURED
      ? `Owner login configured for user "${OWNER_USER}"`
      : 'Owner login is disabled until OWNER_USER and OWNER_PASS are configured');
  });
}

module.exports = requestHandler;
