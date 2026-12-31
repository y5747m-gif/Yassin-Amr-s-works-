'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync('public/store/index.html', 'utf8');
const script = fs.readFileSync('public/store/app.js', 'utf8');
const catalog = JSON.parse(fs.readFileSync('public/store/catalog.json', 'utf8'));

async function bootStore(t, { nativeCatalog = null, fallbackCatalog = null } = {}) {
  const isNative = nativeCatalog !== null || fallbackCatalog !== null;
  const dom = new JSDOM(html, {
    url: isNative ? 'file:///android_asset/store/index.html' : 'https://pixelio.example/store/',
    runScripts: 'outside-only', pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window;
  const errors = [];
  w.addEventListener('error', (event) => { errors.push(event.error); event.preventDefault(); });
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  if (isNative) w.AsoNative = {
    getCatalog: () => nativeCatalog === null ? '' : JSON.stringify(nativeCatalog),
    getFallbackCatalog: () => fallbackCatalog === null ? '' : JSON.stringify(fallbackCatalog),
  };
  w.fetch = async (url) => ({
    ok: true,
    json: async () => url === '/api/store' ? { ok: true, ...catalog, revision: 'test-revision' } : catalog,
  });
  w.eval(script);
  // Let the deferred script's DOMContentLoaded/init path and the first fetch finish.
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.deepEqual(errors, []);
  return { w, doc: w.document };
}

test('the store renders sorted cards and switches between LTR English and RTL Arabic', async (t) => {
  const { doc } = await bootStore(t);
  const cards = [...doc.querySelectorAll('.app-card')];
  assert.equal(cards.length, catalog.items.length);
  assert.equal(doc.querySelector('#catalog-count').textContent, `${catalog.items.length} apps`);
  const englishTitles = cards.map((card) => card.querySelector('.card-title').textContent);
  const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  assert.deepEqual(englishTitles, [...englishTitles].sort((a, b) => collator.compare(a, b)));

  doc.querySelector('[data-lang="ar"]').click();
  assert.equal(doc.documentElement.lang, 'ar');
  assert.equal(doc.documentElement.dir, 'rtl');
  assert.equal(doc.querySelector('#store-title').textContent, 'ASO Store');
  assert.ok(doc.querySelector('.card-title').textContent.length > 0);
});

test('the APK bridge loads only the fixed live catalog without a browser CORS request', async (t) => {
  const liveCatalog = {
    ...catalog,
    items: [...catalog.items, {
      id: 'native-new', url: 'https://native-new.example.com/', host: 'native-new.example.com',
      title: 'Native Live App', titleAr: 'تطبيق حي', description: 'Added live', descriptionAr: 'مضاف حي',
      category: 'Website', categoryAr: 'موقع', accent: '#0f766e', live: true,
    }],
  };
  const { doc } = await bootStore(t, { nativeCatalog: liveCatalog });
  assert.equal(doc.querySelectorAll('.app-card').length, catalog.items.length);
  assert.ok(![...doc.querySelectorAll('.card-title')].some((card) => card.textContent === 'Native Live App'));
  doc.querySelector('[data-pwa-install]').click();
  assert.match(doc.querySelector('#store-toast').textContent, /ASO Store/);
});

test('the APK reads its bundled catalog when the live request is unavailable', async (t) => {
  const { doc } = await bootStore(t, { nativeCatalog: {}, fallbackCatalog: catalog });
  assert.equal(doc.querySelectorAll('.app-card').length, catalog.items.length);
  assert.ok(doc.querySelector('#sync-status').classList.contains('is-offline'));
});

test('the PWA option uses the browser install prompt when it is available', async (t) => {
  const { w, doc } = await bootStore(t);
  let prompted = 0;
  const installEvent = new w.Event('beforeinstallprompt', { cancelable: true });
  installEvent.prompt = async () => { prompted += 1; };
  installEvent.userChoice = Promise.resolve({ outcome: 'accepted' });
  w.dispatchEvent(installEvent);
  doc.querySelector('[data-pwa-install]').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(prompted, 1);
});

test('search and category filters keep the empty state reversible', async (t) => {
  const { doc } = await bootStore(t);
  const search = doc.querySelector('#store-search');
  search.value = 'definitely-no-such-app';
  search.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  assert.equal(doc.querySelectorAll('.app-card').length, 0);
  assert.equal(doc.querySelector('#store-empty').hidden, false);
  doc.querySelector('#clear-filters').click();
  assert.equal(doc.querySelectorAll('.app-card').length, catalog.items.length);
  assert.equal(doc.querySelector('#store-empty').hidden, true);

  const chip = doc.querySelector('[data-category="AI"]');
  assert.ok(chip, 'the AI filter is generated from the catalog');
  chip.click();
  assert.ok(doc.querySelectorAll('.app-card').length > 0);
  assert.ok([...doc.querySelectorAll('.app-card')].every((card) => card.querySelector('.card-category').textContent === 'AI'));
});
