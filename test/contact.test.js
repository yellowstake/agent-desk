import test from 'node:test';
import assert from 'node:assert/strict';
import { canContact, canContactMany, stateRules, checkCallingWindow, handleMcpMessage, STATES, checkOutreach, checkCallingWindow as ccw } from '../src/index.js';
import { holidayIn } from '../src/holidays.js';

const GOOD = 'By submitting, I agree to be contacted by Lakeside Insurance and its partners by phone and text message, including by automated technology. Consent is not a condition of purchase.';
const CLEAN = { onNationalDnc: false, lastDncScrub: '2026-11-25', onStateDnc: false };
const T = '2026-12-01T15:00:00-05:00'; // a Tuesday afternoon
const verdicts = (r) => Object.fromEntries(Object.entries(r.channels).map(([k, v]) => [k, v.verdict]));

test('consent that names you, covers texts and automation, fresh scrub, inside hours: go on every channel', () => {
  const r = canContact({ state: 'FL', zip: '33602', inquiryDate: '2026-11-20', consentText: GOOD, agencyName: 'Lakeside Insurance Agency LLC', ...CLEAN, at: '2026-12-01T19:30:00-05:00' });
  assert.deepEqual(verdicts(r), { manualCall: 'go', autodialedCall: 'go', text: 'go' });
  assert.ok(r.notes.some((n) => /consent of every party to record/.test(n.text)), 'Florida is an all-party recording state');
});

test('never a confident go from bad input', () => {
  // Capitalized yes/no from CSVs.
  assert.match(canContact({ state: 'OH', optedOut: 'Yes', ...CLEAN, at: T }).summary, /^Stop/);
  assert.match(canContact({ state: 'OH', onNationalDnc: 'TRUE', lastDncScrub: '2026-11-25', at: T }).summary, /^Stop/);
  // A "no" from a stale or undated scrub is a check.
  assert.equal(canContact({ state: 'OH', consentText: GOOD, agencyName: 'Lakeside', onNationalDnc: false, lastDncScrub: '2026-06-01', at: T }).channels.manualCall.verdict, 'check');
  assert.equal(canContact({ state: 'OH', onNationalDnc: false, at: T }).channels.manualCall.verdict, 'check');
  // "prerecorded messages" is not text consent.
  const voice = canContact({ state: 'OH', consentText: 'Lakeside Insurance may call me, including with prerecorded messages. Consent is not a condition of purchase.', agencyName: 'Lakeside Insurance', ...CLEAN, at: T });
  assert.equal(voice.channels.text.verdict, 'stop');
  // Short agency names don't match random words; negation is caught.
  assert.notEqual(canContact({ state: 'OH', consentText: GOOD, agencyName: 'Pro', ...CLEAN, at: T }).channels.text.verdict, 'go');
  const neg = canContact({ state: 'OH', consentText: 'We are not affiliated with Lakeside Insurance. You agree to texts from our partners, including automated technology. Not a condition of purchase.', agencyName: 'Lakeside Insurance', ...CLEAN, at: T });
  assert.notEqual(neg.channels.text.verdict, 'go');
  assert.ok(canContact(null).error);
});

test('partner-list consent is a check; consent that names someone else is a stop', () => {
  const partners = canContact({ state: 'OH', consentText: 'I agree to be contacted by our marketing partners by phone and text, including automated calls. Not a condition of purchase.', agencyName: 'Lakeside', ...CLEAN, at: T });
  assert.deepEqual(verdicts(partners), { manualCall: 'go', autodialedCall: 'check', text: 'check' });
  const other = canContact({ state: 'OH', consentText: 'I agree to be contacted by Acme Quotes by phone and text, including automated calls. Not a condition of purchase.', agencyName: 'Lakeside', ...CLEAN, at: T });
  assert.deepEqual(verdicts(other), { manualCall: 'go', autodialedCall: 'stop', text: 'stop' });
  const onList = canContact({ state: 'OH', consentText: 'I agree to be contacted by our marketing partners by phone and text, including automated calls. Not a condition of purchase.', agencyName: 'Lakeside', partnerListIncludesYou: true, ...CLEAN, at: T });
  assert.equal(onList.channels.text.verdict, 'go');
});

test('Spanish consent is recognized', () => {
  const r = canContact({ state: 'TX', consentText: 'Acepto que Lakeside Insurance me contacte por teléfono y mensajes de texto, incluso con tecnología automatizada. No es una condición de compra.', agencyName: 'Lakeside Insurance', ...CLEAN, at: '2026-12-01T15:00:00-06:00' });
  assert.equal(r.channels.text.verdict, 'go');
});

test('Do Not Call: no exception stops; recent inquiry or purchase allows live calls only', () => {
  assert.match(canContact({ state: 'OH', consentText: 'I agree to be contacted by our partners by phone.', agencyName: 'Lakeside', onNationalDnc: true, partnerListIncludesYou: false, at: T }).summary, /^Stop/);
  const inquiry = canContact({ state: 'OH', ownLead: true, inquiryDate: '2026-11-15', onNationalDnc: true, at: T });
  assert.equal(inquiry.channels.manualCall.verdict, 'go');
  assert.equal(inquiry.channels.text.verdict, 'stop');
  assert.equal(canContact({ state: 'OH', lastPurchaseDate: '2026-01-10', onNationalDnc: true, at: T }).channels.manualCall.verdict, 'go');
  assert.match(canContact({ state: 'OH', ownLead: true, inquiryDate: '2027-01-01', onNationalDnc: true, at: T }).summary, /^Go|^Check/); // a future date counts as today
});

test('hours, holidays, waived state windows', () => {
  const sunday = canContact({ state: 'TX', ...CLEAN, at: '2026-12-06T17:00:00Z' });
  assert.equal(sunday.channels.manualCall.verdict, 'wait');
  assert.equal(sunday.channels.manualCall.nextAllowed, '2026-12-06T19:00:00.000Z'); // noon in El Paso (Mountain), the later zone
  // Pennsylvania bans calls on legal holidays...
  const xmas = canContact({ state: 'PA', ...CLEAN, at: '2026-12-25T14:00:00-05:00' });
  assert.equal(xmas.channels.manualCall.verdict, 'wait');
  assert.match(xmas.channels.manualCall.reasons.find((x) => x.level === 'wait').text, /Christmas Day/);
  // ...but Act 47 does not reach calls made with written consent naming you.
  assert.equal(canContact({ state: 'PA', consentText: GOOD, agencyName: 'Lakeside Insurance', ...CLEAN, at: '2026-12-25T14:00:00-05:00' }).channels.manualCall.verdict, 'go');
  // Oklahoma: licensed agents are exempt from the 8 p.m. cutoff and the 3-call cap.
  const okLate = { state: 'OK', ...CLEAN, at: '2026-12-01T20:30:00-06:00' };
  assert.equal(canContact(okLate).channels.manualCall.verdict, 'wait');
  assert.equal(canContact({ ...okLate, callerIsLicensee: true }).channels.manualCall.verdict, 'go');
  // Mississippi bans Sundays, not holidays.
  assert.equal(stateRules('MS').holidays, 'No state holiday rule found.');
  assert.equal(holidayIn('LA', '2026-02-17'), 'Mardi Gras');
  assert.equal(holidayIn('UT', '2026-07-24'), 'Pioneer Day');
});

test('call caps, Medicare, vendor windows and licensing', () => {
  const capped = canContact({ state: 'MD', consentText: GOOD, agencyName: 'Lakeside Insurance', ...CLEAN, callsLast24h: 3, at: T });
  assert.equal(capped.channels.manualCall.verdict, 'wait');
  assert.equal(capped.channels.text.verdict, 'check');
  assert.match(capped.channels.manualCall.reasons.find((x) => x.level === 'wait').text, /24 hours after the first/);
  assert.equal(canContact({ state: 'MS', line: 'medicare', ...CLEAN, at: '2026-12-01T15:00:00-06:00' }).channels.manualCall.verdict, 'stop');
  assert.equal(canContact({ state: 'MS', line: 'medicare', requestedContact: true, ...CLEAN, at: '2026-12-01T15:00:00-06:00' }).channels.manualCall.verdict, 'check');
  assert.equal(canContact({ state: 'OH', vendor: 'EverQuote', inquiryDate: '2026-08-01', ...CLEAN, at: T }).channels.manualCall.verdict, 'check');
  assert.match(canContact({ state: 'GA', licensedStates: 'Florida, TX', ...CLEAN, at: T }).summary, /^Stop/);
  assert.equal(canContact({ state: 'FL', licensedStates: ['Florida'], ...CLEAN, at: T }).channels.manualCall.verdict, 'go');
});

test('Washington: prerecorded ban and text law', () => {
  const r = canContact({ state: 'WA', consentText: GOOD, agencyName: 'Lakeside Insurance', ...CLEAN, at: '2026-12-01T15:00:00-08:00' });
  assert.equal(r.channels.autodialedCall.verdict, 'check');
  assert.ok(r.notes.some((n) => /Washington and texts/.test(n.text)));
});

test('ZIP fills in or cross-checks the state, and bad input is an error', () => {
  assert.equal(canContact({ zip: '19103', ...CLEAN, at: T }).state, 'PA');
  assert.ok(canContact({ state: 'NJ', zip: '19103', ...CLEAN }).notes.some((n) => /stricter rules of the two states/.test(n.text)));
  assert.ok(canContact({}).error);
  assert.ok(canContact({ state: 'XX' }).error);
});

test('bulk check summarizes every channel', () => {
  const r = canContactMany([{ state: 'TX' }, { zip: '19103' }, { state: 'XX' }], { at: '2026-12-06T17:00:00Z' });
  assert.equal(r.count, 3);
  assert.deepEqual(r.summary.manualCall, { wait: 2, error: 1 });
  assert.ok(canContactMany([]).error);
});

test('bulk check lists shared notes once and keeps per-lead results lean', () => {
  const lead = { inquiryDate: '2026-11-20', consentText: GOOD, agencyName: 'Lakeside Insurance', ...CLEAN, at: T };
  const r = canContactMany([{ ...lead, state: 'FL' }, { ...lead, state: 'FL' }, { ...lead, state: 'TX' }]);
  const ai = r.notes.find((n) => /AI voice/.test(n.text));
  assert.equal(ai.leads, 3);
  assert.deepEqual(ai.states, ['FL', 'TX']);
  const fl = r.notes.find((n) => /consent of every party to record/.test(n.text));
  assert.deepEqual([fl.leads, fl.states], [2, ['FL']]);
  for (const x of r.results) {
    assert.equal(x.checked, undefined);
    assert.ok(!x.notes.some((n) => /AI voice/.test(n.text)), 'shared notes are not repeated per lead');
  }
  assert.ok(r.results[2].notes.length, 'Texas-only notes stay with the Texas lead');
  assert.equal(r.results[0].channels.manualCall.verdict, canContact({ ...lead, state: 'FL' }).channels.manualCall.verdict);
});

test('MCP text is a readable digest; structured content keeps the full result', () => {
  const call = (name, args) => handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }).result;
  const one = call('check_lead_contact', { state: 'FL', inquiryDate: '2026-11-20', consentText: 'Lakeside Insurance may call me about quotes.', agencyName: 'Lakeside Insurance', ...CLEAN, at: '2026-12-01T21:30:00-05:00' });
  const text = one.content[0].text;
  assert.match(text, /^Wait: you can call by hand from Wed, Dec 2, 9:00 AM EST\./);
  assert.match(text, /- Text: STOP: The consent does not cover texts\. \[47 CFR/);
  assert.ok(!text.includes('{'), 'no JSON in the text');
  assert.equal(one.structuredContent.channels.text.verdict, 'stop');
  const many = call('check_lead_contact', { leads: [{ state: 'TX' }, { state: 'XX' }], defaults: { at: '2026-12-06T17:00:00Z' } }).content[0].text;
  assert.match(many, /^Checked 2 leads\./);
  assert.match(many, /#1 TX: hand wait until /);
  assert.match(many, /#2 error: Use a two-letter/);
  const win = call('check_calling_window', { state: 'FL', at: '2026-12-02T03:30:00Z' }).content[0].text;
  assert.match(win, /^Florida: outside calling hours now .* Opens Wed, Dec 2, 9:00 AM EST\./);
  assert.equal(call('check_lead_contact', { state: 'XX' }).content[0].text, 'Error: Use a two-letter US state code for state, for example FL.');
});

test('rules dataset: every state has hours, and DNC, automated-call and recording rules carry citations', () => {
  assert.equal(Object.keys(STATES).length, 51);
  for (const [code, s] of Object.entries(STATES)) {
    assert.ok(s.hours.week && s.timeZones.length, code);
    if (code === 'DC') continue;
    for (const k of ['stateDncList', 'automatedCalls', 'recordingConsent']) assert.ok(s[k]?.citation || s[k]?.status === 'unconfirmed', `${code} ${k}`);
  }
  assert.equal(stateRules('PA').recordingConsent.status, 'all');
  assert.equal(checkCallingWindow({ zip: '33602', at: '2026-12-02T01:30:00Z' }).allowed, false);
});

test('Medicare message check wants the current disclaimer with counts', () => {
  const old = checkOutreach({ channel: 'email', line: 'medicare', text: 'This is Dana at Lakeside. We do not offer every plan available in your area. Unsubscribe here. 12 Main St, Tampa' });
  assert.ok(old.flags.some((f) => /how many organizations/.test(f.text)));
});

test('MCP: facts-only tools and bulk through check_lead_contact', () => {
  const list = handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(list.result.tools[0].name, 'check_lead_contact');
  const call = handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'check_lead_contact', arguments: { leads: [{ state: 'FL' }, { state: 'OH' }], defaults: { ...CLEAN, at: T } } } });
  assert.equal(call.result.structuredContent.count, 2);
  assert.equal(call.result.isError, false);
});

test('phone number: area code placement and hours, line type, numbers not in service, toll-free', () => {
  const base = { consentText: GOOD, agencyName: 'Lakeside Insurance', ...CLEAN };
  // No state or ZIP: placed by area code, with a note.
  const placed = canContact({ ...base, phone: '(813) 555-0142', at: T });
  assert.equal(placed.state, 'FL');
  assert.ok(placed.notes.some((n) => /area code/.test(n.text)));
  // An Ohio lead with a California number at 9:30 a.m. Eastern: California is still before 8 a.m.
  const early = canContact({ ...base, state: 'OH', phone: '310-555-0100', at: '2026-12-01T09:30:00-05:00' });
  assert.equal(early.channels.manualCall.verdict, 'wait');
  assert.equal(early.phone.areaState, 'CA');
  // Invalid and unassigned numbers stop; toll-free and landline texts need a check.
  assert.equal(canContact({ ...base, state: 'OH', phone: '12345', at: T }).channels.manualCall.verdict, 'stop');
  const pool = canContact({ ...base, state: 'DE', phone: '3022015001', phoneInfo: { status: 'unassigned-block', state: 'DE', carrier: null, notes: ['The block is in the pool.'] }, at: T });
  assert.match(pool.summary, /^Stop/);
  assert.equal(canContact({ ...base, state: 'OH', phone: '8005550100', at: T }).channels.manualCall.verdict, 'check');
  const land = canContact({ ...base, state: 'OH', phone: '6145550100', phoneInfo: { lineType: 'landline', status: 'assigned', state: 'OH', carrier: { brand: 'AT&T' } }, at: T });
  assert.equal(land.channels.text.verdict, 'check');
  assert.equal(land.channels.manualCall.verdict, 'go');
  assert.equal(land.phone.carrier, 'AT&T');
});

test('ZIP narrows Florida and Texas time zones; Panhandle and far West Texas keep both', () => {
  // 8:30 p.m. Eastern = 7:30 p.m. Central. Florida closes at 8 p.m. local.
  const at = '2026-12-01T20:30:00-05:00';
  assert.equal(ccw({ state: 'FL', zip: '32501', at }).allowed, true, 'Pensacola is Central');
  assert.equal(ccw({ state: 'FL', zip: '33602', at }).allowed, false, 'Tampa is Eastern');
  assert.equal(ccw({ state: 'FL', zip: '32401', at }).allowed, false, 'Panama City area keeps both zones');
  assert.deepEqual(Object.keys(ccw({ state: 'TX', zip: '75201', at }).localTimes), ['America/Chicago']);
  assert.equal(Object.keys(ccw({ state: 'TX', zip: '79901', at }).localTimes).length, 2);
});

test('contact log gives the exact time a call limit reopens', () => {
  const base = { state: 'FL', zip: '33602', consentText: GOOD, agencyName: 'Lakeside Insurance', ...CLEAN, at: '2026-12-01T15:00:00-05:00' };
  const r = canContact({ ...base, contactLog: ['2026-12-01T09:10:00-05:00', '2026-12-01T11:00:00-05:00', '2026-12-01T13:00:00-05:00'] });
  assert.equal(r.channels.manualCall.verdict, 'wait');
  assert.equal(r.channels.manualCall.nextAllowed, '2026-12-02T14:10:00.000Z'); // 9:10 a.m. Eastern next day
  // Oldest contact at 7 p.m. the day before: still under 24 hours old at 3 p.m., so the limit reopens at 7 p.m., inside Florida's window.
  const late = canContact({ ...base, contactLog: ['2026-11-30T19:00:00-05:00', '2026-12-01T09:00:00-05:00', '2026-12-01T12:00:00-05:00'] });
  assert.equal(late.channels.manualCall.nextAllowed, '2026-12-02T00:00:00.000Z');
  // A count without times: no reopening time is promised.
  assert.equal(canContact({ ...base, callsLast24h: 3 }).channels.manualCall.nextAllowed, null);
});

test('Medicare calendar and recording notes; state registration notes', () => {
  const m = canContact({ state: 'OH', line: 'medicare', requestedContact: true, ...CLEAN, at: '2026-11-02T15:00:00-05:00' });
  assert.ok(m.notes.some((n) => /Annual Enrollment Period/.test(n.text)));
  assert.ok(m.notes.some((n) => /record Medicare marketing/.test(n.text)));
  assert.ok(canContact({ state: 'OH', line: 'medicare', requestedContact: true, ...CLEAN, at: '2026-02-02T15:00:00-05:00' }).notes.some((n) => /Advantage Open Enrollment/.test(n.text)));
  assert.ok(canContact({ state: 'TX', ...CLEAN, at: T }).notes.some((n) => /telemarketer registration/.test(n.text)));
  assert.equal(stateRules('TX').registration.status, 'required');
});

test('red team round 2: negations, name phrases, opt-out spellings, Medicare wording, PA 12 months, bad times', () => {
  const base = { state: 'OH', agencyName: 'Lakeside Insurance', ...CLEAN, at: T };
  for (const consentText of [
    "I don't agree to receive texts or autodialed calls from Lakeside Insurance. Consent is not a condition of purchase.",
    'I refuse texts and autodialed calls from Lakeside Insurance. Consent is not a condition of purchase.',
  ]) assert.notEqual(canContact({ ...base, consentText }).channels.text.verdict, 'go', consentText);
  // Common words in an agency name don't make a match.
  const generic = canContact({ ...base, agencyName: 'Home & Auto Insurance', consentText: 'I agree that SmartQuotes and its partners may contact me about home and auto insurance by phone and text, including automated technology. Not a condition of purchase.' });
  assert.notEqual(generic.channels.text.verdict, 'go');
  assert.equal(canContact({ ...base, consentText: 'I agree to the text of this agreement and to calls from Lakeside Insurance using automated technology. Not a condition of purchase.' }).channels.text.verdict, 'stop');
  for (const optedOut of ['STOP', 'opted out', 'Unsubscribed']) assert.match(canContact({ ...base, consentText: GOOD, optedOut }).summary, /^Stop/, optedOut);
  // Any Medicare Advantage wording triggers the Medicare rules; old requests need renewing.
  assert.equal(canContact({ ...base, line: 'Medicare Advantage' }).channels.manualCall.verdict, 'check');
  assert.equal(canContact({ ...base, line: 'medicare', requestedContact: true, requestDate: '2025-09-01' }).channels.manualCall.verdict, 'check');
  // Pennsylvania: a purchase 15 months ago does not lift the 9 a.m. to 7 p.m. window.
  const pa = canContact({ state: 'PA', ...CLEAN, lastPurchaseDate: '2025-09-01', at: '2026-12-01T19:30:00-05:00' });
  assert.equal(pa.channels.manualCall.verdict, 'wait');
  assert.match(canContact({ state: 'MS', onStateDnc: true, onNationalDnc: false, lastDncScrub: '2026-11-25', at: T }).summary, /^Stop/);
  assert.ok(canContact({ ...base, at: '2026-11-24T20:30' }).error);
  assert.ok(canContact({ ...base, at: 8.64e15 }).error);
  assert.equal(canContact({ ...base, consentText: GOOD, lastDncScrub: '2027-06-01' }).channels.manualCall.verdict, 'check');
  assert.equal(canContact({ ...base, consentText: GOOD, licensedStates: 'OH GA' }).channels.manualCall.verdict, 'go');
  assert.equal(holidayIn('PA', '2027-12-31'), 'New Year’s Day (observed)');
  assert.ok(canContact({ state: 'NV', ...CLEAN, at: T }).notes.some((n) => /consent of every party to record/.test(n.text)));
});

test('a 1,000-lead list at night finishes quickly', () => {
  const leads = Array.from({ length: 1000 }, (_, i) => ({ state: ['FL', 'TX', 'CA', 'NY', 'PA'][i % 5], ...CLEAN }));
  const t = Date.now();
  const r = canContactMany(leads, { at: '2026-12-05T23:30:00-05:00' }); // Saturday night
  assert.equal(r.count, 1000);
  assert.ok(Date.now() - t < 5000, `took ${Date.now() - t} ms`);
});

test('state lists that exempt only requested calls (Indiana, Florida); South Carolina notes', () => {
  const listed = { onNationalDnc: false, lastDncScrub: '2026-11-25', onStateDnc: true, at: T };
  // Indiana: an existing customer is no exception; written consent alone is a check; an express request clears it.
  assert.match(canContact({ state: 'IN', ...listed, lastPurchaseDate: '2026-06-01' }).summary, /^Stop/);
  assert.equal(canContact({ state: 'IN', ...listed, consentText: GOOD, agencyName: 'Lakeside Insurance' }).channels.manualCall.verdict, 'check');
  assert.notEqual(canContact({ state: 'IN', ...listed, requestedContact: true }).channels.manualCall.verdict, 'stop');
  // Florida: a prior business relationship is an exception.
  assert.notEqual(canContact({ state: 'FL', zip: '33602', ...listed, lastPurchaseDate: '2026-06-01' }).channels.manualCall.verdict, 'stop');
  const fl = canContact({ state: 'FL', zip: '33602', ...CLEAN, at: T });
  assert.ok(fl.notes.some((n) => /reply STOP/.test(n.text)));
  const sc = canContact({ state: 'SC', ...CLEAN, at: T });
  assert.ok(sc.notes.some((n) => /Title 38/.test(n.text)));
  assert.ok(sc.notes.some((n) => /within 2 seconds/.test(n.text)));
  assert.ok(!sc.notes.some((n) => /telemarketer registration/.test(n.text)));
});
