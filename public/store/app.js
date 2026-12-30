/* Astor Tanzeef — bilingual, sortable, live-synced storefront. */
(function () {
  'use strict';

  const STRINGS = {
    en: {
      'access.skip': 'Skip to the apps',
      'brand.name': 'Astor Tanzeef',
      'brand.tagline': 'Yassin Amr · Digital works',
      'nav.pixelio': 'Pixelio',
      'nav.apps': 'All apps',
      'download.short': 'Install',
      'download.full': 'Download / Install the store',
      'download.apk': 'Download APK',
      'download.apkFull': 'Download Android APK',
      'download.pwa': 'Install as PWA',
      'hero.eyebrow': 'A cleaner home for every creation',
      'hero.title': 'Astor Tanzeef',
      'hero.subtitle': 'All the apps and websites I have made, organised in one simple place — sorted A to Z, in Arabic and English.',
      'hero.browse': 'Explore the apps',
      'sync.live': 'Live catalog · updates automatically',
      'sync.updating': 'Checking for new apps…',
      'sync.offline': 'Showing the saved catalog · reconnect to sync',
      'catalog.kicker': 'THE COMPLETE COLLECTION',
      'catalog.title': 'Every app, in alphabetical order',
      'catalog.sorted': 'Sorted A → Z',
      'search.placeholder': 'Search apps…',
      'empty.title': 'No apps found',
      'empty.subtitle': 'Try another search or choose a different category.',
      'empty.clear': 'Clear filters',
      'sync.kicker': 'ONE CATALOG · EVERY SCREEN',
      'sync.title': 'New on the website? It is here too.',
      'sync.subtitle': 'The store reads the same live catalog as Pixelio. New projects appear here automatically, including in the phone app.',
      'sync.step1.title': 'Publish on Pixelio',
      'sync.step1.text': 'Add a project link from the owner panel.',
      'sync.step2.title': 'Catalog refreshes',
      'sync.step2.text': 'The live API merges it without duplicates.',
      'sync.step3.title': 'Phone stays current',
      'sync.step3.text': 'Open the installed app to fetch the newest list.',
      'footer.text': 'Made with care by Yassin Amr · Egypt',
      'footer.pixelio': 'Visit Pixelio Studio ↗',
      'install.title': 'Take the store with you',
      'install.subtitle': 'Install Astor Tanzeef as an app on your phone. It will keep using this live catalog.',
      'install.step1': 'Open this page in Chrome or Safari.',
      'install.step2': 'Choose Install app or Add to Home Screen.',
      'install.step3': 'Open Astor Tanzeef from your home screen.',
      'install.note': 'Download the Android APK above for the native phone app, or use your browser’s Install app option for the PWA. Both use the same live catalog.',
      'install.try': 'Try install again',
      'install.close': 'Close',
      'install.already': 'Astor Tanzeef is already installed. Open it from your home screen.',
      'install.nativeAlready': 'ASO Store is already installed. Open it from your home screen.',
      'install.success': 'Astor Tanzeef was installed.',
      'install.cancelled': 'Installation was cancelled. You can try again any time.',
      'card.open': 'Open app',
      'card.repository': 'View repository',
      'card.code': 'Code',
      'card.related': 'Live demo ↗',
      'card.noDescription': 'Open the project to discover more.',
      'count.apps': '{n} apps',
      'count.one': '1 app',
      'catalog.repositories': '{n} repositories',
      'toast.loadError': 'Could not refresh the catalog. The saved list is still available.',
    },
    ar: {
      'access.skip': 'انتقل إلى التطبيقات',
      'brand.name': 'استور تنظيف',
      'brand.tagline': 'ياسين عمرو · أعمال رقمية',
      'nav.pixelio': 'بيكسل(io)',
      'nav.apps': 'كل التطبيقات',
      'download.short': 'تثبيت',
      'download.full': 'تحميل / تثبيت المتجر',
      'download.apk': 'تنزيل APK',
      'download.apkFull': 'تحميل تطبيق أندرويد APK',
      'download.pwa': 'تثبيت كتطبيق ويب',
      'hero.eyebrow': 'مكان أنظف لكل إبداعاتك',
      'hero.title': 'استور تنظيف',
      'hero.subtitle': 'كل التطبيقات والمواقع التي صنعتها في مكان واحد بسيط — مرتبة أبجدياً، بالعربية والإنجليزية.',
      'hero.browse': 'استكشف التطبيقات',
      'sync.live': 'كاتالوج حي · تحديث تلقائي',
      'sync.updating': 'نبحث عن تطبيقات جديدة…',
      'sync.offline': 'تعرض النسخة المحفوظة · اتصل بالإنترنت للمزامنة',
      'catalog.kicker': 'المجموعة الكاملة',
      'catalog.title': 'كل التطبيقات، مرتبة أبجدياً',
      'catalog.sorted': 'مرتبة أ → ي',
      'search.placeholder': 'ابحث عن تطبيق…',
      'empty.title': 'لم نجد تطبيقات',
      'empty.subtitle': 'جرّب بحثاً آخر أو اختر تصنيفاً مختلفاً.',
      'empty.clear': 'مسح عوامل التصفية',
      'sync.kicker': 'كاتالوج واحد · كل الشاشات',
      'sync.title': 'أضفت تطبيقاً على الموقع؟ سيظهر هنا أيضاً.',
      'sync.subtitle': 'يقرأ المتجر نفس كاتالوج Pixelio الحي. تظهر المشاريع الجديدة تلقائياً، بما فيها تطبيق الهاتف.',
      'sync.step1.title': 'انشر على Pixelio',
      'sync.step1.text': 'أضف رابط مشروع من لوحة المالك.',
      'sync.step2.title': 'يتحدث الكاتالوج',
      'sync.step2.text': 'يتكامل معه الـ API تلقائياً بدون تكرار.',
      'sync.step3.title': 'هاتفك يبقى محدثاً',
      'sync.step3.text': 'افتح التطبيق المثبت للحصول على أحدث قائمة.',
      'footer.text': 'صُنع بعناية بواسطة ياسين عمرو · مصر',
      'footer.pixelio': 'زر Pixelio Studio ↗',
      'install.title': 'خُذ المتجر معك',
      'install.subtitle': 'ثبّت استور تنظيف كتطبيق على هاتفك. وسيستمر في استخدام نفس الكاتالوج الحي.',
      'install.step1': 'افتح هذه الصفحة في Chrome أو Safari.',
      'install.step2': 'اختر تثبيت التطبيق أو إضافة إلى الشاشة الرئيسية.',
      'install.step3': 'افتح استور تنظيف من شاشتك الرئيسية.',
      'install.note': 'نزّل ملف APK أعلاه لتطبيق الهاتف الأصلي، أو استخدم خيار تثبيت التطبيق في المتصفح لتثبيت PWA. كلاهما يستخدم نفس الكاتالوج الحي.',
      'install.try': 'حاول التثبيت مرة أخرى',
      'install.close': 'إغلاق',
      'install.already': 'استور تنظيف مثبت بالفعل. افتحه من الشاشة الرئيسية.',
      'install.nativeAlready': 'تطبيق ASO Store مثبت بالفعل. افتحه من الشاشة الرئيسية.',
      'install.success': 'تم تثبيت استور تنظيف.',
      'install.cancelled': 'تم إلغاء التثبيت. يمكنك المحاولة مرة أخرى في أي وقت.',
      'card.open': 'افتح التطبيق',
      'card.repository': 'افتح المستودع',
      'card.code': 'الكود',
      'card.related': 'المعاينة الحية ↗',
      'card.noDescription': 'افتح المشروع لاكتشاف المزيد.',
      'count.apps': '{n} تطبيق',
      'count.one': 'تطبيق واحد',
      'catalog.repositories': '{n} مستودع',
      'toast.loadError': 'تعذر تحديث الكاتالوج. القائمة المحفوظة ما زالت متاحة.',
    },
  };

  // In the APK the HTML is bundled under file:///android_asset. The native
  // bridge performs the HTTPS request, avoiding browser CORS restrictions.
  const IS_FILE = window.location.protocol === 'file:';
  const NATIVE_BRIDGE = window.AstorNative && typeof window.AstorNative.getCatalog === 'function'
    ? window.AstorNative
    : null;
  const PRODUCTION_ORIGIN = 'https://yassin-amr-s-works.vercel.app';
  const LIVE_CATALOG_URL = NATIVE_BRIDGE ? `${PRODUCTION_ORIGIN}/api/store` : '/api/store';
  const FALLBACK_CATALOG_URL = IS_FILE ? 'catalog.json' : '/store/catalog.json';

  const state = {
    lang: document.documentElement.lang === 'ar' ? 'ar' : 'en',
    items: [],
    category: 'all',
    query: '',
    revision: '',
    repositoryCount: 26,
    loading: false,
    offline: false,
    deferredPrompt: null,
    toastTimer: null,
  };

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const grid = $('#store-grid');
  const filters = $('#category-filters');
  const search = $('#store-search');
  const dialog = $('#install-dialog');
  const toast = $('#store-toast');

  function t(key) {
    return (STRINGS[state.lang] && STRINGS[state.lang][key]) || STRINGS.en[key] || key;
  }

  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character]);
  }

  function safeUrl(value) {
    const raw = String(value || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/') && !raw.startsWith('//')) return raw;
    try {
      const url = new URL(raw);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch { return ''; }
  }

  function safeColor(value) {
    return /^#[0-9a-f]{6}$/i.test(String(value || '')) ? value : '#0f766e';
  }

  function titleOf(item) {
    return state.lang === 'ar'
      ? (item.titleAr || item.title || item.host || '')
      : (item.title || item.titleAr || item.host || '');
  }

  function descriptionOf(item) {
    const description = state.lang === 'ar'
      ? (item.descriptionAr || item.description || '')
      : (item.description || item.descriptionAr || '');
    return description || t('card.noDescription');
  }

  function categoryOf(item) {
    return state.lang === 'ar' ? (item.categoryAr || item.category || 'Website') : (item.category || 'Website');
  }

  function countLabel(number) {
    if (number === 1) return t('count.one');
    return t('count.apps').replace('{n}', String(number));
  }

  function collator() {
    return new Intl.Collator(state.lang === 'ar' ? 'ar' : 'en', { numeric: true, sensitivity: 'base' });
  }

  function sortedItems(items) {
    const compare = collator();
    return [...items].sort((a, b) => compare.compare(titleOf(a), titleOf(b)) || String(a.id).localeCompare(String(b.id)));
  }

  function visibleItems() {
    const query = state.query.trim().toLocaleLowerCase(state.lang === 'ar' ? 'ar' : 'en');
    const filtered = state.items.filter((item) => {
      if (state.category !== 'all' && String(item.category) !== state.category) return false;
      if (!query) return true;
      return [item.title, item.titleAr, item.description, item.descriptionAr, item.host, item.repo, item.category, item.categoryAr]
        .filter(Boolean).join(' ').toLocaleLowerCase(state.lang === 'ar' ? 'ar' : 'en').includes(query);
    });
    return sortedItems(filtered);
  }

  function applyLanguage(lang, persist = true) {
    state.lang = lang === 'ar' ? 'ar' : 'en';
    const root = document.documentElement;
    root.lang = state.lang;
    root.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    if (persist) {
      try {
        localStorage.setItem('astor-lang', state.lang);
        // Keep the language choice consistent when returning to Pixelio.
        localStorage.setItem('twe-lang', state.lang);
      } catch { /* storage can be blocked */ }
    }
    document.title = state.lang === 'ar' ? 'استور تنظيف · Astor Tanzeef' : 'Astor Tanzeef · استور تنظيف';
    $$('[data-i18n]').forEach((element) => { element.textContent = t(element.dataset.i18n); });
    $$('[data-i18n-ph]').forEach((element) => { element.placeholder = t(element.dataset.i18nPh); });
    $$('[data-lang]').forEach((button) => button.classList.toggle('active', button.dataset.lang === state.lang));
    $('#install-close').setAttribute('aria-label', t('install.close'));
    renderCategories();
    renderGrid();
  }

  function renderCategories() {
    if (!filters) return;
    const categories = new Map();
    state.items.forEach((item) => {
      const key = String(item.category || 'Website');
      if (!categories.has(key)) categories.set(key, categoryOf(item));
    });
    const chips = [{ key: 'all', label: state.lang === 'ar' ? 'الكل' : 'All apps' }];
    [...categories.entries()].sort((a, b) => collator().compare(a[1], b[1])).forEach(([key, label]) => chips.push({ key, label }));
    filters.innerHTML = chips.map((chip) => `<button type="button" class="filter-chip${state.category === chip.key ? ' active' : ''}" data-category="${esc(chip.key)}" aria-pressed="${state.category === chip.key}">${esc(chip.label)}</button>`).join('');
  }

  function cardTemplate(item, index) {
    const title = titleOf(item) || item.host || 'App';
    const url = safeUrl(item.url);
    const image = safeUrl(item.image);
    const favicon = safeUrl(item.favicon);
    const repoUrl = safeUrl(item.repoUrl);
    const relatedUrl = safeUrl(item.relatedUrl);
    const isSource = item.live === false;
    const initial = Array.from(title)[0] || 'A';
    const showCode = repoUrl && repoUrl !== url;
    const openLabel = isSource ? t('card.repository') : t('card.open');
    return `<article class="app-card" data-id="${esc(item.id)}" style="--accent:${safeColor(item.accent)}">
      <div class="card-visual">
        <div class="card-poster" aria-hidden="true">${esc(initial)}</div>
        ${image ? `<img class="card-preview" src="${esc(image)}" alt="" loading="lazy" data-capture="${item.capture ? 'true' : 'false'}">` : ''}
        ${favicon ? `<img class="card-favicon" src="${esc(favicon)}" alt="" loading="lazy">` : ''}
        <span class="card-number">${String(index + 1).padStart(2, '0')}</span>
      </div>
      <div class="card-body">
        <span class="card-category">${esc(categoryOf(item))}</span>
        <h3 class="card-title"><a href="${esc(url || '#')}" target="_blank" rel="noopener noreferrer">${esc(title)}</a></h3>
        <p class="card-description">${esc(descriptionOf(item))}</p>
        <span class="card-host" dir="ltr">${esc(item.host || '')}</span>
        <div class="card-actions">
          <a class="card-open" href="${esc(url || '#')}" target="_blank" rel="noopener noreferrer"><span>${esc(openLabel)}</span><span aria-hidden="true">↗</span></a>
          ${showCode ? `<a class="card-code" href="${esc(repoUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('card.code'))}</a>` : ''}
        </div>
        ${relatedUrl && relatedUrl !== url ? `<a class="card-related" href="${esc(relatedUrl)}" target="_blank" rel="noopener noreferrer">${esc(t('card.related'))}</a>` : ''}
      </div>
    </article>`;
  }

  function renderGrid() {
    if (!grid) return;
    const items = visibleItems();
    grid.innerHTML = items.map(cardTemplate).join('');
    const empty = $('#store-empty');
    if (empty) empty.hidden = items.length > 0;
    const count = $('#catalog-count');
    if (count) count.textContent = countLabel(items.length);
    const total = $('#app-count');
    if (total) total.textContent = countLabel(state.items.length);
    const repositories = $('#repo-count');
    if (repositories) repositories.textContent = t('catalog.repositories').replace('{n}', String(state.repositoryCount));
    // A broken remote preview — or mShots' small “generating” placeholder —
    // should reveal the designed poster, never a blank or placeholder card.
    $$('img', grid).forEach((image) => image.addEventListener('error', () => { image.hidden = true; }, { once: true }));
    $$('.card-preview[data-capture="true"]', grid).forEach((image) => {
      const guard = () => {
        if (image.naturalWidth < 600 || image.naturalHeight < 600) image.hidden = true;
      };
      image.addEventListener('load', guard, { once: true });
      if (image.complete) guard();
    });
  }

  function updateSyncStatus() {
    const status = $('#sync-status');
    if (!status) return;
    const label = $('span', status);
    if (label) label.textContent = state.loading ? t('sync.updating') : state.offline ? t('sync.offline') : t('sync.live');
    status.classList.toggle('is-offline', state.offline);
  }

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => toast.classList.remove('show'), 4200);
  }

  function normalizePayload(data) {
    if (!data || !Array.isArray(data.items)) throw new Error('invalid-catalog');
    return data;
  }

  async function loadCatalog(options = {}) {
    if (state.loading) return;
    state.loading = true;
    if (!options.silent) updateSyncStatus();
    let payload;
    try {
      if (NATIVE_BRIDGE) {
        const raw = NATIVE_BRIDGE.getCatalog();
        if (!raw) throw new Error('native-catalog-empty');
        payload = normalizePayload(JSON.parse(raw));
      } else {
        const response = await fetch(LIVE_CATALOG_URL, { cache: 'no-store', headers: { Accept: 'application/json' } });
        if (!response.ok) throw new Error(`api-${response.status}`);
        payload = normalizePayload(await response.json());
      }
      state.offline = false;
    } catch (apiError) {
      // The static file is an offline fallback and also makes the store usable
      // when a serverless API is briefly unavailable.
      try {
        if (NATIVE_BRIDGE && typeof NATIVE_BRIDGE.getFallbackCatalog === 'function') {
          // WebView file: pages cannot reliably fetch sibling files. Read the
          // bundled JSON through Android instead, so offline mode is real.
          const raw = NATIVE_BRIDGE.getFallbackCatalog();
          if (!raw) throw new Error('native-fallback-empty');
          payload = normalizePayload(JSON.parse(raw));
        } else {
          const response = await fetch(FALLBACK_CATALOG_URL, { cache: 'no-store' });
          if (!response.ok) throw new Error(`fallback-${response.status}`);
          payload = normalizePayload(await response.json());
        }
        state.offline = true;
      } catch (fallbackError) {
        state.offline = true;
        updateSyncStatus();
        if (!state.items.length) showToast(t('toast.loadError'));
        state.loading = false;
        return;
      }
    }
    state.items = payload.items;
    state.revision = payload.revision || '';
    state.repositoryCount = Number(payload.repositoryCount) || state.repositoryCount;
    // Keep a selected category only while it still exists in the new catalog.
    if (state.category !== 'all' && !state.items.some((item) => String(item.category) === state.category)) state.category = 'all';
    renderCategories();
    renderGrid();
    updateSyncStatus();
    state.loading = false;
  }

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
  }

  function openInstallDialog() {
    if (!dialog) return;
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function closeInstallDialog() {
    if (!dialog) return;
    if (typeof dialog.close === 'function' && dialog.open) dialog.close();
    else dialog.removeAttribute('open');
  }

  async function requestInstall() {
    if (NATIVE_BRIDGE) {
      showToast(t('install.nativeAlready'));
      return;
    }
    if (state.deferredPrompt) {
      const prompt = state.deferredPrompt;
      state.deferredPrompt = null;
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        showToast(choice && choice.outcome === 'accepted' ? t('install.success') : t('install.cancelled'));
      } catch { openInstallDialog(); }
      return;
    }
    if (isStandalone()) {
      showToast(t('install.already'));
      return;
    }
    openInstallDialog();
  }

  function registerServiceWorker() {
    if (IS_FILE || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/store/sw.js', { scope: '/store/' }).catch(() => {
      // The online store still works when service workers are blocked.
    });
  }

  function bindEvents() {
    $$('[data-lang]').forEach((button) => button.addEventListener('click', () => applyLanguage(button.dataset.lang)));
    document.addEventListener('click', (event) => {
      const button = event.target.closest && event.target.closest('[data-download-store]');
      if (button) requestInstall();
    });
    if (filters) filters.addEventListener('click', (event) => {
      const chip = event.target.closest && event.target.closest('[data-category]');
      if (!chip) return;
      state.category = chip.dataset.category;
      renderCategories();
      renderGrid();
    });
    if (search) search.addEventListener('input', () => { state.query = search.value; renderGrid(); });
    const clear = $('#clear-filters');
    if (clear) clear.addEventListener('click', () => {
      state.category = 'all';
      state.query = '';
      if (search) search.value = '';
      renderCategories();
      renderGrid();
    });
    const close = $('#install-close');
    if (close) close.addEventListener('click', closeInstallDialog);
    if (dialog) dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeInstallDialog();
    });
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      state.deferredPrompt = event;
    });
    window.addEventListener('appinstalled', () => {
      state.deferredPrompt = null;
      showToast(t('install.success'));
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) loadCatalog({ silent: true });
    });
    window.addEventListener('focus', () => loadCatalog({ silent: true }));
    window.addEventListener('storage', (event) => {
      if ((event.key === 'astor-lang' || event.key === 'twe-lang') && (event.newValue === 'ar' || event.newValue === 'en')) {
        applyLanguage(event.newValue, false);
      }
    });
  }

  function init() {
    bindEvents();
    applyLanguage(state.lang, false);
    registerServiceWorker();
    loadCatalog();
    // A phone app opened later always gets a fresh read; the API is no-store.
    setInterval(() => { if (!document.hidden) loadCatalog({ silent: true }); }, 30000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}());
