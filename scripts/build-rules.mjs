#!/usr/bin/env node
// Compiles filters/*.txt into declarativeNetRequest rulesets (rules/*.json)
// plus rules/labels.json, which maps rule ids back to a readable domain for
// the statistics screen.
//
// Supported syntax (a practical subset of Adblock Plus / uBlock filters):
//   ||example.com^                     block example.com and its subdomains
//   ||example.com/path/                block URLs starting with that path
//   example.com   or   0.0.0.0 example.com   (hosts-file style)
//   @@||example.com^                   exception (allow)
//   $script,image,xmlhttprequest,…     resource types (subdocument = sub_frame)
//   $3p / $third-party, $1p / $first-party
//   $domain=a.com|~b.com               only on a.com / never on b.com
//   $redirect=name.js                  serve stubs/name.js instead
//   ! comment      ! @default <options>   (applied to plain domain lines)
//
// Usage: node scripts/build-rules.mjs

import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LISTS = ['ads', 'trackers', 'annoyances'];

const PRIORITY = { block: 1, redirect: 2, allow: 3 };

const TYPE_ALIASES = {
  script: 'script',
  image: 'image',
  stylesheet: 'stylesheet',
  css: 'stylesheet',
  object: 'object',
  xmlhttprequest: 'xmlhttprequest',
  xhr: 'xmlhttprequest',
  subdocument: 'sub_frame',
  frame: 'sub_frame',
  sub_frame: 'sub_frame',
  ping: 'ping',
  beacon: 'ping',
  media: 'media',
  font: 'font',
  websocket: 'websocket',
  other: 'other',
};

const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

function parseOptions(text, lineNo, file) {
  const opts = { types: [], party: null, include: [], exclude: [], redirect: null };
  if (!text) return opts;
  for (const raw of text.split(',')) {
    const opt = raw.trim().toLowerCase();
    if (!opt) continue;
    if (TYPE_ALIASES[opt]) opts.types.push(TYPE_ALIASES[opt]);
    else if (opt === '3p' || opt === 'third-party' || opt === '~first-party' || opt === '~1p') opts.party = 'thirdParty';
    else if (opt === '1p' || opt === 'first-party' || opt === '~third-party' || opt === '~3p') opts.party = 'firstParty';
    else if (opt.startsWith('domain=')) {
      for (const d of opt.slice(7).split('|')) {
        if (d.startsWith('~')) opts.exclude.push(d.slice(1));
        else if (d) opts.include.push(d);
      }
    } else if (opt.startsWith('redirect=')) opts.redirect = opt.slice(9);
    else throw new Error(`${file}:${lineNo}: unsupported option "${opt}"`);
  }
  return opts;
}

function labelFor(pattern) {
  return pattern.replace(/^\|\|/, '').split(/[/^*?|]/)[0];
}

async function compileList(id) {
  const file = path.join(ROOT, 'filters', `${id}.txt`);
  const text = await readFile(file, 'utf8');
  const rules = [];
  const labels = {};
  const seen = new Set();
  let defaults = '';
  let nextId = 1;

  text.split(/\r?\n/).forEach((rawLine, i) => {
    const lineNo = i + 1;
    let line = rawLine.trim();
    if (!line) return;
    if (line.startsWith('!')) {
      const m = line.match(/^!\s*@default\s+(.+)$/);
      if (m) defaults = m[1].trim();
      return;
    }
    if (line.startsWith('#') || line.includes('##') || line.includes('#@#')) return; // comments / cosmetic

    const hosts = line.match(/^(?:0\.0\.0\.0|127\.0\.0\.1)\s+(\S+)/);
    if (hosts) line = `||${hosts[1]}^`;
    else if (DOMAIN_RE.test(line)) line = `||${line}^`;

    const exception = line.startsWith('@@');
    if (exception) line = line.slice(2);

    const dollar = line.lastIndexOf('$');
    let pattern = dollar > 0 ? line.slice(0, dollar) : line;
    let optText = dollar > 0 ? line.slice(dollar + 1) : '';

    const domainOnly = pattern.match(/^\|\|([a-z0-9.-]+)\^?$/i);
    if (domainOnly && !optText && !exception) optText = defaults;
    const opts = parseOptions(optText, lineNo, file);

    const condition = {};
    if (domainOnly) {
      const domain = domainOnly[1].toLowerCase();
      if (!DOMAIN_RE.test(domain)) throw new Error(`${file}:${lineNo}: bad domain "${domain}"`);
      condition.requestDomains = [domain];
    } else {
      if (!pattern || pattern === '*' || pattern.length < 4) throw new Error(`${file}:${lineNo}: pattern too broad`);
      condition.urlFilter = pattern;
    }
    if (opts.types.length) condition.resourceTypes = [...new Set(opts.types)];
    if (opts.party) condition.domainType = opts.party;
    if (opts.include.length) condition.initiatorDomains = opts.include;
    if (opts.exclude.length) condition.excludedInitiatorDomains = opts.exclude;

    let action;
    let priority;
    if (exception) {
      action = { type: 'allow' };
      priority = PRIORITY.allow;
    } else if (opts.redirect) {
      action = { type: 'redirect', redirect: { extensionPath: `/stubs/${opts.redirect}` } };
      priority = PRIORITY.redirect;
    } else {
      action = { type: 'block' };
      priority = PRIORITY.block;
    }

    const key = JSON.stringify([action, condition]);
    if (seen.has(key)) return;
    seen.add(key);

    const rule = { id: nextId++, priority, action, condition };
    rules.push(rule);
    if (!exception) labels[rule.id] = labelFor(pattern);
  });

  // Report path/redirect rules under their parent domain rule, so stats show
  // "doubleclick.net" rather than "securepubads.g.doubleclick.net".
  const domainLabels = rules.filter((r) => r.condition.requestDomains).map((r) => labels[r.id]);
  for (const [ruleId, label] of Object.entries(labels)) {
    const parent = domainLabels
      .filter((d) => label === d || label.endsWith('.' + d))
      .sort((a, b) => a.length - b.length)[0];
    if (parent) labels[ruleId] = parent;
  }

  // Make sure every redirect target exists.
  for (const r of rules) {
    if (r.action.type === 'redirect') {
      await access(path.join(ROOT, r.action.redirect.extensionPath)).catch(() => {
        throw new Error(`${id}: missing stub ${r.action.redirect.extensionPath}`);
      });
    }
  }
  return { rules, labels };
}

const allLabels = {};
await mkdir(path.join(ROOT, 'rules'), { recursive: true });
for (const id of LISTS) {
  const { rules, labels } = await compileList(id);
  // One rule per line: compact but still diff-friendly.
  const json = '[\n' + rules.map((r) => '  ' + JSON.stringify(r)).join(',\n') + '\n]\n';
  await writeFile(path.join(ROOT, 'rules', `${id}.json`), json);
  allLabels[id] = labels;
  console.log(`rules/${id}.json  ${rules.length} rules`);
}
await writeFile(path.join(ROOT, 'rules', 'labels.json'), JSON.stringify(allLabels) + '\n');
