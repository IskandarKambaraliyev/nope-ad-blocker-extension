import { BROWSER, COUNTS_PAGE, COUNTS_STATS, send, formatCount, formatFull } from '../lib/shared.js';
import { swapText, swapLayer, tweenNumber, play, expand, collapse, rise, syncList } from '../lib/motion.js';
import { enhanceSwitch, updateSwitches } from '../lib/switch.js';

const $ = (id) => document.getElementById(id);
const app = document.querySelector('.app');

let tab = null;
let state = null;

/** Changes sent to the background that haven't been answered yet. */
let pending = 0;

/** Bumped by every change made here, so an older answer can't overwrite a newer state. */
let epoch = 0;

async function load() {
  const asked = epoch;
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const next = await send('getPopupState', { tabId: tab?.id, url: tab?.url });
  if (asked !== epoch) return; // the visitor changed something meanwhile; a fresh load follows
  state = next;
  render();
}

function viewState(s) {
  if (!s.supported) return s.enabled ? 'na' : 'off';
  if (!s.enabled) return 'off';
  if (s.allowed) return 'allowed';
  if (s.paused) return 'paused';
  return 'on';
}

const COPY = {
  // Firefox can't count blocked requests yet, so there the hero says what Nope does instead.
  on: (s) =>
    COUNTS_PAGE
      ? { status: 'Protected', count: formatFull(s.pageCount), label: `ads & trackers blocked on ${s.host}` }
      : { status: 'Protected', count: 'Ads are blocked', label: `Nope is blocking ads & trackers on ${s.host}` },
  paused: () => ({
    status: 'Paused on this tab',
    count: 'Ads are showing',
    label: 'Turn “This tab” back on to resume blocking',
  }),
  allowed: (s) => ({
    status: 'Site allowed',
    count: 'Ads are showing',
    label: `You allowed ads on ${s.allowedBy}`,
  }),
  off: () => ({
    status: 'Protection off',
    count: 'Turned off',
    label: 'Nope isn’t blocking anything right now',
  }),
  na: () => ({
    status: 'Not available here',
    count: 'Nothing to block',
    label: 'Nope works on websites, not browser pages',
  }),
};

/** What the last render showed, so only real changes animate. */
let shown = null;
/** What the hero's big line shows: 'number', or the status line's text. */
let countKey = null;

/**
 * The hero's big line: counts up to the number, or crossfades to a short status line. Each
 * is its own text layer with its own size, so they blur into each other in place.
 */
function renderCount(view, s, copy) {
  const el = $('pageCount');
  const key = view === 'on' && COUNTS_PAGE ? 'number' : copy.count;
  if (key === countKey) {
    if (key === 'number') tweenNumber(el._layers.active, s.pageCount, formatFull);
    return;
  }
  const first = countKey === null;
  countKey = key;
  swapLayer(
    el,
    (layer) => {
      if (key === 'number') {
        tweenNumber(layer, state.pageCount, formatFull, { from: 0 });
      } else {
        layer.classList.add('count-text');
        layer.textContent = key;
      }
    },
    { keep: true, instant: first, blur: 6, duration: 420 },
  );
}

function render() {
  const s = state;
  const view = viewState(s);
  const copy = COPY[view](s);
  const first = shown === null;
  app.dataset.state = view;

  $('master').checked = s.enabled;
  swapText($('masterLabel'), s.enabled ? 'On' : 'Off', { resize: true });

  swapText($('statusText'), copy.status, { resize: true });
  renderCount(view, s, copy);
  swapText($('countLabel'), copy.label);

  // This tab
  const tabToggle = $('tabToggle');
  tabToggle.checked = s.supported && !s.paused && !s.allowed;
  tabToggle.disabled = !s.enabled || !s.supported || s.allowed;
  $('rowTab').classList.toggle('disabled', tabToggle.disabled);
  swapText(
    $('tabSub'),
    !s.supported
    ? 'Not available on this page'
    : !s.enabled
      ? 'Protection is off everywhere'
      : s.allowed
        ? 'Follows the site setting below'
        : s.paused
          ? 'Paused until you close this tab'
          : 'Blocking ads on this tab',
  );
  $('tabSub').classList.toggle('warn', s.supported && s.enabled && s.paused && !s.allowed);

  // This site
  const siteToggle = $('siteToggle');
  siteToggle.checked = s.supported && !s.allowed;
  siteToggle.disabled = !s.enabled || !s.supported;
  $('rowSite').classList.toggle('disabled', siteToggle.disabled);
  swapText($('siteTitle'), s.host || 'This site');
  swapText(
    $('siteSub'),
    !s.supported
    ? 'Not available on this page'
    : !s.enabled
      ? 'Protection is off everywhere'
      : s.allowed
      ? s.allowedBy === s.host
        ? 'Ads allowed on every visit'
        : `Allowed via ${s.allowedBy}`
        : 'Blocking on every visit',
  );
  $('siteSub').classList.toggle('warn', s.supported && s.enabled && s.allowed);

  // Picker
  const pick = $('pickBtn');
  pick.disabled = !s.supported;
  pick.classList.toggle('disabled', !s.supported);
  renderHidden(s, first);

  // Lifetime stats count up when the popup opens, then follow new blocks.
  const from = first ? { from: 0 } : undefined;
  tweenNumber($('statTotal'), s.stats.total, formatCount, from);
  tweenNumber($('statAds'), s.stats.byList?.ads, formatCount, from);
  tweenNumber($('statTrackers'), s.stats.byList?.trackers, formatCount, from);

  // The switches follow their checkboxes; the first render sets them up in place.
  document.querySelectorAll('input[role="switch"]').forEach(enhanceSwitch);
  updateSwitches();

  // The switches' icons play when their setting changes (not when the popup opens).
  const now = { enabled: s.enabled, tab: tabToggle.checked, site: siteToggle.checked };
  if (!first) {
    if (now.enabled !== shown.enabled) play(document.querySelector('.mark'), 'stamp', 600);
    if (now.tab !== shown.tab) play(document.querySelector('.icon-tab'), 'play', 700);
    if (now.site !== shown.site) play(document.querySelector('.icon-globe'), 'play', 900);
  }
  shown = now;

  if (first) reveal();
}

const SVG = 'http://www.w3.org/2000/svg';
function svg(name, attrs, children = []) {
  const el = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}
const eyeIcon = () =>
  svg('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, [
    svg('path', { d: 'M2.5 10s2.7-5 7.5-5 7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5Z' }),
    svg('circle', { cx: '10', cy: '10', r: '2.2' }),
  ]);

/** One element hidden on this site: what it was, its selector, and a button to show it again. */
function hiddenItem({ selector, label }) {
  const li = document.createElement('li');
  li.className = 'hidden-item';
  const text = document.createElement('span');
  text.className = 'hidden-text';
  const name = document.createElement('span');
  name.className = 'hidden-label';
  name.textContent = label || 'Element';
  const code = document.createElement('code');
  code.className = 'hidden-selector';
  code.textContent = selector;
  code.title = selector;
  text.append(name, code);
  const show = document.createElement('button');
  show.type = 'button';
  show.className = 'unhide';
  show.append(eyeIcon(), Object.assign(document.createElement('span'), { textContent: 'Show' }));
  show.setAttribute('aria-label', `Show ${label || selector} again`);
  show.addEventListener('click', () => unhide([selector]));
  li.append(text, show);
  return li;
}

let hiddenOpen = false;

/** The "Hidden on this site" row and its list, which opens under it. */
function renderHidden(s, first) {
  const toggle = $('hiddenToggle');
  const panel = $('hiddenPanel');
  const items = s.supported ? s.hidden || [] : [];
  if (items.length && toggle.hidden) {
    if (first) toggle.hidden = false;
    else expand(toggle);
  } else if (!items.length && !toggle.hidden) {
    setHiddenOpen(false);
    collapse(toggle);
  }
  if (items.length) {
    swapText($('hiddenSub'), `${items.length} element${items.length === 1 ? '' : 's'} · tap to review`);
  }
  syncList($('hiddenItems'), items, {
    key: (item) => item.selector,
    create: hiddenItem,
    enter: (el) => {
      el.hidden = true;
      expand(el);
    },
    exit: (el) => collapse(el, { remove: true }),
    animate: !first,
  });
}

function setHiddenOpen(open) {
  if (hiddenOpen === open) return;
  hiddenOpen = open;
  $('hiddenToggle').setAttribute('aria-expanded', String(open));
  if (open) expand($('hiddenPanel'));
  else collapse($('hiddenPanel'));
}

/** Shows hidden elements again: gone from the list at once, back on the page a moment later. */
function unhide(selectors) {
  if (!state) return;
  const host = state.host;
  const all = selectors.length === state.hidden.length;
  preview({ hidden: state.hidden.filter((item) => !selectors.includes(item.selector)) });
  act(() =>
    all
      ? send('clearCustomRules', { host })
      : Promise.all(selectors.map((selector) => send('removeCustomRule', { host, selector }))),
  );
}

/** Shows the popup once it has real content: colours snap into place, then it rises in. */
function reveal() {
  if (app.classList.contains('ready')) return;
  void app.offsetWidth; // apply the first state without transitions
  app.classList.add('ready');
  rise(app.children);
}
// If the background never answers, show the placeholders rather than nothing.
setTimeout(reveal, 1200);

const reloadBar = $('reloadBar');
const showReload = () => expand(reloadBar, { gap: 12 });
const hideReload = () => collapse(reloadBar, { gap: 12 });

// Without access to sites Nope still blocks requests, but it can't hide anything inside pages.
// Firefox lets people take that access back in its add-on settings; this asks for it again.
// The check uses the page scripts' own patterns: they run as long as those are granted.
const ALL_SITES = { origins: ['<all_urls>'] };
const PAGE_SCRIPT_SITES = { origins: ['http://*/*', 'https://*/*'] };
const accessBar = $('accessBar');
if (BROWSER !== 'safari' && chrome.permissions?.contains) {
  chrome.permissions.contains(PAGE_SCRIPT_SITES).then(
    (ok) => {
      if (!ok) expand(accessBar, { gap: 12 });
    },
    () => {},
  );
}
$('accessBtn').addEventListener('click', () => {
  chrome.permissions.request(ALL_SITES).then(
    (granted) => {
      if (!granted) return;
      collapse(accessBar, { gap: 12 });
      if (state?.supported) showReload(); // open pages get Nope's page scripts on reload
    },
    (err) => console.error('[Nope]', err),
  );
});

// Lifetime statistics need the browser to report matched rules (Firefox doesn't yet).
if (!COUNTS_STATS) document.querySelector('.stats').hidden = true;

/**
 * Sends a change at once, even while an earlier one is still being saved (on Safari that can
 * take seconds). The background applies changes in the order they arrive, so a quick second
 * flip is never lost and the last position wins. The popup reloads its state only once every
 * change has been answered, so an older answer can't flip a switch back.
 */
async function act(fn) {
  pending++;
  epoch++;
  try {
    await fn();
  } catch (err) {
    console.error('[Nope]', err);
  } finally {
    if (--pending === 0) await load().catch(() => {});
  }
}

/**
 * Shows a switch's result at once, so the text changes with the switch instead of after the
 * background replies. The reply (act → load) then confirms it, or puts it back.
 */
function preview(patch) {
  if (!state) return;
  epoch++;
  state = { ...state, ...patch };
  render();
}

$('master').addEventListener('change', (e) => {
  const enabled = e.target.checked;
  preview({ enabled });
  act(async () => {
    await send('setEnabled', { enabled });
    if (state?.supported) showReload();
  });
});

$('tabToggle').addEventListener('change', (e) => {
  const paused = !e.target.checked;
  const tabId = tab.id;
  preview({ paused });
  act(async () => {
    await send('setTabPaused', { tabId, paused });
    hideReload();
    await chrome.tabs.reload(tabId);
  });
});

$('siteToggle').addEventListener('change', (e) => {
  const allowed = !e.target.checked;
  const { host } = state;
  const tabId = tab.id;
  preview({ allowed, allowedBy: allowed ? host : null });
  act(async () => {
    await send('setSiteAllowed', { host, allowed });
    hideReload();
    await chrome.tabs.reload(tabId);
  });
});

$('hiddenToggle').addEventListener('click', () => setHiddenOpen(!hiddenOpen));
$('unhideAll').addEventListener('click', () => unhide(state.hidden.map((item) => item.selector)));

$('pickBtn').addEventListener('click', async () => {
  try {
    await send('startPicker', { tabId: tab.id });
    window.close();
  } catch (err) {
    swapText($('pickSub'), 'This page can’t be edited');
    console.error('[Nope]', err);
  }
});

$('reloadBtn').addEventListener('click', () => {
  hideReload();
  chrome.tabs.reload(tab.id).catch(() => {});
});

$('openSettings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

// Show the real shortcut (users can change it at chrome://extensions/shortcuts). Browsers
// without keyboard shortcuts (Safari on iPhone) hide it.
(chrome.commands?.getAll?.() ?? Promise.resolve([])).then((commands) => {
  const shortcut = commands.find((c) => c.name === 'toggle-tab')?.shortcut;
  const el = document.querySelector('.shortcut');
  if (!shortcut) {
    el.hidden = true;
    return;
  }
  const keys = shortcut.includes('+') ? shortcut.split('+') : [...shortcut];
  el.replaceChildren(
    ...keys.map((k) => Object.assign(document.createElement('kbd'), { textContent: k })),
    document.createTextNode(' pause tab'),
  );
});

load().catch((err) => console.error('[Nope]', err));
// Keep the page counter live while the popup is open.
setInterval(() => {
  if (!pending) load().catch(() => {});
}, 1000);
