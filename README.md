# Nope — Ad Blocker for Chrome

A Manifest V3 ad and tracker blocker. It runs in every tab automatically, and you can switch it off everywhere, for one tab, or for one site.

Website: <https://nope.stiv.uz> · Privacy policy: <https://nope.stiv.uz/privacy>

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

## How it works

- **Network blocking** uses Chrome's built-in `declarativeNetRequest` engine with three static rulesets (`rules/ads.json`, `rules/trackers.json`, `rules/annoyances.json`). Chrome applies them itself, so blocking keeps working while the service worker sleeps and costs almost nothing.
- **Script stubs** (`stubs/`): instead of plain-blocking Google Publisher Tag, AdSense, Analytics and Tag Manager, Nope serves small inert replacements. Pages that call `googletag.cmd.push(…)` or wait for an analytics `hitCallback`/`event_callback` before following a link keep working.
- **Pause this tab**: a session-scoped `allow` rule limited to that tab id (priority 100, above every list rule).
- **Allow this site**: one dynamic `allowAllRequests` rule listing every allowed domain.
- **Master switch**: enables or disables the static rulesets.
- **Page cleanup** (`content/cosmetic.css`) is injected before the page renders, so ads don't flash. Each rule is gated on an attribute of `<html>` that `content/cosmetic.js` sets from the shared state, which lets pause/allow/off take effect instantly without a reload.
- **Statistics** come from `declarativeNetRequest.getMatchedRules`, polled every 2 minutes within Chrome's rate limit (20 calls per 10 minutes).
- Domain rules apply only to **third-party** requests. That way ad and analytics companies' own dashboards (Hotjar, Mixpanel and so on) still work when you visit them directly.

## Editing the filter lists

The lists you edit are `filters/*.txt`, written in a subset of Adblock Plus syntax:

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
npm run build      # filters/*.txt → rules/*.json, and regenerates icons/
```

Then click the reload icon on Nope's card in `chrome://extensions`.

## Publishing

```bash
npm run package    # → dist/nope.zip, ready for the Chrome Web Store
```

The Chrome Web Store asks you to justify each permission:

- `declarativeNetRequest` / `declarativeNetRequestFeedback`: blocking, plus the per-page counter and statistics.
- `<all_urls>` host access: page cleanup on every site, and the script stubs (redirects need host access).
- `scripting`: inject the element picker.
- `storage`, `alarms`, `contextMenus`: settings, the stats poll, and the right-click menu.

## Limitations

- The built-in lists are curated for precision: about 220 rules covering the major ad, tracking and pop-up networks, including Russian-language and CIS networks. They are much smaller than EasyList's tens of thousands of rules. Add domains to `filters/*.txt` to widen coverage. Chrome allows 30,000+ static rules.
- YouTube video ads come from the same servers as the videos, so network blocking can't remove them.
- Chrome doesn't allow extensions to run on `chrome://` pages or the Chrome Web Store.

## License

[MIT](LICENSE) © 2026 Takhirjanovich
