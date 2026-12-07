# Publishing Nope on Microsoft Edge Add-ons

Everything Microsoft asks for, in the order Partner Center asks for it. Text in grey boxes is ready to paste. It's free: there is no registration fee.

| What | File |
| --- | --- |
| Extension package to upload | `dist/nope-edge.zip` |
| Logo, 300×300 | [`logo-300x300.png`](logo-300x300.png) |
| Small promotional tile, 440×280 | [`promo-small-440x280.png`](promo-small-440x280.png) |
| Large promotional tile, 1400×560 | [`promo-large-1400x560.png`](promo-large-1400x560.png) |
| Screenshots, 1280×800 (upload in this order) | [`../screenshots/`](../screenshots/) |
| Privacy policy page | [`privacy-policy.md`](privacy-policy.md) |

The package is built with:

```bash
npm run package:edge
```

**Microsoft doesn't allow a listing to mention other browsers**, and wants a privacy policy written for Edge. The texts below follow that, so don't paste from the other stores' guides.

---

## 1. Register (once)

1. Open [Partner Center for Microsoft Edge](https://partner.microsoft.com/dashboard/microsoftedge/public/login) and sign in with a personal Microsoft account (Outlook, Hotmail, Live) or with GitHub. Work and school accounts aren't accepted.
2. **Account country/region:** choose carefully, it can't be changed later.
3. **Account type:** **Individual**. This can't be changed later either. A company account needs business documents and takes much longer.
4. **Publisher display name:** shown publicly as the author. Use the same name as in the other stores.
5. Fill in your contact details, accept the agreement and finish. Wait for the confirmation email if the dashboard isn't open to you yet.

## 2. Upload

1. Click **Create new extension**.
2. Drop `dist/nope-edge.zip` on the page and wait until it's verified.
3. **Continue**.

## 3. Availability

- **Visibility:** Public
- **Markets:** leave all markets selected

**Save & Continue**.

## 4. Properties

- **Category:** **Productivity**. The other ad blockers are there too.
- **Website:** leave empty for now. It's optional, and Nope's website only offers the version for another browser so far.
- **Support contact detail:**
  ```
  https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension/issues
  ```
- **Mature content:** leave unticked

**Save & Continue**.

## 5. Privacy

**Single Purpose Description:**
```
Nope blocks ads and trackers on websites, with controls to turn blocking off everywhere, for a single tab, or for a single site.
```

**Permission justification:** one box for each permission.

`declarativeNetRequest`
```
Blocks ad and tracker network requests using the browser's built-in declarativeNetRequest engine. This is the extension's core function. All rules ship inside the package.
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
Updates the blocked-request statistics every two minutes, within the browser's rate limit for reading matched rules.
```

`contextMenus`
```
Adds a "Hide this element…" item to the right-click menu so users can remove unwanted page elements.
```

Host permission (`<all_urls>`)
```
Ads and cookie banners appear on any website, so the extension needs access to all sites to (1) hide empty ad containers and consent banners with CSS, (2) apply the user's own hidden-element rules, and (3) replace blocked ad and analytics scripts with harmless local stubs so pages that depend on them don't break. No page content is transmitted. The only thing kept from a page is a short description of an element the user chose to hide, stored on the device.
```

**Are you using remote code?** **No, I am not using remote code**

**Data usage:** leave every data type **unticked**. Nope sends nothing from the device. Then tick all the statements under *I certify that the following disclosures are true*.

**Privacy Policy URL:**
```
https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension/blob/main/store/edge/privacy-policy.md
```

**Save & Continue**.

## 6. Store listings

In the **English** row, click **Edit details**. The name and short description come from the package.

**Description** (250 to 10,000 characters):
```
Ads? Nope.

Nope is a fast, private ad blocker for Microsoft Edge. It starts working in every tab the moment you install it, and gets out of your way whenever you want it to.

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
• Blocking runs inside Microsoft Edge's own built-in filtering engine, so it's fast and light
• No accounts, no analytics, no servers: nothing you browse leaves your device
• Settings and statistics stay on your computer, and you can export them as a backup

SEE WHAT'S BLOCKED
• A live count on the toolbar icon for the page you're on
• Lifetime statistics and your most-blocked domains in Settings
• Looks at home in light and dark mode

Good to know: YouTube serves its video ads from the same servers as the videos, so Nope can't block them.

Nope is open source. It uses its own filter lists together with EasyList, EasyPrivacy, EasyList Cookie List and RU AdList.
```

**Extension logo:** `logo-300x300.png`

**Small promotional tile:** `promo-small-440x280.png`

**Large promotional tile:** `promo-large-1400x560.png`

**Screenshots:** all five from `store/screenshots/`, in file-name order (01 → 05).

**YouTube video URL:** leave empty.

**Search terms** (at most seven; add them one at a time):
```
ad blocker
block ads
tracker blocker
anti tracking
pop-up blocker
cookie banners
privacy
```

Click **Save draft**. The English row should now say **Complete**.

## 7. Submit

Click **Publish**. On *Submit your extension*, paste this into **Notes for certification**:
```
Nope is an ad and tracker blocker built on declarativeNetRequest. No account, payment or setup is needed to test it, and it works the same in every region.

HOW TO TEST
1. Install it and open any news site with ads. Ad requests are blocked, empty ad boxes are hidden, and the toolbar icon shows how many requests were blocked.
2. Click the toolbar icon. "This tab" pauses blocking in the current tab, the switch below it allows the site, and the top switch turns Nope off everywhere.
3. Choose "Hide an element", click something on the page, then "Hide". It stays hidden after a reload.
4. Open Settings from the popup for statistics, filter lists, allowed sites and hidden elements.

GOOD TO KNOW
- All blocking rules and scripts are inside the package. Nothing is downloaded and no remote code is used.
- The code is not minified or obfuscated. The source is public: https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension
- The files in rules/ are compiled from public filter lists (EasyList, EasyPrivacy, EasyList Cookie List, RU AdList) and Nope's own lists. They contain the addresses of ad, tracking and coin-mining servers only in order to block them.
- The files in stubs/ are small, inert replacements for blocked ad and analytics scripts, so pages that expect those scripts keep working.
- Nope collects and sends no data. After an update with new features it may open https://nope.stiv.uz/whats-new in a new tab. This can be turned off in Settings.
```

Click **Publish** again to send it.

## 8. What happens next

- Microsoft says certification can take up to seven business days. The status changes to **In the Store** when it's live.
- If it's rejected, the report says which policy it was. Fix it and submit again; nothing is lost.

## Publishing an update later

1. Build the package with the new version number: `npm run package:edge`.
2. Partner Center → Nope → **Packages** → upload the new ZIP → **Continue**.
3. Click **Publish**, and say in the notes for certification what changed.

## Regenerating the images

```bash
npm i -D playwright && npx playwright install chromium
npm run store-assets
```

This also rebuilds the Chrome Web Store images, which share the same screenshots.

## Keeping the privacy policy in step

[`privacy-policy.md`](privacy-policy.md) is the public page the listing links to, so don't move or rename it. When <https://nope.stiv.uz/privacy> changes, change it here too.
