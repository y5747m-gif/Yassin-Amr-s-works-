'use strict';

/**
 * The public ASO Store collection is deliberately closed. Keep the server-side
 * allowlist here as well as in the offline JSON so a Pixelio project can never
 * add, hide, or redirect one of these three apps into another destination.
 */
const ALLOWED_APPS = Object.freeze([
  Object.freeze({
    id: 'site-aso-ai',
    url: 'https://t-m-d-ai.vercel.app/',
    host: 't-m-d-ai.vercel.app',
    title: 'Aso AI',
    titleAr: 'Aso AI — المساعد الذكي',
    description: 'An Arabic AI assistant for chat, documents, images and everyday tasks.',
    descriptionAr: 'مساعد ذكاء اصطناعي عربي للمحادثة والملفات والصور والمهام اليومية.',
    accent: '#6366f1',
    category: 'AI',
    categoryAr: 'ذكاء اصطناعي',
    repo: 'T.M.D---AI',
    repoUrl: 'https://github.com/y5747m-gif/T.M.D---AI',
  }),
  Object.freeze({
    id: 'site-sound-aso',
    url: 'https://nova-os-topaz-rho.vercel.app/',
    host: 'nova-os-topaz-rho.vercel.app',
    title: 'sound ASO',
    titleAr: 'sound ASO — مشغل موسيقى',
    description: 'A music player with local audio tools and optional music separation.',
    descriptionAr: 'مشغل موسيقى مع أدوات صوتية محلية وإمكانية فصل الموسيقى اختياريًا.',
    accent: '#7c3aed',
    category: 'Media',
    categoryAr: 'وسائط',
    repo: 'Nova-os',
    repoUrl: 'https://github.com/y5747m-gif/Nova-os',
  }),
  Object.freeze({
    id: 'site-hatsally',
    url: 'https://muslim-wa-bas-ai-assistant-1.vercel.app/',
    host: 'muslim-wa-bas-ai-assistant-1.vercel.app',
    title: 'HatSally — هتصلي يعني هتصلي',
    titleAr: 'هتصلي يعني هتصلي — منبه الفجر الذكي',
    description: 'A prayer alarm that installs like a native app and works offline.',
    descriptionAr: 'منبه صلاة يُثبَّت كتطبيق أصلي ويعمل بدون إنترنت.',
    accent: '#10b981',
    category: 'Utility',
    categoryAr: 'أدوات',
    repo: 'moslm-we-bas-',
    repoUrl: 'https://github.com/y5747m-gif/moslm-we-bas-',
  }),
]);

const ALLOWED_HOSTS = new Set(ALLOWED_APPS.map((app) => app.host));

function parseHttpUrl(raw) {
  try {
    const url = new URL(String(raw || '').trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname || url.username || url.password) return null;
    if (url.port && url.port !== (url.protocol === 'https:' ? '443' : '80')) return null;
    if ((url.protocol === 'https:' && url.port === '80') || (url.protocol === 'http:' && url.port === '443')) return null;
    return url;
  } catch {
    return null;
  }
}

function allowedAppForUrl(raw) {
  const url = parseHttpUrl(raw);
  if (!url || url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) return null;
  const host = url.hostname.toLowerCase();
  return ALLOWED_APPS.find((app) => app.host === host) || null;
}

function isAllowedAppUrl(raw) {
  return Boolean(allowedAppForUrl(raw));
}

function restrictToAllowed(items) {
  const source = Array.isArray(items) ? items : [];
  return ALLOWED_APPS.map((allowed) => {
    const item = source.find((candidate) => {
      const match = candidate && allowedAppForUrl(candidate.url);
      return match && match.id === allowed.id;
    });
    return {
      ...allowed,
      ...(item || {}),
      id: allowed.id,
      url: allowed.url,
      host: allowed.host,
    };
  });
}

module.exports = {
  ALLOWED_APPS,
  ALLOWED_HOSTS,
  allowedAppForUrl,
  isAllowedAppUrl,
  parseHttpUrl,
  restrictToAllowed,
};
