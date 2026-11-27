// Readable plain-text versions of tool results, for MCP text content and anywhere a person or a language model
// reads the answer. The full JSON stays available as structured data; this only decides what to say and in what order.
import { ZONES } from './data.js';

const CHANNEL = { manualCall: 'Call by hand', autodialedCall: 'Autodialed call', text: 'Text' };
const SHORT = { manualCall: 'hand', autodialedCall: 'autodial', text: 'text' };
const cite = (x) => (x?.cite ? ` [${x.cite}]` : '');

// "Wed, Dec 2, 9:00 AM EST" in the lead's first time zone, else UTC.
export function localTime(iso, state) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const timeZone = ZONES[state]?.[0] || 'UTC';
  return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d);
}

function contactOne(r, { brief = false } = {}) {
  const summary = r.summary.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/, (iso) => localTime(iso, r.state));
  const lines = [`${summary} (${r.name || r.state}, checked ${localTime(r.checkedAt, r.state)})`];
  for (const [c, ch] of Object.entries(r.channels)) {
    const when = ch.nextAllowed ? ` until ${localTime(ch.nextAllowed, r.state)}` : '';
    const [first, ...rest] = ch.reasons.filter((x) => x.level === ch.verdict).concat(ch.reasons.filter((x) => x.level !== ch.verdict));
    lines.push(`- ${CHANNEL[c]}: ${ch.verdict.toUpperCase()}${when}${first ? `: ${first.text}${cite(first)}` : ''}`);
    if (!brief) for (const x of rest) lines.push(`    ${x.level}: ${x.text}${cite(x)}`);
  }
  if (r.phone) {
    const p = r.phone;
    lines.push(`Phone: area code ${p.areaCode || '?'}${p.areaState ? ` (${p.areaState})` : ''}${p.lineType ? `, ${p.lineType}` : ''}${p.carrier ? `, ${p.carrier}` : ''}${p.status && p.status !== 'assigned' ? `, ${p.status}` : ''}`);
  }
  return lines;
}

const notesBlock = (notes) => (notes?.length ? ['', 'Notes:', ...notes.map((n) => `- ${n.text}${cite(n)}${n.scope ? ` (${n.scope})` : ''}`)] : []);
const footer = (o) => (o.disclaimer ? ['', `${o.checked ? `Rules checked ${o.checked}. ` : ''}${o.disclaimer}`] : []);

function contact(o) {
  if (!o.results) return [...contactOne(o), ...notesBlock(o.notes), ...footer(o)].join('\n');
  const count = (c) => Object.entries(o.summary[c]).map(([v, n]) => `${n} ${v}`).join(', ');
  const lines = [`Checked ${o.count} leads. By hand: ${count('manualCall')}. Autodialed: ${count('autodialedCall')}. Text: ${count('text')}.`, ''];
  // One line per lead; every note once at the bottom, with the leads (or states) it covers.
  const own = new Map();
  o.results.forEach((r, i) => {
    if (r.error) return lines.push(`#${i + 1} error: ${r.error}`);
    const verdicts = Object.entries(r.channels).map(([c, ch]) => `${SHORT[c]} ${ch.verdict}${ch.nextAllowed ? ` until ${localTime(ch.nextAllowed, r.state)}` : ''}`).join(' | ');
    const main = Object.values(r.channels).flatMap((ch) => ch.reasons).sort((a, b) => RANK[b.level] - RANK[a.level])[0];
    lines.push(`#${i + 1} ${r.state}: ${verdicts}${main ? `. ${main.text}${cite(main)}` : ''}`);
    for (const n of r.notes || []) {
      const k = n.text + cite(n);
      (own.get(k) || own.set(k, { ...n, ids: [] }).get(k)).ids.push(`#${i + 1}`);
    }
  });
  const notes = [...own.values()].map((n) => ({ text: n.text, cite: n.cite, scope: n.ids.join(', ') }))
    .concat((o.notes || []).map((n) => ({ text: n.text, cite: n.cite, scope: `${n.states.join(', ')}; ${n.leads} leads` })));
  return [...lines, ...notesBlock(notes), ...footer(o)].join('\n');
}
const RANK = { go: 0, check: 1, wait: 2, stop: 3 };

function phones(o) {
  return o.results.map((r) => {
    const facts = [...new Set([r.lineType && r.lineType !== 'unknown' ? r.lineType : null, r.carrier?.brand || r.carrier?.name, r.state, r.status !== 'assigned' ? r.status : null].filter(Boolean))].join(', ');
    return `${r.e164 || r.input}: ${facts || r.status}${r.notes?.[0] && r.status !== 'assigned' ? `. ${r.notes[0]}` : ''}`;
  }).concat(o.results.some((r) => r.carrier) ? ['', 'The carrier and line type come from the original carrier of the number block. A ported number keeps that carrier.'] : []).join('\n');
}

function callingWindow(o) {
  const now = Object.values(o.localTimes || {}).join(' / ');
  const lines = [o.allowed
    ? `${o.name}: inside calling hours now (${now}).`
    : `${o.name}: outside calling hours now (${now}).${o.nextAllowed ? ` Opens ${localTime(o.nextAllowed, o.state)}.` : ''}`];
  if (o.window) lines.push(`Hours: weekdays ${o.window.weekdays}; Saturday ${o.window.saturday}; Sunday ${String(o.window.sunday).replace(/\.$/, '')}.`);
  for (const k of ['callCap', 'note', 'holiday']) if (typeof o[k] === 'string') lines.push(o[k]);
  if (o.source?.label) lines.push(`Rule: ${o.source.label}${o.source.url ? ` (${o.source.url})` : ''}`);
  return [...lines, ...footer(o)].join('\n');
}

// Any other result: "label: value" lines, nested values indented, empty values left out.
const WORDS = { dnc: 'Do Not Call', ebr: 'existing business relationship', url: 'URL', zip: 'ZIP', sms: 'SMS', cms: 'CMS', tcpa: 'TCPA' };
const label = (k) => k.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([0-9])([A-Z])/g, '$1 $2').toLowerCase()
  .split(' ').map((w) => WORDS[w] || w).join(' ').replace(/^./, (c) => c.toUpperCase());
// A flat list item on one line: "bad name: “Test Test” is a test name [cite]" or "Key: value; Key: value".
const KNOWN = new Set(['level', 'field', 'reason', 'text', 'detail', 'cite']);
function line(x) {
  const entries = Object.entries(x).filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (entries.some(([, v]) => typeof v === 'object')) return null;
  const t = x.text ?? x.detail;
  if (t !== undefined && entries.every(([k]) => KNOWN.has(k))) {
    const head = [x.level, x.field, x.reason].filter(Boolean).join(' ');
    return `${head ? `${head}: ` : ''}${t}${cite(x)}`;
  }
  return entries.map(([k, v]) => `${label(k)}: ${typeof v === 'boolean' ? (v ? 'yes' : 'no') : v}`).join('; ');
}
function plain(v, depth = 0) {
  const pad = '  '.repeat(depth);
  if (Array.isArray(v)) return v.flatMap((x) => {
    if (!x || typeof x !== 'object') return [`${pad}- ${x}`];
    const one = line(x);
    return one ? [`${pad}- ${one}`] : [`${pad}-`, ...plain(x, depth + 1)];
  });
  return Object.entries(v).flatMap(([k, x]) => {
    if (x === null || x === undefined || x === '' || (Array.isArray(x) && !x.length)) return [];
    if (typeof x === 'object') return [`${pad}${label(k)}:`, ...plain(x, depth + 1)];
    if (typeof x === 'boolean') return [`${pad}${label(k)}: ${x ? 'yes' : 'no'}`];
    return String(x).includes('\n') ? [`${pad}${label(k)}:`, ...String(x).split('\n').map((l) => `${pad}  ${l}`)] : [`${pad}${label(k)}: ${x}`];
  });
}

// tool: the MCP tool name; out: what the tool returned.
export function toText(tool, out) {
  if (!out || typeof out !== 'object') return String(out);
  if (out.error) return `Error: ${out.error}`;
  if (tool === 'check_lead_contact' && (out.channels || out.results)) return contact(out);
  if (tool === 'lookup_phone' && Array.isArray(out.results)) return phones(out);
  if (tool === 'check_calling_window' && 'allowed' in out) return callingWindow(out);
  return plain(out).join('\n');
}
