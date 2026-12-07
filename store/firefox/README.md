# Publishing Nope on Firefox Add-ons

Everything addons.mozilla.org asks for, in the order its screens ask for it. Text in grey boxes is ready to paste. It's free: Mozilla charges nothing to publish.

| What | File |
| --- | --- |
| Add-on package to upload | `dist/nope-firefox.zip` |
| Source code to upload | `dist/nope-firefox-source.zip` |
| Screenshots, 1280×800 (upload in this order) | [`screenshots/`](screenshots/) |
| Icon, 128×128 | [`../../icons/icon-128.png`](../../icons/icon-128.png) |

Both ZIPs are built with:

```bash
npm run package:firefox
npm run source:firefox
```

Always build them together, so the source matches the package.

---

## Before you start

1. **Try the package once** in Firefox: open `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → `dist/nope-firefox.zip`.
2. **Two things are permanent.** The add-on's id (`nope@stiv.uz`) can't change after the first upload, and a version number can't be used twice, even if you delete that version.

## 1. Sign in

1. Open the [Add-on Developer Hub](https://addons.mozilla.org/developers/) and sign in with a Mozilla account, or create one.
2. Mozilla requires **two-step authentication** for developers. Turn it on when asked, and keep the recovery codes somewhere safe: losing them can mean losing access to the add-on.
3. Set a **display name** in your profile. It's shown publicly as the author.

## 2. Upload

1. Click **Submit a New Add-on** (or *Submit Your First Add-on*) and accept the agreement if it's shown.
2. *How to Distribute this Version*: choose **On this site** → **Continue**.
3. *Upload Version*: select `dist/nope-firefox.zip` and wait for the checks. Expect **0 errors and 4 warnings**. The warnings don't stop you, and the notes to the reviewer explain them.
4. *Which applications is this version compatible with?* Tick **Firefox** only. Leave **Firefox for Android** unticked: Nope hasn't been tested there.
5. **Continue**.

## 3. Source code

*Do You Need to Submit Source Code?* Choose **Yes** and upload `dist/nope-firefox-source.zip`. Nope's blocking rules are generated from filter lists, so Mozilla needs to be able to rebuild them.

## 4. Describe Add-on

**Name** (filled in from the package):
```
Nope — Ad Blocker
```

**Add-on URL:**
```
nope-ad-blocker
```

**Summary** (filled in from the package, at most 250 characters):
```
Ads? Nope. Fast, private ad and tracker blocking in every tab. Pause it everywhere, or just on the tab you're on.
```

If the form says the name and summary together may only have 70 characters, use this instead:
```
Fast, private ad and tracker blocking in every tab
```

**Description:**
```
Ads? Nope.

Nope is a fast, private ad blocker for Firefox. It starts working in every tab the moment you install it, and gets out of your way whenever you want it to.

**What it blocks**

- Ads from the major ad networks, video ad servers and "around the web" sponsored widgets
- Trackers: analytics, session recorders, data brokers and social-media pixels
- Annoyances: push-notification prompts, pop-up builders and share widgets
- Cookie consent banners from common providers (optional)
- The empty boxes ads leave behind

**You're in control**

- One switch turns Nope off everywhere
- Pause just the current tab with one click or Alt+Shift+B (Option+Shift+B on a Mac). Every other tab stays protected
- Always allow ads on a site you want to support
- Hide anything else with the point-and-click picker, or right-click and choose "Hide this element…"
- Turn each filter list on or off

**Private by design**

- Blocking runs inside Firefox's own built-in filtering engine, so it's fast and light
- No accounts, no analytics, no servers: nothing you browse leaves your device
- Your settings stay on your computer, and you can export them as a backup

**Good to know**

- Firefox doesn't tell add-ons how many requests they blocked, so Nope shows no counter or statistics here. Blocking works the same.
- YouTube serves its video ads from the same servers as the videos, so Nope can't block them.

Nope is open source. It uses its own filter lists together with EasyList, EasyPrivacy, EasyList Cookie List and RU AdList.
```

**This add-on is experimental:** leave unticked.

**This add-on requires payment…:** leave unticked.

**Categories:** **Privacy & Security** only.

**Support email:** leave empty. It would be public.

**Support website:**
```
https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension/issues
```

**License:** **MIT License**

**This add-on has a Privacy Policy:** tick it and paste the text below. Mozilla only requires one from add-ons that send data, but people look for it on an ad blocker.
```
Nope does not collect, transmit, sell or share any of your data. Everything it stores stays in Firefox on your own device, and is deleted when you remove the add-on.

**What Nope stores on your device**

- Your settings: whether protection is on, and which filter lists and page-cleanup options are enabled.
- Allowed sites: the website addresses you chose to allow ads on.
- Hidden elements: for each site where you used "Hide an element", the site's address, the CSS selector of what you hid, and a short description so you can recognise it later.
- Paused tabs: the internal numbers of tabs you paused. These are cleared when you close the tab or Firefox.

Nope keeps no history of the pages you visit and no statistics in Firefox.

**What Nope does not do**

- No analytics, telemetry, crash reports, accounts or servers.
- No remote code. All filter lists and scripts ship inside the add-on and change only when it is updated.

After an update with new features, Nope may open its What's new page (nope.stiv.uz/whats-new) in a new tab, like a link you clicked. The address carries only the old and new version numbers, and the site has no analytics or cookies. You can turn this off in Nope's settings.

Questions about privacy? Open an issue at https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension/issues
```

**Notes to Reviewer:**
```
Nope is an ad and tracker blocker built on declarativeNetRequest. No account, payment or setup is needed to test it.

HOW TO TEST
1. Install it and open any news site with ads: ad requests are blocked and empty ad boxes are hidden.
2. Click the toolbar button. "This tab" pauses blocking in the current tab, the switch below it allows the site, and the top switch turns Nope off everywhere.
3. Choose "Hide an element", click something on the page, then "Hide". It stays hidden after a reload.

HOW TO BUILD
The attached source is the public repository (https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension) without its store images and agent notes.
Requirements: Node.js 18 or newer (built with Node 24 on macOS) and the "zip" command (Ubuntu: sudo apt install zip). There are no npm dependencies, so no "npm install", and the build does not use the network.
Run in the source folder:
    npm run package:firefox
The result is dist/nope-firefox.zip. Its files are identical to the uploaded package except for the build time ("builtAt") in rules/meta.json.

GENERATED FILES
- rules/ and content/generic.css are compiled by scripts/build-rules.mjs from the filter lists in filters/.
- icons/*.png are drawn by scripts/build-icons.mjs.
- manifest.json is written for Firefox by scripts/package.mjs.
All other code is hand-written and is not minified, bundled or transpiled.

VALIDATOR WARNINGS
- Coin miner in rules/trackers.json: these are rules that BLOCK coin-mining scripts (from EasyPrivacy). Nope contains no miner.
- setExtensionActionOptions and getMatchedRules are not supported: the same code runs in Chrome. Both are checked for first and never called in Firefox.
- Firefox for Android minimum version: this version is for desktop Firefox only.

PERMISSIONS
- declarativeNetRequest: blocks ad and tracker requests.
- Access to all websites: ads appear on any site. Used to hide empty ad boxes and cookie banners, to apply the user's own hidden elements, and to replace blocked Google ad and analytics scripts with the small local files in stubs/ so pages don't break.
- scripting: opens the element picker on a page, only when the user asks for it.
- storage: settings, on the device only.
- contextMenus: the "Hide this element…" item.

DATA
Nope collects and sends nothing, and loads no remote code. The one time it opens a website by itself is after an update with new features: it opens https://nope.stiv.uz/whats-new in a new tab, with the old and new version numbers in the address. This can be turned off in Settings.

LICENCES
Nope's code is MIT. The bundled filter lists keep their own licences (CC BY-SA 3.0 and CC BY 3.0), listed in NOTICE.
```

Click **Submit Version**.

## 5. Finish the product page

On the last screen, click **Manage Listing** (later: Developer Hub → Nope → *Edit Product Page*).

**Images → Icon:** upload `icons/icon-128.png` if the page doesn't already show Nope's icon.

**Images → Screenshots:** upload the five pictures in order, each with its caption:

| File | Caption |
| --- | --- |
| `01-ads-nope.png` | Ads and trackers are blocked in every tab. Everything you need is one click away. |
| `02-the-page.png` | The same article with Nope (front) and without it (back). |
| `03-one-tab.png` | Pause blocking in one tab. The others stay protected. |
| `04-hide-anything.png` | Point at anything that's left, click, and it's gone on that site. |
| `05-your-choice.png` | Choose which filter lists to use. |

**Additional Details → Homepage:**
```
https://nope.stiv.uz
```

**Additional Details → Tags:** tick `ad blocker`, `anti tracker`, `content blocker` and `privacy`.

## 6. What happens next

- Mozilla says publishing can take up to 24 hours, or longer if a person reviews it. You get an email either way.
- Mozilla can also review an add-on after it's published. If they ask for something, reply from the link in their email.
- The public address will be <https://addons.mozilla.org/firefox/addon/nope-ad-blocker/>.

## Publishing an update later

1. Build both ZIPs with the new version number.
2. Developer Hub → Nope → **Upload New Version**. Upload the package, then the source, as above.
3. Paste the notes to the reviewer again if the form is empty.

Firefox updates everyone automatically once the version is published.

## Regenerating the screenshots

```bash
npm i -D playwright && npx playwright install chromium
npm run store-assets:firefox
```

Firefox can't count blocked requests, so these pictures have no numbers and show the filter lists where the Chrome set shows statistics. Don't upload the Chrome screenshots here: they show things Firefox users won't have.
