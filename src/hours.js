// Calling hours: the federal 8 a.m. to 9 p.m. window plus every stricter state, in the called person's local time.
// States split across time zones pass only when every zone is open.
import { STATES, FEDERAL, CHECKED, STATE_NAMES, ZONES, zipState, zipZones } from './data.js';
import { holidayIn } from './holidays.js';

const FED = { label: FEDERAL.callingWindow.citation, url: FEDERAL.callingWindow.url };
const DAY = { Sat: 'sat', Sun: 'sun' };
const fmtHour = (h) => (h === 12 ? 'noon' : h === 24 ? 'midnight' : `${h % 12 || 12} ${h < 12 ? 'a.m.' : 'p.m.'}`);
export const span = (w) => (w ? `${fmtHour(w[0])} to ${fmtHour(w[1])}` : 'no calls');

// The hours that apply in a state; automated = autodialed or prerecorded calls (only Maine differs today).
// waived = the state's own window does not reach this call (an exemption or exclusion), so the federal window applies.
export function rule(code, automated = false, waived = false) {
  const s = STATES[code];
  if (waived) return { hours: { week: [8, 21], sat: [8, 21], sun: [8, 21] }, holidays: false, source: FED, federalOnly: true, waived: true };
  const a = automated && s.automatedHours;
  const h = a || s.hours;
  return {
    hours: { week: h.week, sat: h.sat, sun: h.sun },
    holidays: !a && Boolean(h.holidays),
    source: h.source || FED,
    federalOnly: !a && Boolean(h.federalOnly),
    note: a ? undefined : h.note,
    cap: a ? a.cap : s.callCap?.text,
  };
}

const FORMATS = new Map();
function formats(timeZone) {
  let f = FORMATS.get(timeZone);
  if (!f) FORMATS.set(timeZone, (f = [
    new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }),
  ]));
  return f;
}
function localParts(date, timeZone) {
  const [hm, day] = formats(timeZone);
  const p = Object.fromEntries(hm.formatToParts(date).map((x) => [x.type, x.value]));
  const ymd = day.format(date);
  return { day: p.weekday, hour: Number(p.hour) + Number(p.minute) / 60, label: `${p.weekday} ${p.hour}:${p.minute}`, date: ymd };
}
const openIn = (r, code, date, zone) => {
  const { day, hour, date: local } = localParts(date, zone);
  if (r.holidays && holidayIn(code, local)) return false;
  const w = r.hours[DAY[day] ?? 'week'];
  return Boolean(w && hour >= w[0] && hour < w[1]);
};
// The legal holiday the person is having today, if their state bans calls on holidays.
export function holidayToday(code, when) {
  return rule(code).holidays ? ZONES[code].map((z) => holidayIn(code, localParts(when, z).date)).find(Boolean) ?? null : null;
}

// Open now in every zone of every listed state? If not, the next opening (15-minute steps, up to 8 days).
// zones: optional { state: [IANA zones] } narrowing a state to the zones its ZIP is in.
export function windowStatus(codes, when, automated = false, waived = new Set(), zones = {}) {
  const zoneOf = (c) => zones[c] || ZONES[c];
  const checks = codes.flatMap((c) => zoneOf(c).map((z) => [rule(c, automated, waived.has(c)), c, z]));
  const open = (t) => checks.every(([r, c, z]) => openIn(r, c, t, z));
  const allowed = open(when);
  let nextAllowed = null;
  if (!allowed) {
    // Windows open on the quarter hour; step an hour at a time, then back up to the first open quarter.
    const start = Math.ceil(when.getTime() / 900000) * 900000;
    for (let t = start; t < start + 8 * 864e5; t += 3600e3) {
      if (!open(new Date(t))) continue;
      let first = t;
      for (let q = t - 900000; q >= Math.max(start, t - 2700000) && open(new Date(q)); q -= 900000) first = q;
      nextAllowed = new Date(first).toISOString();
      break;
    }
  }
  const localTimes = Object.fromEntries([...new Set(codes.flatMap(zoneOf))].map((z) => [z, localParts(when, z).label]));
  return { allowed, nextAllowed, localTimes };
}

const codeOf = (state, zip) => {
  const code = String(state || '').toUpperCase() || zipState(zip);
  return STATES[code] ? code : undefined;
};

// The rules for one state, in plain words, with citations.
export function stateRules(state) {
  const code = codeOf(state);
  if (!code) return { error: 'Use a two-letter US state code, for example FL.' };
  const s = STATES[code];
  const r = rule(code);
  return {
    state: code, name: s.name, timeZones: s.timeZones,
    weekdays: span(r.hours.week), saturday: span(r.hours.sat), sunday: span(r.hours.sun),
    holidays: r.holidays ? 'No calls on legal holidays. Keep a holiday calendar for this state.' : 'No state holiday rule found.',
    callCap: r.cap || 'No state numeric cap found.',
    automatedCalls: s.automatedHours ? `${span(s.automatedHours.week)} on weekdays only. ${s.automatedHours.cap}` : undefined,
    note: r.federalOnly ? 'We found no stricter state window, so the federal window, 8 a.m. to 9 p.m., applies.' : r.note,
    stateDncList: s.stateDncList, automatedCallLaw: s.automatedCalls, recordingConsent: s.recordingConsent,
    licensedAgentExemption: s.licensedAgentExemption, registration: s.registration,
    source: r.source, federal: FED, secondarySource: s.secondarySource, checked: CHECKED,
    disclaimer: 'This is a guide, not legal advice. Consent, Do Not Call and registration rules also apply.',
  };
}

// Can a sales call to someone in `state` (or ZIP) be placed at `at`?
export function checkCallingWindow({ state, zip, at, automated = false } = {}) {
  const code = codeOf(state, zip);
  if (!code) return { error: 'Use a two-letter US state code (for example FL) or a 5-digit ZIP.' };
  if (typeof at === 'string' && /T\d\d:\d\d/.test(at) && !/(Z|[+-]\d\d:?\d\d)$/i.test(at.trim())) return { error: 'Add a UTC offset or Z to the time, for example 2026-12-01T19:30:00-05:00.' };
  const when = at ? new Date(at) : new Date();
  if (Number.isNaN(when.getTime()) || when.getUTCFullYear() < 2000 || when.getUTCFullYear() > 2100) return { error: 'Use an ISO 8601 time between 2000 and 2100, for example 2026-12-01T19:30:00-05:00.' };
  const r = rule(code, automated === true || automated === 'true' || automated === '1');
  const narrowed = zipZones(code, zip);
  const w = windowStatus([code], when, automated === true || automated === 'true' || automated === '1', new Set(), narrowed ? { [code]: narrowed } : {});
  const holiday = holidayToday(code, when);
  return {
    state: code, name: STATE_NAMES[code], allowed: w.allowed, checkedAt: when.toISOString(), nextAllowed: w.nextAllowed, localTimes: w.localTimes,
    window: { weekdays: span(r.hours.week), saturday: span(r.hours.sat), sunday: span(r.hours.sun) },
    holidayWarning: r.holidays ? (holiday ? `Today is ${holiday}. This state bans sales calls on legal holidays.` : 'This state bans sales calls on legal holidays. This check knows the federal holidays and the main state holidays. Confirm the full list.') : undefined,
    callCap: r.cap, note: r.federalOnly ? 'Only the federal window applies. We found no stricter state window.' : r.note,
    source: r.source, checked: CHECKED,
    disclaimer: 'This is a guide, not legal advice. It checks only the clock rules, not consent, Do Not Call lists or exemptions.',
  };
}

// '2026-12-01T19:45' read as wall-clock time in `zone`, returned as an ISO instant.
export function zonedToIso(local, zone) {
  const guess = new Date(local + 'Z');
  if (Number.isNaN(guess.getTime())) return undefined;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(guess).map((x) => [x.type, x.value]));
  const asZone = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return new Date(guess.getTime() - (asZone - guess.getTime())).toISOString();
}
