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
  const isTop = window.top === window;

  // The allowlist is keyed on the top-level site, even inside iframes. Frames read it from
  // ancestorOrigins; Firefox has none, so there it comes from the background (tabState).
  const knownTopHost = (() => {
    if (isTop) return frameHost;
    try {
      const origins = location.ancestorOrigins;
      if (origins && origins.length) return normalize(new URL(origins[origins.length - 1]).hostname);
    } catch {}
    return null;
  })();

  let desired = {};
  let generation = 0;
  const styles = {};

  // Top-level pages ask once for their site's element hiding from the filter lists. The answer
  // also carries the tab's state (see tabState). Frames keep to the static CSS.
  const siteRules = (() => {
    if (!isTop) return Promise.resolve(null);
    try {
      return chrome.runtime.sendMessage({ type: 'pageCosmetics' }).then(
        (res) => (res && res.ok ? res.data : null),
        () => null,
      );
    } catch {
      return Promise.resolve(null); // extension was reloaded
    }
  })();

  // The tab this page is in, as the background sees it: { tabId, host, paused }. Top-level
  // pages have it from siteRules; a frame asks once, and only when it needs it.
  const NO_TAB = { tabId: -1, host: '', paused: false };
  let frameTab = null;
  function tabState() {
    if (isTop) return siteRules.then((site) => site || NO_TAB);
    frameTab ??= (async () => {
      try {
        const res = await chrome.runtime.sendMessage({ type: 'tabState' });
        return res && res.ok ? res.data : NO_TAB;
      } catch {
        return NO_TAB; // extension was reloaded
      }
    })();
    return frameTab;
  }

  async function topHost() {
    return knownTopHost ?? (normalize((await tabState()).host) || frameHost);
  }

  // Paused tabs are kept in session storage. Chrome and Edge share it with content scripts;
  // Firefox doesn't, so there the background's answer is used (pausing reloads the tab).
  async function isPaused() {
    let pausedTabs;
    try {
      pausedTabs = (await chrome.storage.session.get('pausedTabs')).pausedTabs;
    } catch {
      return (await tabState()).paused;
    }
    if (!Array.isArray(pausedTabs) || !pausedTabs.length) return false;
    return pausedTabs.includes((await tabState()).tabId);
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

  /** One <style> per source; a selector this browser rejects is dropped, not the whole rule. */
  function setStyle(key, selectors) {
    const valid = selectors.filter(validSelector);
    if (!valid.length) {
      if (styles[key]) styles[key].remove();
      delete styles[key];
      return;
    }
    const el = (styles[key] ??= document.createElement('style'));
    el.textContent = `${valid.join(',\n')} { display: none !important; }`;
    if (!el.isConnected) (document.head || root).appendChild(el);
  }

  // The custom selectors in force, to tell which ones were just removed.
  let customShown = [];

  /**
   * Brings back what the visitor un-hid (from the popup or Settings), fading it in: elements
   * of removed selectors, and ones the picker hid inline on this page (marked by it).
   */
  function reveal(before, after) {
    const back = new Set();
    for (const el of document.querySelectorAll('[data-nope-picked]')) {
      if (after.includes(el.dataset.nopePicked)) continue;
      el.style.removeProperty('display');
      delete el.dataset.nopePicked;
      back.add(el);
    }
    for (const sel of before) {
      if (!after.includes(sel) && validSelector(sel)) document.querySelectorAll(sel).forEach((el) => back.add(el));
    }
    for (const el of back) el.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
  }

  async function refresh() {
    const gen = ++generation;
    let local;
    try {
      local = await chrome.storage.local.get(['enabled', 'allowlist', 'cosmetic', 'customRules']);
    } catch {
      return; // extension was reloaded; this script is orphaned
    }
    const paused = await isPaused();
    const allowlist = local.allowlist || [];
    const allowed = allowlist.length > 0 && matches(await topHost(), allowlist);
    const site = await siteRules;
    if (gen !== generation) return; // a newer refresh is running

    const cosmetic = { generic: true, cookies: true, ...(local.cosmetic || {}) };
    const off = local.enabled === false || allowed || paused;
    desired = {
      [ATTR_OFF]: off,
      // $generichide exceptions in the lists switch generic hiding off for their site.
      [ATTR_GENERIC_OFF]: !cosmetic.generic || Boolean(site && site.generichide),
      [ATTR_COOKIES_OFF]: !cosmetic.cookies,
    };
    applyAttributes();
    const custom = off ? [] : (local.customRules || {})[frameHost] || [];
    setStyle('custom', custom);
    reveal(customShown, custom);
    customShown = custom;
    setStyle('siteAds', off || !cosmetic.generic || !site ? [] : site.ads);
    setStyle('siteCookies', off || !cosmetic.cookies || !site ? [] : site.cookies);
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
