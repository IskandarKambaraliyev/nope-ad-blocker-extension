// Builds the store packages from the current files (run `npm run build` first; the npm
// scripts do):
//   node scripts/package.mjs chrome    → dist/nope.zip          Chrome Web Store
//   node scripts/package.mjs edge      → dist/nope-edge.zip     Microsoft Edge Add-ons
//   node scripts/package.mjs firefox   → dist/nope-firefox.zip  addons.mozilla.org
// Chrome and Edge take the same files. Firefox gets its own manifest (firefoxManifest below);
// the code itself is the same everywhere and checks at run time which browser it is in.
// `--unpacked <dir>` also writes the files to a folder, for loading the build by hand.

import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const FILES = ['background.js', 'lib', 'content', 'popup', 'options', 'rules', 'stubs', 'icons', 'LICENSE', 'NOTICE'];
const OUT = { chrome: 'nope.zip', edge: 'nope-edge.zip', firefox: 'nope-firefox.zip' };

/** Firefox's id for Nope on addons.mozilla.org. It can never change once the add-on is listed. */
const GECKO_ID = 'nope@stiv.uz';

function firefoxManifest(chrome) {
  const m = structuredClone(chrome);
  delete m.minimum_chrome_version;
  // Firefox runs the background as an event page rather than a service worker.
  m.background = { scripts: [chrome.background.service_worker], type: chrome.background.type };
  // Firefox can't report matched rules yet, so there are no statistics: nothing would use these.
  m.permissions = m.permissions.filter((p) => !['declarativeNetRequestFeedback', 'alarms'].includes(p));
  // Desktop only: naming gecko_android here would also offer Nope on Firefox for Android, where
  // it hasn't been tested.
  m.browser_specific_settings = {
    gecko: {
      id: GECKO_ID,
      // 128 brings the rule conditions the lists use (domainType); 140 is an ESR release and
      // shows the data-collection line below in its own install prompt.
      strict_min_version: '140.0',
      // Nope keeps everything on the device. addons.mozilla.org requires this to be stated.
      data_collection_permissions: { required: ['none'] },
    },
  };
  return m;
}

// Firefox loads at most 30,000 rules from the rulesets that start enabled, with no shared pool
// to borrow from as in Chrome; a ruleset that doesn't fit is dropped whole, without a word.
const FIREFOX_STATIC_RULES = 30_000;
// addons.mozilla.org rejects any script, JSON or HTML file of 5 MB or more.
const AMO_MAX_FILE = 5 * 1024 * 1024;

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

function checkFirefox(manifest) {
  const enabled = manifest.declarative_net_request.rule_resources.filter((r) => r.enabled);
  const counts = enabled.map((r) => [r.id, JSON.parse(readFileSync(path.join(ROOT, r.path), 'utf8')).length]);
  const total = counts.reduce((sum, [, n]) => sum + n, 0);
  if (total > FIREFOX_STATIC_RULES) {
    throw new Error(
      `Firefox: ${total} rules start enabled (${counts.map(([id, n]) => `${id} ${n}`).join(', ')}), ` +
        `but Firefox loads at most ${FIREFOX_STATIC_RULES}; the last rulesets would be dropped.`,
    );
  }
  const big = FILES.flatMap((f) => (statSync(path.join(ROOT, f)).isDirectory() ? filesUnder(path.join(ROOT, f)) : [path.join(ROOT, f)]))
    .filter((f) => /\.(js|mjs|json|html)$/.test(f) && statSync(f).size >= AMO_MAX_FILE);
  if (big.length) {
    throw new Error(`addons.mozilla.org rejects files of 5 MB or more: ${big.map((f) => path.relative(ROOT, f)).join(', ')}`);
  }
  console.log(`firefox: ${total} of ${FIREFOX_STATIC_RULES} rules, no file over 5 MB`);
}

function manifestFor(target) {
  const text = readFileSync(path.join(ROOT, 'manifest.json'), 'utf8');
  if (target !== 'firefox') return text;
  const manifest = JSON.parse(text);
  checkFirefox(manifest);
  return JSON.stringify(firefoxManifest(manifest), null, 2) + '\n';
}

function pack(target, unpacked) {
  if (!OUT[target]) throw new Error(`Unknown target "${target}" (chrome, edge or firefox)`);
  const out = path.join(ROOT, 'dist', OUT[target]);
  mkdirSync(path.dirname(out), { recursive: true });
  rmSync(out, { force: true });
  const manifest = manifestFor(target);
  const stage = mkdtempSync(path.join(tmpdir(), 'nope-package-'));
  try {
    writeFileSync(path.join(stage, 'manifest.json'), manifest);
    execFileSync('zip', ['-rq', out, ...FILES, '-x', '*.DS_Store'], { cwd: ROOT });
    execFileSync('zip', ['-q', out, 'manifest.json'], { cwd: stage });
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
  if (unpacked) {
    const dir = path.resolve(unpacked, target);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const f of FILES) cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
    writeFileSync(path.join(dir, 'manifest.json'), manifest);
  }
  console.log(`${target}: ${path.relative(ROOT, out)}`);
}

const args = process.argv.slice(2);
const at = args.indexOf('--unpacked');
const unpacked = at >= 0 ? args.splice(at, 2)[1] : null;
if (!args.length) args.push('chrome');
for (const target of args) pack(target, unpacked);
