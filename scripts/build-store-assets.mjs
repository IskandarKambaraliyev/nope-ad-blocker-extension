#!/usr/bin/env node
// Generates the Chrome Web Store images in store/:
//   store/screenshots/01-05 (1280×800), store/promo-small-440x280.jpg,
//   store/promo-marquee-1400x560.jpg, and the logo and tiles for Microsoft Edge Add-ons as PNGs
//   in store/edge/ (Edge takes the same screenshots)
//
// It loads the real extension into Chromium, opens a demo news page
// (scripts/store-assets/demo-article.html, served as news.example.com) and captures the
// popup, page, picker and settings. Each screenshot then shows one thing: a short headline
// over a single large piece of the real interface, on a quiet background. Only the
// backgrounds, the headlines and the browser frames are drawn here.
//
// With `firefox` it makes the addons.mozilla.org set instead, in store/firefox/. Firefox can't
// count blocked requests, so those pictures have no numbers: the pages are told that Chrome's
// counting functions are missing, and Nope shows what it shows in Firefox.
//
// Needs Playwright:  npm i -D playwright && npx playwright install chromium
// Usage:             node scripts/build-store-assets.mjs [firefox]

import http from 'node:http';
import path from 'node:path';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIREFOX = process.argv[2] === 'firefox';
const OUT = path.join(ROOT, 'store', FIREFOX ? 'firefox' : '');
const DEMO_HOST = 'news.example.com';
const PAGE = { width: 1040, height: 660 };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const png = (buf) => `data:image/png;base64,${buf.toString('base64')}`;

// ---------------------------------------------------------------------------
// 1. Capture the real interface
// ---------------------------------------------------------------------------

const demoHtml = await readFile(path.join(ROOT, 'scripts/store-assets/demo-article.html'));
const server = http.createServer((_req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(demoHtml);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const DEMO_URL = `http://${DEMO_HOST}:${server.address().port}/`;

// Captured at 3×, because the layouts enlarge parts of the interface.
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  deviceScaleFactor: 3,
  viewport: PAGE,
  args: [
    `--disable-extensions-except=${ROOT}`,
    `--load-extension=${ROOT}`,
    `--host-resolver-rules=MAP ${DEMO_HOST} 127.0.0.1`,
  ],
});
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

const page = await ctx.newPage();
await page.goto(DEMO_URL);
await wait(1500);
const tabId = await ctl.evaluate(
  async (u) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(u))?.id,
  DEMO_URL,
);
const badge = FIREFOX ? '' : await ctl.evaluate((id) => chrome.action.getBadgeText({ tabId: id }), tabId);

// Demo statistics, so the screens look lived-in.
const setDemoStats = () =>
  ctl.evaluate(() =>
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
await setDemoStats();

/** Makes an extension page find the same functions as in Firefox (see COUNTS_* in lib/shared.js). */
const asInFirefox = (p) =>
  p.addInitScript(() => {
    for (const name of ['setExtensionActionOptions', 'getMatchedRules']) {
      Object.defineProperty(chrome.declarativeNetRequest, name, { value: undefined });
    }
  });

/** The popup, bound to the demo tab (a real popup can't be opened headless). */
async function popupShot() {
  const p = await ctx.newPage();
  await p.setViewportSize({ width: 340, height: 900 });
  await p.addInitScript((id) => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = async (info) => (info && info.active ? [await chrome.tabs.get(id)] : query(info));
  }, tabId);
  if (FIREFOX) await asInFirefox(p);
  await p.goto(`chrome-extension://${extId}/popup/popup.html`);
  await wait(1400);
  const el = p.locator('.app');
  const { width, height } = await el.boundingBox();
  const shot = { src: png(await el.screenshot()), w: width, h: height };
  await p.close();
  return shot;
}

const shots = { popup: await popupShot() };
shots.clean = png(await page.screenshot());

// The picker, with the newsletter box chosen.
await page.setViewportSize({ width: 1040, height: 480 });
await wait(400);
await act('startPicker', { tabId });
await wait(400);
const box = await page.locator('.newsletter-promo').boundingBox();
await page.mouse.move(box.x + 6, box.y + 6);
await page.mouse.click(box.x + 6, box.y + 6);
await wait(900);
shots.picker = png(await page.screenshot());
await page.keyboard.press('Escape');
await page.setViewportSize(PAGE);

const opts = await ctx.newPage();
if (FIREFOX) await asInFirefox(opts);
await opts.emulateMedia({ colorScheme: 'dark' });
await opts.setViewportSize({ width: 900, height: 640 });
await opts.goto(`chrome-extension://${extId}/options/options.html`);
await wait(1800);
shots.settings = png(await opts.screenshot());
await opts.close();

// Paused: the ads come back. (?quiet: the page sends no real ad requests.)
await act('setTabPaused', { tabId, paused: true });
await page.goto(DEMO_URL + '?quiet');
await wait(1200);
shots.ads = png(await page.screenshot());
shots.paused = await popupShot();
await act('setTabPaused', { tabId, paused: false });

// For the marquee: a wider page, and a popup that lists hidden elements.
await act('addCustomRule', { host: DEMO_HOST, selector: '#promo-strip' });
await act('addCustomRule', { host: DEMO_HOST, selector: '.newsletter-popup' });
await page.setViewportSize({ width: 1100, height: 700 });
await page.goto(DEMO_URL);
await wait(1500);
shots.marqueePage = png(await page.screenshot());
await setDemoStats(); // the page was loaded again, and its blocks counted
shots.marqueePopup = await popupShot();

const iconOn = png(await readFile(path.join(ROOT, 'icons/icon-48.png')));
const iconOff = png(await readFile(path.join(ROOT, 'icons/off-32.png')));

// ---------------------------------------------------------------------------
// 2. Screenshots
// ---------------------------------------------------------------------------

const CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { position: relative; overflow: hidden; -webkit-font-smoothing: antialiased;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; }
  .light { color: #111113; background: linear-gradient(#fbfbfc, #ececef); }
  .dark { color: #f5f5f7; background: radial-gradient(980px 620px at 50% 72%, #45444f 0%, #2a2931 34%, #17171b 66%, #0d0d10 100%); }
  .head { position: absolute; left: 0; right: 0; top: 62px; text-align: center; }
  h1 { font-size: 66px; line-height: 1.04; font-weight: 700; letter-spacing: -0.032em; word-spacing: 0.05em; }
  h1 em { margin-left: 0.07em; }
  .sub { margin-top: 16px; font-size: 25px; line-height: 1.4; letter-spacing: -0.014em; color: #6e6e76; }
  .dark .sub { color: #a0a0a9; }
  img { display: block; width: 100%; }
  .obj { position: absolute; overflow: hidden; background: #fff; border-radius: 18px;
    box-shadow: 0 0 0 1px rgba(17,17,19,.06), 0 2px 4px rgba(17,17,19,.04), 0 14px 28px -8px rgba(17,17,19,.12), 0 50px 90px -24px rgba(17,17,19,.28); }
  .dark .obj { box-shadow: 0 0 0 1px rgba(255,255,255,.1), 0 30px 60px -12px rgba(0,0,0,.5), 0 70px 120px -20px rgba(0,0,0,.7); }
  .bar { position: relative; height: 46px; background: #fff; border-bottom: 1px solid #ececef; }
  .bar i { position: absolute; top: 18px; width: 10px; height: 10px; border-radius: 50%; background: #dcdce0; }
  .bar span { position: absolute; left: 50%; top: 9px; transform: translateX(-50%); width: 300px; height: 28px; border-radius: 9px; background: #f4f4f6;
    font-size: 13px; line-height: 28px; text-align: center; color: #55555d; }
  .bar .ext { position: absolute; right: 30px; top: 11px; width: 22px; height: 22px; }
  .bar .ext b { position: absolute; left: 15px; top: 14px; padding: 0 3.5px; border-radius: 4px; background: #18181b; color: #fff; font-size: 9px; line-height: 12px; box-shadow: 0 0 0 1.5px #fff; }
  .obj.dk { background: #0b0b0d; }
  .dk .bar { background: #17171a; border-color: #26262a; } .dk .bar i { background: #3a3a40; } .dk .bar span { background: #232327; color: #b5b5bd; }
`;

const head = (title, sub) => `<div class="head"><h1>${title}</h1><p class="sub">${sub}</p></div>`;

function browser({ x, y, w, shot, url = DEMO_HOST, icon = iconOn, count = badge, dark = false, h = '' }) {
  return `<div class="obj ${dark ? 'dk' : ''}" style="left:${x}px;top:${y}px;width:${w}px;${h ? `height:${h}px` : ''}">
    <div class="bar"><i style="left:18px"></i><i style="left:35px"></i><i style="left:52px"></i><span>${url}</span>
      ${icon ? `<div class="ext"><img src="${icon}">${count ? `<b>${count}</b>` : ''}</div>` : ''}</div>
    <img src="${shot}"></div>`;
}

const popup = ({ x, y, k, shot }) =>
  `<div class="obj" style="left:${x}px;top:${y}px;width:${shot.w * k}px;border-radius:${18 * k}px"><img src="${shot.src}"></div>`;

const center = (w) => (1280 - w) / 2;

const settingsWidth = FIREFOX ? 1024 : 1000; // ends the picture between two rows
const settings = browser({ x: center(settingsWidth), y: 242, w: settingsWidth, shot: shots.settings, url: 'Nope settings', icon: '', dark: true });

const screens = {
  '01-ads-nope': ['dark', () => head('Ads? Nope.', 'Fast, private ad and tracker blocking in every tab.') + popup({ x: center(340 * 1.22), y: 242, k: 1.22, shot: shots.popup })],
  '02-the-page': ['light', () =>
    head('The page you came for.', 'Without the ads, pop-ups and cookie banners around it.') +
    browser({ x: 576, y: 272, w: 640, shot: shots.ads, icon: iconOff, count: '' }) +
    browser({ x: 64, y: 240, w: 740, shot: shots.clean })],
  '03-one-tab': ['light', () => head('Pause one tab.<em></em> Not the rest.', 'One click or Alt+Shift+B. Every other tab stays protected.') + popup({ x: center(340 * 1.75), y: 246, k: 1.75, shot: shots.paused })],
  '04-hide-anything': ['light', () => head('Hide anything else.', 'Pick it once and it stays gone on that site.') + browser({ x: center(980), y: 242, w: 980, shot: shots.picker })],
  ...(FIREFOX
    ? { '05-your-choice': ['dark', () => head('Block what you choose.', 'Every list has its own switch.') + settings] }
    : { '05-statistics': ['dark', () => head('See what never loaded.', 'Lifetime totals, kept only on your device.') + settings] }),
};

// ---------------------------------------------------------------------------
// 3. Promo tiles
// ---------------------------------------------------------------------------

const PROMO_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { position: relative; overflow: hidden; -webkit-font-smoothing: antialiased; color: #f4f4f5;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif;
    background: radial-gradient(900px 600px at 82% 6%, #2a2931 0%, rgba(42,41,49,0) 65%), #0b0b0e; }
  img { display: block; width: 100%; }
  .tile { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; }
  .tile div { display: flex; align-items: center; gap: 14px; font-size: 60px; font-weight: 800; letter-spacing: -0.045em; line-height: 1; }
  .tile svg { width: 68px; height: 68px; }
  .tile p { font-size: 17px; font-weight: 500; color: #a1a1aa; }
  .text { position: absolute; left: 96px; top: 150px; width: 460px; }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 26px; font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
  .brand svg { width: 32px; height: 32px; }
  h1 { font-size: 76px; line-height: 1.05; font-weight: 800; letter-spacing: -0.024em; }
  .text p { margin-top: 18px; font-size: 19px; line-height: 1.5; color: #a1a1aa; }
  .window { position: absolute; left: 640px; top: 70px; width: 820px; border-radius: 14px; overflow: hidden;
    box-shadow: 0 40px 90px -30px rgba(0,0,0,.8), 0 0 0 1px rgba(255,255,255,.09); }
  .chrome { position: relative; height: 44px; background: #35363a; border-bottom: 1px solid #2b2c2f; }
  .chrome i { position: absolute; top: 16px; width: 11px; height: 11px; border-radius: 50%; }
  .chrome i.tool { top: 14px; width: 16px; height: 16px; background: #5f6368; }
  .url { position: absolute; left: 75px; top: 8px; width: 629px; height: 28px; padding-left: 16px; border-radius: 14px; background: #202124;
    font-size: 13px; line-height: 28px; color: #e8eaed; }
  .popup { position: absolute; left: 1080px; top: 112px; width: 290px; border-radius: 10px; overflow: hidden; background: #fff;
    box-shadow: 0 26px 60px -14px rgba(0,0,0,.4), 0 0 0 1px rgba(0,0,0,.08); }
`;

const MARK = `<svg viewBox="0 0 128 128"><rect x="9" y="9" width="110" height="110" rx="32" fill="#f4f4f5"/>
  <path d="m45 45 38 38m0-38L45 83" stroke="#111113" stroke-width="16" stroke-linecap="round" fill="none"/></svg>`;

// The toolbar icon's mark, filling the square: Edge shows the logo on its own background.
const edgeLogo = `<svg viewBox="9 9 110 110" width="300" height="300" style="display:block"><defs><linearGradient id="ink" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#2d2c35"/><stop offset="1" stop-color="#0c0c10"/></linearGradient></defs>
  <rect x="9" y="9" width="110" height="110" rx="32" fill="url(#ink)"/>
  <path d="m45 45 38 38m0-38L45 83" stroke="#fff" stroke-width="16" stroke-linecap="round" fill="none"/></svg>`;

const promoSmall = `<div class="tile"><div>${MARK}Nope</div><p>Ad &amp; tracker blocker</p></div>`;

const promoMarquee = `
  <div class="text"><div class="brand">${MARK}Nope</div><h1>Ads? Nope.</h1>
    <p>Fast, private ad and tracker blocking in every tab. Pause it everywhere, or just where you want.</p></div>
  <div class="window"><div class="chrome">
    <i style="left:14px;background:#ff5f57"></i><i style="left:32px;background:#febc2e"></i><i style="left:50px;background:#28c840"></i>
    <div class="url">${DEMO_HOST}</div><i class="tool" style="left:718px"></i><i class="tool" style="left:748px"></i></div>
    <img src="${shots.marqueePage}"></div>
  <div class="popup"><img src="${shots.marqueePopup.src}"></div>`;

// ---------------------------------------------------------------------------
// 4. Render
// ---------------------------------------------------------------------------

await mkdir(path.join(OUT, 'screenshots'), { recursive: true });
const canvas = await ctx.newPage();

async function render({ file, width = 1280, height = 800, css, theme = '', body }) {
  await canvas.setViewportSize({ width, height });
  await canvas.setContent(
    `<!doctype html><html><head><meta charset="utf-8"><style>${css} body { width: ${width}px; height: ${height}px; }</style></head><body class="${theme}">${body}</body></html>`,
  );
  await wait(400);
  const jpeg = file.endsWith('.jpg') ? { type: 'jpeg', quality: 95 } : {};
  await canvas.screenshot({ path: path.join(OUT, file), scale: 'css', omitBackground: !jpeg.type, ...jpeg });
  console.log(path.relative(ROOT, path.join(OUT, file)));
}

for (const [name, [theme, body]] of Object.entries(screens)) {
  await render({ file: `screenshots/${name}.png`, css: CSS, theme, body: body() });
}
// addons.mozilla.org has no promo tiles.
if (!FIREFOX) {
  for (const file of ['promo-small-440x280.jpg', 'edge/promo-small-440x280.png']) {
    await render({ file, width: 440, height: 280, css: PROMO_CSS, body: promoSmall });
  }
  for (const file of ['promo-marquee-1400x560.jpg', 'edge/promo-large-1400x560.png']) {
    await render({ file, width: 1400, height: 560, css: PROMO_CSS, body: promoMarquee });
  }
  await render({ file: 'edge/logo-300x300.png', width: 300, height: 300, css: 'body { margin: 0; }', body: edgeLogo });
}

await ctx.close();
server.close();
