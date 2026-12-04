import { send, formatCount, formatFull } from '../lib/shared.js';

const $ = (id) => document.getElementById(id);
const app = document.querySelector('.app');

let tab = null;
let state = null;
let busy = false;

async function load() {
  [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  state = await send('getPopupState', { tabId: tab?.id, url: tab?.url });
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
  on: (s) => ({
    status: 'Protected',
    count: formatFull(s.pageCount),
    label: `ads & trackers blocked on ${s.host}`,
  }),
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

function render() {
  const s = state;
  const view = viewState(s);
  const copy = COPY[view](s);
  app.dataset.state = view;

  $('master').checked = s.enabled;
  $('masterLabel').textContent = s.enabled ? 'On' : 'Off';

  $('statusText').textContent = copy.status;
  $('pageCount').textContent = copy.count;
  $('pageCount').classList.toggle('small', view !== 'on');
  $('countLabel').textContent = copy.label;

  // This tab
  const tabToggle = $('tabToggle');
  tabToggle.checked = s.supported && !s.paused && !s.allowed;
  tabToggle.disabled = !s.enabled || !s.supported || s.allowed;
  $('rowTab').classList.toggle('disabled', tabToggle.disabled);
  $('tabSub').textContent = !s.supported
    ? 'Not available on this page'
    : !s.enabled
      ? 'Protection is off everywhere'
      : s.allowed
        ? 'Follows the site setting below'
        : s.paused
          ? 'Paused until you close this tab'
          : 'Blocking ads on this tab';
  $('tabSub').classList.toggle('warn', s.supported && s.enabled && s.paused && !s.allowed);

  // This site
  const siteToggle = $('siteToggle');
  siteToggle.checked = s.supported && !s.allowed;
  siteToggle.disabled = !s.enabled || !s.supported;
  $('rowSite').classList.toggle('disabled', siteToggle.disabled);
  $('siteTitle').textContent = s.host || 'This site';
  $('siteSub').textContent = !s.supported
    ? 'Not available on this page'
    : !s.enabled
      ? 'Protection is off everywhere'
      : s.allowed
      ? s.allowedBy === s.host
        ? 'Ads allowed on every visit'
        : `Allowed via ${s.allowedBy}`
      : 'Blocking on every visit';
  $('siteSub').classList.toggle('warn', s.supported && s.enabled && s.allowed);

  // Picker
  const pick = $('pickBtn');
  pick.disabled = !s.supported;
  pick.classList.toggle('disabled', !s.supported);
  $('pickSub').textContent = s.hiddenCount
    ? `${s.hiddenCount} element${s.hiddenCount === 1 ? '' : 's'} hidden on this site`
    : 'Point and click to remove anything';

  // Lifetime stats
  $('statTotal').textContent = formatCount(s.stats.total);
  $('statAds').textContent = formatCount(s.stats.byList?.ads);
  $('statTrackers').textContent = formatCount(s.stats.byList?.trackers);
}

async function act(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (err) {
    console.error('[Nope]', err);
  } finally {
    busy = false;
    await load().catch(() => {});
  }
}

$('master').addEventListener('change', (e) =>
  act(async () => {
    await send('setEnabled', { enabled: e.target.checked });
    if (state?.supported) $('reloadBar').hidden = false;
  }),
);

$('tabToggle').addEventListener('change', (e) =>
  act(async () => {
    await send('setTabPaused', { tabId: tab.id, paused: !e.target.checked });
    $('reloadBar').hidden = true;
    await chrome.tabs.reload(tab.id);
  }),
);

$('siteToggle').addEventListener('change', (e) =>
  act(async () => {
    await send('setSiteAllowed', { host: state.host, allowed: !e.target.checked });
    $('reloadBar').hidden = true;
    await chrome.tabs.reload(tab.id);
  }),
);

$('pickBtn').addEventListener('click', async () => {
  try {
    await send('startPicker', { tabId: tab.id });
    window.close();
  } catch (err) {
    $('pickSub').textContent = 'This page can’t be edited';
    console.error('[Nope]', err);
  }
});

$('reloadBtn').addEventListener('click', async () => {
  $('reloadBar').hidden = true;
  await chrome.tabs.reload(tab.id);
});

$('openSettings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

// Show the real shortcut (users can change it at chrome://extensions/shortcuts).
chrome.commands.getAll().then((commands) => {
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
  if (!busy) load().catch(() => {});
}, 1000);
