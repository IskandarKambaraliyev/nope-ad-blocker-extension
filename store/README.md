# Publishing Nope to the Chrome Web Store

Everything Google asks for is in this folder, in the order the Developer Dashboard asks for it. Text in grey boxes is ready to paste.

| What | File |
| --- | --- |
| Extension package to upload | [`../dist/nope.zip`](../dist/nope.zip) |
| Screenshots, 1280×800 (upload in this order) | [`screenshots/`](screenshots/) |
| Small promo tile, 440×280 | [`promo-small-440x280.jpg`](promo-small-440x280.jpg) |
| Marquee promo tile, 1400×560 | [`promo-marquee-1400x560.jpg`](promo-marquee-1400x560.jpg) |
| Privacy policy page | [`privacy-policy.html`](privacy-policy.html) |

If the Store listing tab asks for a **store icon (128×128)**, upload [`../icons/icon-128.png`](../icons/icon-128.png). It's the same icon that's inside the ZIP.

---

## Before you start

1. **The privacy policy is online** at <https://nope.stiv.uz/privacy>, on Nope's website. Use that link in the Privacy tab. Privacy questions go to the extension's GitHub issues, so no email address is published. `privacy-policy.html` in this folder is the same text as a standalone page, in case you ever need to host it elsewhere.
2. **Search the store for "Nope"** to make sure no well-known extension already uses the name.

## 1. Register (once)

1. Open the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) with the Google account you want to publish under.
2. Accept the developer agreement and pay the one-time US$5 registration fee.
3. Set a **publisher name** (shown as "Offered by" on the listing) and verify your **contact email** using the link Google sends. The account email can't be changed later.
4. If the dashboard asks whether you are a trader (an EU requirement), answer for your situation. An individual publishing a free extension is usually a non-trader.

## 2. Upload

Click **Add new item** → choose `dist/nope.zip` → **Upload**.

## 3. Store listing tab

**Title:** taken from the package: `Nope — Ad Blocker`

**Summary:** taken from the package:
```
Ads? Nope. Fast, private ad and tracker blocking in every tab. Pause it everywhere, or just on the tab you're on.
```

**Description:**
```
Ads? Nope.

Nope is a fast, private ad blocker for Chrome. It starts working in every tab the moment you install it, and gets out of your way whenever you want it to.

WHAT IT BLOCKS
• Ads from the major ad networks, video ad servers and "around the web" sponsored widgets
• Trackers: analytics, session recorders, data brokers and social-media pixels
• Annoyances: push-notification prompts, pop-up builders and share widgets
• Cookie consent banners from common providers (optional)
• The empty boxes ads leave behind

YOU'RE IN CONTROL
• One switch turns Nope off everywhere
• Pause just the current tab with one click or Alt+Shift+B. Every other tab stays protected
• Always allow ads on a site you want to support
• Hide anything else with the point-and-click picker, or right-click › "Hide this element…"
• Turn each filter list on or off

PRIVATE BY DESIGN
• Blocking runs inside Chrome's own built-in filtering engine, so it's fast and light
• No accounts, no analytics, no servers: nothing you browse leaves your device
• Settings and statistics stay on your computer, and you can export them as a backup

SEE WHAT'S BLOCKED
• A live count on the toolbar icon for the page you're on
• Lifetime statistics and your most-blocked domains in Settings
• Looks at home in light and dark mode

Good to know: YouTube serves its video ads from the same servers as the videos, so Nope can't block them.
```

**Category:** Privacy & Security. If the dashboard shows the older category list, choose Productivity.

**Language:** English

**Graphic assets:**
- Screenshots: upload all five from `screenshots/`, in file-name order (01 → 05).
- Small promo tile: `promo-small-440x280.jpg`
- Marquee promo tile: `promo-marquee-1400x560.jpg`. This is optional, but Google can't feature Nope on the store's front page without one.

**Official URL / Homepage:** `https://nope.stiv.uz`

**Support URL:** `https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension/issues`

## 4. Privacy tab

**Single purpose description:**
```
Nope blocks ads and trackers on websites, with controls to turn blocking off everywhere, for a single tab, or for a single site.
```

**Permission justifications:**

`declarativeNetRequest`
```
Blocks ad and tracker network requests using Chrome's built-in declarativeNetRequest engine. This is the extension's core function.
```

`declarativeNetRequestFeedback`
```
Reads which blocking rules matched so the extension can show the number of blocked requests on the toolbar badge and lifetime totals in Settings. Only counts are kept, on the device.
```

`storage`
```
Saves the user's settings, allowed sites, hidden-element rules and blocking statistics locally on the device.
```

`scripting`
```
Injects the "Hide an element" picker into the current page, only when the user starts it from the popup or the right-click menu.
```

`alarms`
```
Updates the blocked-request statistics every two minutes, within Chrome's rate limit for reading matched rules.
```

`contextMenus`
```
Adds a "Hide this element…" item to the right-click menu so users can remove unwanted page elements.
```

**Host permission justification** (`<all_urls>`):
```
Ads and cookie banners appear on any website, so the extension needs access to all sites to (1) hide empty ad containers and consent banners with CSS, (2) apply the user's own hidden-element rules, and (3) replace blocked ad and analytics scripts (Google Publisher Tag, AdSense, Analytics, Tag Manager) with harmless local stubs so pages that depend on them don't break. No page content is transmitted. The only thing kept from a page is a short description of an element the user chose to hide, stored on the device.
```

**Are you using remote code?** Choose **No, I am not using remote code**. All scripts and filter lists ship inside the package.

**Data usage:** leave every data-type box **unticked**. Nope keeps its settings and counts in Chrome's local storage and never transmits them.

Then tick all three certifications:
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:**
```
https://nope.stiv.uz/privacy
```

## 5. Distribution tab

- **Payments:** Free
- **Visibility:** Public
- **Regions:** All regions

## 6. Submit

Click **Submit for review**.
- Google says most reviews take a few days, but new developers, new extensions and access to all websites can each make it slower. Nope has all three, so allow up to a few weeks.
- If you untick automatic publishing, you have 30 days after approval to publish. After that the submission goes back to draft.
- If it's rejected, the email says why, and you can fix the problem and resubmit from the dashboard.

## Publishing an update later

1. Raise `"version"` in `manifest.json`, for example `1.0.0` → `1.0.1`.
2. Run `npm run package` to rebuild `dist/nope.zip`.
3. In the dashboard, open Nope → **Package** → **Upload new package**, then **Submit for review**.

## Regenerating the store images

The screenshots and tiles are captured from the real extension running on a demo page (`scripts/store-assets/demo-article.html`, shown as `news.example.com`). The statistics in them are demo numbers. To rebuild the images after a UI change:

```bash
npm i -D playwright && npx playwright install chromium
npm run store-assets
```
