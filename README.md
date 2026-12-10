# Nope — Ad Blocker for Chrome, Edge and Firefox

A Manifest V3 ad and tracker blocker. It runs in every tab automatically, and you can switch it off everywhere, for one tab, or for one site.

[Add to Chrome](https://chromewebstore.google.com/detail/nkhdljhhbjkdajoapnjeghecaeioagll) · [Add to Edge](https://microsoftedge.microsoft.com/addons/detail/dpodfkneimnofjplbecgpkgfoifbpjem) · [Add to Firefox](https://addons.mozilla.org/firefox/addon/nope-ad-blocker/) · Website: <https://nope.stiv.uz> · Privacy policy: <https://nope.stiv.uz/privacy>

## Install (developer mode)

1. Download this repository: **Code → Download ZIP** on GitHub, then unzip it. (Or `git clone` it.)
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the unzipped folder (the one containing `manifest.json`).
4. Pin Nope from the puzzle-piece menu so its ✕ icon sits in your toolbar.

No build step is needed to load it: the compiled rules and icons are already in the folder.

## Using it

| Control | Where | What it does |
| --- | --- | --- |
| **Master switch** | Popup header, or Settings | Turns all blocking and page cleanup off/on in every tab. |
| **This tab** | Popup | Pauses blocking in the current tab only. Other tabs stay protected. The pause lasts until you switch it back on or close the tab. |
| **This site** | Popup | Always allow ads on this domain and its subdomains. |
| **Hide an element** | Popup, or right-click → *Hide this element…* | Point-and-click picker. ↑/↓ widen or narrow the selection, Enter hides, Esc cancels. The choice is saved for that site. |
| **⌥⇧B / Alt+Shift+B** | Keyboard | Pauses or resumes the current tab. Change it at `chrome://extensions/shortcuts`. |

The toolbar badge shows how many requests were blocked on the current page. The icon turns grey when the tab is paused, the site is allowed, or protection is off.

**Settings** (popup → Settings) has lifetime statistics, the filter-list switches, cookie-banner hiding, allowed sites, the hidden elements you've saved, and JSON export/import.

## Filter lists

Nope combines its own hand-picked lists with the community lists most ad blockers use:

| Ruleset | Lists | Switched by |
| --- | --- | --- |
| `ads` | Nope's `filters/ads.txt`, [EasyList](https://easylist.to/), [RU AdList](https://forums.lanik.us/viewforum.php?f=102) (Russian, Ukrainian, Uzbek and Kazakh sites) | Settings → Ads |
| `trackers` | Nope's `filters/trackers.txt`, [EasyPrivacy](https://easylist.to/) | Settings → Trackers & analytics |
| `annoyances` | Nope's `filters/annoyances.txt` | Settings → Annoyances |
| `cookies` | [EasyList Cookie List](https://easylist.to/) | Settings → Hide cookie banners |

`scripts/build-rules.mjs` compiles roughly 190,000 filters into about 21,000 declarativeNetRequest rules (Chrome guarantees an extension 30,000). Plain `||domain^` filters with the same options are merged into a few large rules, which is how they fit. It also compiles the lists' element-hiding filters: generic ones into `content/generic.css`, site-specific ones into `rules/cosmetic/` (128 files by site, so the service worker reads only the slice a page needs). The build prints what it compiled and what it had to skip.

Chrome's engine cannot express some filters, so they are skipped: regular-expression filters, `$popup`, `$csp`, `$removeparam`, scriptlets (`##+js`) and procedural element hiding (`:has-text()` and the like). The generic part of the Cookie List (about 15,000 selectors) is also left out to keep pages light; Nope's own `content/cosmetic.css` covers the big consent tools, and the list's network rules and site-specific rules still apply.

To update the community lists:

```bash
npm run update-lists   # downloads the latest lists into filters/third-party/
npm run build          # recompiles rules/ and content/generic.css
```

Then test, raise the version in `manifest.json`, and publish. The lists stay under their own licences; see [NOTICE](NOTICE).

## How it works

- **Network blocking** uses Chrome's built-in `declarativeNetRequest` engine with four static rulesets (`rules/ads.json`, `rules/trackers.json`, `rules/annoyances.json`, `rules/cookies.json`). Chrome applies them itself, so blocking keeps working while the service worker sleeps and costs almost nothing. Rule priorities: list blocks 1, Nope's own blocks 2, script stubs 3, list exceptions (`@@`) 4, `$important` blocks 5, the user's pause/allow rules 100.
- **Script stubs** (`stubs/`): instead of plain-blocking Google Publisher Tag, AdSense, Analytics and Tag Manager, Nope serves small inert replacements. Pages that call `googletag.cmd.push(…)` or wait for an analytics `hitCallback`/`event_callback` before following a link keep working.
- **Pause this tab**: a session-scoped `allow` rule limited to that tab id (priority 100, above every list rule).
- **Allow this site**: one dynamic `allowAllRequests` rule listing every allowed domain.
- **Master switch**: enables or disables the static rulesets.
- **Page cleanup**: `content/cosmetic.css` (Nope's own, every frame) and `content/generic.css` (the lists' generic filters, top-level pages) are injected before the page renders, so ads don't flash. Each rule is gated on an attribute of `<html>` that `content/cosmetic.js` sets from the shared state, which lets pause/allow/off take effect instantly without a reload. Each top-level page also asks the service worker for its site's filters from `rules/cosmetic/` (matched on the host, its parent domains and `name.*` forms, minus the lists' `#@#` exceptions) and injects them.
- **Statistics** come from `declarativeNetRequest.getMatchedRules`, polled every 2 minutes within Chrome's rate limit (20 calls per 10 minutes).
- Nope's own domain rules apply only to **third-party** requests. That way ad and analytics companies' own dashboards (Hotjar, Mixpanel and so on) still work when you visit them directly. The community lists keep their own options.

## Editing the filter lists

Nope's own lists are `filters/*.txt`, written in a subset of Adblock Plus syntax (the same subset the community lists are compiled with):

```
||example.com^                         block a domain and its subdomains
||example.com/ads/$script,image        block a path, only for those resource types
||tracker.com^$domain=~app.tracker.com never on app.tracker.com
||cdn.example.com/lib.js$script,redirect=gtm.js   serve stubs/gtm.js instead
@@||example.com/needed.js              exception
0.0.0.0 example.com                    hosts-file lines also work
```

Plain `||domain^` lines take the list's `! @default third-party` option. After editing, rebuild and reload:

```bash
npm run build      # filters → rules/, content/generic.css, and regenerates icons/
```

Then click the reload icon on Nope's card in `chrome://extensions`.

## Publishing

```bash
npm run package           # → dist/nope.zip, for the Chrome Web Store
npm run package:edge      # → dist/nope-edge.zip, for Microsoft Edge Add-ons (the same files)
npm run package:firefox   # → dist/nope-firefox.zip, for addons.mozilla.org
```

`node scripts/package.mjs firefox --unpacked <dir>` also writes the files to `<dir>/firefox`, to load by hand (Firefox: `about:debugging` → This Firefox → Load Temporary Add-on → its `manifest.json`).

The Chrome Web Store asks you to justify each permission:

- `declarativeNetRequest` / `declarativeNetRequestFeedback`: blocking, plus the per-page counter and statistics.
- `<all_urls>` host access: page cleanup on every site, and the script stubs (redirects need host access).
- `scripting`: inject the element picker.
- `storage`, `alarms`, `contextMenus`: settings, the stats poll, and the right-click menu.

## Firefox and Edge

The code is the same in every browser and checks at run time where it is (`BROWSER` in `lib/shared.js`). Edge takes the Chrome package as it is. For Firefox, `scripts/package.mjs` writes its own manifest: the background runs as an event page instead of a service worker, the add-on id is `nope@stiv.uz` (permanent once listed), desktop Firefox 140 or newer, and it states that Nope collects no data.

What differs in Firefox:

- **No counts.** Firefox can't yet report which rules matched (`getMatchedRules`) or show the blocked count on the toolbar icon, so the popup says what Nope does instead of a number, and the statistics are hidden. Blocking itself works the same.
- **30,000 rules at most.** Firefox loads up to 30,000 rules from the rulesets that start enabled and has no shared pool to borrow from, so a ruleset that doesn't fit is dropped whole. `npm run package:firefox` stops with an error if the lists grow past that.
- **Site access can be taken back** in Firefox's add-on settings. Blocking keeps working without it, but page cleanup doesn't; the popup then offers to allow it again.
- Frames ask the background for their tab's site and pause state, because Firefox has no `location.ancestorOrigins` and doesn't share session storage with content scripts.

The listing texts, notes to the reviewers and upload steps are in [store/firefox/README.md](store/firefox/README.md) and [store/edge/README.md](store/edge/README.md).

### Building the Firefox package from source

addons.mozilla.org reviewers rebuild the package, because `rules/`, `content/generic.css` and `icons/` are generated. You need Node.js 18 or newer and the `zip` command. There is nothing to install with npm, and the build doesn't use the network:

```bash
npm run package:firefox   # → dist/nope-firefox.zip
```

The result matches the published package except for the build time (`builtAt`) in `rules/meta.json`. `npm run source:firefox` packs the source to upload with it, as `dist/nope-firefox-source.zip`.

## Limitations

- Filters Chrome's engine cannot express are skipped (see Filter lists). Some sites need those — scriptlets in particular — to remove every ad.
- The community lists are a snapshot taken at build time; they update when a new version of Nope is published.
- YouTube video ads come from the same servers as the videos, so network blocking can't remove them.
- Browsers don't let extensions run on their own pages (`chrome://`, `edge://`, `about:`) or their add-on stores.

## License

[MIT](LICENSE) © 2026 Takhirjanovich. The bundled community filter lists keep their own licences; see [NOTICE](NOTICE).
