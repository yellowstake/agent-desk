// "Can I contact this lead?" for insurance agents who buy leads.
// For each channel (manual call, autodialed or prerecorded call, text) it answers go / wait / check / stop,
// with the reason and citation for every rule that applied. Rules: federal TCPA and Do Not Call, state
// calling hours and holidays, call caps, state DNC lists, text and prerecorded-call laws, recording consent,
// licensed-agent exemptions, CMS Medicare limits and lead-vendor contract windows. It never stores or sends anything.
// Anything it can't confirm becomes "check", never "go".
import { STATES, FEDERAL, INSURANCE, CHECKED, STATE_NAMES, zipState, zipZones, areaCode, areaState, TOLL_FREE, DISCLAIMER } from './data.js';
import { rule, windowStatus, holidayToday } from './hours.js';

const CHANNELS = ['manualCall', 'autodialedCall', 'text'];
const RANK = { go: 0, check: 1, wait: 2, stop: 3 };
const DAY = 864e5;
const daysSince = (iso, now) => {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return undefined;
  return Math.max(0, (now - t) / DAY); // a future date counts as today, never as a longer relationship
};
// Yes/no fields arrive from forms and CSVs in every spelling. Anything unrecognized stays unknown.
export const bool = (v) => {
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  const s = String(v ?? '').trim().toLowerCase();
  if (/^(y|yes|true|1|on|dnc|listed|x)$/.test(s)) return true;
  if (/^(n|no|false|0|off|clean|clear|not listed)$/.test(s)) return false;
  return undefined;
};
const NAME_TO_CODE = Object.fromEntries(Object.entries(STATE_NAMES).map(([c, n]) => [n.toLowerCase(), c]));
const list = (v) => (Array.isArray(v) ? v : String(v ?? '').split(/[,;/|]+/))
  .map((s) => String(s).trim()).filter(Boolean)
  .flatMap((s) => (NAME_TO_CODE[s.toLowerCase()] || !/\s/.test(s) ? [s] : s.split(/\s+/)))
  .map((s) => NAME_TO_CODE[s.toLowerCase()] || s.toUpperCase());
// Opt-out style fields: anything filled in that is not clearly "no" counts as yes ("STOP", "opted out", "Unsubscribed").
const flagged = (v) => bool(v) === true || (bool(v) === undefined && String(v ?? '').trim() !== '');
const NEG = String.raw`not|no|never|without|nunca|sin|don['’]?t|won['’]?t|refuses?|declines?|opt(?:s|ed)?[- ]?out|unsubscribe`;

// Does the consent name the agency? Whole words, ignoring generic words like "insurance" or "LLC".
const GENERIC = new Set(['insurance', 'agency', 'agencies', 'group', 'services', 'service', 'llc', 'inc', 'co', 'company', 'corp', 'the', 'and', 'of', 'llp', 'ltd', 'partners', 'solutions', 'financial']);
const words = (s) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
// Words so common in insurance wording that finding them proves nothing about who was named.
const COMMON = new Set(['home', 'auto', 'car', 'life', 'health', 'family', 'medicare', 'senior', 'seniors', 'best', 'first', 'quote', 'quotes', 'smart', 'direct', 'national', 'american', 'united', 'state', 'farm', 'mutual', 'general', 'protection', 'secure', 'security', 'choice', 'select', 'plus', 'one', 'star', 'shield', 'trust', 'benefits', 'care', 'plan', 'plans', 'coverage', 'local', 'your']);
function agencyNamed(consent, agency) {
  const all = words(agency);
  const core = all.filter((w) => !GENERIC.has(w));
  const need = core.length ? core : all;
  if (!need.length || need.join('').length < 4) return undefined; // too short to match reliably
  const seq = words(consent).filter((w) => !GENERIC.has(w));
  const want = core.length ? core : all;
  const found = seq.some((_, i) => want.every((w, j) => seq[i + j] === w));
  if (!found) return false;
  if (want.every((w) => COMMON.has(w))) return 'weak'; // "Home & Auto" also describes a product
  // "not affiliated with X" or "X will not call you" means the name appears without consent for X.
  const near = new RegExp(`\\b(${NEG})\\b[^.;]{0,40}\\b${need[0]}\\b|\\b${need[0]}\\b[^.;]{0,40}\\b(will not|won't|does not|never)\\b`, 'i');
  return near.test(consent.normalize('NFKD')) ? 'negated' : true;
}
// Drop negated phrases ("you will not receive automated calls") before testing what the consent covers.
const positive = (ct) => ct.replace(new RegExp(`\\b(${NEG})\\b[^.;]{0,80}`, 'g'), ' ');
const TEXT_RE = /\b(texts?(?!\s+(of|in|above|below)\b)|texting|sms|mensajes? de texto|textos?)\b/;
const AUTO_RE = /automat|autodial|auto-dial|prerecord|pre-record|artificial|dialing system|dialing technology|robocall|automatizad|pregrabad|marcador/;
const PARTNER_RE = /\b(partners?|affiliates?|marketing partners|third parties|companies listed|socios)\b/;

export function canContact(input) {
  const lead = input && typeof input === 'object' ? input : {};
  if (typeof lead.at === 'string' && /T\d\d:\d\d/.test(lead.at) && !/(Z|[+-]\d\d:?\d\d)$/i.test(lead.at.trim())) return { error: 'at needs a UTC offset or Z, for example 2026-12-01T19:30:00-05:00.' };
  const now = lead.at ? new Date(lead.at) : new Date();
  if (Number.isNaN(now.getTime()) || now.getUTCFullYear() < 2000 || now.getUTCFullYear() > 2100) return { error: 'at must be an ISO 8601 time between 2000 and 2100.' };
  const given = list(lead.state)[0] || '';
  if (given && !STATES[given]) return { error: 'Use a two-letter US state code for state, for example FL.' };
  const fromZip = zipState(lead.zip);
  // phoneInfo: a numbering lookup result (line type, carrier, status, state), e.g. from the hosted lookup service.
  const info = lead.phoneInfo && typeof lead.phoneInfo === 'object' ? lead.phoneInfo : null;
  const fromPhone = (STATES[info?.state] ? info.state : undefined) || areaState(lead.phone);
  const code = given || fromZip || fromPhone;
  if (!code) return { error: 'Give the lead\'s state, a 5-digit ZIP or a US phone number.' };
  const codes = [...new Set([code, fromZip].filter(Boolean))];
  // Calling hours, call limits and state call laws also follow the phone's area code: the person may be in either place.
  const reach = [...new Set([...codes, fromPhone].filter(Boolean))];
  const narrowed = fromZip && zipZones(fromZip, lead.zip);
  const zoneMap = narrowed ? { [fromZip]: narrowed } : {};

  const out = Object.fromEntries(CHANNELS.map((c) => [c, []]));
  const notes = [];
  const add = (channels, level, text, cite) => { for (const c of channels) out[c].push({ level, text, ...(cite ? { cite } : {}) }); };
  const note = (text, cite) => notes.push({ text, ...(cite ? { cite } : {}) });
  const ALL = CHANNELS, AUTO = ['autodialedCall', 'text'], CALLS = ['manualCall', 'autodialedCall'];
  const F = FEDERAL;
  const licensee = bool(lead.callerIsLicensee) === true;
  const requested = bool(lead.requestedContact) === true || bool(lead.ownLead) === true;

  if (fromZip && given && fromZip !== given) note(`ZIP ${lead.zip} is in ${STATE_NAMES[fromZip]}, but the lead gives ${STATE_NAMES[given]}. The check applies the stricter rules of the two states.`);
  if (!given && !fromZip) note(`The check uses ${STATE_NAMES[code]} from the area code of the phone number. People keep their numbers when they move. Confirm the address.`);
  else if (fromPhone && !codes.includes(fromPhone)) note(`The phone number is a ${STATE_NAMES[fromPhone]} number, but the lead is in ${codes.map((c) => STATE_NAMES[c]).join(' and ')}. The person can be in either state, so the check applies the calling hours and call limits of both.`);

  // Hard stops first.
  if (flagged(lead.optedOut) || flagged(lead.onInternalDnc)) add(ALL, 'stop', 'The person opted out or is on your internal do-not-call list.', F.optOut.citation);

  // The phone number itself: not in service, toll-free, pager, and what its line type changes.
  const NUM = 'NANPA numbering data';
  const lineType = String(info?.lineType || lead.lineType || '').toLowerCase();
  const status = info?.status;
  const npa = areaCode(lead.phone);
  if (lead.phone && !npa) add(ALL, 'stop', 'This is not a valid US phone number. A US number has 10 digits, and the area code and exchange cannot start with 0 or 1. Ask the vendor for a correct lead or a credit.', NUM);
  else if (!info?.stale && (['unassigned-code', 'unknown-area-code', 'special', 'invalid'].includes(status) || (status === 'unassigned-block' && !info.carrier))) add(ALL, 'stop', `This number cannot be in service. ${info.notes?.[0] || ''} Ask the vendor for a credit.`.trim(), NUM);
  else if (status === 'unassigned-block' || (info?.stale && /^unassigned|unknown-area|special/.test(status || ''))) add(ALL, 'check', info.notes?.[0] || 'Most numbers in this block are not in service. Verify the number first.', NUM);
  if (status === 'non-geographic') add(ALL, 'stop', `This is a ${info.service || 'non-geographic'} number, not a consumer's phone line.`, NUM);
  if (status === 'outside-us') add(ALL, 'check', `This is a ${info.country ? info.country.toLowerCase() : 'non-US'} number. Other rules apply in addition to the US rules. In Canada, the CRTC telemarketing rules and the National DNCL apply.`, NUM);
  if (status === 'toll-free' || lineType === 'toll-free' || TOLL_FREE.has(npa)) add(ALL, 'check', 'Toll-free number: it reaches a business line, not the person. Ask the vendor for the person\'s own number.', NUM);
  if (lineType === 'pager') add(ALL, 'check', 'The number belongs to a pager carrier, so it is probably not the phone of the person.', NUM);
  if (lineType === 'landline') {
    add(['text'], 'check', 'The carrier of this number is a landline carrier. Texts usually do not arrive on a landline.', NUM);
    note('Landline: the federal autodialer rule covers cell phones, but prerecorded or artificial-voice sales calls to a home line still need written consent.', '47 U.S.C. § 227(b)(1)(B); 47 CFR § 64.1200(a)(3)');
  }
  if (lineType === 'mobile') note('Mobile number: the TCPA autodialer, prerecorded-voice and text rules apply in full.', '47 U.S.C. § 227(b)(1)(A)(iii)');
  if (lineType === 'voip') note('VoIP number: it can be the main phone of the person. Some courts treat VoIP numbers as cell phones. Use the mobile rules for this number.', '47 U.S.C. § 227(b)(1)(A)(iii)');
  if (info?.carrier && lineType) note(`The line type comes from the original carrier of the number block (${info.carrier.brand || info.carrier.name}). A ported number keeps this carrier. Use the line type as a strong hint, not as proof.`, NUM);
  const licensed = list(lead.licensedStates);
  if (licensed.length && !licensed.includes(code)) add(ALL, 'stop', `You do not have a license in ${STATE_NAMES[code]}.`, 'State insurance producer licensing law');
  else if (licensed.length && !codes.every((c) => licensed.includes(c))) add(ALL, 'check', `The ZIP is in ${codes.filter((c) => !licensed.includes(c)).map((c) => STATE_NAMES[c]).join(' and ')}, and you do not have a license there. Confirm where the person lives.`, 'State insurance producer licensing law');

  // Consent: written, naming you, covering automation and texts.
  const raw = String(lead.consentText || '');
  const ct = raw.toLowerCase();
  const hasConsent = ct.trim().length >= 20;
  const pos = positive(ct);
  const explicit = bool(lead.consentNamesYou);
  const partnerList = bool(lead.partnerListIncludesYou);
  const matched = hasConsent && lead.agencyName ? agencyNamed(raw, String(lead.agencyName)) : undefined;
  const namesYou = explicit ?? (matched === true ? true : partnerList === true ? true : matched === false ? false : undefined);
  const coversTexts = TEXT_RE.test(pos);
  const coversAutomation = AUTO_RE.test(pos);
  const written = hasConsent && namesYou === true;
  const W = F.writtenConsentForAutomation.citation;
  if (!hasConsent) add(AUTO, 'stop', 'The lead has no consent text. You must have written consent that names you before you autodial, use a prerecorded or AI voice, or text. Call by hand.', W);
  else if (matched === 'negated' && explicit === undefined) add(AUTO, 'check', `${lead.agencyName} is in the consent next to "not", "never" or "will not". Read the consent. It is possible that the person did not agree to contact from you.`, W);
  else if (namesYou === false && PARTNER_RE.test(ct) && partnerList === undefined) add(AUTO, 'check', `The consent does not name ${lead.agencyName}, but it refers to partners or a partner list. If your agency is on that list, keep a copy of the list with the lead. If not, do not autodial or text.`, `${W}; ${F.oneToOneVacated.citation}`);
  else if (namesYou === false) add(AUTO, 'stop', `The consent does not name ${lead.agencyName || 'your agency'}. Consent covers only the sellers that it names. Do not autodial or text. Call by hand, and obey the Do Not Call rules.`, `${W}; ${F.oneToOneVacated.citation}`);
  else if (matched === 'weak' && explicit === undefined) add(AUTO, 'check', `"${lead.agencyName}" contains only common words. A match in the consent does not prove much. Confirm that the consent names your agency.`, W);
  else if (namesYou === undefined) add(AUTO, 'check', 'Add your agency name, or tell the check if the consent names you. Then the check can confirm that the consent covers you.', W);
  if (partnerList === true && explicit === undefined && matched !== true) note('You use a linked partner list as proof of consent. Keep a copy of that list, as the person saw it, with the lead.', W);
  if (hasConsent && !coversAutomation) add(['autodialedCall'], 'stop', 'The consent does not mention autodialed, automated, prerecorded or artificial-voice calls.', W);
  if (hasConsent && !coversTexts) add(['text'], 'stop', 'The consent does not cover texts.', W);
  else if (hasConsent && !coversAutomation) add(['text'], 'check', 'The consent mentions texts but not automated technology. Send each text by hand, one at a time, or get new consent.', W);
  if (hasConsent && !/not (a )?(condition|required)|no (es )?(una )?condici|not required to (buy|purchase)/.test(ct)) add(AUTO, 'check', 'The consent does not say that consent is not a condition of purchase. Written consent must tell the person this.', F.writtenConsentForAutomation.citation);

  // Do Not Call: national registry, scrub age, established business relationship, state lists.
  const age = lead.inquiryDate ? daysSince(lead.inquiryDate, now) : undefined;
  const purchaseAge = lead.lastPurchaseDate ? daysSince(lead.lastPurchaseDate, now) : undefined;
  const ebrInquiry = bool(lead.ownLead) === true && age !== undefined && age <= F.establishedBusinessRelationship.inquiryDays;
  const ebrPurchase = purchaseAge !== undefined && purchaseAge <= F.establishedBusinessRelationship.purchaseDays;
  const ebr = ebrInquiry || ebrPurchase;
  const scrubFuture = lead.lastDncScrub && new Date(lead.lastDncScrub) - now > DAY;
  const scrubAge = lead.lastDncScrub && !scrubFuture ? daysSince(lead.lastDncScrub, now) : undefined;
  const scrubFresh = scrubAge !== undefined && scrubAge <= F.dncScrubAge.days;
  if (scrubFuture) add(ALL, 'check', 'The date of the Do Not Call scrub is in the future. Check the date. If necessary, scrub the number again.', F.dncScrubAge.citation);
  const onDnc = bool(lead.onNationalDnc);
  if (onDnc === true) {
    if (written) note('The number is on the National Do Not Call Registry. Written consent that names you is an exception.', F.nationalDnc.citation);
    else if (ebr) note(`The number is on the National Do Not Call Registry. ${ebrPurchase ? 'A purchase in the last 18 months' : 'An inquiry to you in the last 3 months'} is an exception for live calls.`, F.establishedBusinessRelationship.citation);
    else add(ALL, 'stop', 'The number is on the National Do Not Call Registry, and no exception applies. The consent does not name you, and you have no established business relationship. A form that the person sent to a lead seller does not give a relationship to a later buyer.', `${F.nationalDnc.citation}; ${F.establishedBusinessRelationship.citation}`);
    if (ebr && !written) add(AUTO, 'stop', 'The established business relationship exception covers live calls only, not automated calls or texts.', F.establishedBusinessRelationship.citation);
  } else if (onDnc === false && !scrubFresh) {
    add(ALL, 'check', scrubAge === undefined ? 'Add the date of your Do Not Call scrub. The safe harbor needs a registry copy that is not older than 31 days.' : `Your Do Not Call scrub is ${Math.floor(scrubAge)} days old. The safe harbor needs a registry copy that is not older than 31 days. Scrub the number again.`, F.dncScrubAge.citation);
  } else if (onDnc === undefined) {
    add(ALL, 'check', scrubAge !== undefined && !scrubFresh ? `Your last Do Not Call scrub is ${Math.floor(scrubAge)} days old. The safe harbor needs a copy that is not older than 31 days.` : 'Scrub the number against the National Do Not Call Registry first.', F.dncScrubAge.citation);
  }
  for (const c of codes) {
    const s = STATES[c];
    if (s.stateDncList?.status !== 'state') continue;
    const onState = bool(lead.onStateDnc);
    const exempt = s.licensedAgentExemption?.waivesStateDnc;
    // Some state lists (Indiana, Florida) exempt only calls the person asked for, not every written consent or relationship.
    const ex = s.stateDncList.exemptions || {};
    const requestOnly = ex.writtenConsent === 'request-only';
    const askedYou = bool(lead.requestedContact) === true;
    const cleared = requestOnly ? askedYou || (ex.ebr !== false && ebr) : written || ebr;
    if (onState === true && cleared && requestOnly) note(`The number is on the ${s.name} Do Not Call list. ${askedYou ? 'The person asked you to call, and that is an exception' : 'Your business relationship is an exception'}. Keep proof of it.`, ex.citation);
    if (onState === true && !cleared) {
      if (exempt && licensee) add(['manualCall'], 'check', `The number is on the ${s.name} Do Not Call list. ${s.licensedAgentExemption.text}`, s.licensedAgentExemption.source.label);
      else if (requestOnly && written) add(ALL, 'check', `The number is on the ${s.name} Do Not Call list. ${ex.text}`, ex.citation);
      else add(ALL, 'stop', `The number is on the ${s.name} Do Not Call list.`, s.stateDncList.citation);
      if (exempt && licensee) add(AUTO, 'stop', `The number is on the ${s.name} Do Not Call list. The licensee exemption does not cover automated calls or texts.`, s.licensedAgentExemption.source.label);
    } else if (onState === undefined) add(ALL, 'check', `${s.name} has its own Do Not Call list. Scrub the number against that list too.`, s.stateDncList.citation);
  }

  // Which states' own windows don't reach this call: licensed-agent exemptions, consent or relationship exclusions.
  const waived = new Set(reach.filter((c) => {
    const s = STATES[c];
    if (licensee && s.licensedAgentExemption?.waivesHours) return true;
    if (s.consentWaivesHours && (written || ebrInquiry || (purchaseAge !== undefined && purchaseAge <= (s.consentWaivesHours.relationshipDays ?? F.establishedBusinessRelationship.purchaseDays)))) return true;
    if (s.ebrWaivesHoursAndCap && ebrPurchase) return true;
    return false;
  }));
  for (const c of waived) note(`The ${STATE_NAMES[c]} calling hours do not apply to this call (${STATES[c].licensedAgentExemption?.waivesHours && licensee ? 'licensed-agent exemption' : 'consent or customer relationship'}). The federal window, 8 a.m. to 9 p.m., still applies.`, STATES[c].licensedAgentExemption?.source?.label || STATES[c].consentWaivesHours?.source?.label || STATES[c].ebrWaivesHoursAndCap?.source?.label);

  // Calling hours and holidays (texts follow the live-call window).
  for (const [chs, automated] of [[['manualCall', 'text'], false], [['autodialedCall'], true]]) {
    const w = windowStatus(reach, now, automated, waived, zoneMap);
    const hol = reach.filter((c) => !waived.has(c)).map((c) => [c, holidayToday(c, now)]).find(([, h]) => h);
    if (!w.allowed) add(chs, 'wait', hol ? `Today is ${hol[1]}, and ${STATE_NAMES[hol[0]]} bans sales calls on legal holidays.` : `The time is outside the calling hours in ${reach.map((c) => STATE_NAMES[c]).join(' and ')}.`, reach.map((c) => rule(c, automated, waived.has(c)).source.label).join('; '));
    for (const c of chs) out[c].nextAllowed = w.allowed ? null : w.nextAllowed;
  }

  // Call caps. contactLog (past contact times) gives the exact time the limit reopens; callsLast24h only the count.
  const log = (Array.isArray(lead.contactLog) ? lead.contactLog : String(lead.contactLog ?? '').split(/[;|\n]+/))
    .map((s) => new Date(typeof s === 'string' && /^\d{12,13}$/.test(s.trim()) ? Number(s) : typeof s === 'string' ? s.trim() : s)).filter((d) => !Number.isNaN(d.getTime()) && d <= now && now - d < DAY).sort((a, b) => a - b);
  const counted = Number(lead.callsLast24h);
  const calls = Math.max(log.length, Number.isFinite(counted) ? counted : 0);
  for (const c of reach) {
    const cap = STATES[c].callCap;
    if (!cap || calls < cap.perDay) continue;
    if (licensee && STATES[c].licensedAgentExemption?.waivesCap) continue;
    if (STATES[c].ebrWaivesHoursAndCap && ebrPurchase) continue;
    const chs = c === 'OR' ? ALL : CALLS;
    // The limit reopens 24 hours after the contact that pushed the count to the cap, and only inside calling hours.
    const freeAt = log.length >= cap.perDay && log.length >= calls ? new Date(log[log.length - cap.perDay].getTime() + DAY) : null;
    add(chs, 'wait', `You made ${calls} sales contacts in the last 24 hours. ${cap.text} ${freeAt ? 'You can make the next contact when the oldest of these contacts is 24 hours old.' : 'Wait 24 hours after the first of these contacts. Add the contact times to get the exact time.'}`, cap.source.label);
    for (const ch of chs) {
      if (!freeAt) { out[ch].capUnknown = true; continue; }
      const w = windowStatus(reach, freeAt, ch === 'autodialedCall', waived, zoneMap);
      const t = w.allowed ? freeAt.toISOString() : w.nextAllowed;
      if (!out[ch].nextAllowed || t > out[ch].nextAllowed) out[ch].nextAllowed = t;
    }
    if (c !== 'OR') add(['text'], 'check', `The ${STATE_NAMES[c]} limit of 3 contacts can also include texts. Count texts as part of the limit.`, cap.source.label);
  }
  for (const ch of CHANNELS) if (out[ch].capUnknown) out[ch].nextAllowed = null; // don't promise a time the cap may still block

  // State text and prerecorded-call laws, recording consent, holidays and exemptions as notes.
  for (const c of reach) {
    const s = STATES[c];
    if (s.textRules) note(`${s.name} and texts: ${s.textRules.text}`, s.textRules.citation);
    if (s.prerecordedBan) add(['autodialedCall'], 'check', `${s.prerecordedBan.text} Use the dialer only to connect live agents.`, s.prerecordedBan.citation);
    if (rule(c).holidays && !waived.has(c)) note(`${s.name} bans sales calls on legal holidays. This check knows the federal holidays and the main ${s.name} holidays. Confirm the full list of state holidays.`, rule(c).source.label);
    if (s.recordingConsent?.status === 'all') note(`${s.name} requires the consent of every party to record a call. At the start of the call, tell the person that you record it.`, s.recordingConsent.citation);
    else if (s.recordingConsent?.status !== 'one') note(`This check cannot confirm the ${s.name} rule for call recording. At the start of the call, tell the person that you record it.`, s.recordingConsent?.citation);
    if (s.automatedCalls?.status === 'restricted') note(`${s.name} also restricts automated or prerecorded calls: ${s.automatedCalls.summary}.`, s.automatedCalls.citation);
    if (s.registration?.status === 'required') note(`${s.name} telemarketer registration: ${s.registration.summary}. Many states exempt licensed insurance agents. Check the exemptions before you use one.`, `${s.registration.citation} (${s.registration.source})`);
    if (s.licensedAgentExemption) note(`${s.name} and licensed agents: ${s.licensedAgentExemption.text}${(s.licensedAgentExemption.waivesHours || s.licensedAgentExemption.waivesStateDnc) && !licensee ? ' To apply this exemption, tell the check that you are the licensed agent who makes the call.' : ''}`, s.licensedAgentExemption.source.label);
  }

  // Insurance-specific: Medicare limits and lead-vendor contract windows.
  const line = String(lead.line || '').toLowerCase();
  const medigap = /supplement|medigap|med ?supp/.test(line);
  if (medigap) note('State insurance law controls Medicare Supplement (Medigap), not the CMS marketing rules for Medicare Advantage and Part D. If the call changes to Medicare Advantage or Part D, those rules apply.', INSURANCE.medicare.unsolicitedContact.citation);
  if (!medigap && /medicare|mapd|part d|\bpdp\b|\bma\b/.test(line)) {
    const reqAge = lead.requestDate ? daysSince(lead.requestDate, now) : lead.inquiryDate ? daysSince(lead.inquiryDate, now) : undefined;
    if (requested && reqAge !== undefined && reqAge > 365) add(ALL, 'check', `The contact request from the person is ${Math.floor(reqAge)} days old. A Medicare contact request is valid for 12 months. Get a new request.`, '42 CFR § 422.2264(c)(3)(iii)(A)');
    if (!requested) add(ALL, 'check', 'The rules ban unsolicited contact about Medicare Advantage or Part D plans. Contact only people who asked to hear from you. Keep that request.', INSURANCE.medicare.unsolicitedContact.citation);
    const M = INSURANCE.medicare;
    const md = Number(now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }).slice(5).replace('-', '')); // MMDD
    const period = md >= 1015 && md <= 1207 ? 'It is the Annual Enrollment Period (October 15 to December 7). Elections must reach the plan by December 7.'
      : md >= 1001 && md < 1015 ? 'Next year\'s plans may be marketed from October 1, but enrollments cannot be taken until October 15.'
        : md >= 101 && md <= 331 ? 'It is the Medicare Advantage Open Enrollment Period (January 1 to March 31). Only people who already have a Medicare Advantage plan can change plans, one time.'
          : 'Outside the enrollment periods, a person can enroll only with a Special Enrollment Period or as a new Medicare member. Confirm which applies before you discuss plans.';
    note(period, M.calendar.source.label);
    note(M.callRecording.text, M.callRecording.citation);
    for (const c of codes) {
      const ban = INSURANCE.medicare.stateBans[c];
      if (ban) add(ALL, requested ? 'check' : 'stop', requested ? `${ban.text} Keep proof that the person contacted you first about Medicare Advantage.` : ban.text, ban.source.label);
    }
  }
  const vendorKey = Object.keys(INSURANCE.leadVendors).find((k) => k !== '$comment' && String(lead.vendor || '').toLowerCase().includes(k));
  if (vendorKey) {
    const v = INSURANCE.leadVendors[vendorKey];
    if (age !== undefined && age > v.contactDays) add(ALL, 'check', `${v.text} This lead is ${Math.floor(age)} days old. Check your contract before you contact this lead.`, v.source.label);
    else if (age === undefined) note(`${v.text} Add the delivery date to check it.`, v.source.label);
  }
  if (age !== undefined && age > 90 && hasConsent) note(`The consent is ${Math.floor(age)} days old. Check the FCC Reassigned Numbers Database before you use this consent. A number with a new owner has no consent.`, F.reassignedNumbers.citation);
  if (bool(lead.certificateClaimed) === false && age !== undefined && age > INSURANCE.consentCertificates.unclaimedDays) note(`Nobody claimed the consent certificate, and the lead is ${Math.floor(age)} days old. The certificate can already be gone. ${INSURANCE.consentCertificates.text}`, INSURANCE.consentCertificates.source.label);
  else if (hasConsent && !lead.certificateUrl && bool(lead.certificateClaimed) === undefined) note('Keep the consent certificate (TrustedForm or Jornaya) with the lead. Without the certificate, it can be difficult to prove consent.', INSURANCE.consentCertificates.source.label);
  note('An AI voice agent is an artificial voice. Use the prerecorded-call rules for AI voice calls.', F.aiVoice.citation);

  const channels = Object.fromEntries(CHANNELS.map((c) => {
    const reasons = out[c];
    const verdict = reasons.reduce((v, r) => (RANK[r.level] > RANK[v] ? r.level : v), 'go');
    return [c, { verdict, nextAllowed: verdict === 'wait' ? out[c].nextAllowed ?? null : null, reasons }];
  }));
  const best = CHANNELS.reduce((b, c) => (RANK[channels[c].verdict] < RANK[channels[b].verdict] ? c : b), 'manualCall');
  const how = { manualCall: 'call by hand', autodialedCall: 'use an autodialer', text: 'send a text' }[best];
  const v = channels[best];
  const summary = v.verdict === 'stop' ? 'Stop: do not contact this lead on any channel.'
    : v.verdict === 'wait' ? (v.nextAllowed ? `Wait: you can ${how} from ${v.nextAllowed}.` : `Wait: you can ${how} when the reason below clears.`)
      : v.verdict === 'check' ? `Check first: do the checks below, then ${how}.`
        : `Go: you can ${how} now.`;
  const phone = lead.phone ? { areaCode: npa || null, areaState: fromPhone || null, lineType: lineType || null, carrier: info?.carrier?.brand || null, status: status || null } : undefined;
  return { state: code, name: STATE_NAMES[code], checkedAt: now.toISOString(), summary, channels, notes, ...(phone ? { phone } : {}), checked: CHECKED, disclaimer: DISCLAIMER };
}

// Many leads at once (a dial list). Shared settings such as agencyName or licensedStates go in `defaults`.
export function canContactMany(leads = [], defaults = {}) {
  if (!Array.isArray(leads) || !leads.length) return { error: 'Send leads as a non-empty array.' };
  if (leads.length > 1000) return { error: 'Send at most 1,000 leads per request.' };
  // `checked` and `disclaimer` are stated once for the whole batch.
  const results = leads.map((l) => {
    const r = canContact({ ...(defaults || {}), ...(l && typeof l === 'object' ? l : {}) });
    delete r.checked;
    delete r.disclaimer;
    return r;
  });
  const summary = Object.fromEntries(CHANNELS.map((c) => [c, results.reduce((m, r) => { const v = r.error ? 'error' : r.channels[c].verdict; m[v] = (m[v] || 0) + 1; return m; }, {})]));
  // Notes that apply to more than one lead (state rules, general reminders) are listed once at the top, with the
  // states and number of leads they cover; each result keeps only the notes that are about that lead alone.
  const keys = results.map((r) => (r.notes || []).map((n) => `${n.text}\u0000${n.cite || ''}`));
  const seen = new Map();
  results.forEach((r, i) => {
    for (const k of new Set(keys[i])) {
      const e = seen.get(k);
      if (!e) seen.set(k, { note: r.notes[keys[i].indexOf(k)], states: [r.state], leads: 1 });
      else { e.leads++; if (!e.states.includes(r.state)) e.states.push(r.state); }
    }
  });
  const notes = [];
  for (const e of seen.values()) if (e.leads > 1) notes.push({ ...e.note, states: e.states, leads: e.leads });
  results.forEach((r, i) => { if (r.notes) r.notes = r.notes.filter((_, j) => seen.get(keys[i][j]).leads === 1); });
  return { count: results.length, summary, notes, results, checked: CHECKED, disclaimer: DISCLAIMER };
}
