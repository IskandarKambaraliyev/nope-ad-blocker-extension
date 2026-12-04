// Nope cosmetic controller (runs at document_start in every frame).
//
// cosmetic.css hides ad slots and cookie banners unless <html> carries one of
// the "off" attributes below. This script decides which attributes to set from
// the shared state in chrome.storage, and re-decides whenever it changes, so
// pausing a tab or flipping the master switch takes effect instantly.
// It also applies the per-site "hidden elements" chosen with the picker.

(() => {
  'use strict';
  if (window.__nopeCosmetic) return;
  window.__nopeCosmetic = true;

  const root = document.documentElement;
  if (!root) return;

  const ATTR_OFF = 'data-nope-off';
  const ATTR_GENERIC_OFF = 'data-nope-generic-off';
  const ATTR_COOKIES_OFF = 'data-nope-cookies-off';

  const normalize = (h) => String(h || '').toLowerCase().replace(/^www\./, '');
  const matches = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));

  const frameHost = normalize(location.hostname);
  // The allowlist is keyed on the top-level site, even inside iframes.
  const topHost = (() => {
    try {
      const origins = location.ancestorOrigins;
      if (origins && origins.length) return normalize(new URL(origins[origins.length - 1]).hostname);
    } catch {}
    return frameHost;
  })();

  let desired = {};
  let tabId = null;
  let generation = 0;
  let customStyle = null;

  async function getTabId() {
    if (tabId === null) {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'whoami' });
        tabId = res && res.ok ? res.data : -1;
      } catch {
        tabId = -1;
      }
    }
    return tabId;
  }

  function applyAttributes() {
    for (const [name, on] of Object.entries(desired)) {
      if (on && !root.hasAttribute(name)) root.setAttribute(name, '');
      else if (!on && root.hasAttribute(name)) root.removeAttribute(name);
    }
  }

  function validSelector(sel) {
    if (typeof sel !== 'string' || !sel || /[{}]/.test(sel)) return false;
    try {
      document.createDocumentFragment().querySelector(sel);
      return true;
    } catch {
      return false;
    }
  }

  function applyCustom(selectors) {
    const valid = selectors.filter(validSelector);
    if (!valid.length) {
      if (customStyle) customStyle.remove();
      customStyle = null;
      return;
    }
    if (!customStyle) customStyle = document.createElement('style');
    customStyle.textContent = `${valid.join(',\n')} { display: none !important; }`;
    if (!customStyle.isConnected) (document.head || root).appendChild(customStyle);
  }

  async function refresh() {
    const gen = ++generation;
    let local;
    let session = {};
    try {
      local = await chrome.storage.local.get(['enabled', 'allowlist', 'cosmetic', 'customRules']);
      session = await chrome.storage.session.get('pausedTabs').catch(() => ({}));
    } catch {
      return; // extension was reloaded; this script is orphaned
    }
    const pausedTabs = Array.isArray(session.pausedTabs) ? session.pausedTabs : [];
    const paused = pausedTabs.length > 0 && pausedTabs.includes(await getTabId());
    if (gen !== generation) return; // a newer refresh is running

    const cosmetic = { generic: true, cookies: true, ...(local.cosmetic || {}) };
    const off = local.enabled === false || matches(topHost, local.allowlist || []) || paused;
    desired = {
      [ATTR_OFF]: off,
      [ATTR_GENERIC_OFF]: !cosmetic.generic,
      [ATTR_COOKIES_OFF]: !cosmetic.cookies,
    };
    applyAttributes();
    applyCustom(off ? [] : (local.customRules || {})[frameHost] || []);
  }

  // Some frameworks rewrite <html> attributes during hydration — put ours back.
  new MutationObserver(applyAttributes).observe(root, {
    attributes: true,
    attributeFilter: [ATTR_OFF, ATTR_GENERIC_OFF, ATTR_COOKIES_OFF],
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      (area === 'local' && (changes.enabled || changes.allowlist || changes.cosmetic || changes.customRules)) ||
      (area === 'session' && changes.pausedTabs)
    ) {
      refresh();
    }
  });

  // Remember what was right-clicked, for the "Hide this element…" menu item.
  document.addEventListener(
    'contextmenu',
    (e) => {
      window.__nopeContextTarget = e.target;
    },
    true,
  );

  refresh();
})();
