// Phone lookups from a local copy of the NANPA numbering data (Node only).
// Build the copy with `npx agent-desk-numbering` first; it writes one JSON file per area code plus meta.json.
// The answers match the hosted lookup_phone tool: carrier, line type, rate center, state, time zones, and
// whether the exchange or thousands-block is unassigned (a number that cannot be in service).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, normalize } from './numbering/lookup.js';

export const NUMBERING_DIR = process.env.AGENT_DESK_NUMBERING_DIR || fileURLToPath(new URL('../data/numbering/', import.meta.url));

const stores = new Map();
function store(dir) {
  let s = stores.get(dir);
  if (!s) {
    const metaFile = join(dir, 'meta.json');
    if (!existsSync(metaFile)) throw new Error(`No numbering data in ${dir}. Run \`npx agent-desk-numbering\` to download it.`);
    stores.set(dir, (s = { meta: JSON.parse(readFileSync(metaFile, 'utf8')), npas: new Map() }));
  }
  return s;
}
function record(s, dir, npa) {
  if (!s.npas.has(npa)) {
    const file = join(dir, `${npa}.json`);
    // shortcut: every area code read stays in memory (all 493 measured at about 50 MB, loaded in a quarter second); add eviction if that matters.
    s.npas.set(npa, existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
  }
  return s.npas.get(npa);
}

export const hasNumberingData = (dir = NUMBERING_DIR) => existsSync(join(dir, 'meta.json'));

// One number: lookupPhone('(302) 222-1234'). Pass the result to canContact as `phoneInfo`.
export function lookupPhone(phone, { dir = NUMBERING_DIR } = {}) {
  const s = store(dir);
  const n = normalize(phone);
  return describe(phone, n.error ? null : record(s, dir, n.npa), s.meta);
}

// Several numbers at once, each area code read once.
export const lookupPhones = (phones, opts) => phones.map((p) => lookupPhone(p, opts));

// When the local data was built and from which NANPA file dates.
export const numberingInfo = ({ dir = NUMBERING_DIR } = {}) => {
  const { hashes, ...meta } = store(dir).meta;
  return meta;
};
