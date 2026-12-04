#!/usr/bin/env node
// Generates the Chrome Web Store images in store/:
//   store/screenshots/01-05 (1280×800), store/promo-small-440x280.jpg,
//   store/promo-marquee-1400x560.jpg
//
// It loads the real extension into Chromium, opens a demo news page
// (scripts/store-assets/demo-article.html, served as news.example.com),
// captures the popup, page, picker and settings in each state, then lays the
// captures out on branded canvases.
//
// Needs Playwright:  npm i -D playwright && npx playwright install chromium
// Usage:             node scripts/build-store-assets.mjs

import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { readFile, writeFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'store');
const DEMO_HOST = 'news.example.com';
const SHORTCUT = 'Alt+Shift+B';

// ---------------------------------------------------------------------------
// 1. Capture the real UI
// ---------------------------------------------------------------------------

const demoHtml = await readFile(path.join(ROOT, 'scripts/store-assets/demo-article.html'));
const server = http.createServer((_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(demoHtml);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const DEMO_URL = `http://${DEMO_HOST}:${server.address().port}/`;

// deviceScaleFactor 2: every capture is HiDPI, so it stays sharp when the
// layouts below scale it down.
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  deviceScaleFactor: 2,
  viewport: { width: 1100, height: 700 },
  args: [
    `--disable-extensions-except=${ROOT}`,
    `--load-extension=${ROOT}`,
    `--host-resolver-rules=MAP ${DEMO_HOST} 127.0.0.1`,
  ],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let [sw] = ctx.serviceWorkers();
sw ??= await ctx.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];
await wait(1500);

const ctl = await ctx.newPage();
await ctl.goto(`chrome-extension://${extId}/options/options.html`);
const act = async (type, payload = {}) => {
  const res = await ctl.evaluate(([t, p]) => chrome.runtime.sendMessage({ type: t, ...p }), [type, payload]);
  if (!res?.ok) throw new Error(`${type}: ${res?.error}`);
  return res.data;
};

const png = (buf) => `data:image/png;base64,${buf.toString('base64')}`;
const shots = {};

// Demo page, protected.
const page = await ctx.newPage();
await page.goto(DEMO_URL);
await wait(1500);
const tabId = await ctl.evaluate(
  async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u))?.id,
  DEMO_URL,
);
const badgeCount = await ctl.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);

// Demo settings and lifetime stats, so the screens look lived-in.
await act('setSiteAllowed', { host: 'example.org', allowed: true });
await act('setSiteAllowed', { host: 'shop.example.net', allowed: true });
await act('addCustomRule', { host: DEMO_HOST, selector: '#promo-strip' });
await act('addCustomRule', { host: DEMO_HOST, selector: '.newsletter-popup' });
await ctl.evaluate(() =>
  chrome.storage.local.set({
    stats: {
      total: 24318,
      byList: { ads: 15902, trackers: 7744, annoyances: 672 },
      byDomain: {
        'doubleclick.net': 6120,
        'googlesyndication.com': 3410,
        'google-analytics.com': 2870,
        'googletagmanager.com': 2215,
        'facebook.com': 1460,
        'adnxs.com': 1122,
        'criteo.com': 905,
        'taboola.com': 760,
      },
      since: Date.now() - 46 * 86400000,
      lastTs: Date.now(),
    },
  }),
);

/** The popup, bound to the demo tab (a real popup can't be opened headless). */
async function popupShot({ dark = false } = {}) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 340, height: 900 });
  await p.addInitScript((id) => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (info) => (info && info.active ? [await chrome.tabs.get(id)] : query(info));
  }, tabId);
  if (dark) await p.emulateMedia({ colorScheme: 'dark' });
  await p.goto(`chrome-extension://${extId}/popup/popup.html`);
  await wait(1300);
  const buf = await p.locator('.app').screenshot();
  await p.close();
  return png(buf);
}

shots.pageActive = png(await page.screenshot());
shots.popupLight = await popupShot();
shots.popupDark = await popupShot({ dark: true });

// Element picker, locked on the newsletter box.
await act('startPicker', { tabId });
await wait(400);
const box = await page.locator('.newsletter-promo').boundingBox();
await page.mouse.move(box.x + 6, box.y + 6);
await page.mouse.click(box.x + 6, box.y + 6);
await wait(400);
shots.picker = png(await page.screenshot());
await page.keyboard.press('Escape');

// Settings page, dark.
const opts = await ctx.newPage();
await opts.emulateMedia({ colorScheme: 'dark' });
await opts.goto(`chrome-extension://${extId}/options/options.html`);
await wait(1200);
shots.optionsDark = png(await opts.screenshot());
await opts.close();

// Paused tab: ads come back. (?quiet: the page sends no real ad requests.)
await act('setTabPaused', { tabId, paused: true });
await page.goto(DEMO_URL + '?quiet');
await wait(1200);
shots.pageBefore = png(await page.screenshot());
shots.popupPaused = await popupShot();
await act('setTabPaused', { tabId, paused: false });

const iconOn = png(await readFile(path.join(ROOT, 'icons/icon-32.png')));
const iconOff = png(await readFile(path.join(ROOT, 'icons/off-32.png')));

// ---------------------------------------------------------------------------
// 2. Lay out the store images
// ---------------------------------------------------------------------------

const MARK = (inverted) => `
  <svg class="mark" viewBox="0 0 128 128"><defs><linearGradient id="ink" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#2d2c35"/><stop offset="1" stop-color="#0c0c10"/></linearGradient></defs>
  <rect x="9" y="9" width="110" height="110" rx="32" fill="${inverted ? '#f4f4f5' : 'url(#ink)'}"/>
  <path d="m45 45 38 38m0-38L45 83" stroke="${inverted ? '#111113' : '#fff'}" stroke-width="16" stroke-linecap="round" fill="none"/></svg>`;

const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { position: relative; overflow: hidden; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif;
    -webkit-font-smoothing: antialiased; }
  .light { color: #111113; background: radial-gradient(900px 560px at 88% 8%, #ffffff 0%, rgba(255,255,255,0) 70%), #e9e9ec; }
  .dark { color: #f4f4f5; background: radial-gradient(900px 600px at 82% 6%, #2a2931 0%, rgba(42,41,49,0) 65%), #0b0b0e; }
  .text { position: absolute; }
  .brand { display: flex; align-items: center; gap: 10px; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; margin-bottom: 26px; }
  .brand .mark { width: 32px; height: 32px; }
  h1 { font-size: 52px; line-height: 1.05; font-weight: 800; letter-spacing: -0.035em; }
  .sub { margin-top: 18px; font-size: 19px; line-height: 1.5; color: #55555d; }
  .dark .sub { color: #a1a1aa; }
  ul { list-style: none; margin-top: 26px; display: flex; flex-direction: column; gap: 12px; }
  li { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 600; }
  li::before { content: ''; flex: none; width: 20px; height: 20px; border-radius: 6px; background: #111113 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'%3E%3Cpath d='m6 10.5 2.6 2.6L14 7.5' stroke='%23fff' stroke-width='2.2' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/20px no-repeat; }
  .window { position: absolute; border-radius: 14px; overflow: hidden; background: #fff;
    box-shadow: 0 40px 90px -30px rgba(17,17,19,.45), 0 0 0 1px rgba(17,17,19,.08); }
  .dark .window { box-shadow: 0 40px 90px -30px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.09); }
  .chrome { height: 44px; display: flex; align-items: center; gap: 14px; padding: 0 14px; background: #f1f3f4; border-bottom: 1px solid #e1e3e6; }
  .dots { display: flex; gap: 7px; }
  .dots i { width: 11px; height: 11px; border-radius: 50%; background: #ff5f57; }
  .dots i:nth-child(2) { background: #febc2e; } .dots i:nth-child(3) { background: #28c840; }
  .url { flex: 1; height: 28px; border-radius: 999px; background: #fff; display: flex; align-items: center; gap: 8px; padding: 0 14px;
    font-size: 13px; color: #3c4043; }
  .url::before { content: ''; width: 9px; height: 11px; border-radius: 2px; border: 1.6px solid #5f6368; border-top-width: 4px; }
  .tools { display: flex; align-items: center; gap: 14px; }
  .ghost { width: 16px; height: 16px; border-radius: 50%; background: #c4c7cb; }
  .ext { position: relative; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; }
  .ext.open { background: rgba(60,64,67,.12); }
  .ext img { width: 16px; height: 16px; display: block; }
  .ext .badge { position: absolute; right: -5px; bottom: 0; min-width: 14px; padding: 0 3px; border-radius: 3px; background: #18181b;
    color: #fff; font: 700 9px/12px -apple-system, sans-serif; text-align: center; box-shadow: 0 0 0 1.5px #f1f3f4; }
  .dark .chrome { background: #35363a; border-color: #2b2c2f; }
  .dark .url { background: #202124; color: #e8eaed; } .dark .url::before { border-color: #9aa0a6; }
  .dark .ghost { background: #5f6368; }
  .dark .ext .badge { box-shadow: 0 0 0 1.5px #35363a; }
  .content img { display: block; width: 100%; }
  .popup { position: absolute; border-radius: 10px; overflow: hidden; background: #fff;
    box-shadow: 0 26px 60px -14px rgba(0,0,0,.4), 0 0 0 1px rgba(0,0,0,.08); }
  .popup.dk { background: #0e0e10; box-shadow: 0 26px 60px -14px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.1); }
  .popup img { display: block; width: 100%; }
  .label { position: absolute; font-size: 14px; font-weight: 700; padding: 6px 12px; border-radius: 999px; background: #fff;
    box-shadow: 0 0 0 1px rgba(17,17,19,.08); display: flex; align-items: center; gap: 8px; }
  .label.on { background: #111113; color: #fff; }
  .label .dot { width: 8px; height: 8px; border-radius: 50%; background: #f59e0b; }
  .label.on .dot { background: #34d399; }
  .center { text-align: center; left: 0; right: 0; }
`;

function windowHtml({ x, y, w, shot, url = DEMO_HOST, icon = iconOn, badge = '', open = false, ratio = 700 / 1100 }) {
  return `
    <div class="window" style="left:${x}px;top:${y}px;width:${w}px">
      <div class="chrome">
        <div class="dots"><i></i><i></i><i></i></div>
        <div class="url">${url}</div>
        <div class="tools"><span class="ghost"></span><span class="ghost"></span>
          <span class="ext ${open ? 'open' : ''}"><img src="${icon}">${badge ? `<span class="badge">${badge}</span>` : ''}</span>
        </div>
      </div>
      <div class="content" style="height:${Math.round(w * ratio)}px;overflow:hidden"><img src="${shot}"></div>
    </div>`;
}

function popupHtml({ x, y, w, shot, dark = false }) {
  return `<div class="popup ${dark ? 'dk' : ''}" style="left:${x}px;top:${y}px;width:${w}px"><img src="${shot}"></div>`;
}

function textHtml({ x, y, w, title, sub, bullets = [], dark = false }) {
  return `
    <div class="text" style="left:${x}px;top:${y}px;width:${w}px">
      <div class="brand">${MARK(dark)}Nope</div>
      <h1>${title}</h1>
      <p class="sub">${sub}</p>
      ${bullets.length ? `<ul>${bullets.map((b) => `<li>${b}</li>`).join('')}</ul>` : ''}
    </div>`;
}

const W = 1280;
const H = 800;
const slides = [
  {
    file: 'screenshots/01-ads-nope.png',
    theme: 'light',
    body:
      textHtml({
        x: 68, y: 205, w: 360,
        title: 'Ads? Nope.',
        sub: 'Fast, private ad and tracker blocking in every tab, from the moment you install it.',
        bullets: ['Blocks ads, trackers and pop-ups', 'Clears cookie banners and empty ad boxes', 'Nothing you browse leaves your device'],
      }) +
      windowHtml({ x: 462, y: 133, w: 770, shot: shots.pageActive, badge: badgeCount, open: true }) +
      popupHtml({ x: 930, y: 173, w: 280, shot: shots.popupLight }),
  },
  {
    file: 'screenshots/02-before-after.png',
    theme: 'light',
    body: `
      <div class="text center" style="top:62px">
        <h1 style="font-size:46px">The page you came for. Nothing else.</h1>
        <p class="sub" style="margin-top:12px">The same article, without Nope and with it.</p>
      </div>
      <div class="label" style="left:64px;top:214px"><span class="dot"></span>Without Nope</div>
      <div class="label on" style="left:660px;top:214px"><span class="dot"></span>With Nope</div>
      ${windowHtml({ x: 64, y: 260, w: 556, shot: shots.pageBefore, icon: iconOff })}
      ${windowHtml({ x: 660, y: 260, w: 556, shot: shots.pageActive, badge: badgeCount })}`,
  },
  {
    file: 'screenshots/03-pause-tab.png',
    theme: 'light',
    body:
      textHtml({
        x: 68, y: 215, w: 360,
        title: 'Off for one tab. On everywhere else.',
        sub: `Pause just this tab with one click or ${SHORTCUT}. Allow a site you want to support, or switch Nope off everywhere.`,
      }) +
      windowHtml({ x: 462, y: 133, w: 770, shot: shots.pageBefore, icon: iconOff, open: true }) +
      popupHtml({ x: 930, y: 173, w: 280, shot: shots.popupPaused }),
  },
  {
    file: 'screenshots/04-hide-anything.png',
    theme: 'light',
    body:
      textHtml({
        x: 68, y: 245, w: 340,
        title: 'Point. Click. Gone.',
        sub: 'Hide any leftover banner, pop-up or widget. Nope remembers it for that site, and you can undo it any time.',
      }) +
      windowHtml({ x: 442, y: 126, w: 790, shot: shots.picker, badge: badgeCount }),
  },
  {
    file: 'screenshots/05-settings-dark.png',
    theme: 'dark',
    body:
      textHtml({
        x: 68, y: 245, w: 350, dark: true,
        title: 'See everything Nope blocks.',
        sub: 'Lifetime stats, filter lists, allowed sites and hidden elements, in light or dark mode.',
      }) +
      windowHtml({ x: 462, y: 133, w: 770, shot: shots.optionsDark, url: 'Nope settings' }),
  },
];

const promoSmall = {
  file: 'promo-small-440x280.jpg',
  w: 440,
  h: 280,
  html: `
    <body class="dark" style="width:440px;height:280px">
      <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px">
        <div style="display:flex;align-items:center;gap:14px">
          <div style="width:68px;height:68px">${MARK(true).replace('class="mark"', 'class="mark" style="width:68px;height:68px"')}</div>
          <div style="font-size:60px;font-weight:800;letter-spacing:-0.045em;line-height:1">Nope</div>
        </div>
        <div style="font-size:17px;color:#a1a1aa;font-weight:500">Ad &amp; tracker blocker</div>
      </div>
    </body>`,
};

const promoMarquee = {
  file: 'promo-marquee-1400x560.jpg',
  w: 1400,
  h: 560,
  html: `
    <body class="dark" style="width:1400px;height:560px">
      ${textHtml({ x: 96, y: 150, w: 460, dark: true, title: '<span style="font-size:76px">Ads? Nope.</span>', sub: 'Fast, private ad and tracker blocking in every tab. Pause it everywhere, or just where you want.' })}
      ${windowHtml({ x: 640, y: 70, w: 820, shot: shots.pageActive, badge: badgeCount, open: true })}
      ${popupHtml({ x: 1080, y: 112, w: 290, shot: shots.popupLight })}
    </body>`,
};

await mkdir(path.join(OUT, 'screenshots'), { recursive: true });
const tmp = await mkdtemp(path.join(os.tmpdir(), 'nope-store-'));
const canvas = await ctx.newPage();

async function render({ file, w, h, html, type }) {
  const src = path.join(tmp, 'slide.html');
  await writeFile(src, `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head>${html}</html>`);
  await canvas.setViewportSize({ width: w, height: h });
  await canvas.goto('file://' + src);
  await wait(300);
  const out = path.join(OUT, file);
  await canvas.screenshot({ path: out, type, scale: 'css', quality: type === 'jpeg' ? 95 : undefined });
  console.log(`store/${file}`);
}

for (const s of slides) {
  await render({ file: s.file, w: W, h: H, type: 'png', html: `<body class="${s.theme}" style="width:${W}px;height:${H}px">${s.body}</body>` });
}
await render({ ...promoSmall, type: 'jpeg' });
await render({ ...promoMarquee, type: 'jpeg' });

await rm(tmp, { recursive: true, force: true });
await ctx.close();
server.close();
