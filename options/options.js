import { RULESETS, COSMETIC, send, formatFull, formatCount, normalizeHost, isValidHost } from '../lib/shared.js';

const $ = (id) => document.getElementById(id);

let settings = null;
let stats = null;
let ruleCounts = {};

async function load() {
  [settings, stats] = await Promise.all([send('getSettings'), send('getStats')]);
  render();
}

// ---- Rendering ------------------------------------------------------------

function switchRow({ title, sub, badge, checked, disabled, onChange }) {
  const row = $('switchRow').content.firstElementChild.cloneNode(true);
  row.querySelector('.row-title').textContent = title;
  row.querySelector('.row-sub').textContent = sub;
  row.querySelector('.badge').textContent = badge || '';
  const input = row.querySelector('input');
  input.checked = checked;
  input.disabled = disabled;
  input.setAttribute('aria-label', title);
  input.addEventListener('change', () => onChange(input.checked));
  return row;
}

function removeButton(label, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'x';
  b.textContent = '×';
  b.title = label;
  b.setAttribute('aria-label', label);
  b.addEventListener('click', onClick);
  return b;
}

function render() {
  const on = settings.enabled;
  $('master').checked = on;
  $('masterTitle').textContent = on ? 'Protection is on' : 'Protection is off';
  $('masterSub').textContent = on ? 'Blocking in every tab' : 'Nothing is being blocked';

  // Filter lists
  $('lists').replaceChildren(
    ...RULESETS.map((list) =>
      switchRow({
        title: list.name,
        sub: list.description,
        badge: ruleCounts[list.id] ? `${formatFull(ruleCounts[list.id])} rules` : '',
        checked: settings.lists[list.id],
        disabled: !on,
        onChange: (v) => update('setList', { id: list.id, enabled: v }),
      }),
    ),
  );
  $('cosmetic').replaceChildren(
    ...COSMETIC.map((c) =>
      switchRow({
        title: c.name,
        sub: c.description,
        checked: settings.cosmetic[c.id],
        disabled: !on,
        onChange: (v) => update('setCosmetic', { id: c.id, enabled: v }),
      }),
    ),
  );
  $('lists').classList.toggle('dimmed', !on);
  $('cosmetic').classList.toggle('dimmed', !on);

  // Allowed sites
  $('allowList').replaceChildren(
    ...settings.allowlist.map((host) => {
      const li = document.createElement('li');
      li.append(host, removeButton(`Stop allowing ${host}`, () => update('setSiteAllowed', { host, allowed: false })));
      return li;
    }),
  );
  $('allowEmpty').hidden = settings.allowlist.length > 0;

  // Hidden elements
  const hosts = Object.keys(settings.customRules).sort();
  $('ruleList').replaceChildren(
    ...hosts.map((host) => {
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
      const ul = document.createElement('ul');
      for (const selector of settings.customRules[host]) {
        const li = document.createElement('li');
        const code = document.createElement('code');
        code.textContent = selector;
        code.title = selector;
        li.append(code, removeButton('Show this element again', () => update('removeCustomRule', { host, selector })));
        ul.append(li);
      }
      group.append(head, ul);
      return group;
    }),
  );
  $('ruleEmpty').hidden = hosts.length > 0;

  renderStats();
}

function renderStats() {
  $('statTotal').textContent = formatFull(stats.total);
  $('statAds').textContent = formatCount(stats.byList?.ads);
  $('statTrackers').textContent = formatCount(stats.byList?.trackers);
  $('statAnnoyances').textContent = formatCount(stats.byList?.annoyances);
  const since = new Date(stats.since || Date.now());
  $('statsSince').textContent = `Since ${since.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}`;

  const top = Object.entries(stats.byDomain || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  const max = top[0]?.[1] || 1;
  $('topList').replaceChildren(
    ...top.map(([domain, n]) => {
      const li = document.createElement('li');
      const bar = document.createElement('span');
      bar.className = 'bar';
      bar.style.width = `${Math.max(4, (n / max) * 100)}%`;
      const name = document.createElement('span');
      name.textContent = domain;
      const count = document.createElement('span');
      count.className = 'n';
      count.textContent = formatFull(n);
      li.append(bar, name, count);
      return li;
    }),
  );
  $('topEmpty').hidden = top.length > 0;
}

// ---- Actions ----------------------------------------------------------------

async function update(type, payload) {
  try {
    await send(type, payload);
  } catch (err) {
    console.error('[Nope]', err);
  }
  await load();
}

function showError(el, message) {
  el.textContent = message;
  el.hidden = !message;
}

$('master').addEventListener('change', (e) => update('setEnabled', { enabled: e.target.checked }));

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
  const { enabled, lists, cosmetic, allowlist, customRules } = settings;
  const data = { app: 'nope', version: 1, exportedAt: new Date().toISOString(), enabled, lists, cosmetic, allowlist, customRules };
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
    note.textContent = `Couldn’t import that file: ${err.message || 'invalid JSON'}`;
  }
  note.hidden = false;
  await load();
});

$('editShortcut').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

// ---- Init -------------------------------------------------------------------

$('version').textContent = `Ads? Nope. · Version ${chrome.runtime.getManifest().version}`;

chrome.commands.getAll().then((commands) => {
  const shortcut = commands.find((c) => c.name === 'toggle-tab')?.shortcut;
  $('shortcutSub').textContent = shortcut ? `Keyboard shortcut: ${shortcut}` : 'No shortcut assigned';
});

fetch('../rules/labels.json')
  .then((r) => r.json())
  .then((labels) => {
    ruleCounts = Object.fromEntries(Object.entries(labels).map(([id, map]) => [id, Object.keys(map).length]));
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
