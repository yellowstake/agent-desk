// Lead data checks (fake phones, throwaway emails, test names, out-of-area ZIPs) with a return request,
// and the outreach message check (TCPA, CAN-SPAM, unfair trade practices, CMS Medicare marketing).
import { STATE_NAMES, zipState, TOLL_FREE } from './data.js';

export const flag = (level, text, cite) => ({ level, text, ...(cite ? { cite } : {}) });

/* ---------- Lead checker ---------- */

// Toll-free area codes come from the NANPA data (rules/area-codes.json).
const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', 'sharklasers.com', '10minutemail.com', 'temp-mail.org', 'tempmail.com', 'yopmail.com', 'trashmail.com', 'getnada.com', 'dispostable.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mailnesia.com', 'emailondeck.com', 'mintemail.com']);
const TYPO = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'hotmial.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'outlok.com': 'outlook.com', 'iclod.com': 'icloud.com', 'aol.con': 'aol.com' };
const FAKE_NAMES = /^(test|testing|asdf|qwerty|fake|none|na|n\/a|xxx+|mickey mouse|donald duck|john doe|jane doe|first last|no name|anonymous)$/;

function phoneFlags(raw, info) {
  const d = String(raw || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (!d) return [flag('bad', 'No phone number.')];
  if (d.length !== 10) return [flag('bad', `The phone number has ${d.length} digits. A US number has 10 digits.`)];
  const [a, x, n] = [d.slice(0, 3), d.slice(3, 6), d.slice(6)];
  const out = [];
  if (/^[01]/.test(a) || /^\d11$/.test(a)) out.push(flag('bad', `${a} is not a valid area code.`));
  if (/^[01]/.test(x)) out.push(flag('bad', `The exchange ${x} cannot start with 0 or 1, so the number cannot exist.`));
  if (x === '555' && /^01\d\d$/.test(n)) out.push(flag('bad', '555-01xx numbers are reserved for fiction.'));
  if (/^(\d)\1{9}$/.test(d) || '01234567890'.includes(d) || '9876543210'.includes(d)) out.push(flag('bad', 'The number has a repeated or sequential pattern.'));
  if (TOLL_FREE.has(a)) out.push(flag('warn', 'Toll-free number: a consumer almost never has a toll-free line.'));
  if (a === '900') out.push(flag('bad', '900 numbers are premium-rate lines.'));
  // A numbering lookup (NANPA data), when the caller has one: numbers that cannot be in service.
  const s = info?.status;
  if (['unassigned-code', 'unknown-area-code', 'special'].includes(s) || (s === 'unassigned-block' && !info.carrier)) out.push(flag('bad', info.notes?.[0] || 'No carrier has this number, so it cannot be in service.', 'NANPA numbering data'));
  else if (s === 'unassigned-block') out.push(flag('warn', info.notes?.[0] || 'Most numbers in this block are not in service.', 'NANPA numbering data'));
  if (info?.lineType === 'pager') out.push(flag('warn', 'The number belongs to a pager carrier, so it is probably not the phone of the person.', 'NANPA numbering data'));
  return out;
}

function emailFlags(raw) {
  const e = String(raw || '').trim().toLowerCase();
  if (!e) return [];
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e)) return [flag('bad', 'The email address does not have a valid format.')];
  const [local, domain] = e.split('@');
  const out = [];
  if (DISPOSABLE.has(domain)) out.push(flag('bad', `${domain} is a throwaway inbox service.`));
  if (TYPO[domain]) out.push(flag('warn', `${domain} looks like a typo for ${TYPO[domain]}.`));
  if (/^(test|asdf|none|noemail|no|na|fake|abc)$/.test(local) || /^(example|test)\.(com|org|net)$/.test(domain)) out.push(flag('bad', 'The email address is a placeholder.'));
  return out;
}

function nameFlags(raw) {
  const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return [flag('warn', 'No name on the lead.')];
  if (FAKE_NAMES.test(s) || s.split(' ').every((w) => /^(test|testing|asdf|qwerty|fake|none|xxx+|abc)$/.test(w))) return [flag('bad', `“${raw}” is a test or joke name.`)];
  const out = [];
  if (/\d/.test(s)) out.push(flag('bad', 'The name contains digits.'));
  if (/(.)\1\1/.test(s.replace(/\s/g, ''))) out.push(flag('warn', 'The name repeats one letter three times or more.'));
  if (s.split(' ').some((w) => w.length >= 4 && !/[aeiouy]/.test(w))) out.push(flag('warn', 'Part of the name has no vowels. This often means that somebody typed random keys.'));
  if (s.replace(/[^a-z]/g, '').length < 3) out.push(flag('warn', 'The name is too short to be a full name.'));
  return out;
}

// Things the agent saw when working the lead; these are the reasons vendors publish as returnable.
export const OBSERVATIONS = {
  disconnected: 'The line is out of service, or it goes to an operator intercept.',
  wrongPerson: 'The person who answered is not the lead and did not ask for a quote.',
  didNotRequest: 'The consumer says they never requested an insurance quote.',
  duplicate: 'We already got this consumer from you.',
  agentTest: 'The lead is another agent or a person who tests the system.',
  language: 'We cannot speak with this person because of a language barrier.',
};

const FIELD_REASON = { phone: 'Invalid phone number', email: 'Invalid email', name: 'Fictitious information', zip: 'Outside purchased geography' };
const OBS_REASON = { disconnected: 'Invalid phone number', wrongPerson: 'Wrong person', didNotRequest: 'Did not request a quote', duplicate: 'Duplicate', agentTest: 'Fictitious information', language: 'Language barrier' };

export function checkLead(input) {
  const { name, phone, phoneInfo, email, zip, state, observed = [], vendor, leadId, received } = input && typeof input === 'object' ? input : {};
  const code = String(state || '').toUpperCase();
  if (code && !STATE_NAMES[code]) return { error: 'Use a two-letter US state code for state, for example OH.' };
  const flags = [
    ...nameFlags(name).map((f) => ({ field: 'name', ...f })),
    ...phoneFlags(phone, phoneInfo && typeof phoneInfo === 'object' ? phoneInfo : null).map((f) => ({ field: 'phone', ...f })),
    ...emailFlags(email).map((f) => ({ field: 'email', ...f })),
  ];
  const z = String(zip || '').trim();
  if (z) {
    if (!/^\d{5}(-\d{4})?$/.test(z)) flags.push({ field: 'zip', ...flag('bad', 'The ZIP code is not 5 digits.') });
    else {
      const zs = zipState(z);
      if (!zs) flags.push({ field: 'zip', ...flag('bad', `${z.slice(0, 3)} is not a US state ZIP prefix.`) });
      else if (code && zs !== code) flags.push({ field: 'zip', ...flag('warn', `ZIP ${z} is in ${STATE_NAMES[zs]}, but the lead says ${STATE_NAMES[code]}.`) });
    }
  }
  const seen = (Array.isArray(observed) ? observed : String(observed).split(',')).map((o) => String(o).trim()).filter((o) => OBSERVATIONS[o]);
  const bad = flags.some((f) => f.level === 'bad') || seen.length > 0;
  const verdict = bad ? 'Likely returnable' : flags.length ? 'Check before you dial' : 'No data problems found';
  const returnReasons = [...flags.filter((f) => f.level === 'bad' || f.field === 'zip').map((f) => ({ reason: FIELD_REASON[f.field], detail: f.text })), ...seen.map((o) => ({ reason: OBS_REASON[o], detail: OBSERVATIONS[o] }))];
  const reasons = returnReasons.map((r) => r.detail);
  const lead = [name, phone, zip && `${zip}${code ? ' ' + code : ''}`].filter(Boolean).join(', ');
  const request = bad || reasons.length ? [
    `Subject: Return request for lead ${leadId || name || ''}`.trim(),
    '',
    `Hi${vendor ? ' ' + vendor : ''} team,`,
    '',
    `We ask for a credit for this lead under your return policy.`,
    '',
    `Lead: ${lead}${leadId ? ` (ID ${leadId})` : ''}${received ? `, delivered ${received}` : ''}.`,
    'What we found:',
    ...reasons.map((r) => `- ${r}`),
    '',
    'We stopped work on the lead when we found this. We can send dialer notes or a screenshot if you need them.',
    '',
    'Thank you,',
  ].join('\n') : undefined;
  return {
    verdict, flags, observed: seen.map((o) => OBSERVATIONS[o]), returnReasons, returnRequest: request,
    tips: [
      'Most vendors give 72 hours to 14 days to return a lead, so send it the day you find the problem.',
      'Returns cover bad data, duplicates and leads outside your filters. No vendor accepts "not interested" or "no answer" as a return reason.',
      'This check cannot tell if a line is live or if the vendor sold the lead to other agents.',
    ],
  };
}

/* ---------- Outreach compliance check ---------- */

const CHANNELS = ['sms', 'email', 'call', 'voicemail'];
const LINES = ['auto', 'home', 'life', 'health', 'medicare', 'commercial'];
const has = (re, t) => re.test(t);

export function checkOutreach({ channel = 'sms', line = 'auto', text } = {}) {
  const ch = String(channel).toLowerCase();
  const ln = String(line).toLowerCase();
  const t = String(text ?? '').trim();
  if (!CHANNELS.includes(ch)) return { error: `channel must be one of ${CHANNELS.join(', ')}.` };
  if (!LINES.includes(ln)) return { error: `line must be one of ${LINES.join(', ')}.` };
  if (!t) return { error: 'Paste the message, email or script to check.' };
  if (t.length > 6000) return { error: 'Keep the text under 6,000 characters.' };
  const flags = [];
  const medicare = ln === 'medicare' || /\bmedicare\b/i.test(t);

  if (ch === 'sms') {
    if (!has(/\b(stop|unsubscribe|opt[- ]?out|quit|cancel|revoke)\b/i, t)) flags.push(flag('fix', 'Add an opt-out line, for example “Reply STOP to opt out.” From November 25, 2026, a text that names one standard keyword meets the FCC disclosure rule. Carriers expect this line in every marketing text.', 'FCC 26-67; 47 CFR § 64.1200(a)(10); CTIA Messaging Principles'));
    if (has(/\b(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rebrand\.ly|cutt\.ly)\b/i, t)) flags.push(flag('check', 'Carriers filter texts that use public link shorteners. Use a link on your own domain.', 'CTIA Messaging Principles'));
    if (t.length > 320) flags.push(flag('check', `The text has ${t.length} characters. A text with more than 160 characters goes in parts, and each part has a cost.`));
  }
  if (ch === 'sms' || ch === 'call') {
    if (!has(/\b(my name is|this is|it'?s)\s+[a-z]/i, t)) flags.push(flag('fix', 'At the start, say who you are and which agency you work for.', '47 CFR § 64.1200(d)(4); 16 CFR § 310.4(d)'));
  }
  if (ch === 'call' && !has(/\b(quote|insurance|coverage|policy|rate)s?\b/i, t)) flags.push(flag('check', 'Early in the call, say that the call is about insurance.', '16 CFR § 310.4(d)(2)'));
  if (ch === 'voicemail') {
    if (!has(/\b(my name is|this is|it'?s)\s+[a-z]/i, t)) flags.push(flag('fix', 'Start the voicemail with your name and agency.', '47 CFR § 64.1200(b)(1)'));
    if (!has(/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/, t)) flags.push(flag('fix', 'Give a callback number. A prerecorded or ringless voicemail must give one.', '47 CFR § 64.1200(b)(2)'));
  }
  if (ch === 'email') {
    if (!has(/unsubscribe|opt[- ]?out/i, t)) flags.push(flag('fix', 'Add an unsubscribe link that works, or a line that tells people to reply to unsubscribe.', '15 U.S.C. § 7704(a)(3)'));
    if (!has(/\d+\s+[\w .]+\b(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|hwy|highway|pkwy|suite|ste)\b|p\.?\s?o\.?\s?box\s+\d+/i, t)) flags.push(flag('fix', 'Add your agency’s physical postal address.', '15 U.S.C. § 7704(a)(5)(A)(iii)'));
  }

  // Claims that state unfair-trade-practice laws treat as misrepresentation.
  const UTP = 'State unfair trade practices acts (NAIC Model Act #880)';
  if (has(/\bguarantee(d|s)?\b/i, t)) flags.push(flag('fix', 'Do not guarantee a rate, savings or approval. Only the carrier decides, after underwriting.', UTP));
  if (has(/\b(lowest|cheapest|best)\s+(rate|price|premium|coverage|deal)s?\b/i, t)) flags.push(flag('check', 'Claims such as “lowest rate” need proof. Say what you will do, for example “compare rates from several carriers.”', UTP));
  if (has(/\b(pre-?approved|you('ve| have) been approved|you('re| are) approved)\b/i, t)) flags.push(flag('fix', 'Do not say the person is approved. Approval comes from the carrier after an application.', UTP));
  if (has(/\b(final notice|last chance|act now|expires today|urgent)\b/i, t)) flags.push(flag('check', 'Pressure lines such as “final notice” look like a bill or a false deadline. Remove them.', UTP));
  if (has(/\b(government|federal|state)[- ](program|benefit|sponsored|approved)\b/i, t)) flags.push(flag('fix', 'Do not suggest a government program or endorsement.', UTP));
  if (has(/\bfree\s+(insurance|coverage|policy|policies|car insurance)\b/i, t)) flags.push(flag('fix', 'Insurance is not free. You can say “free quote”. Do not say “free coverage”.', UTP));

  if (medicare) {
    if (!has(/do not offer every plan available in your area/i, t)) flags.push(flag('fix', 'Medicare marketing from an agent or agency must include the standard disclaimer. Say it before you discuss benefits: “We do not offer every plan available in your area. Currently we represent [number] organizations which offer [number] products in your area. Please contact Medicare.gov or 1-800-MEDICARE to get information on all of your options.” Fill in your own counts.', '42 CFR § 422.2267(e)(41)'));
    else if (!has(/currently we represent \S+ organizations?/i, t)) flags.push(flag('fix', 'The disclaimer must say how many organizations you represent and how many plans they offer in the area. Use this text: “Currently we represent [number] organizations which offer [number] products in your area.”', '42 CFR § 422.2267(e)(41)'));
    if (has(/\bfree\b/i, t)) flags.push(flag('fix', 'Do not call a $0 premium or any benefit “free” in Medicare marketing.', '42 CFR § 422.2262'));
    if (has(/\b(official medicare|medicare (department|office|benefits? (department|center|office))|from medicare)\b/i, t)) flags.push(flag('fix', 'Do not suggest you are Medicare or a government office.', '42 CFR § 422.2262'));
    if (ch !== 'email') flags.push(flag('check', 'The rules ban unsolicited calls and texts about Medicare plans. Contact only people who asked you to contact them. Keep that request on file.', '42 CFR § 422.2264(a)(2)'));
  }
  if (ch === 'sms' || ch === 'call') flags.push(flag('check', 'Marketing calls and texts must obey three rules. Get prior express written consent for autodialed or prerecorded contact. Scrub against the Do Not Call lists. Call only in the calling hours of the state of the person.', '47 CFR § 64.1200(a)(2), (c)'));

  const fixes = flags.filter((f) => f.level === 'fix').length;
  return {
    channel: ch, line: ln, verdict: fixes ? `${fixes} thing${fixes > 1 ? 's' : ''} to fix` : 'No rule problems found', fixes,
    checks: flags.length - fixes, flags,
    disclaimer: 'This is a pattern check against the cited rules, not legal advice. It cannot see your consent records, your Do Not Call scrub or how you send the message.',
  };
}
