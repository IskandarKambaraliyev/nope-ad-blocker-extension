#!/usr/bin/env node
// Compiles Nope's own lists (filters/*.txt) and the community lists it ships
// (filters/third-party/*.txt) into what the extension loads:
//
//   rules/<ruleset>.json   declarativeNetRequest static rulesets
//   rules/labels.json      rule id → label, for the statistics screen
//   rules/meta.json        filter counts and list versions, for Settings
//   rules/cosmetic/        site-specific element hiding in 128 files by site, looked up by the service worker
//   content/generic.css    generic element hiding, injected into every top-level page
//
// Supported filter syntax is the common Adblock Plus / uBlock subset that Chrome's
// declarativeNetRequest engine can express:
//   ||example.com^  ||example.com/path  /ads/banner_  |https://…   (plain patterns, * and ^)
//   @@…  exceptions;  @@…$document  page-wide exceptions;  @@…$generichide / $elemhide
//   $script,image,…,~image  $third-party / $1p / $3p  $domain=a.com|~b.com  $to=  $denyallow=
//   $match-case  $important  $method=  $redirect=<stub>  $badfilter
//   example.com##selector   ##selector   example.com#@#selector   example.*##selector
//   0.0.0.0 example.com  and bare domains (hosts-file style)
// Filters Chrome cannot express (regular expressions, $popup, $csp, $removeparam, scriptlets
// and procedural cosmetic filters) are skipped and counted in the build output.
//
// Usage: node scripts/build-rules.mjs

import { readFile, writeFile, mkdir, access, rm } from 'node:fs/promises';
import { domainToASCII, fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Every static ruleset and the lists compiled into it. "cookies" is switched together with
 * the "Hide cookie banners" option rather than shown as a list of its own.
 */
const RULESETS = [
  {
    id: 'ads',
    sources: [
      { file: 'ads.txt', title: 'Nope', curated: true },
      { file: 'third-party/easylist.txt', title: 'EasyList' },
      { file: 'third-party/ruadlist.txt', title: 'RU AdList' },
    ],
  },
  {
    id: 'trackers',
    sources: [
      { file: 'trackers.txt', title: 'Nope', curated: true },
      { file: 'third-party/easyprivacy.txt', title: 'EasyPrivacy' },
    ],
  },
  { id: 'annoyances', sources: [{ file: 'annoyances.txt', title: 'Nope', curated: true }] },
  {
    id: 'cookies',
    sources: [{ file: 'third-party/easylist-cookie.txt', title: 'EasyList Cookie List' }],
  },
];

// Higher wins. Exceptions beat ordinary blocks; $important blocks beat exceptions; the user's
// own "allow this tab / site" rules (priority 100, see background.js) beat everything.
const PRIORITY = { listBlock: 1, curatedBlock: 2, redirect: 3, allow: 4, important: 5 };

/** Domain rules with identical options are merged, this many domains per rule. */
const DOMAINS_PER_RULE = 2000;

const TYPE_MAP = {
  script: 'script',
  image: 'image',
  stylesheet: 'stylesheet',
  css: 'stylesheet',
  object: 'object',
  'object-subrequest': 'object',
  xmlhttprequest: 'xmlhttprequest',
  xhr: 'xmlhttprequest',
  subdocument: 'sub_frame',
  sub_frame: 'sub_frame',
  frame: 'sub_frame',
  ping: 'ping',
  beacon: 'ping',
  media: 'media',
  font: 'font',
  websocket: 'websocket',
  other: 'other',
  document: 'main_frame',
  doc: 'main_frame',
};
const ALL_TYPES = [
  'main_frame',
  'sub_frame',
  'stylesheet',
  'script',
  'image',
  'font',
  'object',
  'xmlhttprequest',
  'ping',
  'media',
  'websocket',
  'other',
];
const METHODS = new Set(['connect', 'delete', 'get', 'head', 'options', 'patch', 'post', 'put']);

/** Options that make a filter impossible to express in declarativeNetRequest. */
const UNSUPPORTED = new Set([
  'popup', 'popunder', 'csp', 'removeparam', 'queryprune', 'header', 'inline-script',
  'inline-font', 'sitekey', 'webrtc', 'genericblock', 'strict1p', 'strict3p', 'permissions',
  'replace', 'urltransform', 'uritransform', 'urlskip', 'jsonprune', 'cookie', 'stealth',
  'content', 'extension', 'jsinject', 'urlblock', 'network', 'app', 'referrerpolicy',
  'ipaddress', 'reason', 'specifichide', 'shide', 'hls', 'xmlprune',
]);

/** uBlock / AdGuard resource names that map onto Nope's own stubs. */
const REDIRECT_STUBS = {
  'google-analytics.com/analytics.js': 'analytics.js',
  'google-analytics_analytics.js': 'analytics.js',
  'googletagmanager.com/gtm.js': 'gtm.js',
  'googletagmanager_gtm.js': 'gtm.js',
  'googletagservices.com/gpt.js': 'gpt.js',
  'googletagservices_gpt.js': 'gpt.js',
  'google-ima.js': 'ima.js',
  'google-ima3.js': 'ima.js',
  'googlesyndication.com/adsbygoogle.js': 'adsbygoogle.js',
  'googlesyndication_adsbygoogle.js': 'adsbygoogle.js',
  'noopjs': 'noop.js',
  'noop.js': 'noop.js',
};

const PROCEDURAL = /:(-abp-|has-text|contains|matches-css|matches-attr|matches-path|matches-media|matches-prop|xpath|upward|remove|style|min-text-length|watch-attr|others|if|if-not|nth-ancestor|shadow|properties|spath)\b|:-abp-/;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Canonical ASCII host, or null if it is not one Chrome accepts. */
function canonicalDomain(raw) {
  const d = domainToASCII(String(raw).trim().toLowerCase().replace(/^\.+|\.+$/g, ''));
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9-]{1,63}$/.test(d) && d.includes('.')
    ? d
    : null;
}

function splitOptions(line) {
  // Options start at the last "$" that is followed only by option-looking text.
  const i = line.lastIndexOf('$');
  if (i <= 0 && !line.startsWith('$')) return [line, ''];
  const tail = line.slice(i + 1);
  if (!/^[\w~-]+(=[^,]*)?(,[\w~-]+(=[^,]*)?)*$/.test(tail)) return [line, ''];
  return [line.slice(0, i), tail];
}

function domainList(value, out) {
  for (const raw of value.split('|')) {
    const neg = raw.startsWith('~');
    const name = neg ? raw.slice(1) : raw;
    if (!name) continue;
    const d = name.endsWith('.*') || name.startsWith('/') ? null : canonicalDomain(name);
    if (!d) {
      // Entities (example.*), regexes and invalid names cannot be expressed in Chrome's rules.
      if (neg) out.droppedExclude = true;
      else out.droppedInclude = true;
      continue;
    }
    (neg ? out.exclude : out.include).push(d);
  }
}

function parseOptions(text) {
  const o = {
    types: new Set(),
    notTypes: new Set(),
    party: null,
    from: { include: [], exclude: [], droppedInclude: false, droppedExclude: false },
    to: { include: [], exclude: [], droppedInclude: false, droppedExclude: false },
    denyallow: [],
    methods: [],
    notMethods: [],
    matchCase: false,
    important: false,
    redirect: undefined,
    cosmetic: null,
    badfilter: false,
    all: false,
  };
  if (!text) return o;
  for (const raw of text.split(',')) {
    const token = raw.trim();
    if (!token) continue;
    const neg = token.startsWith('~');
    const body = neg ? token.slice(1) : token;
    const eq = body.indexOf('=');
    const name = (eq === -1 ? body : body.slice(0, eq)).toLowerCase();
    const value = eq === -1 ? '' : body.slice(eq + 1);

    if (TYPE_MAP[name]) {
      (neg ? o.notTypes : o.types).add(TYPE_MAP[name]);
      continue;
    }
    switch (name) {
      case 'third-party':
      case '3p':
        o.party = neg ? 'firstParty' : 'thirdParty';
        break;
      case 'first-party':
      case '1p':
        o.party = neg ? 'thirdParty' : 'firstParty';
        break;
      case 'domain':
      case 'from':
        domainList(value, o.from);
        break;
      case 'to':
        domainList(value, o.to);
        break;
      case 'denyallow':
        for (const d of value.split('|')) {
          const c = canonicalDomain(d);
          if (c) o.denyallow.push(c);
        }
        break;
      case 'method':
        for (const m of value.toLowerCase().split('|')) {
          const isNeg = m.startsWith('~');
          const name2 = isNeg ? m.slice(1) : m;
          if (!METHODS.has(name2)) return { skip: `method:${name2}` };
          (isNeg ? o.notMethods : o.methods).push(name2);
        }
        break;
      case 'match-case':
        o.matchCase = true;
        break;
      case 'important':
        o.important = true;
        break;
      case 'redirect':
      case 'redirect-rule':
      case 'rewrite':
        o.redirect = value.replace(/^abp-resource:/, '').replace(/:\d+$/, '');
        break;
      case 'empty':
      case 'mp4':
        break; // "serve an empty response": blocking does the same job
      case 'generichide':
      case 'ghide':
        o.cosmetic = 'generichide';
        break;
      case 'elemhide':
      case 'ehide':
        o.cosmetic = 'elemhide';
        break;
      case 'badfilter':
        o.badfilter = true;
        break;
      case 'all':
        o.all = true;
        break;
      default:
        return { skip: UNSUPPORTED.has(name) ? name : `unknown:${name}` };
    }
  }
  return o;
}

/** Turns the filter's pattern into a requestDomains entry or a urlFilter. */
function compilePattern(pattern) {
  if (pattern.length > 2 && pattern.startsWith('/') && pattern.endsWith('/')) return { skip: 'regex' };
  // eslint-disable-next-line no-control-regex
  if (/[^\x20-\x7e]/.test(pattern)) return { skip: 'non-ascii' };
  const domainOnly = pattern.match(/^\|\|([a-z0-9.-]+)\^\|?$/i);
  if (domainOnly) {
    const d = canonicalDomain(domainOnly[1]);
    return d ? { domain: d } : { skip: 'bad-domain' };
  }
  let p = pattern;
  if (!p.startsWith('|')) p = p.replace(/^\*+/, '');
  if (!p.endsWith('|')) p = p.replace(/\*+$/, '');
  if (p === '' || p === '|' || p === '||') return { any: true };
  if (p.startsWith('||*') || p.startsWith('|*')) p = p.replace(/^\|+\*+/, '');
  const inner = p.replace(/^\|\|?/, '').replace(/\|$/, '');
  if (inner.includes('|')) return { skip: 'pipe' };
  if (inner.replace(/[*^]/g, '').length < 3) return { skip: 'too-short' };
  return { urlFilter: p };
}

function labelFor(urlFilter) {
  return urlFilter.replace(/^\|\|?/, '').replace(/^[a-z]+:\/\//, '').split(/[/^*?|:]/)[0];
}

// ---------------------------------------------------------------------------
// Network filters
// ---------------------------------------------------------------------------

function compileNetwork(line, source, stats, cosmeticExceptions) {
  const exception = line.startsWith('@@');
  const body = exception ? line.slice(2) : line;
  const [pattern, optText] = splitOptions(body);
  const opts = parseOptions(optText);
  if (opts.skip) return stats.skip(opts.skip);

  // @@…$generichide / $elemhide switch off element hiding on a site; they block nothing.
  if (opts.cosmetic) {
    if (!exception) return stats.skip('cosmetic-option');
    const m = pattern.match(/^\|\|([a-z0-9.-]+)/i) || pattern.match(/^\|?https?:\/\/([a-z0-9.-]+)/i);
    const d = m && canonicalDomain(m[1]);
    if (!d) return stats.skip('cosmetic-option');
    cosmeticExceptions[opts.cosmetic].add(d);
    return null;
  }

  const target = compilePattern(pattern);
  if (target.skip) return stats.skip(target.skip);

  const condition = {};
  if (target.domain) condition.requestDomains = [target.domain];
  if (target.urlFilter) {
    condition.urlFilter = target.urlFilter;
    if (opts.matchCase) condition.isUrlFilterCaseSensitive = true;
  }

  // A filter scoped to some sites must never become site-wide because their names were dropped.
  if (opts.from.droppedInclude && !opts.from.include.length) return stats.skip('entity-domain');
  if (opts.to.droppedInclude && !opts.to.include.length) return stats.skip('entity-domain');
  // A dropped exception site would make the filter wider than intended there; leave it out.
  if (opts.from.droppedExclude && !exception) return stats.skip('entity-domain');
  if (opts.from.include.length) condition.initiatorDomains = [...new Set(opts.from.include)];
  if (opts.from.exclude.length) condition.excludedInitiatorDomains = [...new Set(opts.from.exclude)];
  if (opts.to.include.length) {
    condition.requestDomains = [...new Set([...(condition.requestDomains || []), ...opts.to.include])];
  }
  if (opts.to.exclude.length || opts.denyallow.length) {
    condition.excludedRequestDomains = [...new Set([...opts.to.exclude, ...opts.denyallow])];
  }
  if (opts.party) condition.domainType = opts.party;
  if (opts.methods.length) condition.requestMethods = opts.methods;
  else if (opts.notMethods.length) condition.excludedRequestMethods = opts.notMethods;

  const pageWide = exception && opts.types.has('main_frame');
  if (pageWide) {
    condition.resourceTypes = ['main_frame', 'sub_frame'];
  } else if (opts.all) {
    condition.resourceTypes = ALL_TYPES;
  } else if (opts.types.size) {
    condition.resourceTypes = [...opts.types];
  } else if (opts.notTypes.size) {
    // Listing excluded types switches main_frame back on, so exclude it explicitly.
    const excluded = new Set([...opts.notTypes, 'main_frame']);
    if (excluded.size >= ALL_TYPES.length) return stats.skip('no-types');
    condition.excludedResourceTypes = [...excluded];
  }

  // Nothing narrows it down: such a filter would block (or allow) the whole web.
  if (
    target.any &&
    !condition.initiatorDomains &&
    !condition.requestDomains &&
    !(condition.domainType && condition.resourceTypes)
  ) {
    return stats.skip('matches-everything');
  }

  let action;
  let priority;
  if (exception) {
    action = { type: pageWide ? 'allowAllRequests' : 'allow' };
    priority = PRIORITY.allow;
  } else if (opts.redirect !== undefined && redirectStub(opts.redirect)) {
    action = { type: 'redirect', redirect: { extensionPath: `/stubs/${redirectStub(opts.redirect)}` } };
    priority = PRIORITY.redirect;
  } else {
    action = { type: 'block' };
    priority = opts.important ? PRIORITY.important : source.curated ? PRIORITY.curatedBlock : PRIORITY.listBlock;
  }
  stats.compiled++;
  return { action, priority, condition, label: target.domain || (target.urlFilter ? labelFor(target.urlFilter) : source.title) };
}

function redirectStub(name) {
  if (/^[a-z0-9-]+\.js$/.test(name) && ['gpt.js', 'adsbygoogle.js', 'analytics.js', 'gtm.js', 'ima.js', 'noop.js'].includes(name)) {
    return name;
  }
  return REDIRECT_STUBS[name] || null;
}

// ---------------------------------------------------------------------------
// Cosmetic filters
// ---------------------------------------------------------------------------

function compileCosmetic(line, category, cosmetic, stats) {
  const m = line.match(/^(.*?)(#@?(?:\?|\$\??|%)?#)(.*)$/);
  if (!m) return;
  const [, domainText, sep, selector] = m;
  if (sep !== '##' && sep !== '#@#') return stats.skip('procedural');
  if (!selector || selector.startsWith('+js(') || selector.startsWith('^')) return stats.skip('scriptlet');
  if (PROCEDURAL.test(selector)) return stats.skip('procedural');
  // Anything that could end the rule it is placed in is refused outright. Quoted strings
  // (attribute values such as [style="width:300px;height:250px"]) are safe and ignored here.
  const unquoted = selector.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
  if (/[{};]|\/\*/.test(unquoted)) return stats.skip('unsafe-selector');
  // No browser accepts :has() inside :has().
  if (/:has\((?:[^()]|\([^()]*\))*:has\(/.test(unquoted)) return stats.skip('nested-has');

  const include = [];
  const exclude = [];
  for (const raw of domainText.split(',')) {
    const t = raw.trim().toLowerCase();
    if (!t) continue;
    const neg = t.startsWith('~');
    const name = neg ? t.slice(1) : t;
    let key = null;
    if (name.endsWith('.*')) {
      const base = canonicalDomain(`${name.slice(0, -2)}.x`);
      key = base ? `${base.slice(0, -2)}.*` : null;
    } else {
      key = canonicalDomain(name);
    }
    if (!key) continue;
    (neg ? exclude : include).push(key);
  }
  if (domainText.trim() && !include.length && !exclude.length) return stats.skip('bad-domain');

  stats.cosmetic++;
  const id = cosmetic.selectorId(selector, category);
  const add = (map, key) => (map.get(key) ?? map.set(key, new Set()).get(key)).add(id);

  if (sep === '#@#') {
    if (!include.length) cosmetic.globalExceptions.add(selector);
    for (const d of include) add(cosmetic.except, d);
    return;
  }
  if (!include.length && !exclude.length) {
    cosmetic.generic.set(selector, category);
    return;
  }
  if (!include.length) {
    // "~a.com##x": everywhere but a.com — a generic filter with exceptions.
    add(cosmetic.hosts, '*');
  }
  for (const d of include) add(cosmetic.hosts, d);
  for (const d of exclude) add(cosmetic.except, d);
}

function createCosmetic() {
  const selectors = [];
  const categories = [];
  const index = new Map();
  return {
    selectors,
    categories,
    hosts: new Map(),
    except: new Map(),
    generic: new Map(),
    globalExceptions: new Set(),
    selectorId(selector, category) {
      if (!index.has(selector)) {
        index.set(selector, selectors.length);
        selectors.push(selector);
        categories.push(category === 'cookies' ? 1 : 0);
      }
      return index.get(selector);
    },
  };
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------

function createStats() {
  const skipped = {};
  return {
    compiled: 0,
    cosmetic: 0,
    skipped,
    skip(reason) {
      skipped[reason] = (skipped[reason] || 0) + 1;
      return null;
    },
  };
}

async function readSource(file) {
  return readFile(path.join(ROOT, 'filters', file), 'utf8');
}

function headerValue(text, key) {
  const m = text.slice(0, 4000).match(new RegExp(`^!\\s*${key}:\\s*(.+)$`, 'mi'));
  return m ? m[1].trim() : null;
}

const cosmetic = createCosmetic();
const cosmeticExceptions = { generichide: new Set(), elemhide: new Set() };
const allLabels = {};
const meta = { builtAt: new Date().toISOString(), rulesets: {}, cosmetic: {} };
const report = [];

await mkdir(path.join(ROOT, 'rules'), { recursive: true });

for (const ruleset of RULESETS) {
  const compiled = [];
  const sourcesMeta = [];

  for (const source of ruleset.sources) {
    const text = await readSource(source.file);
    const stats = createStats();
    const category = ruleset.id === 'cookies' ? 'cookies' : 'ads';
    let defaults = '';

    // $badfilter disables the filter it names, in any list of this ruleset.
    const bad = new Set();
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line.includes('badfilter') || line.startsWith('!')) continue;
      const [p, o] = splitOptions(line);
      const rest = o.split(',').filter((x) => x && x !== 'badfilter');
      bad.add(rest.length ? `${p}$${rest.join(',')}` : p);
    }

    let filters = 0;
    for (const raw of text.split(/\r?\n/)) {
      let line = raw.trim();
      if (!line || line.startsWith('[')) continue;
      if (line.startsWith('!')) {
        const d = source.curated && line.match(/^!\s*@default\s+(.+)$/);
        if (d) defaults = d[1].trim();
        continue;
      }
      if (bad.has(line) || line.includes('$badfilter')) continue;
      filters++;

      if (/#@?(?:\?|\$\??|%)?#/.test(line) && !/^[|@/]/.test(line)) {
        if (!source.curated) compileCosmetic(line, category, cosmetic, stats);
        continue;
      }
      const hosts = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1)\s+(\S+)/);
      if (hosts) line = `||${hosts[1]}^`;
      else if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(line)) line = `||${line}^`;
      // Nope's own lists: plain "||domain^" lines take the list's "@default" options.
      if (source.curated && defaults && /^\|\|[a-z0-9.-]+\^$/i.test(line)) line = `${line}$${defaults}`;

      const rule = compileNetwork(line, source, stats, cosmeticExceptions);
      if (rule) compiled.push({ ...rule, source });
    }
    sourcesMeta.push({
      title: source.title,
      version: source.curated ? null : headerValue(text, 'Version') || headerValue(text, 'Last modified'),
      filters,
    });
    report.push({ ruleset: ruleset.id, source: source.title, filters, ...stats });
  }

  // Merge plain domain rules that share every other property; keep the rest one per filter.
  const rules = [];
  const labels = {};
  const groups = new Map();
  const seen = new Set();
  for (const r of compiled) {
    const { requestDomains, ...rest } = r.condition;
    const mergeable =
      !r.source.curated && requestDomains?.length === 1 && !rest.urlFilter && r.action.type === 'block';
    if (mergeable) {
      const key = JSON.stringify([r.action, r.priority, rest]);
      const g = groups.get(key) ?? groups.set(key, { r, rest, domains: new Set(), titles: new Set() }).get(key);
      g.domains.add(requestDomains[0]);
      g.titles.add(r.source.title);
      continue;
    }
    const key = JSON.stringify([r.action, r.priority, r.condition]);
    if (seen.has(key)) continue;
    seen.add(key);
    const id = rules.length + 1;
    rules.push({ id, priority: r.priority, action: r.action, condition: r.condition });
    labels[id] = r.label;
  }
  for (const g of groups.values()) {
    const domains = [...g.domains].sort();
    for (let i = 0; i < domains.length; i += DOMAINS_PER_RULE) {
      const id = rules.length + 1;
      rules.push({
        id,
        priority: g.r.priority,
        action: g.r.action,
        condition: { requestDomains: domains.slice(i, i + DOMAINS_PER_RULE), ...g.rest },
      });
      labels[id] = [...g.titles].join(' / ');
    }
  }

  for (const r of rules) {
    if (r.action.type === 'redirect') {
      await access(path.join(ROOT, r.action.redirect.extensionPath)).catch(() => {
        throw new Error(`${ruleset.id}: missing stub ${r.action.redirect.extensionPath}`);
      });
    }
  }

  // One rule per line: compact but still diff-friendly.
  await writeFile(
    path.join(ROOT, 'rules', `${ruleset.id}.json`),
    '[\n' + rules.map((r) => '  ' + JSON.stringify(r)).join(',\n') + '\n]\n',
  );
  // An array indexed by rule id (ids run from 1, so 0 is empty): smaller than an object with
  // a key per rule, and read the same way (labels[list][ruleId]).
  allLabels[ruleset.id] = Array.from({ length: rules.length + 1 }, (_, i) => labels[i] ?? null);
  meta.rulesets[ruleset.id] = {
    rules: rules.length,
    filters: sourcesMeta.reduce((n, s) => n + s.filters, 0),
    sources: sourcesMeta,
  };
}

// ---- Element hiding --------------------------------------------------------------------

// Generic filters that some site excepts move to the looked-up index (applied everywhere
// except there); the rest go into one stylesheet. Cookie-list generics are left out: there
// are some fifteen thousand, and Nope's own cosmetic.css already covers the big consent tools.
const excepted = new Set();
for (const ids of cosmetic.except.values()) for (const id of ids) excepted.add(cosmetic.selectors[id]);

const genericCss = [];
let genericCookiesSkipped = 0;
for (const [selector, category] of cosmetic.generic) {
  if (cosmetic.globalExceptions.has(selector)) continue;
  if (category === 'cookies') {
    genericCookiesSkipped++;
    continue;
  }
  if (excepted.has(selector)) {
    const id = cosmetic.selectorId(selector, category);
    (cosmetic.hosts.get('*') ?? cosmetic.hosts.set('*', new Set()).get('*')).add(id);
  } else {
    genericCss.push(selector);
  }
}
genericCss.sort();

// Most generic selectors are a plain "#id" or ".class". Grouped into shared rules, they cost
// Chrome far less to set up on every page than one rule each (measured: about 4 ms less per
// page, and 270 KB instead of 670 KB). A group is voided by one selector the browser rejects,
// so only valid CSS identifiers are grouped; anything else keeps a rule of its own.
const IDENT = /^-?[_a-zA-Z][_a-zA-Z0-9-]*$/;
const genericPlain = [];
const genericRest = [];
for (const s of genericCss) (/^[#.]/.test(s) && IDENT.test(s.slice(1)) ? genericPlain : genericRest).push(s);
const GROUP = 400;
const genericGroups = [];
for (let i = 0; i < genericPlain.length; i += GROUP) genericGroups.push(genericPlain.slice(i, i + GROUP).join(', '));

await writeFile(
  path.join(ROOT, 'content', 'generic.css'),
  `/* Generated by scripts/build-rules.mjs from EasyList and RU AdList — do not edit.
   Generic element hiding for top-level pages. Gated like cosmetic.css, so pausing a tab,
   allowing a site or a site's $generichide exception switches it off. Plain ids and classes
   share rules, ${GROUP} to a rule; any other selector is its own rule, so one that a browser
   does not understand cannot void the others. */
:root:not([data-nope-off]):not([data-nope-generic-off]) {
${genericGroups.map((g) => `  ${g} { display: none !important; }`).join('\n')}
${genericRest.map((s) => `  ${s} { display: none !important; }`).join('\n')}
}
`,
);

// Site-specific hiding is split into buckets of sites (rules/cosmetic/<n>.json), so a service
// worker that has just started reads only the slice for the page's site, not the whole index
// (measured: about 17 ms of every cold start). The bucket is a hash of the site key; the
// service worker computes the same (siteBucket in background.js). Selectors are inlined, as
// [hide, hideCookies] per site and [unhide] per site exception; all.json holds what applies
// everywhere and the site-wide exceptions.
const COSMETIC_BUCKETS = 128;
function siteBucket(key) {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % COSMETIC_BUCKETS;
}
const selectorsOf = (ids) => {
  const hide = [];
  const cookies = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    (cosmetic.categories[id] === '1' ? cookies : hide).push(cosmetic.selectors[id]);
  }
  return [hide, cookies];
};
const buckets = Array.from({ length: COSMETIC_BUCKETS }, () => ({ h: {}, x: {} }));
for (const [key, ids] of [...cosmetic.hosts].sort(([a], [b]) => a.localeCompare(b))) {
  if (key !== '*') buckets[siteBucket(key)].h[key] = selectorsOf(ids);
}
for (const [key, ids] of [...cosmetic.except].sort(([a], [b]) => a.localeCompare(b))) {
  buckets[siteBucket(key)].x[key] = [...ids].sort((a, b) => a - b).map((id) => cosmetic.selectors[id]);
}
const cosmeticDir = path.join(ROOT, 'rules', 'cosmetic');
await rm(cosmeticDir, { recursive: true, force: true });
await rm(path.join(ROOT, 'rules', 'cosmetic.json'), { force: true });
await mkdir(cosmeticDir, { recursive: true });
const [everywhereHide, everywhereCookies] = selectorsOf(cosmetic.hosts.get('*') ?? []);
await writeFile(
  path.join(cosmeticDir, 'all.json'),
  JSON.stringify({
    buckets: COSMETIC_BUCKETS,
    hide: everywhereHide,
    cookies: everywhereCookies,
    generichide: [...cosmeticExceptions.generichide].sort(),
    elemhide: [...cosmeticExceptions.elemhide].sort(),
  }),
);
let largestBucket = 0;
for (const [i, bucket] of buckets.entries()) {
  const json = JSON.stringify(bucket);
  largestBucket = Math.max(largestBucket, json.length);
  await writeFile(path.join(cosmeticDir, `${i}.json`), json);
}

meta.cosmetic = {
  generic: genericCss.length,
  sites: [...cosmetic.hosts.keys()].filter((k) => k !== '*').length,
  siteFilters: [...cosmetic.hosts.values()].reduce((n, s) => n + s.size, 0),
};
await writeFile(path.join(ROOT, 'rules', 'labels.json'), JSON.stringify(allLabels) + '\n');
await writeFile(path.join(ROOT, 'rules', 'meta.json'), JSON.stringify(meta, null, 2) + '\n');

// ---- Report ------------------------------------------------------------------------------
let total = 0;
for (const [id, m] of Object.entries(meta.rulesets)) {
  total += m.rules;
  console.log(`rules/${id}.json  ${String(m.rules).padStart(6)} rules from ${m.filters} filters`);
}
console.log(`total             ${String(total).padStart(6)} rules (Chrome guarantees 30000 per extension)`);
console.log(
  `content/generic.css  ${genericCss.length} selectors (${genericPlain.length} ids and classes in ${genericGroups.length} shared rules) · rules/cosmetic/  ${meta.cosmetic.siteFilters} site filters on ${meta.cosmetic.sites} sites in ${COSMETIC_BUCKETS} files (largest ${Math.round(largestBucket / 1024)} KB) · ${genericCookiesSkipped} cookie-list generics left out`,
);
for (const r of report) {
  const skipped = Object.entries(r.skipped)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v}`)
    .join(', ');
  console.log(`  ${r.source.padEnd(22)} ${r.filters} filters → ${r.compiled} network, ${r.cosmetic} cosmetic${skipped ? `; skipped: ${skipped}` : ''}`);
}
if (total > 30000) throw new Error(`Too many rules (${total}); Chrome only guarantees 30000.`);
