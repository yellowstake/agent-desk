// Carrier normalization and line type for NANPA block holders (OCNs).
// Order of evidence: (1) curated rules for the carriers that hold most numbers, (2) the carrier's FCC Form 499
// "principal communications type", matched on its legal, DBA or trade name, (3) words in the holder's name.
// This is the type of the carrier the block was assigned to; a ported number keeps its original block.

export const LINE_TYPES = ['mobile', 'landline', 'voip', 'pager', 'toll-free', 'unknown'];

// [pattern on the holder name, brand, line type]. First match wins, so specific patterns come first.
export const RULES = [
  // Mobile network operators and their legacy entities.
  [/CELLCO|VERIZON WIRELESS/, 'Verizon Wireless', 'mobile'],
  [/NEW CINGULAR|CINGULAR WIRELESS|AT&T MOBILITY|AT T MOBILITY/, 'AT&T Mobility', 'mobile'],
  [/CRICKET/, 'Cricket Wireless (AT&T)', 'mobile'],
  [/T-?MOBILE|OMNIPOINT|POWERTEL|VOICESTREAM|METROPCS|METRO PCS|SPRINT SPECTRUM|SPRINTCOM|NEXTEL|WIRELESSCO|SPRINT PCS|APC REALTY/, 'T-Mobile', 'mobile'],
  [/UNITED STATES CELLULAR|U\.?\s?S\.? CELLULAR|USCOC|USCC/, 'UScellular', 'mobile'],
  [/DISH WIRELESS|BOOST MOBILE|BOOST SUBSCRIBERCO|DISH NETWORK|ECHOSTAR/, 'Boost Mobile (EchoStar)', 'mobile'],
  [/CELLULAR SOUTH|C SPIRE/, 'C Spire', 'mobile'],
  [/GCI COMMUNICATION|GENERAL COMMUNICATION|ALASKA COMMUNICATIONS SYSTEMS WIRELESS/, 'GCI', 'mobile'],
  [/CAROLINA WEST|INLAND CELLULAR|NEX-?TECH WIRELESS|APPALACHIAN WIRELESS|EAST KENTUCKY NETWORK|PIONEER CELLULAR|CELLCOM|NTELOS|SHENTEL WIRELESS|UNION TELEPHONE.*WIRELESS|VIAERO|CHAT MOBILITY|BRAVADO WIRELESS|THUMB CELLULAR|CELLULAR ONE|WESTERN WIRELESS|CORR WIRELESS|ILLINOIS VALLEY CELLULAR|SMITH BAGLEY|CELLULAR NETWORK PARTNERSHIP|STPCS JOINT VENTURE|SOUTHERN COMMUNICATIONS SERVICES/, null, 'mobile'],
  [/AERIAL COMMUNICATIONS/, 'T-Mobile', 'mobile'],
  // Paging.
  [/SPOK|USA MOBILITY|ARCH WIRELESS|METROCALL|AMERICAN MESSAGING|PAGING|BEEPER/, null, 'pager'],
  // Virtual and wholesale number providers (numbers used by VoIP apps, CPaaS, softphones).
  [/BANDWIDTH/, 'Bandwidth', 'voip'],
  [/TERRA NOVA TELECOM/, 'Terra Nova Telecom', 'voip', 'medium'],
  [/ONVOY|INTELIQUENT|NEUTRAL TANDEM|SINCH/, 'Sinch (Inteliquent)', 'voip'],
  [/PEERLESS NETWORK/, 'Peerless Network', 'voip'],
  [/TELNYX/, 'Telnyx', 'voip'],
  [/TWILIO/, 'Twilio', 'voip'],
  [/COMMIO|TELEINFORMATIX|THINQ/, 'Commio', 'voip'],
  [/VONAGE|NEXMO/, 'Vonage', 'voip'],
  [/LEVEL 3|LEVEL3|WILTEL/, 'Lumen (Level 3)', 'voip'],
  [/O1 COMMUNICATIONS|ENFLICK|TEXTNOW/, 'TextNow', 'voip'],
  [/GOOGLE/, 'Google Voice', 'voip'],
  [/RINGCENTRAL/, 'RingCentral', 'voip'],
  [/8X8/, '8x8', 'voip'],
  [/OOMA/, 'Ooma', 'voip'],
  [/YMAX|MAGICJACK/, 'magicJack', 'voip'],
  [/ZOOM (COMMUNICATIONS|VIDEO|VOICE)/, 'Zoom Phone', 'voip'],
  [/SKYPE|MICROSOFT/, 'Microsoft', 'voip'],
  [/BROADVOICE|IPIFONY|NUSO|VOXBONE|VOIP\.?MS|VOIP INNOVATIONS|FLOWROUTE|LOGIX|ANVEO|VITCOM|VOXOX|FRACTEL|SIPSTATION|NEXTIVA|DIALPAD|GRASSHOPPER|PINGER|TEXTFREE|LINE2|TOLLFREEFORWARDING/, null, 'voip'],
  // Cable companies (fixed home phone, delivered over the cable network).
  [/COMCAST/, 'Comcast (Xfinity)', 'landline'],
  [/CHARTER|SPECTRUM|TIME WARNER CABLE|BRIGHT HOUSE|TWC IP ENABLED|BHN IP ENABLED/, 'Charter (Spectrum)', 'landline'],
  [/COX (COMMUNICATIONS|COM)|COXCOM/, 'Cox', 'landline'],
  [/ALTICE|CABLEVISION|SUDDENLINK|LIGHTPATH|CSC VOICE/, 'Altice (Optimum)', 'landline'],
  [/MEDIACOM|MCC TELEPHONY/, 'Mediacom', 'landline'],
  [/WIDEOPENWEST|\bWOW\b/, 'WOW!', 'landline'],
  [/MIDCONTINENT|ARMSTRONG TELE/, null, 'landline'],
  [/ASTOUND|RCN TELECOM|GRANDE COMMUNICATIONS|WAVE DIVISION/, 'Astound', 'landline'],
  // Incumbent telephone companies.
  [/TELEPORT COMMUNICATIONS|SOUTHWESTERN BELL|PACIFIC BELL|BELLSOUTH|ILLINOIS BELL|MICHIGAN BELL|OHIO BELL|INDIANA BELL|WISCONSIN BELL|NEVADA BELL|SOUTHERN NEW ENGLAND TEL|\bAT&T\b|AT T CORP/, 'AT&T', 'landline'],
  [/VERIZON|MCIMETRO|MCI WORLDCOM|NYNEX|BELL ATLANTIC/, 'Verizon', 'landline'],
  [/QWEST|CENTURYTEL|CENTURYLINK|EMBARQ|UNITED TELEPHONE|LUMEN/, 'Lumen (CenturyLink)', 'landline'],
  [/BRIGHTSPEED/, 'Brightspeed', 'landline'],
  [/ZIPLY/, 'Ziply Fiber', 'landline'],
  [/PAETEC/, 'Windstream (PAETEC)', 'landline', 'medium'],
  [/FRONTIER|CITIZENS TELECOM|CITIZENS UTILITIES/, 'Frontier', 'landline'],
  [/WINDSTREAM|ALLTEL CORP|VALOR TELECOM/, 'Windstream', 'landline'],
  [/CINCINNATI BELL|ALTAFIBER/, 'altafiber', 'landline'],
  [/CONSOLIDATED COMM|FAIRPOINT|NORTHERN NEW ENGLAND TELEPHONE/, 'Consolidated Communications', 'landline'],
  [/TDS TELECOM|TDS METROCOM/, 'TDS Telecom', 'landline'],
  [/HAWAIIAN TELCOM/, 'Hawaiian Telcom', 'landline'],
  [/ALASKA COMMUNICATIONS|^ACS OF /, 'Alaska Communications', 'landline'],
];

// FCC Form 499 "Principal Communications Type" text to line type. Matched loosely because the wording varies.
// CLEC-type filers can be anything from a fiber company to a VoIP wholesaler, so they get lower confidence.
export const fccType = (t) => {
  const s = String(t || "").toLowerCase();
  if (/voip|voice over internet/.test(s)) return { lineType: "voip", confidence: "high" };
  if (/paging|messaging/.test(s)) return { lineType: "pager", confidence: "high" };
  if (/cellular|pcs|smr|other mobile|wireless data|mobile/.test(s)) return { lineType: "mobile", confidence: "high" };
  if (/incumbent|cable|coax/.test(s)) return { lineType: "landline", confidence: "high" };
  if (/cap\/lec|competitive|clec|local reseller|other local|shared tenant/.test(s)) return { lineType: "landline", confidence: "medium" };
  return null; // toll resellers, interexchange, operator services, payphones and the like say nothing about the line
};

const SUFFIX = /\b(LLC|L L C|INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LP|L P|LTD|LIMITED|LLP|PLLC|THE|OF|AND|D B A|DBA)\b/g;
export const normName = (s) => String(s || '').toUpperCase().replace(/&/g, ' AND ').replace(/[^A-Z0-9 ]+/g, ' ').replace(SUFFIX, ' ').replace(/\s+/g, ' ').trim();
// The names a holder goes by: the full name, and each side of "DBA".
export const nameVariants = (s) => {
  const up = String(s || '').toUpperCase();
  const parts = up.split(/\s+(?:D\/?B\/?A|DBA|D\.B\.A\.)\s+/);
  return [...new Set([up, ...parts].map(normName).filter((x) => x.length >= 4))];
};

// Build an index of FCC 499 filers: normalized name -> communications type (lower-cased).
export function fccIndex(filers) {
  const idx = new Map();
  for (const f of filers) {
    const type = String(f.type || '').trim().toLowerCase();
    if (!type) continue;
    for (const n of [f.legalName, f.dba, ...(f.otherNames || [])]) for (const v of nameVariants(n)) if (!idx.has(v) || !f.ended) idx.set(v, type);
  }
  return idx;
}

// Classify one holder. Returns { brand, lineType, confidence, source }.
export function classify(name, fcc = new Map()) {
  const up = String(name || '').toUpperCase();
  for (const [re, brand, type, confidence = 'high'] of RULES) {
    if (re.test(up)) return { brand: brand || titleCase(nameVariants(up).at(-1) || up), lineType: type, confidence, source: 'curated carrier rules' };
  }
  for (const v of nameVariants(up)) {
    const t = fcc.get(v);
    const m = t && fccType(t);
    if (m) return { brand: titleCase(nameVariants(up).at(-1) || up), ...m, source: `FCC Form 499: ${t}` };
  }
  const n = normName(up);
  const kw = /\b(WIRELESS|CELLULAR|PCS|MOBILITY|MOBILE)\b/.test(n) ? 'mobile'
    : /\b(VOIP|VOICE OVER IP|CLOUD|SIP|IP COMMUNICATIONS|DIGITAL VOICE)\b/.test(n) ? 'voip'
      : /\b(TELEPHONE|TEL|TELCO|TELECOM COOPERATIVE|TELEPHONE COOPERATIVE|TELEPHONE ASSN|RURAL TELEPHONE)\b/.test(n) ? 'landline' : 'unknown';
  return { brand: titleCase(nameVariants(up).at(-1) || up), lineType: kw, confidence: kw === 'unknown' ? 'none' : 'low', source: kw === 'unknown' ? 'no match' : 'name keywords' };
}

const titleCase = (s) => String(s).toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Llc|Inc|Lp|Ltd)\b/g, (m) => m.toUpperCase());

// Parse the FCC Form 499 XML (499results.cfm?XML=TRUE) without a DOM.
export function parseFcc499(xml) {
  const out = [];
  const get = (block, tag) => [...block.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => decode(m[1].trim())).filter(Boolean);
  for (const m of String(xml).matchAll(/<Filer>([\s\S]*?)<\/Filer>/g)) {
    const b = m[1];
    out.push({
      id: get(b, 'Form_499_ID')[0], legalName: get(b, 'Legal_Name')[0], dba: get(b, 'doing_business_as')[0],
      otherNames: [...get(b, 'other_trade_name'), ...get(b, 'holding_company')], type: get(b, 'Principal_Communications_Type')[0],
      ended: Boolean(get(b, 'end_date')[0]),
    });
  }
  return out;
}
const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'");
