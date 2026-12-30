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

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const EXPECTED_REPOS = [
  '-', 'El-mona-akademe-', 'Kawkap--krakep-', 'Kawkap-karakep', 'KHALLESA',
  'meshkat.AI', 'mishk-lmsaad-laarby-lmstql', 'mistekawe', 'Mohsen-hand-AI',
  'mokta-ai-3D', 'montag-est-', 'moslem_day', 'moslm-we-bas-', 'ningawy',
  'Nova-os', 'Nova-os-matrex', 'Rahek-', 'shoter-ork-.-geto', 'SOUQI',
  'T.M.D---AI', 'TMD-AI-Professional', 'VOICE-OS', 'wesal-rahem-',
  'yaseen868-', 'Yassin-Amr-s-works-', 'ZYNQ-AI',
];

test('the source catalog includes every GitHub repository and has bilingual cards', () => {
  const catalog = readBaseCatalog();
  assert.equal(catalog.repositoryCount, 26);
  assert.equal(catalog.items.length, 27, '26 repositories plus the existing Nova OS portfolio site');
  assert.deepEqual([...new Set(catalog.items.map((item) => item.repo).filter(Boolean))].sort(), [...EXPECTED_REPOS].sort());
  assert.equal(new Set(catalog.items.map((item) => item.id)).size, catalog.items.length);
  for (const item of catalog.items) {
    assert.ok(safeUrl(item.url), `${item.id} has a safe URL`);
    for (const field of ['title', 'titleAr', 'description', 'descriptionAr']) {
      assert.ok(String(item[field] || '').trim().length > 3, `${item.id}.${field} is filled in`);
    }
    assert.match(item.accent, /^#[0-9a-f]{6}$/i);
  }
  assert.equal(catalog.items.filter((item) => !item.live).length, 3, 'three source-only repositories remain visible instead of being dropped');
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

test('a website project is added once and an existing static twin is overlaid', () => {
  const base = readBaseCatalog().items;
  const projects = [
    { id: 'p-new', url: 'https://new-app.example.com/', host: 'new-app.example.com', title: 'New App', titleAr: 'تطبيق جديد', visible: true },
    { id: 'p-ninja', url: 'https://ningawy.vercel.app/', host: 'ningawy.vercel.app', title: 'NINJAWY — edited live', titleAr: 'نينجاوي — محرّر', visible: true },
  ];
  const merged = mergeCatalog(base, projects);
  assert.equal(merged.length, base.length + 1, 'only the genuinely new project adds a card');
  assert.equal(merged.filter((item) => item.host === 'ningawy.vercel.app').length, 1);
  assert.equal(merged.find((item) => item.host === 'ningawy.vercel.app').title, 'NINJAWY — edited live');
  assert.equal(merged.find((item) => item.host === 'ningawy.vercel.app').dynamic, true);
  assert.ok(merged.some((item) => item.id === 'project-p-new'));
});

test('website built-in edits and new sites.js entries feed the same catalog', () => {
  const websiteSites = readWebsiteBuiltins();
  assert.equal(websiteSites.length, 11, 'the existing Pixelio portfolio view is readable by the server');
  const base = [{
    id: 'site-old', url: 'https://old.example.com/', host: 'old.example.com', title: 'Old', titleAr: 'قديم',
    description: 'Old description', descriptionAr: 'وصف قديم', accent: '#0f766e', category: 'Website', categoryAr: 'موقع', repo: 'old-repo', repoUrl: 'https://github.com/y5747m-gif/old-repo',
  }];
  const merged = mergeWebsiteSites(base, [
    { id: 'site-old', url: 'https://old.example.com/', title: 'Edited on Pixelio', titleAr: 'محرر على بيكسل(io)', description: 'New', descriptionAr: 'جديد' },
    { id: 'site-new', url: 'https://new.example.com/', title: 'New website', titleAr: 'موقع جديد', description: 'Added', descriptionAr: 'مضاف' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((item) => item.id === 'site-old').title, 'Edited on Pixelio');
  assert.equal(merged.find((item) => item.id === 'site-old').repo, 'old-repo', 'repository metadata is not lost');
  assert.ok(merged.some((item) => item.id === 'site-new' && item.builtin));
});

test('hidden built-in sites and hidden projects follow the website visibility rules', () => {
  const base = readBaseCatalog().items;
  const hidden = mergeCatalog(base, [], { site: { 'hidden.sites': JSON.stringify(['site-khallesa']) } });
  assert.equal(hidden.length, base.length - 1);
  assert.ok(!hidden.some((item) => item.id === 'site-khallesa'));
  const invisible = mergeCatalog(base, [{ id: 'p-hidden', url: 'https://hidden.example.com/', title: 'Hidden', visible: false }]);
  assert.equal(invisible.length, base.length);
});

test('the live payload has a stable revision and tolerates storage failures', async () => {
  const payload = await getStorePayload({
    listProjects: () => [{ id: 'p-api', url: 'https://api-added.example.com/', title: 'API Added', visible: true }],
    getContent: () => ({ site: {} }),
  });
  assert.equal(payload.ok, true);
  assert.equal(payload.count, readBaseCatalog().items.length + 1);
  assert.ok(payload.items.some((item) => item.id === 'project-p-api'));
  assert.match(payload.revision, /^[a-f0-9]{16}$/);
  const fallback = await getStorePayload({ listProjects: () => { throw new Error('offline'); }, getContent: () => { throw new Error('offline'); } });
  assert.equal(fallback.count, readBaseCatalog().items.length);
});

test('the installable app shell, fonts and download controls are present', () => {
  const html = read('public/store/index.html');
  const manifest = JSON.parse(read('public/store/manifest.webmanifest'));
  const worker = read('public/store/sw.js');
  assert.match(html, /data-download-store/);
  assert.match(html, /Astor-Tanzeef\.apk/);
  assert.ok(fs.existsSync(path.join(root, 'public', 'Astor-Tanzeef.apk')));
  assert.match(html, /manifest\.webmanifest/);
  assert.match(html, /Tajawal/);
  assert.match(html, /Space\+Grotesk/);
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/store/');
  assert.ok(manifest.icons.length >= 2);
  for (const icon of manifest.icons) assert.ok(fs.existsSync(path.join(root, 'public', icon.src)), icon.src);
  assert.match(worker, /\/api\/store/);
  assert.match(worker, /networkFirst/);
});
