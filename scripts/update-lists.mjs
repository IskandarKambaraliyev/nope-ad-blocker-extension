#!/usr/bin/env node
// Downloads the community filter lists Nope ships into filters/third-party/.
// Run `npm run build` afterwards to recompile the rulesets, then test and release.
//
// Usage: node scripts/update-lists.mjs

import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'filters', 'third-party');

const LISTS = {
  'easylist.txt': 'https://easylist.to/easylist/easylist.txt',
  'easyprivacy.txt': 'https://easylist.to/easylist/easyprivacy.txt',
  'ruadlist.txt': 'https://easylist-downloads.adblockplus.org/ruadlist.txt',
  'easylist-cookie.txt': 'https://secure.fanboy.co.nz/fanboy-cookiemonster.txt',
};

for (const [file, url] of Object.entries(LISTS)) {
  const res = await fetch(url, { headers: { 'user-agent': 'Nope filter list updater' } });
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status} from ${url}`);
  const text = await res.text();
  // A captive portal or error page must never replace a list.
  if (!/^\[Adblock|^! Title:/m.test(text.slice(0, 2000)) || text.length < 10000) {
    throw new Error(`${file}: ${url} did not return a filter list`);
  }
  await writeFile(path.join(DIR, file), text);
  const version = text.match(/^! (?:Version|Last modified): (.+)$/m)?.[1] ?? 'unknown version';
  console.log(`filters/third-party/${file}  ${text.split('\n').length} lines  (${version})`);
}
