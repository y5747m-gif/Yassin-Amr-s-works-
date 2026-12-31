'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const dns = require('node:dns').promises;
const handler = require('../server.js');

function request(server, path, options = {}) {
  const { port } = server.address();
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: options.method || 'GET', headers: options.headers || {} }, (res) => {
      let raw = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(raw); } catch { /* text response */ }
        resolve({ status: res.statusCode, headers: res.headers, json, raw });
      });
    });
    req.on('error', reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

test('metadata fetching blocks private targets, redirect escapes and oversized bodies', async (t) => {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const originalFetch = global.fetch;
  const originalLookup = dns.lookup;
  const calls = [];
  dns.lookup = async (hostname) => hostname === 'private.example'
    ? [{ address: '127.0.0.1', family: 4 }]
    : [{ address: '93.184.216.34', family: 4 }];
  global.fetch = async (url, options) => {
    const value = String(url);
    calls.push(value);
    assert.ok(options && options.dispatcher, 'each request uses its pinned-DNS dispatcher');
    if (value === 'https://public.example/start') {
      return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } });
    }
    if (value === 'https://public.example/large') {
      return new Response('x'.repeat(512 * 1024 + 1), { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (value === 'https://public.example/ok') {
      return new Response('<html><head><title>Safe site</title></head></html>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    throw new Error(`unexpected fetch: ${value}`);
  };
  t.after(async () => {
    global.fetch = originalFetch;
    dns.lookup = originalLookup;
    await new Promise((resolve) => server.close(resolve));
  });

  for (const [url, error] of [
    ['http://127.0.0.1/', 'blocked-host'],
    ['http://localhost/', 'blocked-host'],
    ['http://[::1]/', 'blocked-host'],
    ['http://169.254.169.254/', 'blocked-host'],
    ['http://2130706433/', 'blocked-host'],
    ['http://0x7f000001/', 'blocked-host'],
    ['http://[::ffff:127.0.0.1]/', 'blocked-host'],
    ['http://[::ffff:7f00:1]/', 'blocked-host'],
    ['http://[fc00::1]/', 'blocked-host'],
    ['http://[fe80::1]/', 'blocked-host'],
    ['http://[64:ff9b::127.0.0.1]/', 'blocked-host'],
    ['http://[::ffff:0:127.0.0.1]/', 'blocked-host'],
    ['https://private.example/', 'blocked-host'],
    ['file:///etc/passwd', 'bad-protocol'],
  ]) {
    const response = await request(server, `/api/analyze?url=${encodeURIComponent(url)}`);
    assert.equal(response.status, 400, url);
    assert.equal(response.json.error, error, url);
  }

  const redirected = await request(server, `/api/analyze?url=${encodeURIComponent('https://public.example/start')}`);
  assert.equal(redirected.status, 400);
  assert.equal(redirected.json.error, 'blocked-host');
  assert.deepEqual(calls, ['https://public.example/start'], 'the private redirect target is never fetched');

  const large = await request(server, `/api/analyze?url=${encodeURIComponent('https://public.example/large')}`);
  assert.equal(large.status, 400);
  assert.equal(large.json.error, 'response-too-large');

  const ok = await request(server, `/api/analyze?url=${encodeURIComponent('https://public.example/ok')}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.json.ok, true);
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');
  assert.equal(ok.headers['x-frame-options'], 'SAMEORIGIN');
});

test('there is no built-in owner password or deterministic fallback session key', () => {
  const source = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  assert.doesNotMatch(source, /TWE@2026/);
  assert.doesNotMatch(source, /pixelio-serverless-session-v1/);
  assert.match(source, /crypto\.randomBytes\(32\)\.toString\('hex'\)/);
});
