import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, csv } from '../src/numbering/build.js';
import { classify, fccIndex, parseFcc499 } from '../src/numbering/classify.js';
import { describe, normalize, zones, lookupMany } from '../src/numbering/lookup.js';
import { lookupPhone, lookupPhones, hasNumberingData, numberingInfo } from '../src/phone.js';
import { canContact } from '../src/index.js';
import { zipEntry, lines } from '../src/numbering/zip.js';

const NPA = [
  'File Date,11/27/2026',
  'NPA_ID,type_of_code,ASSIGNABLE,EXPLANATION,RESERVED,ASSIGNED,ASSIGNMENT_DT,USE,LOCATION,COUNTRY,IN_SERVICE,IN_SERVICE_DT,STATUS,PLANNING_LETTERS,NOTES,OVERLAY,OVERLAY_COMPLEX,PARENT_NPA_ID,SERVICE,TIME_ZONE',
  '302,General Purpose Code,Yes,,No,Yes,01-Jan-1947,G,DE,US,Y,,,,,No,,,,E',
  '800,Easily Recognizable Code,Yes,,No,Yes,01-Jan-1966,N,NANP AREA,,Y,,,,Toll-free,No,800/888,,Toll-Free,E',
  '416,General Purpose Code,Yes,,No,Yes,01-Jan-1947,G,ON,CANADA,Y,,,,,Yes,,,,E',
  '602,General Purpose Code,Yes,,No,Yes,01-Jan-1947,G,AZ,US,Y,,,,,No,,,,M',
];
const CO = [
  'State\tNPA-NXX\tOCN \tCompany\tRateCenter\tEffectiveDate\tUse\tAssignDate\tInitial/Growth\tPooled Code \tIn Service  \tFile Updated 11/27/2026',
  'DE   \t302-201\t9210\t"VERIZON DELAWARE, INC."    \tFREDERICA \t \tAS \t01/01/1990\tI\tY\tYes',
  'DE   \t302-222\t6393\t"CELLCO PARTNERSHIP DBA VERIZON WIRELESS"\tDOVER     \t \tAS \t01/01/2000\tI\tN\tYes',
  'DE   \t302-333\t9999\t"TINY RURAL TELEPHONE COOPERATIVE"\tDOVER     \t \tAS \t01/01/2000\tI\tN\tYes',
];
const BLOCKS = [
  'Region,State,NPA,NXX,X,STATUS,Code Holder,Contaminated (Y or N),Contaminated TNs not Available for Assignment,Rate Center,Block Effective Date,Block Available Date,Assigned To,OCN,Date Assigned',
  'MA,DE,302,201,0,RT,,,,FREDERICA,,,"VERIZON DELAWARE, INC.",9210,',
  'MA,DE,302,201,1,AS,,,,FREDERICA,01/01/2020,,"BANDWIDTH.COM CLEC, LLC - DE",981E,01/01/2020',
  'MA,DE,302,201,5,AV,"318J-COMCAST IP PHONE, LLC",N,0,FREDERICA,,10/20/2022,,,',
  'MA,DE,302,201,6,AV,"9210-VERIZON DELAWARE, INC.",Y,46,FREDERICA,,10/20/2022,,,',
];

const data = async () => { const d = await build({ npaLines: NPA, coLines: CO, blockLines: BLOCKS }); for (const [k, v] of d.records) d.records.set(k, JSON.parse(v)); return d; };

test('csv handles quoted commas', () => {
  assert.deepEqual(csv('a,"b, c",d'), ['a', 'b, c', 'd']);
  assert.deepEqual(csv('a,"say ""hi""",'), ['a', 'say "hi"', '']);
});

test('build reads codes, blocks and carriers', async () => {
  const { meta, records } = await data();
  assert.equal(meta.npaFileDate, '2026-11-27');
  assert.equal(meta.coFileDate, '2026-11-27');
  const de = records.get('302');
  assert.deepEqual(de.states, ['DE']);
  const [, , rc, , pooled, blocks] = de.codes['201'];
  assert.equal(rc, 'FREDERICA');
  assert.equal(pooled, 1);
  assert.equal(blocks[5], 'u');
  assert.equal(blocks[6], 'c');
  assert.equal(blocks[2], null);
  assert.equal(de.carriers[blocks[1]][1], 'BANDWIDTH.COM CLEC, LLC'); // " - DE" suffix removed
  assert.ok(records.get('800'));
});

test('lookups: mobile, VoIP block, landline, unassigned block and exchange', async () => {
  const { meta, records } = await data();
  const de = records.get('302');
  const mobile = describe('(302) 222-1234', de, meta);
  assert.equal(mobile.lineType, 'mobile');
  assert.equal(mobile.carrier.brand, 'Verizon Wireless');
  assert.equal(mobile.timeZones[0], 'America/New_York');
  const voip = describe('302-201-1999', de, meta);
  assert.equal(voip.lineType, 'voip');
  assert.equal(voip.carrier.brand, 'Bandwidth');
  const land = describe('3022010001', de, meta);
  assert.equal(land.lineType, 'landline');
  assert.equal(land.carrier.brand, 'Verizon');
  const fallback = describe('3022012001', de, meta); // block not listed: falls back to the code holder
  assert.equal(fallback.carrier.ocn, '9210');
  const pool = describe('3022015001', de, meta);
  assert.equal(pool.status, 'unassigned-block');
  assert.equal(pool.valid, false);
  assert.equal(pool.carrier, null);
  const contaminated = describe('3022016001', de, meta);
  assert.equal(contaminated.status, 'unassigned-block');
  assert.equal(contaminated.carrier.ocn, '9210');
  const none = describe('3029991234', de, meta);
  assert.equal(none.status, 'unassigned-code');
  assert.equal(describe('13025551234', null, meta).status, 'unknown-area-code');
  const rural = describe('3023331234', de, meta);
  assert.equal(rural.lineType, 'landline');
  assert.equal(rural.confidence, 'low');
});

test('toll-free, Canada, invalid input, Arizona time', async () => {
  const { meta, records } = await data();
  const tf = describe('1-800-555-0100', records.get('800'), meta);
  assert.equal(tf.status, 'toll-free');
  assert.equal(describe('8885550100', null, meta).lineType, 'toll-free');
  assert.equal(describe('4165550100', records.get('416'), meta).status, 'outside-us');
  assert.equal(describe('123', null, meta).status, 'invalid');
  assert.equal(normalize('2125550100').npa, '212');
  assert.ok(normalize('1125550100').error);
  assert.deepEqual(zones('M', 'AZ', 'US'), ['America/Phoenix']);
  assert.deepEqual(zones('EC', 'TN', 'US'), ['America/New_York', 'America/Chicago']);
  assert.deepEqual(zones('(UTC-10)', 'HI', 'US'), ['Pacific/Honolulu']);
  const many = await lookupMany(['3022221234', '8005550100', 'x'], (npa) => records.get(npa) || null, meta);
  assert.deepEqual(many.map((r) => r.status), ['assigned', 'toll-free', 'invalid']);
});

test('carrier normalization and FCC 499 matching', () => {
  assert.equal(classify('NEW CINGULAR WIRELESS PCS, LLC').brand, 'AT&T Mobility');
  assert.equal(classify('OMNIPOINT COMMUNICATIONS CAP OPERATIONS, LLC').brand, 'T-Mobile');
  assert.equal(classify('ONVOY, LLC').lineType, 'voip');
  assert.equal(classify('COMCAST IP PHONE, LLC').lineType, 'landline');
  assert.equal(classify('TELEPORT COMMUNICATIONS AMERICA, LLC').brand, 'AT&T');
  const xml = `<Filers><Filer><Form_499_ID>1</Form_499_ID><Legal_Name>Acme Phone Works, Inc.</Legal_Name><doing_business_as>ZapCall</doing_business_as><Principal_Communications_Type>Interconnected VoIP</Principal_Communications_Type></Filer>
    <Filer><Form_499_ID>2</Form_499_ID><Legal_Name>Prairie Cell Partners L.P.</Legal_Name><Principal_Communications_Type>Cellular/PCS/SMR</Principal_Communications_Type></Filer></Filers>`;
  const idx = fccIndex(parseFcc499(xml));
  assert.equal(classify('ACME PHONE WORKS INC', idx).lineType, 'voip');
  assert.equal(classify('ACME PHONE WORKS INC', idx).source, 'FCC Form 499: interconnected voip');
  assert.equal(classify('PRAIRIE CELL PARTNERS LP', idx).lineType, 'mobile');
  assert.equal(classify('SOMETHING UNHEARD OF LLC', idx).lineType, 'unknown');
});

// Full NANPA files, when downloaded locally: NANPA_DIR=<folder with co.zip, tb.zip, npa_report.csv> npm test
const dir = process.env.NANPA_DIR;
test('real NANPA files', { skip: !dir || !existsSync(`${dir}/co.zip`) }, async () => {
  const t = Date.now();
  const { meta, records } = await build({
    npaLines: readFileSync(`${dir}/npa_report.csv`, 'utf8').split(/\r?\n/),
    coLines: lines(zipEntry(readFileSync(`${dir}/co.zip`))),
    blockLines: lines(zipEntry(readFileSync(`${dir}/tb.zip`))),
  });
  console.log(JSON.stringify({ ...meta, ms: Date.now() - t, heapMB: Math.round(process.memoryUsage().heapUsed / 1e6), maxKeyKB: Math.round(Math.max(...[...records.values()].map((r) => r.length)) / 1e3), totalMB: Math.round([...records.values()].reduce((n, r) => n + r.length, 0) / 1e6) }));
  assert.ok(meta.codes > 150000);
  assert.ok(records.size > 300);
});

test('self-hosted lookups read the files the numbering command writes', async (t) => {
  // Keep the lookup clock within the freshness window of the NANPA fixture.
  t.mock.method(Date, 'now', () => Date.parse('2026-11-29T00:00:00Z'));
  const dir = mkdtempSync(join(tmpdir(), 'agent-desk-numbering-'));
  try {
    assert.equal(hasNumberingData(dir), false);
    assert.throws(() => lookupPhone('30222212345', { dir }), /npx agent-desk-numbering/);
    const { meta, records } = await build({ npaLines: NPA, coLines: CO, blockLines: BLOCKS });
    for (const [n, json] of records) writeFileSync(join(dir, `${n}.json`), json);
    writeFileSync(join(dir, 'meta.json'), JSON.stringify({ ...meta, hashes: { x: 1 } }));
    assert.equal(hasNumberingData(dir), true);
    const mobile = lookupPhone('(302) 222-1234', { dir });
    assert.equal(mobile.lineType, 'mobile');
    assert.equal(mobile.carrier.brand, 'Verizon Wireless');
    assert.deepEqual(lookupPhones(['3022015001', '9195550100', 'x'], { dir }).map((r) => r.status), ['unassigned-block', 'unknown-area-code', 'invalid']);
    assert.equal(numberingInfo({ dir }).coFileDate, '2026-11-27');
    assert.equal(numberingInfo({ dir }).hashes, undefined);
    // The lookup result plugs straight into canContact: a block in the pool cannot be in service.
    const r = canContact({ state: 'DE', phone: '3022015001', phoneInfo: lookupPhone('3022015001', { dir }), consentNamesYou: true, inquiryDate: '2026-11-20', at: '2026-12-01T14:00:00-05:00' });
    assert.equal(r.channels.manualCall.verdict, 'stop');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
