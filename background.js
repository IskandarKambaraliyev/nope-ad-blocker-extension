// Nope background (a service worker in Chrome and Edge, a background script in Firefox).
//
// Blocking is done by the browser itself through declarativeNetRequest (static
// rulesets in rules/*.json), so ads are blocked in every tab even while this
// worker is asleep. The worker only reacts to user actions:
//   • Global switch  → enable/disable the static rulesets.
//   • Pause one tab  → a session "allow" rule scoped to that tabId.
//   • Allow a site   → a dynamic "allowAllRequests" rule for that domain.
// Content scripts read the same state from chrome.storage to switch cosmetic
// filtering on and off live.

import {
  RULESETS,
  WHATS_NEW_URL,
  ANNOUNCED_VERSIONS,
  compareVersions,
  withDefaults,
  normalizeHost,
  isValidHost,
  hostFromUrl,
  hostMatches,
  isSupportedUrl,
  COUNTS_PAGE,
  COUNTS_STATS,
} from './lib/shared.js';

/** Filter lists switched in Settings, plus "cookies", which follows the cookie-banner option. */
const LIST_IDS = RULESETS.map((r) => r.id);
const RULESET_IDS = [...LIST_IDS, 'cookies'];
const ALLOWLIST_RULE_ID = 1;
const USER_ALLOW_PRIORITY = 100; // beats every list rule (1–5, see scripts/build-rules.mjs)

const ICON_ON = { 16: 'icons/icon-16.png', 32: 'icons/icon-32.png' };
const ICON_OFF = { 16: 'icons/off-16.png', 32: 'icons/off-32.png' };
const TITLES = {
  on: 'Nope — blocking ads on this page',
  paused: 'Nope — paused on this tab',
  allowed: 'Nope — ads allowed on this site',
  off: 'Nope — protection is off',
  na: 'Nope',
};

const STATS_ALARM = 'nope-stats';
// Chrome allows 20 getMatchedRules calls per 10 minutes. The 2-minute alarm
// needs 5 of them; UI-triggered refreshes may use the rest but stop early so
// they can never starve the alarm (matches are only kept for ~5 minutes). The
// alarm runs only while pages are being browsed (armStatsAlarm).
const QUOTA_ALARM = 18;
const QUOTA_UI = 12;
const MENU_HIDE_ELEMENT = 'nope-hide-element';

// ---------------------------------------------------------------------------
// State helpers
// ---------------------------------------------------------------------------

let settingsCache = null;

function getSettings() {
  settingsCache ??= chrome.storage.local
    .get(['enabled', 'lists', 'cosmetic', 'allowlist', 'customRules', 'ruleLabels', 'whatsNew'])
    .then(withDefaults);
  return settingsCache;
}

async function saveSettings(patch) {
  await chrome.storage.local.set(patch);
  settingsCache = null;
}

chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'local') settingsCache = null;
});

async function getPausedTabs() {
  const { pausedTabs } = await chrome.storage.session.get('pausedTabs');
  return Array.isArray(pausedTabs) ? pausedTabs : [];
}

// Serialize every mutation so concurrent clicks can't interleave read/modify/write.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

// ---------------------------------------------------------------------------
// declarativeNetRequest sync
// ---------------------------------------------------------------------------

async function syncRulesets() {
  const s = await getSettings();
  const enableRulesetIds = RULESET_IDS.filter(
    (id) => s.enabled && (id === 'cookies' ? s.cosmetic.cookies : s.lists[id]),
  );
  const disableRulesetIds = RULESET_IDS.filter((id) => !enableRulesetIds.includes(id));
  // Ask only for real changes: each call rebuilds the blocker (on Safari that takes seconds),
  // and on startup the lists are usually already as they should be.
  const on = new Set(await chrome.declarativeNetRequest.getEnabledRulesets());
  if (enableRulesetIds.every((id) => on.has(id)) && disableRulesetIds.every((id) => !on.has(id))) return;
  await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds, disableRulesetIds });
}

async function syncAllowlist() {
  const { allowlist } = await getSettings();
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [ALLOWLIST_RULE_ID],
    addRules: allowlist.length
      ? [
          {
            id: ALLOWLIST_RULE_ID,
            priority: USER_ALLOW_PRIORITY,
            action: { type: 'allowAllRequests' },
            condition: { requestDomains: allowlist, resourceTypes: ['main_frame', 'sub_frame'] },
          },
        ]
      : [],
  });
}

function pauseRule(tabId) {
  // Session rules may target tabs. With no resourceTypes the rule matches every
  // sub-resource in the tab, so it takes effect immediately and survives navigation.
  return { id: tabId, priority: USER_ALLOW_PRIORITY, action: { type: 'allow' }, condition: { tabIds: [tabId] } };
}

/** Make session rules match storage.session (both are wiped on browser restart). */
async function syncPausedTabs() {
  const paused = await getPausedTabs();
  const liveTabs = new Set((await chrome.tabs.query({})).map((t) => t.id));
  const keep = paused.filter((id) => liveTabs.has(id));
  const existing = await chrome.declarativeNetRequest.getSessionRules();
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: existing.map((r) => r.id),
    addRules: keep.map(pauseRule),
  });
  if (keep.length !== paused.length) await chrome.storage.session.set({ pausedTabs: keep });
}

// ---------------------------------------------------------------------------
// Toolbar icon
// ---------------------------------------------------------------------------

async function tabState(tabId, url) {
  const s = await getSettings();
  if (!isSupportedUrl(url)) return s.enabled ? 'na' : 'off';
  if (!s.enabled) return 'off';
  if (hostMatches(hostFromUrl(url), s.allowlist)) return 'allowed';
  if ((await getPausedTabs()).includes(tabId)) return 'paused';
  return 'on';
}

/**
 * Calls a callback-style action API and swallows its error. The tab may be gone by now, or be
 * a prerendered page the action API doesn't know yet. setIcon's error skips the promise's
 * catch and is logged as "Unchecked runtime.lastError" unless a callback reads it.
 */
function quietly(method, details) {
  return new Promise((resolve) => {
    method.call(chrome.action, details, () => resolve(chrome.runtime.lastError));
  });
}

async function refreshAction(tabId, url) {
  const state = await tabState(tabId, url);
  const dim = state === 'off' || state === 'paused' || state === 'allowed';
  await Promise.all([
    quietly(chrome.action.setIcon, { tabId, path: dim ? ICON_OFF : ICON_ON }),
    quietly(chrome.action.setTitle, { tabId, title: TITLES[state] }),
  ]);
}

async function refreshAllActions() {
  const s = await getSettings();
  await Promise.all([
    chrome.action.setIcon({ path: s.enabled ? ICON_ON : ICON_OFF }),
    chrome.action.setTitle({ title: s.enabled ? TITLES.na : TITLES.off }),
    chrome.declarativeNetRequest.setExtensionActionOptions?.({ displayActionCountAsBadgeText: s.enabled }),
  ]);
  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.map((t) => refreshAction(t.id, t.url)));
}

// Chrome clears per-tab icon/title on every navigation, so re-apply them.
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status || info.url) refreshAction(tabId, tab.url);
  if (info.status === 'loading') armStatsAlarm().catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  serial(async () => {
    const paused = await getPausedTabs();
    if (!paused.includes(tabId)) return;
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [tabId] });
    await chrome.storage.session.set({ pausedTabs: paused.filter((id) => id !== tabId) });
  });
});

// Prerendered pages swap in under a new tab id — carry the pause across.
chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  serial(async () => {
    const paused = await getPausedTabs();
    if (!paused.includes(removedTabId)) return;
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [removedTabId, addedTabId],
      addRules: [pauseRule(addedTabId)],
    });
    await chrome.storage.session.set({
      pausedTabs: [...paused.filter((id) => id !== removedTabId), addedTabId],
    });
  });
});

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

const actions = {
  async setEnabled({ enabled }) {
    await saveSettings({ enabled: Boolean(enabled) });
    await syncRulesets();
    await refreshAllActions();
  },

  async setTabPaused({ tabId, paused }) {
    if (!Number.isInteger(tabId) || tabId < 0) throw new Error('Invalid tab');
    const list = await getPausedTabs();
    const next = paused ? [...new Set([...list, tabId])] : list.filter((id) => id !== tabId);
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [tabId],
      addRules: paused ? [pauseRule(tabId)] : [],
    });
    await chrome.storage.session.set({ pausedTabs: next });
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab) await refreshAction(tabId, tab.url);
  },

  async setSiteAllowed({ host, allowed }) {
    host = normalizeHost(host);
    if (!isValidHost(host)) throw new Error('Enter a valid domain, like example.com');
    const { allowlist } = await getSettings();
    const next = allowed
      ? [...new Set([...allowlist, host])].sort()
      : // Turning a site back on also removes any parent-domain entry that covers it.
        allowlist.filter((d) => !(host === d || host.endsWith('.' + d)));
    await saveSettings({ allowlist: next });
    await syncAllowlist();
    await refreshAllActions();
  },

  async setList({ id, enabled }) {
    if (!LIST_IDS.includes(id)) throw new Error('Unknown list');
    const { lists } = await getSettings();
    await saveSettings({ lists: { ...lists, [id]: Boolean(enabled) } });
    await syncRulesets();
  },

  async setCosmetic({ id, enabled }) {
    const { cosmetic } = await getSettings();
    if (!(id in cosmetic)) throw new Error('Unknown option');
    await saveSettings({ cosmetic: { ...cosmetic, [id]: Boolean(enabled) } });
    // The cookie option also switches the EasyList Cookie List's network rules.
    if (id === 'cookies') await syncRulesets();
  },

  async setWhatsNew({ enabled }) {
    await saveSettings({ whatsNew: Boolean(enabled) });
  },

  async addCustomRule({ host, selector, label }) {
    host = normalizeHost(host);
    selector = String(selector || '').trim();
    if (!isValidHost(host)) throw new Error('Enter a valid domain, like example.com');
    if (!selector || selector.length > 500 || /[{}]/.test(selector)) throw new Error('Invalid CSS selector');
    const { customRules, ruleLabels } = await getSettings();
    const list = customRules[host] || [];
    const patch = {};
    if (!list.includes(selector)) patch.customRules = { ...customRules, [host]: [...list, selector] };
    // A few words about what was hidden (from the picker), shown instead of the selector.
    const words = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim().slice(0, 80) : '';
    if (words) patch.ruleLabels = { ...ruleLabels, [host]: { ...ruleLabels[host], [selector]: words } };
    if (Object.keys(patch).length) await saveSettings(patch);
  },

  async removeCustomRule({ host, selector }) {
    const { customRules, ruleLabels } = await getSettings();
    const list = (customRules[host] || []).filter((s) => s !== selector);
    const next = { ...customRules };
    if (list.length) next[host] = list;
    else delete next[host];
    const labels = { ...ruleLabels, [host]: { ...ruleLabels[host] } };
    delete labels[host][selector];
    if (!Object.keys(labels[host]).length) delete labels[host];
    await saveSettings({ customRules: next, ruleLabels: labels });
  },

  async clearCustomRules({ host }) {
    const { customRules, ruleLabels } = await getSettings();
    const next = { ...customRules };
    delete next[host];
    const labels = { ...ruleLabels };
    delete labels[host];
    await saveSettings({ customRules: next, ruleLabels: labels });
  },

  async getPopupState({ tabId, url }) {
    const s = await getSettings();
    const host = hostFromUrl(url);
    const supported = isSupportedUrl(url);
    const allowedBy = host ? s.allowlist.find((d) => host === d || host.endsWith('.' + d)) || null : null;
    const paused = (await getPausedTabs()).includes(tabId);

    // With declarativeNetRequestFeedback, the badge text is the real per-page count.
    let pageCount = 0;
    if (COUNTS_PAGE && supported && s.enabled && Number.isInteger(tabId)) {
      const text = await chrome.action.getBadgeText({ tabId }).catch(() => '');
      pageCount = parseInt(text, 10) || 0;
    }
    pollStats(); // fire-and-forget, throttled
    const { stats } = await chrome.storage.local.get('stats');
    return {
      enabled: s.enabled,
      supported,
      host,
      paused,
      allowed: Boolean(allowedBy),
      allowedBy,
      pageCount,
      hiddenCount: host ? (s.customRules[host] || []).length : 0,
      hidden: host
        ? (s.customRules[host] || []).map((selector) => ({ selector, label: s.ruleLabels[host]?.[selector] || '' }))
        : [],
      stats: stats || emptyStats(),
    };
  },

  async getSettings() {
    return getSettings();
  },

  async getStats() {
    await pollStats();
    const { stats } = await chrome.storage.local.get('stats');
    return stats || emptyStats();
  },

  async resetStats() {
    await pollPromise; // a count still being saved would bring the old totals back
    await chrome.storage.local.set({ stats: { ...emptyStats(), lastTs: Date.now() } });
  },

  async importSettings({ data }) {
    if (data?.app !== 'nope') throw new Error('it isn’t a Nope settings backup');
    const s = withDefaults(data);
    s.allowlist = [...new Set(s.allowlist.map(normalizeHost).filter(isValidHost))].sort();
    for (const [host, sels] of Object.entries(s.customRules)) {
      if (!isValidHost(host) || !Array.isArray(sels)) delete s.customRules[host];
      else s.customRules[host] = sels.filter((x) => typeof x === 'string' && x && !/[{}]/.test(x));
    }
    await saveSettings(s);
    await syncRulesets();
    await syncAllowlist();
    await refreshAllActions();
  },

  async startPicker({ tabId, frameId }) {
    await chrome.scripting.executeScript({
      target: frameId ? { tabId, frameIds: [frameId] } : { tabId },
      files: ['content/picker.js'],
    });
  },
};

// Messages content scripts are allowed to send. Everything else must come from
// one of our own extension pages.
const contentActions = {
  /**
   * A frame's tab: its id, its site (Firefox has no location.ancestorOrigins) and whether it
   * is paused (Firefox doesn't share session storage with content scripts).
   */
  async tabState(_msg, sender) {
    const tabId = sender.tab?.id ?? -1;
    return { tabId, host: hostFromUrl(sender.tab?.url), paused: (await getPausedTabs()).includes(tabId) };
  },
  /** Sent by every top-level page as it starts: its tab and the element hiding for its site. */
  async pageCosmetics(_msg, sender) {
    let hostname = '';
    try {
      hostname = new URL(sender.url).hostname;
    } catch {
      // not a page with a host
    }
    const tabId = sender.tab?.id ?? -1;
    const [hide, paused] = await Promise.all([
      hostname ? cosmeticsFor(hostname) : { ads: [], cookies: [], generichide: false },
      getPausedTabs().then((list) => list.includes(tabId)),
    ]);
    return { tabId, host: hostFromUrl(sender.url), paused, ...hide };
  },
  async addCustomRule(msg, sender) {
    return actions.addCustomRule({ host: hostFromUrl(sender.url), selector: msg.selector, label: msg.label });
  },
};

// Read-only handlers answer at once instead of waiting behind mutations.
const READ_ONLY = new Set([actions.getPopupState, contentActions.tabState, contentActions.pageCosmetics]);

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const fromExtension = sender.id === chrome.runtime.id && sender.url?.startsWith(chrome.runtime.getURL(''));
  const handler = fromExtension ? actions[msg?.type] || contentActions[msg?.type] : contentActions[msg?.type];
  if (!handler) return false;
  const needsQueue = !READ_ONLY.has(handler);
  const run = () => handler(msg, sender);
  (needsQueue ? serial(run) : Promise.resolve().then(run)).then(
    (data) => sendResponse({ ok: true, data }),
    (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
  );
  return true;
});

// ---------------------------------------------------------------------------
// Site-specific element hiding (compiled from the lists into rules/cosmetic/)
// ---------------------------------------------------------------------------

// The index is split into buckets of sites, so a service worker that has just started reads
// only the slice for the page's site. Must match scripts/build-rules.mjs.
const COSMETIC_BUCKETS = 128;
function siteBucket(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % COSMETIC_BUCKETS;
}

/** One file of rules/cosmetic/, read once while the service worker lives. */
const cosmeticFiles = new Map();
function cosmeticFile(name) {
  let file = cosmeticFiles.get(name);
  if (!file) {
    file = fetch(chrome.runtime.getURL(`rules/cosmetic/${name}.json`)).then((r) => r.json());
    file.catch(() => cosmeticFiles.delete(name));
    cosmeticFiles.set(name, file);
  }
  return file;
}

/** The host, its parent domains, and their "name.*" forms, the ways filter lists name sites. */
function hostKeys(hostname) {
  const labels = hostname.toLowerCase().replace(/\.$/, '').split('.');
  const keys = [];
  for (let i = 0; i < labels.length - 1; i++) {
    const rest = labels.slice(i);
    keys.push(rest.join('.'));
    // "rezka.*" matches rezka.ag and rezka.co.uk alike: drop a one- or two-label suffix.
    keys.push(`${rest.slice(0, -1).join('.')}.*`);
    if (rest.length >= 3) keys.push(`${rest.slice(0, -2).join('.')}.*`);
  }
  return keys;
}

async function cosmeticsFor(hostname) {
  const keys = hostKeys(hostname);
  const all = await cosmeticFile('all');
  if (keys.some((k) => all.elemhide.includes(k))) return { ads: [], cookies: [], generichide: true };
  const files = new Map();
  await Promise.all(
    [...new Set(keys.map(siteBucket))].map(async (n) => files.set(n, await cosmeticFile(n))),
  );
  const ads = new Set(all.hide);
  const cookies = new Set(all.cookies);
  const unhide = new Set();
  for (const key of keys) {
    const file = files.get(siteBucket(key));
    const [hide = [], hideCookies = []] = file.h[key] ?? [];
    for (const sel of hide) ads.add(sel);
    for (const sel of hideCookies) cookies.add(sel);
    for (const sel of file.x[key] ?? []) unhide.add(sel);
  }
  return {
    ads: [...ads].filter((sel) => !unhide.has(sel)),
    cookies: [...cookies].filter((sel) => !unhide.has(sel)),
    generichide: keys.some((k) => all.generichide.includes(k)),
  };
}

// ---------------------------------------------------------------------------
// Statistics (lifetime counters from getMatchedRules)
// ---------------------------------------------------------------------------

function emptyStats() {
  return { total: 0, byList: {}, byDomain: {}, since: Date.now(), lastTs: 0 };
}

let labelsPromise = null;
function getLabels() {
  labelsPromise ??= fetch(chrome.runtime.getURL('rules/labels.json')).then((r) => r.json());
  return labelsPromise;
}

let pollPromise = null;
let lastPollAt = 0;

function pollStats({ fromAlarm = false } = {}) {
  if (!COUNTS_STATS) return Promise.resolve(undefined);
  if (pollPromise) return pollPromise;
  if (!fromAlarm && Date.now() - lastPollAt < 10_000) return Promise.resolve();
  pollPromise = doPollStats(fromAlarm ? QUOTA_ALARM : QUOTA_UI).finally(() => {
    pollPromise = null;
  });
  return pollPromise;
}

async function doPollStats(quota) {
  const now = Date.now();
  lastPollAt = now;
  const { gmrCalls = [] } = await chrome.storage.session.get('gmrCalls');
  const recent = gmrCalls.filter((t) => now - t < 10 * 60_000);
  if (recent.length >= quota) return undefined;
  await chrome.storage.session.set({ gmrCalls: [...recent, now] });

  const stored = (await chrome.storage.local.get('stats')).stats || emptyStats();
  const since = stored.lastTs || 0;
  let matches;
  try {
    const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ minTimeStamp: since });
    matches = rulesMatchedInfo.filter((m) => m.timeStamp > since);
  } catch {
    return undefined; // quota or transient error — try again next tick
  }
  if (!matches.length) return 0;
  const labels = await getLabels().catch(() => ({}));
  const stats = { ...emptyStats(), ...stored, byList: { ...stored.byList }, byDomain: { ...stored.byDomain } };
  for (const m of matches) {
    stats.lastTs = Math.max(stats.lastTs, m.timeStamp);
    const { ruleId, rulesetId } = m.rule;
    if (!RULESET_IDS.includes(rulesetId)) continue; // our own allow rules
    stats.total += 1;
    stats.byList[rulesetId] = (stats.byList[rulesetId] || 0) + 1;
    const label = labels[rulesetId]?.[ruleId];
    if (label) stats.byDomain[label] = (stats.byDomain[label] || 0) + 1;
  }
  await chrome.storage.local.set({ stats });
  return stats.total - (stored.total || 0);
}

// The alarm only runs while something is being blocked. When a poll finds nothing new, it
// switches itself off, so an idle browser never wakes Nope; the next page load turns it back
// on (armStatsAlarm, from tabs.onUpdated).
let statsArmed = false;
async function armStatsAlarm() {
  if (statsArmed || !COUNTS_STATS) return;
  statsArmed = true;
  const alarm = await chrome.alarms.get(STATS_ALARM);
  if (alarm?.periodInMinutes !== 2) await chrome.alarms.create(STATS_ALARM, { periodInMinutes: 2 });
}

async function statsTick() {
  const counted = await pollStats({ fromAlarm: true });
  if (counted === 0) {
    statsArmed = false;
    await chrome.alarms.clear(STATS_ALARM);
  }
}

// Firefox's package leaves the alarms permission out: there is nothing to count there.
chrome.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === STATS_ALARM) statsTick();
});

// ---------------------------------------------------------------------------
// Context menu & keyboard shortcut
// ---------------------------------------------------------------------------
// Not every browser has these: Safari on iPhone has neither, so both are optional below, as
// are the badge counter and session-storage access that Chrome offers.

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_HIDE_ELEMENT || !tab?.id) return;
  actions.startPicker({ tabId: tab.id, frameId: info.frameId }).catch(() => {});
});

chrome.commands?.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-tab') return;
  tab ??= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (!tab?.id || !isSupportedUrl(tab.url)) return;
  // Read inside the queue, so a quick second press sees what the first one did.
  await serial(async () => {
    const paused = (await getPausedTabs()).includes(tab.id);
    await actions.setTabPaused({ tabId: tab.id, paused: !paused });
  });
  chrome.tabs.reload(tab.id).catch(() => {});
});

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

async function init() {
  // Content scripts read pausedTabs from session storage.
  await chrome.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
  await Promise.all([syncRulesets(), syncAllowlist(), syncPausedTabs()]);
  await chrome.action.setBadgeBackgroundColor({ color: '#18181b' });
  await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  await refreshAllActions();
  await armStatsAlarm();
}

/**
 * After an update past a release with notes, opens the What's new page once, in a new tab, so
 * the visitor sees what changed. Off in Settings, it stays quiet.
 */
async function showWhatsNew(previousVersion) {
  const version = chrome.runtime.getManifest().version;
  if (!previousVersion || compareVersions(version, previousVersion) <= 0) return;
  const announced = ANNOUNCED_VERSIONS.some(
    (v) => compareVersions(v, previousVersion) > 0 && compareVersions(v, version) <= 0,
  );
  if (!announced || !(await getSettings()).whatsNew) return;
  const url = new URL(WHATS_NEW_URL);
  url.searchParams.set('from', previousVersion);
  url.searchParams.set('to', version);
  await chrome.tabs.create({ url: url.href }).catch(() => {});
}

chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  if (reason === 'update') showWhatsNew(previousVersion).catch(() => {});
  if (reason === 'install') {
    await chrome.storage.local.set({ ...withDefaults({}), stats: { ...emptyStats(), lastTs: Date.now() } });
    settingsCache = null;
  }
  chrome.contextMenus?.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_HIDE_ELEMENT,
      title: 'Hide this element…',
      contexts: ['all'],
      documentUrlPatterns: ['http://*/*', 'https://*/*'],
    });
  });
  await init();
});

chrome.runtime.onStartup.addListener(init);
