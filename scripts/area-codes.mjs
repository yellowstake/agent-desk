// Regenerate rules/area-codes.json from NANPA's NPA report: US area code to state, plus toll-free codes.
// Usage: node scripts/area-codes.mjs [path-to-npa_report.csv]   (downloads it when no path is given)
import { readFileSync, writeFileSync } from 'node:fs';

const URL = 'https://reports.nanpa.com/public/npa_report.csv';
const text = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(URL)).text();
const rows = text.split(/\r?\n/);
const date = /(\d\d)\/(\d\d)\/(\d{4})/.exec(rows[0]);
const header = rows[1].split(',');
const col = (name) => header.indexOf(name);
const areaCodes = {}, tollFree = [];
for (const line of rows.slice(2)) {
  const c = line.split(','); // the columns used here come before any free-text column with commas
  const npa = c[col('NPA_ID')];
  if (!/^\d{3}$/.test(npa) || c[col('ASSIGNED')] !== 'Yes') continue;
  if (/toll-free/i.test(c[col('SERVICE')])) { if (!tollFree.includes(npa)) tollFree.push(npa); continue; }
  if (c[col('COUNTRY')] === 'US' && /^[A-Z]{2}$/.test(c[col('LOCATION')])) areaCodes[npa] ||= c[col('LOCATION')];
}
if (Object.keys(areaCodes).length < 300) throw new Error('NPA report looks incomplete');
const out = {
  $comment: 'US area code to state, and toll-free area codes, from the NANPA NPA report. Area codes place a lead only when no state or ZIP is given; people keep their numbers when they move.',
  source: URL,
  checked: date ? `${date[3]}-${date[1]}-${date[2]}` : new Date().toISOString().slice(0, 10),
  tollFree: tollFree.sort(),
  areaCodes: Object.fromEntries(Object.entries(areaCodes).sort()),
};
writeFileSync(new globalThis.URL('../rules/area-codes.json', import.meta.url), JSON.stringify(out) + '\n');
console.log(Object.keys(out.areaCodes).length, 'area codes;', out.tollFree.length, 'toll-free;', out.checked);
