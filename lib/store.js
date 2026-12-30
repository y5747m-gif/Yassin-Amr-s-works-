'use strict';

/**
 * Astor Tanzeef catalog services.
 *
 * The static file in public/store/catalog.json is the offline/source catalog.
 * Pixelio's built-in sites.js list and its published projects are overlaid on it
 * for every API request: adding, editing, hiding or removing work on Pixelio
 * therefore changes the same catalog that an installed store app or an APK
 * WebView loads.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const CATALOG_PATH = path.join(__dirname, '..', 'public', 'store', 'catalog.json');
const WEBSITE_SITES_PATH = path.join(__dirname, '..', 'public', 'js', 'views', 'sites.js');

function text(value, fallback = '') {
  const result = String(value ?? '').trim();
  return result || fallback;
}

function safeUrl(value) {
  try {
    const url = new URL(String(value || '').trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname || !url.hostname.includes('.')) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Catalog identity is intentionally host-based for normal web apps: two
 * Vercel deployments that happen to use different paths are still one app.
 * Source repositories and Replit projects keep their path because github.com
 * and replit.com host many unrelated projects on one hostname.
 */
function catalogKey(rawUrl) {
  try {
    const url = new URL(String(rawUrl || '').trim());
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'github.com' || host === 'replit.com') {
      return `${host}${url.pathname.replace(/\/+$/, '')}${url.search}`.toLowerCase();
    }
    return host;
  } catch {
    return String(rawUrl || '').trim().toLowerCase();
  }
}

function hostOf(rawUrl, fallback = '') {
  try {
    return new URL(String(rawUrl || '')).hostname.replace(/^www\./, '');
  } catch {
    return text(fallback);
  }
}

const CATEGORY_AR = {
  website: 'موقع', ai: 'ذكاء اصطناعي', learning: 'تعليم', games: 'ألعاب',
  media: 'وسائط', stores: 'متاجر', productivity: 'إنتاجية', studio: 'استوديو',
  utility: 'أدوات', source: 'كود المصدر',
};

function categoryArFor(category, fallback = '') {
  const value = text(category);
  return CATEGORY_AR[value.toLowerCase()] || fallback || value;
}

function titleFor(item, lang = 'en') {
  if (lang === 'ar') return text(item && item.titleAr, text(item && item.title, item && item.host));
  return text(item && item.title, text(item && item.titleAr, item && item.host));
}

function sortItems(items, lang = 'en') {
  const collator = new Intl.Collator(lang === 'ar' ? 'ar' : 'en', {
    numeric: true,
    sensitivity: 'base',
  });
  return [...items].sort((a, b) => {
    const byTitle = collator.compare(titleFor(a, lang), titleFor(b, lang));
    if (byTitle) return byTitle;
    const byEnglish = collator.compare(titleFor(a, 'en'), titleFor(b, 'en'));
    return byEnglish || String(a.id || '').localeCompare(String(b.id || ''));
  });
}

function readBaseCatalog(filePath = CATALOG_PATH) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const items = Array.isArray(parsed) ? parsed : parsed.items;
  if (!Array.isArray(items)) throw new Error('Invalid Astor Tanzeef catalog');
  return {
    name: parsed.name || 'Astor Tanzeef',
    nameAr: parsed.nameAr || 'استور تنظيف',
    owner: parsed.owner || 'y5747m-gif',
    repositoryCount: Number(parsed.repositoryCount) || 26,
    items: items.filter((item) => item && safeUrl(item.url)),
  };
}

/**
 * Pixelio's original portfolio is a plain browser data view. Read that trusted
 * repository file in an isolated VM so edits to sites.js are also live catalog
 * input, rather than requiring a second manual catalog update.
 */
function readWebsiteBuiltins(filePath = WEBSITE_SITES_PATH) {
  try {
    const sandbox = { window: {} };
    vm.createContext(sandbox);
    vm.runInContext(fs.readFileSync(filePath, 'utf8'), sandbox, { timeout: 1000, filename: filePath });
    const list = sandbox.window.PixelioViews && sandbox.window.PixelioViews.builtinSites;
    return Array.isArray(list) ? list : [];
  } catch {
    // The static catalog remains available if an optional website view is bad.
    return [];
  }
}

function websiteItem(site, base = null) {
  const url = safeUrl(site && site.url);
  if (!url) return null;
  const host = text(site.host, base && base.host) || hostOf(url);
  const title = text(site.title, base && base.title) || host || 'Untitled';
  const titleAr = text(site.titleAr, (base && base.titleAr) || title);
  const description = site.description === undefined
    ? (base && base.description) || ''
    : text(site.description, (base && base.description) || '');
  const descriptionAr = site.descriptionAr === undefined
    ? (base && base.descriptionAr) || description
    : text(site.descriptionAr, (base && base.descriptionAr) || description);
  return {
    ...(base || {}),
    ...site,
    id: (base && base.id) || site.id || `site-${catalogKey(url)}`,
    url,
    host,
    title,
    titleAr,
    description,
    descriptionAr,
    image: site.image === undefined ? (base && base.image) || null : site.image || null,
    favicon: site.favicon === undefined ? (base && base.favicon) || null : site.favicon || null,
    accent: /^#[0-9a-f]{6}$/i.test(String(site.accent || '')) ? site.accent : (base && base.accent) || '#0f766e',
    category: (base && base.category) || text(site.tag || site.category, 'Website'),
    categoryAr: (base && base.categoryAr) || categoryArFor(site.categoryAr || site.tag || site.category || 'Website'),
    repo: (base && base.repo) || site.repo || null,
    repoUrl: (base && base.repoUrl) || site.repoUrl || null,
    live: true,
    builtin: true,
  };
}

/** Overlay the website's built-in list on the offline catalog, retaining repo metadata. */
function mergeWebsiteSites(baseItems, websiteSites) {
  const merged = (Array.isArray(baseItems) ? baseItems : []).map((item) => ({ ...item }));
  for (const site of Array.isArray(websiteSites) ? websiteSites : []) {
    if (!site || !safeUrl(site.url)) continue;
    const key = catalogKey(site.url);
    const index = merged.findIndex((item) => catalogKey(item.url) === key);
    if (index >= 0) merged[index] = websiteItem(site, merged[index]);
    else {
      const item = websiteItem(site);
      if (item) merged.push(item);
    }
  }
  return merged;
}

function hiddenIds(content) {
  const siteContent = (content && content.site) || content || {};
  const raw = siteContent['hidden.sites'];
  if (raw === undefined || raw === null || raw === '') return new Set();
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(parsed)) return new Set(parsed.map(String).filter(Boolean));
  } catch { /* accept the old comma-separated representation too */ }
  return new Set(String(raw).split(',').map((value) => value.trim()).filter(Boolean));
}

function projectToItem(project) {
  const url = safeUrl(project.url);
  if (!url) return null;
  const host = text(project.host, hostOf(url));
  const title = text(project.title, host || 'Untitled');
  const titleAr = text(project.titleAr, title);
  const description = text(project.description);
  const descriptionAr = text(project.descriptionAr, description);
  const category = text(project.tag || project.category, 'Website');
  return {
    id: `project-${project.id || catalogKey(url)}`,
    url,
    host,
    title,
    titleAr,
    description,
    descriptionAr,
    image: project.image || null,
    favicon: project.favicon || null,
    accent: '#0f766e',
    category,
    categoryAr: categoryArFor(category),
    repo: null,
    repoUrl: null,
    live: true,
    dynamic: true,
    sourceId: project.id || null,
    updatedAt: project.updatedAt || project.updated_at || project.addedAt || null,
  };
}

function overlayProject(base, project) {
  const url = safeUrl(project.url) || base.url;
  const title = text(project.title, base.title || base.host);
  const titleAr = text(project.titleAr, base.titleAr || title);
  const description = project.description === undefined || project.description === null
    ? base.description || ''
    : text(project.description, base.description || '');
  const descriptionAr = project.descriptionAr === undefined || project.descriptionAr === null
    ? base.descriptionAr || description
    : text(project.descriptionAr, base.descriptionAr || description);
  const category = text(project.tag || project.category, base.category || 'Website');
  return {
    ...base,
    url,
    host: text(project.host, base.host || hostOf(url)),
    title,
    titleAr,
    description,
    descriptionAr,
    image: project.image === undefined ? base.image || null : project.image || null,
    favicon: project.favicon === undefined ? base.favicon || null : project.favicon || null,
    category,
    categoryAr: base.category === category
      ? (base.categoryAr || categoryArFor(category))
      : categoryArFor(category, base.categoryAr),
    live: true,
    dynamic: true,
    sourceId: project.id || null,
    updatedAt: project.updatedAt || project.updated_at || base.updatedAt || null,
  };
}

/**
 * Merge static and live records without mutating either input.
 * A published project with the same host replaces its static twin, just as it
 * does in Pixelio's portfolio. Hidden built-in ids are honoured unless an
 * owner-published project has adopted that link.
 */
function mergeCatalog(baseItems, projects = [], content = {}) {
  const base = Array.isArray(baseItems) ? baseItems : [];
  const liveProjects = (Array.isArray(projects) ? projects : [])
    .filter((project) => project && project.visible !== false && safeUrl(project.url));
  const hidden = hiddenIds(content);
  // Track project objects rather than ids so imported/legacy rows without an id
  // cannot accidentally suppress one another.
  const used = new Set();
  const merged = [];

  for (const original of base) {
    const key = catalogKey(original.url);
    const match = liveProjects.find((project) => catalogKey(project.url) === key);
    if (match) {
      used.add(match);
      merged.push(overlayProject(original, match));
    } else if (!hidden.has(original.id)) {
      merged.push({ ...original });
    }
  }

  for (const project of liveProjects) {
    if (used.has(project)) continue;
    const item = projectToItem(project);
    if (item) merged.push(item);
  }

  return sortItems(merged, 'en');
}

function revisionFor(items) {
  return crypto.createHash('sha256').update(JSON.stringify(items)).digest('hex').slice(0, 16);
}

/** Build the public, cache-friendly payload used by the browser and APK WebView. */
async function getStorePayload(db, options = {}) {
  const base = readBaseCatalog(options.catalogPath || CATALOG_PATH);
  const websiteSites = Array.isArray(options.websiteSites)
    ? options.websiteSites
    : options.websiteSites === false
      ? []
      : readWebsiteBuiltins(options.websiteSitesPath || WEBSITE_SITES_PATH);
  const baseWithWebsite = mergeWebsiteSites(base.items, websiteSites);
  const [projectsResult, contentResult] = await Promise.all([
    db && typeof db.listProjects === 'function'
      ? Promise.resolve().then(() => db.listProjects()).catch(() => [])
      : Promise.resolve([]),
    db && typeof db.getContent === 'function'
      ? Promise.resolve().then(() => db.getContent()).catch(() => ({}))
      : Promise.resolve({}),
  ]);
  const projects = Array.isArray(projectsResult) ? projectsResult : [];
  const items = mergeCatalog(baseWithWebsite, projects, contentResult || {});
  return {
    ok: true,
    name: base.name,
    nameAr: base.nameAr,
    owner: base.owner,
    repositoryCount: base.repositoryCount,
    count: items.length,
    items,
    revision: revisionFor(items),
    fetchedAt: new Date().toISOString(),
  };
}

module.exports = {
  CATALOG_PATH,
  WEBSITE_SITES_PATH,
  catalogKey,
  categoryArFor,
  getStorePayload,
  hiddenIds,
  hostOf,
  mergeCatalog,
  mergeWebsiteSites,
  projectToItem,
  readBaseCatalog,
  readWebsiteBuiltins,
  websiteItem,
  revisionFor,
  safeUrl,
  sortItems,
  titleFor,
};
