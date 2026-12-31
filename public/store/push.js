/* ASO Store device update alerts: browser Web Push + native Android bridge. */
(function () {
  'use strict';

  const PRODUCTION_ORIGIN = 'https://yassin-amr-s-works.vercel.app';
  const OPT_OUT_KEY = 'aso-store-push-opt-out';
  const nativeBridge = window.AsoNative && typeof window.AsoNative.enableNotifications === 'function'
    ? window.AsoNative
    : null;
  const state = {
    lang: 'en',
    supported: false,
    enabled: false,
    permission: 'default',
    busy: false,
    message: '',
  };
  let initialized = false;

  function emit() {
    window.dispatchEvent(new CustomEvent('aso-push-change', { detail: { ...state } }));
  }

  function setState(patch) {
    Object.assign(state, patch);
    emit();
  }

  function apiUrl(path) {
    return nativeBridge ? `${PRODUCTION_ORIGIN}${path}` : path;
  }

  function optedOut() {
    try { return window.localStorage.getItem(OPT_OUT_KEY) === '1'; } catch { return false; }
  }

  function setOptedOut(value) {
    try {
      if (value) window.localStorage.setItem(OPT_OUT_KEY, '1');
      else window.localStorage.removeItem(OPT_OUT_KEY);
    } catch { /* storage can be blocked; the current session still works */ }
  }

  function browserSupported() {
    return !nativeBridge && window.isSecureContext && 'serviceWorker' in navigator &&
      'PushManager' in window && 'Notification' in window;
  }

  function keyToUint8Array(key) {
    const padding = '='.repeat((4 - (key.length % 4)) % 4);
    const base64 = (key + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = window.atob(base64);
    return Uint8Array.from(raw, (character) => character.charCodeAt(0));
  }

  async function readJson(response) {
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) throw new Error(data.error || `http-${response.status}`);
    return data;
  }

  async function getRegistration() {
    if (!('serviceWorker' in navigator)) throw new Error('service-worker-unavailable');
    const registration = await navigator.serviceWorker.register('/store/sw.js', { scope: '/store/' });
    return registration;
  }

  async function saveSubscription(subscription) {
    const json = subscription.toJSON();
    const response = await fetch(apiUrl('/api/push/subscribe'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        endpoint: subscription.endpoint,
        keys: json.keys,
        lang: state.lang,
      }),
    });
    await readJson(response);
  }

  async function removeSubscription(subscription) {
    if (!subscription) return;
    try {
      const response = await fetch(apiUrl('/api/push/unsubscribe'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ endpoint: subscription.endpoint }),
      });
      await readJson(response);
    } finally {
      await subscription.unsubscribe().catch(() => {});
    }
  }

  async function enableBrowser() {
    if (Notification.permission === 'denied') {
      setState({ enabled: false, permission: 'denied', message: 'denied' });
      return false;
    }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      setState({ enabled: false, permission, message: permission === 'denied' ? 'denied' : 'dismissed' });
      return false;
    }
    const registration = await getRegistration();
    const configResponse = await fetch(apiUrl('/api/push/config'), { cache: 'no-store' });
    const config = await readJson(configResponse);
    if (!config.enabled || !config.publicKey) throw new Error('push-config-unavailable');
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyToUint8Array(config.publicKey),
      });
    }
    try {
      await saveSubscription(subscription);
    } catch (error) {
      await removeSubscription(subscription).catch(() => {});
      throw error;
    }
    setOptedOut(false);
    setState({ supported: true, enabled: true, permission: 'granted', message: 'enabled' });
    return true;
  }

  async function disableBrowser() {
    const registration = await getRegistration();
    const subscription = await registration.pushManager.getSubscription();
    await removeSubscription(subscription).catch(() => {});
    setOptedOut(true);
    setState({ enabled: false, message: 'disabled' });
  }

  async function enableNative() {
    const raw = nativeBridge.enableNotifications();
    let result = {};
    try { result = JSON.parse(raw || '{}'); } catch { /* use the safe default */ }
    if (!result.ok) throw new Error(result.error || 'native-notification-error');
    if (result.pending) {
      setState({ enabled: false, message: 'permission-pending' });
      // Android delivers the permission result asynchronously. Poll the tiny
      // bridge for a bounded period instead of claiming success prematurely.
      for (let attempt = 0; attempt < 24; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        try {
          const status = JSON.parse(nativeBridge.areNotificationsEnabled() || '{}');
          if (status.ok && status.enabled) {
            setState({ supported: true, enabled: true, permission: 'granted', message: 'enabled' });
            return true;
          }
        } catch { /* try again until the bounded wait ends */ }
      }
      setState({ enabled: false, message: 'denied' });
      return false;
    }
    if (!result.enabled) {
      setState({ enabled: false, message: 'denied' });
      return false;
    }
    setState({ supported: true, enabled: true, permission: 'granted', message: 'enabled' });
    return true;
  }

  async function disableNative() {
    const raw = nativeBridge.disableNotifications();
    let result = {};
    try { result = JSON.parse(raw || '{}'); } catch { /* use the safe default */ }
    if (!result.ok) throw new Error(result.error || 'native-notification-error');
    setState({ enabled: false, message: 'disabled' });
    return true;
  }

  async function enable() {
    if (state.busy) return false;
    setState({ busy: true, message: '' });
    try {
      if (nativeBridge) return await enableNative();
      if (!browserSupported()) {
        setState({ supported: false, message: 'unsupported' });
        return false;
      }
      return await enableBrowser();
    } catch (error) {
      setState({ enabled: false, message: error && error.message === 'push-config-unavailable' ? 'config-unavailable' : 'error' });
      return false;
    } finally {
      setState({ busy: false });
    }
  }

  async function disable() {
    if (state.busy) return false;
    setState({ busy: true, message: '' });
    try {
      if (nativeBridge) return await disableNative();
      if (!browserSupported()) {
        setState({ enabled: false, message: 'unsupported' });
        return false;
      }
      return await disableBrowser();
    } catch (error) {
      setState({ enabled: false, message: 'error' });
      return false;
    } finally {
      setState({ busy: false });
    }
  }

  async function syncBrowser() {
    if (!browserSupported() || Notification.permission !== 'granted') {
      setState({ supported: browserSupported(), permission: Notification.permission, enabled: false });
      return;
    }
    if (optedOut()) {
      setState({ supported: true, enabled: false, permission: 'granted', message: 'disabled' });
      return;
    }
    try {
      const registration = await getRegistration();
      const configResponse = await fetch(apiUrl('/api/push/config'), { cache: 'no-store' });
      const config = await readJson(configResponse);
      if (!config.enabled || !config.publicKey) {
        setState({ supported: true, enabled: false, message: 'config-unavailable' });
        return;
      }
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyToUint8Array(config.publicKey),
        });
      }
      await saveSubscription(subscription);
      setState({ supported: true, enabled: true, permission: 'granted', message: 'enabled' });
    } catch (error) {
      setState({ supported: true, enabled: false, message: 'error' });
    }
  }

  async function init(options = {}) {
    state.lang = options.lang === 'ar' ? 'ar' : 'en';
    if (initialized) return;
    initialized = true;
    if (nativeBridge) {
      setState({ supported: true, enabled: false, permission: 'default' });
      try {
        const raw = nativeBridge.areNotificationsEnabled();
        const result = JSON.parse(raw || '{}');
        if (result.ok && result.enabled) setState({ enabled: true, permission: 'granted', message: 'enabled' });
      } catch { /* the button can still request permission */ }
      return;
    }
    const supported = browserSupported();
    setState({
      supported,
      permission: supported ? Notification.permission : 'unsupported',
      message: supported ? '' : 'unsupported',
    });
    if (supported && Notification.permission === 'granted') await syncBrowser();
  }

  async function toggle() {
    return state.enabled ? disable() : enable();
  }

  async function setLanguage(lang) {
    state.lang = lang === 'ar' ? 'ar' : 'en';
    if (!state.enabled || nativeBridge || !browserSupported()) return;
    try {
      const registration = await getRegistration();
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) await saveSubscription(subscription);
    } catch { /* the next update will use the saved language */ }
  }

  window.ASOPush = {
    init,
    toggle,
    setLanguage,
    getState: () => ({ ...state }),
  };
}());
