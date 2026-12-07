import { RULESETS, COSMETIC, BROWSER, COUNTS_STATS, send, formatFull, formatCount, normalizeHost, isValidHost } from '../lib/shared.js';
import { EASE, swapText, tweenNumber, play, expand, collapse, rise, syncList } from '../lib/motion.js';
import { enhanceSwitch, updateSwitches } from '../lib/switch.js';

const $ = (id) => document.getElementById(id);

let settings = null;
let stats = null;
let ruleCounts = {};

/** Changes sent to the background that haven't been answered yet, and how many there have been. */
let saving = 0;
let epoch = 0;

async function load() {
  const asked = epoch;
  const next = await Promise.all([send('getSettings'), send('getStats')]);
  // A change made meanwhile is newer than this answer, and loads again once it is saved.
  if (saving || asked !== epoch) return;
  [settings, stats] = next;
  render();
}

// ---- Rendering ------------------------------------------------------------
// Rows are updated in place, never rebuilt, so switches slide instead of jumping. Items that
// come or go (allowed sites, hidden elements, top domains) grow in and shrink away.

let first = true;

/** The shared keyed list updater; nothing animates on the page's first render. */
const sync = (container, items, options) => syncList(container, items, { ...options, animate: !first });

const growIn = (gap) => (el) => {
  el.hidden = true;
  expand(el, { gap });
};
const shrinkAway = (gap) => (el) => collapse(el, { gap, remove: true });

/** Chips sit in a wrapping row: they shrink sideways so their neighbours slide over. */
function chipIn(el) {
  const width = el.getBoundingClientRect().width;
  el.animate(
    [
      { width: '0px', paddingLeft: '0px', paddingRight: '0px', marginRight: '-8px', opacity: 0, transform: 'scale(0.85)', overflow: 'hidden' },
      { width: `${width}px`, opacity: 1, transform: 'none', overflow: 'hidden' },
    ],
    { duration: 280, easing: EASE },
  );
}

function chipOut(el) {
  const width = el.getBoundingClientRect().width;
  const anim = el.animate(
    [
      { width: `${width}px`, opacity: 1, transform: 'none', overflow: 'hidden' },
      { width: '0px', paddingLeft: '0px', paddingRight: '0px', marginRight: '-8px', opacity: 0, transform: 'scale(0.85)', overflow: 'hidden' },
    ],
    { duration: 240, easing: EASE, fill: 'forwards' },
  );
  anim.finished.then(() => el.remove(), () => el.remove());
}

/** Shows or hides an "empty" note, growing it rather than popping it in. */
function toggleNote(el, show) {
  if (first) el.hidden = !show;
  else if (show) expand(el);
  else collapse(el);
}

function switchRow({ title, sub, onChange }) {
  const row = $('switchRow').content.firstElementChild.cloneNode(true);
  row.querySelector('.row-title').textContent = title;
  row.querySelector('.row-sub').textContent = sub;
  const input = row.querySelector('input');
  input.setAttribute('aria-label', title);
  input.addEventListener('change', () => onChange(input.checked));
  return row;
}

function setSwitch(row, { checked, disabled, badge = '' }) {
  const input = row.querySelector('input');
  input.checked = checked;
  input.disabled = disabled;
  // Set up after the first value is in, so a new row's switch starts in place.
  enhanceSwitch(input);
  row.querySelector('.badge').textContent = badge;
}

function removeButton(label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'x';
  // Drawn, not the "×" character: a glyph sits off-centre in its box, which shows as the
  // button turns on hover.
  b.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" /></svg>';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

function ruleGroup(host) {
  const group = document.createElement('div');
  group.className = 'group';
  const head = document.createElement('div');
  head.className = 'group-head';
  const name = document.createElement('span');
  name.textContent = host;
  const clear = document.createElement('button');
  clear.type = 'button';
  clear.className = 'link-btn';
  clear.textContent = 'Remove all';
  clear.addEventListener('click', () => update('clearCustomRules', { host }));
  head.append(name, clear);
  group.append(head, document.createElement('ul'));
  return group;
}

function ruleItem(host, selector) {
  const li = document.createElement('li');
  const text = document.createElement('span');
  text.className = 'rule-text';
  // What the element was, in words, when it was hidden with the picker.
  const label = settings.ruleLabels?.[host]?.[selector];
  if (label) {
    const name = document.createElement('span');
    name.className = 'rule-label';
    name.textContent = label;
    text.append(name);
  }
  const code = document.createElement('code');
  code.textContent = selector;
  code.title = selector;
  text.append(code);
  li.append(text, removeButton('Show this element again', () => update('removeCustomRule', { host, selector })));
  return li;
}

let lastEnabled = null;

function render() {
  const on = settings.enabled;
  $('master').checked = on;
  enhanceSwitch($('master'));
  $('whatsNew').checked = settings.whatsNew;
  enhanceSwitch($('whatsNew'));
  swapText($('masterTitle'), on ? 'Protection is on' : 'Protection is off');
  swapText($('masterSub'), on ? 'Blocking in every tab' : 'Nothing is being blocked');
  if (lastEnabled !== null && lastEnabled !== on) play(document.querySelector('.mark'), 'stamp', 600);
  lastEnabled = on;

  // Filter lists and page cleanup
  sync($('lists'), RULESETS, {
    key: (list) => list.id,
    create: (list) =>
      switchRow({
        title: list.name,
        sub: list.description,
        onChange: (v) => update('setList', { id: list.id, enabled: v }),
      }),
    update: (row, list) =>
      setSwitch(row, {
        checked: settings.lists[list.id],
        disabled: !on,
        badge: ruleCounts[list.id] ? `${formatFull(ruleCounts[list.id])} filters` : '',
      }),
  });
  sync($('cosmetic'), COSMETIC, {
    key: (c) => c.id,
    create: (c) =>
      switchRow({
        title: c.name,
        sub: c.description,
        onChange: (v) => update('setCosmetic', { id: c.id, enabled: v }),
      }),
    update: (row, c) => setSwitch(row, { checked: settings.cosmetic[c.id], disabled: !on }),
  });
  $('lists').classList.toggle('dimmed', !on);
  $('cosmetic').classList.toggle('dimmed', !on);

  // Allowed sites
  sync($('allowList'), settings.allowlist, {
    key: (host) => host,
    create: (host) => {
      const li = document.createElement('li');
      li.append(host, removeButton(`Stop allowing ${host}`, () => update('setSiteAllowed', { host, allowed: false })));
      return li;
    },
    enter: chipIn,
    exit: chipOut,
  });
  toggleNote($('allowEmpty'), settings.allowlist.length === 0);

  // Hidden elements, grouped by site
  const hosts = Object.keys(settings.customRules).sort();
  sync($('ruleList'), hosts, {
    key: (host) => host,
    create: ruleGroup,
    update: (group, host) =>
      sync(group.querySelector('ul'), settings.customRules[host], {
        key: (selector) => selector,
        create: (selector) => ruleItem(host, selector),
        enter: growIn(0),
        exit: shrinkAway(0),
      }),
    enter: growIn(0),
    exit: shrinkAway(0),
  });
  toggleNote($('ruleEmpty'), hosts.length === 0);

  renderStats();
  // Switches slide to whatever this render set them to.
  updateSwitches();

  if (first) {
    first = false;
    reveal();
  }
}

function renderStats() {
  // Numbers count up when the page opens and whenever they change.
  const from = first ? { from: 0 } : undefined;
  tweenNumber($('statTotal'), stats.total, formatFull, { ...from, duration: 900 });
  tweenNumber($('statAds'), stats.byList?.ads, formatCount, from);
  tweenNumber($('statTrackers'), stats.byList?.trackers, formatCount, from);
  tweenNumber($('statAnnoyances'), stats.byList?.annoyances, formatCount, from);
  const since = new Date(stats.since || Date.now());
  swapText($('statsSince'), `Since ${since.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`);

  const top = Object.entries(stats.byDomain || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const max = top[0]?.[1] || 1;
  sync($('topList'), top, {
    key: ([domain]) => domain,
    create: ([domain]) => {
      const li = document.createElement('li');
      const bar = document.createElement('span');
      bar.className = 'bar';
      bar.style.width = '0%';
      const name = document.createElement('span');
      name.textContent = domain;
      const count = document.createElement('span');
      count.className = 'n';
      li.append(bar, name, count);
      return li;
    },
    update: (li, [, n]) => {
      const bar = li.querySelector('.bar');
      const width = `${Math.max(4, (n / max) * 100)}%`;
      // Set on the next frame, so new bars grow from zero instead of appearing full.
      requestAnimationFrame(() => {
        bar.style.width = width;
      });
      tweenNumber(li.querySelector('.n'), n, formatFull, { from: 0 });
    },
    enter: growIn(6),
    exit: shrinkAway(6),
  });
  toggleNote($('topEmpty'), top.length === 0);
}

/** Shows the page once it has real content, sections rising in one after another. */
function reveal() {
  if (document.body.classList.contains('ready')) return;
  void document.body.offsetWidth;
  document.body.classList.add('ready');
  rise([document.querySelector('.masthead-inner'), ...document.querySelectorAll('main > *')], { step: 45, distance: 10, duration: 420 });
}
setTimeout(reveal, 1500);

// ---- Actions ----------------------------------------------------------------

async function update(type, payload) {
  saving++;
  epoch++;
  try {
    await send(type, payload);
  } catch (err) {
    console.error('[Nope]', err);
  } finally {
    saving--;
  }
  await load();
}

function showError(el, message) {
  if (!message) return void collapse(el);
  if (el.hidden) {
    el.textContent = el.dataset.text = message;
    expand(el);
  } else {
    swapText(el, message);
  }
}

$('master').addEventListener('change', (e) => update('setEnabled', { enabled: e.target.checked }));
$('whatsNew').addEventListener('change', (e) => update('setWhatsNew', { enabled: e.target.checked }));

$('allowForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const host = normalizeHost($('allowInput').value);
  if (!isValidHost(host)) return showError($('allowError'), 'Enter a domain like example.com');
  showError($('allowError'), '');
  await update('setSiteAllowed', { host, allowed: true });
  $('allowInput').value = '';
});

$('ruleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const host = normalizeHost($('ruleHost').value);
  const selector = $('ruleSelector').value.trim();
  if (!isValidHost(host)) return showError($('ruleError'), 'Enter the site as a domain, like example.com');
  try {
    if (!selector || /[{}]/.test(selector)) throw new Error();
    document.createDocumentFragment().querySelector(selector);
  } catch {
    return showError($('ruleError'), 'That isn’t a valid CSS selector');
  }
  showError($('ruleError'), '');
  await update('addCustomRule', { host, selector });
  $('ruleSelector').value = '';
});

$('resetStats').addEventListener('click', async () => {
  if (!confirm('Reset all Nope statistics? Your settings are not affected.')) return;
  await update('resetStats');
});

$('exportBtn').addEventListener('click', () => {
  const { enabled, lists, cosmetic, allowlist, customRules, ruleLabels, whatsNew } = settings;
  const data = {
    app: 'nope',
    version: 1,
    exportedAt: new Date().toISOString(),
    enabled,
    lists,
    cosmetic,
    allowlist,
    customRules,
    ruleLabels,
    whatsNew,
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'nope-settings.json' });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('importFile').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const note = $('importNote');
  try {
    const data = JSON.parse(await file.text());
    await send('importSettings', { data });
    note.textContent = 'Settings imported.';
  } catch (err) {
    note.textContent = `Couldn’t import that file: ${err instanceof SyntaxError ? 'it isn’t valid JSON' : err.message}.`;
  }
  expand(note);
  await load();
});

// Firefox opens its shortcut settings itself; Chrome and Edge have a page for them.
const SHORTCUT_PAGES = { chrome: 'chrome://extensions/shortcuts', edge: 'edge://extensions/shortcuts' };
$('editShortcut').addEventListener('click', () => {
  if (chrome.commands?.openShortcutSettings) chrome.commands.openShortcutSettings();
  else chrome.tabs.create({ url: SHORTCUT_PAGES[BROWSER] });
});

// ---- Init -------------------------------------------------------------------

$('version').textContent = `Ads? Nope. · Version ${chrome.runtime.getManifest().version}`;

// Statistics need the browser to report matched rules (Firefox doesn't yet).
if (!COUNTS_STATS) $('statsTitle').closest('.panel').hidden = true;

if (chrome.commands?.getAll) {
  chrome.commands.getAll().then((commands) => {
    const shortcut = commands.find((c) => c.name === 'toggle-tab')?.shortcut;
    $('shortcutSub').textContent = shortcut ? `Keyboard shortcut: ${shortcut}` : 'No shortcut assigned';
  });
  if (!chrome.commands.openShortcutSettings && !SHORTCUT_PAGES[BROWSER]) $('editShortcut').hidden = true;
} else {
  // No keyboard shortcuts in this browser (Safari on iPhone).
  $('editShortcut').closest('.row').remove();
}

fetch('../rules/meta.json')
  .then((r) => r.json())
  .then((meta) => {
    ruleCounts = Object.fromEntries(Object.entries(meta.rulesets).map(([id, m]) => [id, m.filters]));
    if (settings) render();
  })
  .catch(() => {});

// Stay in sync with changes made from the popup.
let pending = null;
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area !== 'local') return;
  clearTimeout(pending);
  pending = setTimeout(() => load().catch(() => {}), 150);
});

load().catch((err) => console.error('[Nope]', err));
