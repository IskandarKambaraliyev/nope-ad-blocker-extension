# Nope — notes for agents

Nope is a Manifest V3 ad blocker for Chrome, also packaged for Edge and Firefox. The website
(landing page, privacy policy, release notes) lives in a separate repository:
`~/Desktop/react/nope-ad-blocker-landing`, with its own `AGENTS.md`.

## Versions and release notes

- **Never raise the version on your own.** The version lives in `manifest.json` and
  `package.json` (keep them equal). When a change is worth a release, say so and suggest the
  next version number, then wait for the owner's yes. Do not bump it as part of a fix or a
  feature.
- **A bump and its release notes go together.** After the owner approves a new version, add
  its entry to the website's release notes in the same piece of work:
  `src/content/releases.ts` in the landing repository, shown at `nope.stiv.uz/whats-new`.
  Deploy the site the way its `AGENTS.md` says.
- **Write release notes like the existing ones.** A short title, then a few highlights, each
  a bold name and one plain sentence about what a person notices or can now do. No file names,
  internals, jargon or numbers nobody asked for. Fixes are described by their effect.
- **What's new tab.** Add a version to `ANNOUNCED_VERSIONS` in `lib/shared.js` only when its
  release brings something worth opening a tab for after the update, and only once its notes
  are live on the site. Small updates (new filter lists, fixes) stay quiet.

### Where the store stands (December 10, 2026)

- Chrome: 1.0.1 is published on the Chrome Web Store (commit 6ba298f):
  <https://chromewebstore.google.com/detail/nkhdljhhbjkdajoapnjeghecaeioagll>. Its release
  notes are final. Leave it as it is: do not change its version number or its notes. Later work
  waits for the owner to decide on a new version.
- Firefox: 1.0.1 is published on Firefox Add-ons (December 10, 2026):
  <https://addons.mozilla.org/firefox/addon/nope-ad-blocker/>. It passed Mozilla's automated
  screening; a reviewer may still look at it later and ask for changes. The listing text, reviewer notes
  and upload steps are in `store/firefox/README.md`; build the package and its source together
  (`package:firefox`, then `source:firefox`).
- Edge: 1.0.1 is published on Microsoft Edge Add-ons (December 7, 2026):
  <https://microsoftedge.microsoft.com/addons/detail/dpodfkneimnofjplbecgpkgfoifbpjem>. The
  guide is `store/edge/README.md`. Microsoft doesn't allow the listing to mention other browsers. The
  listing links to `store/edge/privacy-policy.md` on GitHub: don't move it, and keep it in step
  with the website's privacy policy.

## Working on the extension

- `npm run build` compiles the filter lists (`filters/`) into `rules/` and
  `content/generic.css`; `npm run package` builds `dist/nope.zip` for the Chrome Web Store, and
  `package:edge` / `package:firefox` build `dist/nope-edge.zip` and `dist/nope-firefox.zip`
  (`scripts/package.mjs`). Don't rebuild `dist/nope.zip` unless the owner is preparing a Chrome
  upload: it is the published package.
- Firefox gets its own manifest from `scripts/package.mjs`. The code checks the browser at run
  time (`BROWSER`, `COUNTS_PAGE`, `COUNTS_STATS` in `lib/shared.js`). Firefox has no blocked
  counts, loads at most 30,000 rules (the Firefox package refuses to build past that), and
  doesn't share session storage with content scripts; see the README's "Firefox and Edge".
- Keep the extension light: everything in `content/` runs on every page, and the service
  worker starts cold often. Measure before and after a change that adds work there.
- A personal Safari (iPhone) build lives in `~/Desktop/swift/nope-safari` and copies this
  repository with its `sync-extension.sh`. Keep browser-specific APIs optional (call them
  with `?.`): Safari on iPhone has no keyboard shortcuts, right-click menu or session-storage
  access level, and loads the background as a classic script (its sync merges `lib/shared.js`
  into it, so keep `background.js`'s imports to that one module).
- On a busy computer the popup can take seconds to appear in Edge and Chrome (measured in 158).
  That is a browser bug, <https://issues.chromium.org/issues/549552319>, and an empty extension
  has it too. Loading the popup's scripts after it shows was measured and didn't help.
- Short, visitor-started animations use the shared helpers in `lib/` (`motion.js`,
  `springs.js`, `switch.js`), which are ports of the owner's ui project
  (`~/Desktop/react/ui`).
