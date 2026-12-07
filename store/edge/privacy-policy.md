# Privacy policy: Nope for Microsoft Edge

Last updated: December 7, 2026

**Nope does not collect, transmit, sell or share any of your data. Everything it stores stays in Microsoft Edge, on your own device.**

## What Nope stores on your device

Nope uses Microsoft Edge's local extension storage. This data is not synced to your Microsoft account, is never sent anywhere, and is deleted when you remove the extension.

- **Your settings:** whether protection is on, and which filter lists and page-cleanup options are enabled.
- **Allowed sites:** the addresses of the sites you chose to allow ads on.
- **Hidden elements:** for each site where you used "Hide an element", the site's address, the CSS selector of what you hid, and a short description so you can recognise it later, such as Image "Summer sale".
- **Statistics:** running totals of blocked requests, per filter list and per blocked ad or tracking domain (for example, "doubleclick.net: 120"). Nope does not record which pages you visit.
- **Paused tabs:** the internal numbers of the tabs you paused. They are cleared when you close the tab or the browser.

You can reset the statistics and remove allowed sites and hidden elements at any time in Nope's settings. The Export button saves a backup file only to a place you choose.

## What Nope does not do

- No analytics, telemetry, crash reporting or usage tracking.
- No accounts, sign-ins or servers. Nope never sends anything to a server. After an update with new features, it opens its What's new page (nope.stiv.uz/whats-new) in a new tab, like a link you clicked: the address carries only the old and new version numbers, and that site has no analytics or cookies. You can turn this off in Settings.
- No remote code. The filter lists and scripts ship inside the extension and change only when Microsoft Edge installs an update from Microsoft Edge Add-ons.
- No selling, renting or sharing of data with anyone, and no use of data for advertising, credit or lending decisions.

## How blocking works

Nope gives Microsoft Edge a list of ad and tracker addresses, and the browser's built-in declarativeNetRequest engine blocks matching requests. To show the counter on the toolbar icon and the statistics in Settings, Nope asks the browser which of its rules matched: a rule number, the tab and the time. It turns these into totals straight away; it does not receive or keep the addresses of the pages you visit.

To hide empty ad boxes, cookie banners and the elements you chose to hide, Nope adds styling to the pages you open. It does not collect or send the content of those pages. The only thing it keeps from a page is the short description of an element you chose to hide, made from a few words of that element and stored on your device.

## Permissions and why Nope needs them

| Permission | Used for |
| --- | --- |
| Read and change data on all websites | Hiding leftover ad boxes and cookie banners on any site, and replacing blocked ad scripts with harmless versions so pages keep working. |
| declarativeNetRequest | Blocking ad and tracker requests with the browser's built-in engine. |
| declarativeNetRequestFeedback | Counting blocked requests for the toolbar badge and the statistics. |
| storage | Saving your settings, allowed sites, hidden elements and statistics on your device. |
| scripting | Opening the "Hide an element" picker on a page when you ask for it. |
| alarms | Updating the statistics every two minutes. |
| contextMenus | Adding "Hide this element…" to the right-click menu. |

## Changes to this policy

If this policy changes, the new version will be posted on this page with a new "Last updated" date.

## Contact

Questions about privacy? [Open an issue on GitHub](https://github.com/IskandarKambaraliyev/nope-ad-blocker-extension/issues), where the extension's source code is public.
