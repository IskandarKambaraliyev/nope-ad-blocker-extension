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

export const DEFAULTS = Object.freeze({
  enabled: true,
  lists: { ads: true, trackers: true, annoyances: true },
  cosmetic: { generic: true, cookies: true },
  allowlist: [],
  customRules: {},
});

export function withDefaults(stored = {}) {
  return {
    enabled: stored.enabled !== false,
    lists: { ...DEFAULTS.lists, ...(stored.lists || {}) },
    cosmetic: { ...DEFAULTS.cosmetic, ...(stored.cosmetic || {}) },
    allowlist: Array.isArray(stored.allowlist) ? [...stored.allowlist] : [],
    customRules: stored.customRules && typeof stored.customRules === 'object' ? { ...stored.customRules } : {},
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

export function isValidHost(host) {
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(host);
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

const RESTRICTED_HOSTS = ['chromewebstore.google.com', 'chrome.google.com'];

/** Pages Chrome lets extensions act on. */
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
