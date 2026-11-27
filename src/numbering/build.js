// Parse the NANPA files into one compact record per area code (shared with the hosted lookup service).
// Downloading and storing is up to the caller: see bin/agent-desk-numbering.js.
import { classify } from './classify.js';
export { fccIndex, parseFcc499 } from './classify.js';
export { zipEntry, lines } from './zip.js';

export const SOURCES = {
  npa: 'https://reports.nanpa.com/public/npa_report.csv',
  co: 'https://reports.nanpa.com/public/CoCodeAssignment_Utilized_AllStates_Public.zip',
  blocks: 'https://reports.nanpa.com/public/ThousandsBlockAssignment_All_Augmented.zip',
  fcc: 'https://apps.fcc.gov/cgb/form499/499results.cfm?XML=TRUE',
};

// One CSV line into fields (quoted fields may hold commas).
export function csv(line) {
  if (!line.includes('"')) return line.split(',');
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}
// A fresh copy, so a kept name doesn't pin the whole decoded chunk it was sliced from.
const fresh = (s) => JSON.parse(JSON.stringify(s));
const cleanName = (s) => String(s || '').trim().replace(/^"|"$/g, '').trim().replace(/\s+-\s+[A-Z]{2}$/, '');
const usDate = (s) => { const m = /(\d\d)\/(\d\d)\/(\d{4})/.exec(s || ''); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };

// Build the per-area-code records from the three NANPA files (each an iterable of lines) and an FCC index.
export async function build({ npaLines, coLines, blockLines, fcc = new Map() }) {
  const meta = { npaFileDate: null, coFileDate: null };
  const npas = new Map();
  const npaRec = (npa) => {
    let r = npas.get(npa);
    if (!r) npas.set(npa, (r = { npa, states: [], country: '', service: '', tz: '', inService: false, codes: new Map() }));
    return r;
  };

  // NPA report: first line "File Date,mm/dd/yyyy", then a header row.
  let header = null;
  for (const line of npaLines) {
    if (!header) { if (line.startsWith('File Date')) { meta.npaFileDate = usDate(line); continue; } header = csv(line); continue; }
    const c = csv(line);
    if (c.length < header.length - 2) continue;
    const f = Object.fromEntries(header.map((h, i) => [h, (c[i] || '').trim()]));
    if (!/^\d{3}$/.test(f.NPA_ID) || f.ASSIGNED !== 'Yes') continue;
    const r = npaRec(f.NPA_ID);
    if (f.LOCATION && /^[A-Z]{2}$/.test(f.LOCATION) && !r.states.includes(f.LOCATION)) r.states.push(f.LOCATION);
    r.country ||= f.COUNTRY; r.service ||= f.SERVICE; r.tz ||= f.TIME_ZONE; r.inService ||= f.IN_SERVICE === 'Y';
  }

  const carriers = new Map(); // ocn -> name
  const ocns = new Map(); // intern table so 1.4M block entries share strings
  const ocn = (o) => { o = o.trim(); if (!o || o === 'MULT') return null; let s = ocns.get(o); if (!s) ocns.set(o, (s = fresh(o))); return s; };
  const carrier = (o, name) => { if (o && name && !carriers.has(o)) carriers.set(o, fresh(cleanName(name))); };

  // Central office codes (tab-separated). Header's last column carries "File Updated mm/dd/yyyy".
  let first = true;
  for await (const line of coLines) {
    const c = line.split('\t');
    if (first) { first = false; meta.coFileDate = usDate(c.at(-1)); continue; }
    const m = /^(\d{3})-(\d{3})$/.exec((c[1] || '').trim());
    if (!m) continue;
    const o = ocn(c[2] || '');
    carrier(o, c[3]);
    npaRec(m[1]).codes.set(m[2], { state: c[0].trim(), ocn: o, rc: c[4].trim(), inService: /^Y/i.test((c[10] || '').trim()), pooled: (c[9] || '').trim() === 'Y', blocks: null });
  }

  // Thousands-blocks (CSV): Region,State,NPA,NXX,X,STATUS,Code Holder,Contaminated,Contaminated TNs,Rate Center,Block Effective Date,Block Available Date,Assigned To,OCN,Date Assigned
  first = true;
  for await (const line of blockLines) {
    if (first) { first = false; continue; }
    const c = csv(line);
    if (c.length < 14 || !/^\d{3}$/.test(c[2]) || !/^\d{3}$/.test(c[3]) || !/^\d$/.test(c[4])) continue;
    const r = npaRec(c[2]);
    let code = r.codes.get(c[3]);
    if (!code) r.codes.set(c[3], (code = { state: c[1], ocn: null, rc: c[9].trim(), inService: false, pooled: true, blocks: null }));
    code.blocks ||= Array(10).fill(null);
    const status = c[5];
    if (status === 'AS' || status === 'RT') {
      const o = ocn(c[13]);
      carrier(o, c[12]);
      code.blocks[+c[4]] = o;
    } else if (status === 'AV' || status === 'AP' || status === 'AF') {
      // In the pool, not assigned to a carrier. "Contaminated" means the code holder still has some numbers in it.
      code.blocks[+c[4]] = c[7] === 'Y' ? 'c' : 'u';
      const h = /^([0-9A-Z]{4})-(.+)$/.exec(c[6] || '');
      if (h) { const o = ocn(h[1]); carrier(o, h[2]); code.ocn ||= o; }
    }
  }

  // Classify every carrier once.
  const types = new Map();
  for (const [o, name] of carriers) types.set(o, classify(name, fcc));

  // Records as JSON strings (objects for ~2M blocks would not fit in a Worker's memory), carriers local to each
  // area code so a lookup needs one read.
  meta.codes = [...npas.values()].reduce((n, r) => n + r.codes.size, 0);
  const out = new Map();
  for (const [npa, r] of npas) {
    const local = [], index = new Map();
    const idx = (o) => {
      if (!o) return null;
      if (!index.has(o)) { const t = types.get(o) || classify('', fcc); index.set(o, local.length); local.push([o, carriers.get(o) || '', t.brand, t.lineType, t.confidence, t.source]); }
      return index.get(o);
    };
    const codes = {};
    for (const [nxx, k] of [...r.codes].sort()) {
      codes[nxx] = [k.state, idx(k.ocn), k.rc, k.inService ? 1 : 0, k.pooled ? 1 : 0, k.blocks ? k.blocks.map((b) => (b === 'u' || b === 'c' || b === null ? b : idx(b))) : 0];
    }
    out.set(npa, JSON.stringify({ npa, states: r.states, country: r.country, service: r.service, tz: r.tz, inService: r.inService, carriers: local, codes }));
    npas.delete(npa);
  }
  meta.areaCodes = out.size;
  meta.carriers = carriers.size;
  meta.lineTypes = [...types.values()].reduce((m, t) => ((m[t.lineType] = (m[t.lineType] || 0) + 1), m), {});
  return { meta, records: out };
}
