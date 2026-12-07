// Shared constants and helpers for the service worker, popup and settings page.
// (Content scripts are classic scripts and carry their own small copies.)

export const RULESETS = [
  {
    id: 'ads',
    name: 'Ads',
    description:
      'Ad networks, video ads and sponsored widgets: Nope’s own list, EasyList and RU AdList (Russian, Ukrainian, Uzbek and Kazakh sites).',
  },
  {
    id: 'trackers',
    name: 'Trackers & analytics',
    description: 'Analytics, session recorders, data brokers and tracking pixels: Nope’s own list and EasyPrivacy.',
  },
  {
    id: 'annoyances',
    name: 'Annoyances',
    description: 'Push-notification prompts, pop-up builders and social share widgets.',
  },
];

export const COSMETIC = [
  {
    id: 'generic',
    name: 'Collapse ad placeholders',
    description:
      'Hides the empty boxes and sponsored grids that blocked ads leave behind, using the lists’ element-hiding rules for tens of thousands of sites.',
  },
  {
    id: 'cookies',
    name: 'Hide cookie banners',
    description:
      'Hides consent pop-ups and blocks consent scripts with the EasyList Cookie List. Sites treat this as “no consent given”.',
  },
];

/** Nope's release notes, on its website. Opened after an update that has some (below). */
export const WHATS_NEW_URL = 'https://nope.stiv.uz/whats-new';

/**
 * Versions whose changes are worth a page of their own. Updating past one of them opens the
 * What's new page once; other updates (new filter lists, small fixes) stay quiet.
 */
export const ANNOUNCED_VERSIONS = ['1.0.1'];

/** Compares dotted version numbers: negative if a < b, positive if a > b. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff) return diff;
  }
  return 0;
}

const DEFAULTS = Object.freeze({
  enabled: true,
  lists: { ads: true, trackers: true, annoyances: true },
  cosmetic: { generic: true, cookies: true },
  allowlist: [],
  customRules: {},
  /** What each hidden element was, in words, for the popup and Settings: host → selector → label. */
  ruleLabels: {},
  whatsNew: true,
});

export function withDefaults(stored = {}) {
  return {
    enabled: stored.enabled !== false,
    lists: { ...DEFAULTS.lists, ...(stored.lists || {}) },
    cosmetic: { ...DEFAULTS.cosmetic, ...(stored.cosmetic || {}) },
    allowlist: Array.isArray(stored.allowlist) ? [...stored.allowlist] : [],
    customRules: stored.customRules && typeof stored.customRules === 'object' ? { ...stored.customRules } : {},
    ruleLabels: stored.ruleLabels && typeof stored.ruleLabels === 'object' ? { ...stored.ruleLabels } : {},
    whatsNew: stored.whatsNew !== false,
  };
}

export function normalizeHost(host) {
  return String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/:?#].*$/, '')
    .replace(/^\.+|\.+$/g, '')
    .replace(/^www\./, '');
}

/** Underscores aren't allowed in registered names, but subdomains use them. */
export function isValidHost(host) {
  return /^(?=.{1,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host);
}

/** Hostname for http(s) pages, '' for everything else. */
export function hostFromUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? normalizeHost(u.hostname) : '';
  } catch {
    return '';
  }
}

/** True when `host` is `domain` or one of its subdomains, for any domain in `list`. */
export function hostMatches(host, list) {
  return list.some((d) => host === d || host.endsWith('.' + d));
}

/** The browser Nope runs in: 'chrome', 'edge', 'firefox' or 'safari'. */
export const BROWSER = (() => {
  const base = globalThis.chrome?.runtime?.getURL?.('') || '';
  if (base.startsWith('moz-extension:')) return 'firefox';
  if (base.startsWith('safari-web-extension:')) return 'safari';
  if (/\bEdg\//.test(globalThis.navigator?.userAgent || '')) return 'edge';
  return 'chrome';
})();

// What the browser can count. Chrome, Edge and Safari count the requests blocked on each page
// (the toolbar badge) and report matched rules for the statistics; Firefox can't do either yet.
export const COUNTS_PAGE = Boolean(globalThis.chrome?.declarativeNetRequest?.setExtensionActionOptions);
export const COUNTS_STATS = Boolean(globalThis.chrome?.declarativeNetRequest?.getMatchedRules);

// Sites where the browser keeps extensions out: its own add-on store and account pages.
const CHROME_STORE = ['chromewebstore.google.com', 'chrome.google.com'];
const RESTRICTED_HOSTS = {
  chrome: CHROME_STORE,
  edge: ['microsoftedge.microsoft.com', ...CHROME_STORE],
  // Firefox's extensions.webextensions.restrictedDomains
  firefox: [
    'accounts-static.cdn.mozilla.net',
    'accounts.firefox.com',
    'addons.cdn.mozilla.net',
    'addons.mozilla.org',
    'api.accounts.firefox.com',
    'content.cdn.mozilla.net',
    'discovery.addons.mozilla.org',
    'install.mozilla.org',
    'oauth.accounts.firefox.com',
    'profile.accounts.firefox.com',
    'support.mozilla.org',
    'sync.services.mozilla.com',
  ],
  safari: [],
}[BROWSER];

/** Pages the browser lets extensions act on. */
export function isSupportedUrl(url) {
  const host = hostFromUrl(url);
  return Boolean(host) && !RESTRICTED_HOSTS.includes(host);
}

export async function send(type, payload = {}) {
  const res = await chrome.runtime.sendMessage({ type, ...payload });
  if (!res || !res.ok) throw new Error(res?.error || 'No response from background');
  return res.data;
}

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat();

export function formatCount(n) {
  n = Number(n) || 0;
  return n < 10000 ? full.format(n) : compact.format(n);
}

export function formatFull(n) {
  return full.format(Number(n) || 0);
}
