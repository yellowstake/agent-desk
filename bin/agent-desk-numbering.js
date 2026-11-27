#!/usr/bin/env node
// Download the public NANPA numbering files (and the FCC Form 499 carrier list) and build a local lookup copy:
// one JSON file per area code plus meta.json. Re-run it whenever you want fresher data (NANPA updates daily).
//
//   npx agent-desk-numbering                    download and build into ./data/numbering of this package
//   npx agent-desk-numbering --out ./numbering  choose the folder (then set AGENT_DESK_NUMBERING_DIR to it)
//   npx agent-desk-numbering --from ./nanpa     build from files you downloaded yourself:
//                                               npa_report.csv, co.zip, tb.zip and optionally fcc499.xml
//   npx agent-desk-numbering --no-fcc           skip the FCC carrier list (line types fall back to name rules)
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SOURCES, build, fccIndex, parseFcc499, zipEntry, lines } from '../src/numbering/build.js';
import { NUMBERING_DIR } from '../src/phone.js';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
if (args.includes('--help') || args.includes('-h')) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(0);
}
const out = resolve(opt('--out') || NUMBERING_DIR);
const from = opt('--from') && resolve(opt('--from'));
const useFcc = !args.includes('--no-fcc');
const UA = { 'user-agent': 'agent-desk-numbering (+https://github.com/yellowstake/agent-desk)' };

// Each file gets 2 minutes, and one more try after 5 seconds if the first attempt fails or times out.
async function download(url, as, tries = 2) {
  try {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(120_000) });
    if (!r.ok) throw new Error(`${url} returned ${r.status}`);
    return await (as === 'text' ? r.text() : r.arrayBuffer());
  } catch (e) {
    if (tries <= 1) throw new Error(`Could not download ${url}: ${e.message || e}`);
    console.warn(`Retrying ${url} (${e.message || e})`);
    await new Promise((r) => setTimeout(r, 5000));
    return download(url, as, tries - 1);
  }
}
const local = (name, as) => (as === 'text' ? readFileSync(join(from, name), 'utf8') : readFileSync(join(from, name)));

// FCC Form 499 filers: live, else the copy saved by the last run, else none.
async function loadFcc() {
  if (!useFcc) return { index: new Map(), source: 'skipped' };
  const saved = join(out, 'fcc.json');
  try {
    const xml = from ? (existsSync(join(from, 'fcc499.xml')) ? local('fcc499.xml', 'text') : null) : await download(SOURCES.fcc, 'text');
    if (!xml) throw new Error('no fcc499.xml in --from folder');
    const filers = parseFcc499(xml);
    if (filers.length < 1000) throw new Error(`FCC 499 returned ${filers.length} filers`);
    const entries = [...fccIndex(filers)];
    mkdirSync(out, { recursive: true });
    writeFileSync(saved, JSON.stringify({ at: new Date().toISOString(), filers: filers.length, entries }));
    return { index: new Map(entries), source: 'live', filers: filers.length };
  } catch (e) {
    if (existsSync(saved)) {
      const c = JSON.parse(readFileSync(saved, 'utf8'));
      return { index: new Map(c.entries), source: `saved copy from ${c.at}`, filers: c.filers, error: String(e.message || e) };
    }
    return { index: new Map(), source: 'unavailable', filers: 0, error: String(e.message || e) };
  }
}

const started = Date.now();
console.log(from ? `Reading NANPA files from ${from}` : 'Downloading NANPA files (about 60 MB)...');
const [npa, co, blocks, fcc] = await Promise.all([
  from ? local('npa_report.csv', 'text') : download(SOURCES.npa, 'text'),
  from ? local('co.zip') : download(SOURCES.co),
  from ? local('tb.zip') : download(SOURCES.blocks),
  loadFcc(),
]);
const { meta, records } = await build({ npaLines: npa.split(/\r?\n/), coLines: lines(zipEntry(co)), blockLines: lines(zipEntry(blocks)), fcc: fcc.index });

// Refuse to replace good data with a truncated or changed file: a missing exchange reads as "cannot be in service".
if (meta.codes < 100000 || meta.areaCodes < 300) throw new Error(`NANPA data looks incomplete: ${meta.codes} exchanges in ${meta.areaCodes} area codes`);
const prevFile = join(out, 'meta.json');
const prev = existsSync(prevFile) ? JSON.parse(readFileSync(prevFile, 'utf8')) : null;
if (prev?.codes && meta.codes < prev.codes * 0.98 && !args.includes('--force')) {
  throw new Error(`Refusing to write: ${meta.codes} exchanges, down from ${prev.codes}. Re-run with --force if NANPA really shrank.`);
}

// Write into a fresh folder, then swap it in, so a reader never sees half old and half new files.
const next = `${out}.next`;
rmSync(next, { recursive: true, force: true });
mkdirSync(next, { recursive: true });
for (const [n, json] of records) writeFileSync(join(next, `${n}.json`), json);
if (existsSync(join(out, 'fcc.json'))) writeFileSync(join(next, 'fcc.json'), readFileSync(join(out, 'fcc.json')));
const summary = {
  ...meta,
  fcc: { source: fcc.source, filers: fcc.filers || 0, ...(fcc.error ? { error: fcc.error } : {}) },
  tollFree: [...records].filter(([, j]) => /"service":"Toll-Free"/i.test(j)).map(([n]) => n),
  updatedAt: new Date().toISOString(),
};
writeFileSync(join(next, 'meta.json'), JSON.stringify(summary));
rmSync(out, { recursive: true, force: true });
renameSync(next, out);
console.log(`Wrote ${records.size} area codes, ${meta.codes.toLocaleString()} exchanges, ${meta.carriers.toLocaleString()} carriers to ${out}`);
console.log(`NANPA files dated ${meta.coFileDate || 'unknown'}; FCC carrier list: ${fcc.source}. ${Math.round((Date.now() - started) / 1000)} s.`);
