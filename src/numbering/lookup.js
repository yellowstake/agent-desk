// Phone number lookup against the per-area-code records written by ingest.js.

const TOLL_FREE = new Set(['800', '833', '844', '855', '866', '877', '888']);
const ZONE = { E: 'America/New_York', C: 'America/Chicago', M: 'America/Denver', P: 'America/Los_Angeles', N: 'America/St_Johns' };

// NANPA TIME_ZONE text ("E", "EC", "AK", "(UTC-10)") to IANA zones.
export function zones(tz, state, country) {
  const s = String(tz || '');
  if (/UTC-10/.test(s)) return ['Pacific/Honolulu'];
  if (/UTC\+10/.test(s)) return ['Pacific/Guam'];
  if (/UTC-11/.test(s)) return ['Pacific/Pago_Pago'];
  if (/^AK\b/.test(s)) return ['America/Anchorage'];
  if (s === 'A') return [country === 'US' ? 'America/Puerto_Rico' : 'America/Halifax'];
  const out = [];
  for (const ch of (s.match(/^[ECMPN/T]+/)?.[0] || '').replace(/[/T]/g, '')) {
    const z = ch === 'M' && state === 'AZ' ? 'America/Phoenix' : ZONE[ch];
    if (z && !out.includes(z)) out.push(z);
  }
  return out;
}

export function normalize(phone) {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  if (d.length !== 10) return { error: 'A US phone number has 10 digits, or 11 digits with a 1 at the start.' };
  if (!/^[2-9]\d\d[2-9]\d{6}$/.test(d)) return { error: 'Area codes and exchanges cannot start with 0 or 1.' };
  return { digits: d, npa: d.slice(0, 3), nxx: d.slice(3, 6), x: +d[6] };
}

const CAVEAT = 'This result comes from the original carrier of the number block. A ported number (for example, a landline that moved to a mobile carrier) still shows its original carrier. Use the line type as a strong hint, not as proof.';

// rec: the KV record for the area code (or null). meta: the "meta" key (for dates).
export function describe(phone, rec, meta = {}) {
  const n = normalize(phone);
  if (n.error) return { input: String(phone ?? ''), valid: false, status: 'invalid', notes: [n.error] };
  // Data older than 3 days: "not in service" answers may be out of date, so callers should treat them as checks.
  const stale = !meta.coFileDate || Date.now() - Date.parse(meta.coFileDate) > 3 * 864e5;
  const base = { input: String(phone), e164: `+1${n.digits}`, npa: n.npa, nxx: n.nxx, block: `${n.npa}-${n.nxx}-${n.x}`, dataDate: meta.coFileDate || null, ...(stale ? { stale: true } : {}) };

  if (TOLL_FREE.has(n.npa) || /toll-free/i.test(rec?.service || '')) {
    return { ...base, valid: true, status: 'toll-free', lineType: 'toll-free', tollFree: true, country: 'US', notes: ['Toll-free number: it goes to a business line, not to the phone of a consumer. A lead with a toll-free number usually has bad data.'] };
  }
  if (!rec) return { ...base, valid: false, status: 'unknown-area-code', lineType: 'unknown', notes: [`${n.npa} is not an assigned area code, so this number cannot be in service.`] };
  const timeZones = zones(rec.tz, rec.states[0], rec.country);
  if (rec.country && rec.country !== 'US') {
    return { ...base, valid: true, status: 'outside-us', lineType: 'unknown', country: rec.country, state: rec.states[0] || null, timeZones, notes: [`${n.npa} is a ${titleCountry(rec.country)} area code. Other telemarketing rules can apply in addition to the US rules.`] };
  }
  if (!Object.keys(rec.codes).length) {
    return { ...base, valid: true, status: 'non-geographic', lineType: 'unknown', service: rec.service || null, country: rec.country || null, timeZones, notes: [`${n.npa} is for ${rec.service || 'non-geographic services'}, not for a regular phone line.`] };
  }

  if (n.nxx === '555') return { ...base, valid: false, status: 'special', lineType: 'unknown', country: 'US', state: rec.states[0] || null, timeZones, notes: ['NANPA keeps 555 numbers for directory assistance, fiction and special services, not for regular phone lines. This is probably a fake number.'] };
  const code = rec.codes[n.nxx];
  if (!code) return { ...base, valid: false, status: 'unassigned-code', lineType: 'unknown', country: 'US', state: rec.states[0] || null, timeZones, notes: [`No carrier has the exchange ${n.npa}-${n.nxx} (NANPA, ${meta.coFileDate || 'latest file'}), so this number cannot be in service. This is probably a fake or incorrect number.`] };

  const [state, codeCarrier, rateCenter, inService, pooled, blocks] = code;
  // Reserved exchanges (911, 950, 976 and the like) have no carrier and a placeholder rate center.
  if (codeCarrier === null && !blocks && /^X+$/.test(rateCenter || '')) return { ...base, valid: false, status: 'special', lineType: 'unknown', country: 'US', state, timeZones, notes: [`NANPA keeps the exchange ${n.npa}-${n.nxx} for special services, not for regular phone lines.`] };
  const notes = [];
  let status = 'assigned', who = codeCarrier;
  if (blocks) {
    const b = blocks[n.x];
    if (b === 'u') { status = 'unassigned-block'; who = null; notes.push(`The block ${base.block}xxx is in the number pool, and no carrier has it. This number is almost certainly not in service. This is probably a fake or incorrect number.`); }
    else if (b === 'c') { status = 'unassigned-block'; notes.push(`The block ${base.block}xxx is back in the number pool. The original carrier can still use a few numbers in it, but most are not in service. Verify the number before you dial.`); }
    else if (b !== null) who = b;
  }
  if (!inService && !blocks) notes.push('NANPA lists this exchange as not yet in service.');
  const c = who === null || who === undefined ? null : rec.carriers[who];
  const out = {
    ...base, valid: status === 'assigned', status, country: 'US', state, rateCenter, pooled: Boolean(pooled), timeZones,
    carrier: c ? { ocn: c[0], name: c[1], brand: c[2] } : null,
    lineType: c ? c[3] : 'unknown', confidence: c ? c[4] : 'none', source: c ? c[5] : null,
    notes,
  };
  if (c) notes.push(CAVEAT);
  return out;
}
const titleCountry = (s) => s.toLowerCase().replace(/\b[a-z]/g, (m) => m.toUpperCase());

// Look up several numbers, reading each area code's record once.
export async function lookupMany(phones, read, meta) {
  const recs = new Map();
  for (const p of phones) {
    const n = normalize(p);
    if (!n.error && !recs.has(n.npa)) recs.set(n.npa, read(n.npa));
  }
  await Promise.all([...recs].map(async ([k, v]) => recs.set(k, await v)));
  return phones.map((p) => { const n = normalize(p); return describe(p, n.error ? null : recs.get(n.npa), meta); });
}
