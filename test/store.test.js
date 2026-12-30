'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  getStorePayload,
  mergeCatalog,
  mergeWebsiteSites,
  readBaseCatalog,
  readWebsiteBuiltins,
  safeUrl,
  sortItems,
  titleFor,
} = require('../lib/store.js');
const { ALLOWED_APPS, allowedAppForUrl, isAllowedAppUrl } = require('../lib/catalog-policy.js');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const EXPECTED_URLS = [
  'https://t-m-d-ai.vercel.app/',
  'https://nova-os-topaz-rho.vercel.app/',
  'https://muslim-wa-bas-ai-assistant-1.vercel.app/',
];

test('the source catalog is exactly the three requested ASO Store apps', () => {
  const catalog = readBaseCatalog();
  assert.equal(catalog.name, 'ASO Store');
  assert.equal(catalog.nameAr, 'ASO Store');
  assert.equal(catalog.repositoryCount, 3);
  assert.equal(catalog.items.length, 3);
  assert.deepEqual(new Set(catalog.items.map((item) => item.url)), new Set(EXPECTED_URLS));
  assert.equal(new Set(catalog.items.map((item) => item.id)).size, 3);
  for (const item of catalog.items) {
    assert.ok(safeUrl(item.url), `${item.id} has a safe URL`);
    for (const field of ['title', 'titleAr', 'description', 'descriptionAr']) {
      assert.ok(String(item[field] || '').trim().length > 3, `${item.id}.${field} is filled in`);
    }
    assert.match(item.accent, /^#[0-9a-f]{6}$/i);
  }
  assert.ok(catalog.items.some((item) => item.title === 'Aso AI'));
  assert.ok(catalog.items.some((item) => item.title === 'sound ASO'));
  assert.ok(catalog.items.some((item) => item.titleAr.includes('هتصلي يعني هتصلي')));
});

test('the server allowlist rejects extra, lookalike, insecure and redirected app URLs', () => {
  for (const app of ALLOWED_APPS) {
    assert.equal(allowedAppForUrl(app.url).id, app.id);
    assert.equal(isAllowedAppUrl(app.url), true);
  }
  for (const value of [
    'https://new-app.example.com/',
    'http://t-m-d-ai.vercel.app/',
    'https://t-m-d-ai.vercel.app.evil.example/',
    'https://t-m-d-ai.vercel.app/other',
    'https://t-m-d-ai.vercel.app/?utm=old',
    'https://user:pass@t-m-d-ai.vercel.app/',
    'javascript:alert(1)',
  ]) assert.equal(isAllowedAppUrl(value), false, value);
});

test('the default catalog and Arabic catalog are alphabetically sorted', () => {
  const catalog = readBaseCatalog();
  for (const lang of ['en', 'ar']) {
    const sorted = sortItems(catalog.items, lang);
    const collator = new Intl.Collator(lang === 'ar' ? 'ar' : 'en', { numeric: true, sensitivity: 'base' });
    const titles = sorted.map((item) => titleFor(item, lang));
    const expected = [...titles].sort((a, b) => collator.compare(a, b));
    assert.deepEqual(titles, expected, `${lang} order`);
  }
});

test('database overlays can edit only one approved app and cannot add a fourth', () => {
  const base = readBaseCatalog().items;
  const projects = [
    { id: 'p-new', url: 'https://new-app.example.com/', title: 'New App', visible: true },
    { id: 'p-aso', url: 'https://t-m-d-ai.vercel.app/', title: 'Aso AI — edited live', titleAr: 'Aso AI', visible: true },
    { id: 'p-duplicate', url: 'https://t-m-d-ai.vercel.app/', title: 'Duplicate', visible: true },
  ];
  const merged = mergeCatalog(base, projects, { site: { 'hidden.sites': JSON.stringify(['site-hatsally']) } });
  assert.equal(merged.length, 3);
  assert.deepEqual(new Set(merged.map((item) => item.url)), new Set(EXPECTED_URLS));
  assert.equal(merged.find((item) => item.id === 'site-aso-ai').title, 'Aso AI — edited live');
  assert.equal(merged.find((item) => item.id === 'site-aso-ai').repo, 'T.M.D---AI');
  assert.equal(merged.find((item) => item.id === 'site-hatsally').title.includes('هتصلي'), true);
  assert.ok(merged.every((item) => EXPECTED_URLS.includes(item.url)));
});

test('website built-in helpers remain readable but never feed extra store cards', async () => {
  const websiteSites = readWebsiteBuiltins();
  assert.ok(websiteSites.length > 0, 'the Pixelio portfolio view is still readable');
  const base = [{
    id: 'site-old', url: 'https://old.example.com/', host: 'old.example.com', title: 'Old', titleAr: 'قديم',
  }];
  const merged = mergeWebsiteSites(base, [
    { id: 'site-old', url: 'https://old.example.com/', title: 'Edited on Pixelio' },
    { id: 'site-new', url: 'https://new.example.com/', title: 'New website' },
  ]);
  assert.equal(merged.length, 2);
  const payload = await getStorePayload({ listProjects: async () => [] }, { websiteSites });
  assert.equal(payload.count, 3);
  assert.ok(payload.items.every((item) => EXPECTED_URLS.includes(item.url)));
});

test('hidden-site content cannot remove an approved app from the fixed catalog', () => {
  const base = readBaseCatalog().items;
  const hidden = mergeCatalog(base, [], { site: { 'hidden.sites': JSON.stringify(['site-khallesa', 'site-hatsally']) } });
  assert.equal(hidden.length, 3);
  assert.ok(hidden.some((item) => item.id === 'site-hatsally'));
  const invisible = mergeCatalog(base, [{ id: 'p-hidden', url: EXPECTED_URLS[0], title: 'Hidden', visible: false }]);
  assert.equal(invisible.length, 3);
});

test('the live payload has a stable revision and tolerates storage failures', async () => {
  const db = {
    listProjects: () => [
      { id: 'p-api', url: 'https://api-added.example.com/', title: 'API Added', visible: true },
      { id: 'p-aso', url: EXPECTED_URLS[0], title: 'Aso AI updated', visible: true },
    ],
    getContent: () => ({ site: {} }),
  };
  const payload = await getStorePayload(db);
  assert.equal(payload.ok, true);
  assert.equal(payload.count, 3);
  assert.equal(payload.repositoryCount, 3);
  assert.ok(payload.items.some((item) => item.title === 'Aso AI updated'));
  assert.ok(payload.items.every((item) => EXPECTED_URLS.includes(item.url)));
  assert.match(payload.revision, /^[a-f0-9]{16}$/);
  assert.equal((await getStorePayload(db)).revision, payload.revision);
  const fallback = await getStorePayload({ listProjects: () => { throw new Error('offline'); }, getContent: () => { throw new Error('offline'); } });
  assert.equal(fallback.count, 3);
});

test('the installable app shell includes update alerts and the fixed offline catalog', () => {
  const html = read('public/store/index.html');
  const manifest = JSON.parse(read('public/store/manifest.webmanifest'));
  const worker = read('public/store/sw.js');
  assert.match(html, /data-download-store/);
  assert.match(html, /ASO-Store\.apk/);
  assert.match(html, /notification-toggle/);
  assert.match(html, /\/store\/push\.js/);
  assert.ok(fs.existsSync(path.join(root, 'public', 'ASO-Store.apk')));
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /Tajawal/);
  assert.match(html, /Space\+Grotesk/);
  assert.equal(manifest.name, 'ASO Store');
  assert.equal(manifest.short_name, 'ASO Store');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/store/');
  assert.ok(manifest.icons.length >= 2);
  for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, 'public', icon.src)), icon.src);
  assert.match(worker, /\/api\/store/);
  assert.match(worker, /networkFirst/);
  assert.match(worker, /addEventListener\('push'/);
  assert.match(worker, /notificationclick/);
});
