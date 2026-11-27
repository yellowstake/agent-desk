// The rules dataset (rules/*.json), loaded once. Every rule carries its citation and the date it was checked.
import statesFile from '../rules/states.json' with { type: 'json' };
import federalFile from '../rules/federal.json' with { type: 'json' };
import insuranceFile from '../rules/insurance.json' with { type: 'json' };
import areaFile from '../rules/area-codes.json' with { type: 'json' };

export const STATES = statesFile.states;
export const FEDERAL = federalFile.rules;
export const INSURANCE = insuranceFile;
export const CHECKED = statesFile.checked;
export const STATE_NAMES = Object.fromEntries(Object.entries(STATES).map(([code, s]) => [code, s.name]));
export const ZONES = Object.fromEntries(Object.entries(STATES).map(([code, s]) => [code, s.timeZones]));
export const DISCLAIMER = 'This is a guide, not legal advice. It cannot see your consent records, your Do Not Call scrub or how you send the message.';

// First three ZIP digits to state (USPS prefixes). A few ZIPs cross state lines, so callers treat a mismatch as a warning.
const ZIP3 = [
  [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'], [50, 54, 'VT'], [55, 55, 'MA'], [56, 59, 'VT'], [60, 69, 'CT'],
  [70, 89, 'NJ'], [100, 149, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'], [200, 200, 'DC'], [201, 201, 'VA'], [202, 205, 'DC'],
  [206, 219, 'MD'], [220, 246, 'VA'], [247, 268, 'WV'], [270, 289, 'NC'], [290, 299, 'SC'], [300, 319, 'GA'], [320, 339, 'FL'],
  [341, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'], [386, 397, 'MS'], [398, 399, 'GA'], [400, 427, 'KY'], [430, 459, 'OH'],
  [460, 479, 'IN'], [480, 499, 'MI'], [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [569, 569, 'DC'], [570, 577, 'SD'],
  [580, 588, 'ND'], [590, 599, 'MT'], [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'], [680, 693, 'NE'], [700, 714, 'LA'],
  [716, 729, 'AR'], [730, 732, 'OK'], [733, 733, 'TX'], [734, 749, 'OK'], [750, 799, 'TX'], [800, 816, 'CO'], [820, 831, 'WY'],
  [832, 838, 'ID'], [840, 847, 'UT'], [850, 865, 'AZ'], [870, 884, 'NM'], [885, 885, 'TX'], [889, 898, 'NV'], [900, 961, 'CA'],
  [967, 968, 'HI'], [970, 979, 'OR'], [980, 994, 'WA'], [995, 999, 'AK'],
];
export const zipState = (zip) => {
  const z = String(zip ?? '').trim();
  if (!/^\d{5}/.test(z)) return undefined;
  const n = Number(z.slice(0, 3));
  return ZIP3.find(([a, b]) => n >= a && n <= b)?.[2];
};

// Area code from a US phone number, and the state it belongs to (NANPA). Territories and non-US codes return no state.
export const TOLL_FREE = new Set(areaFile.tollFree);
export function areaCode(phone) {
  let d = String(phone ?? '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') d = d.slice(1);
  return /^[2-9]\d\d[2-9]\d{6}$/.test(d) ? d.slice(0, 3) : undefined;
}
export const areaState = (phone) => { const s = areaFile.areaCodes[areaCode(phone)]; return STATES[s] ? s : undefined; };

// Florida and Texas span two time zones. Where the ZIP prefix settles the zone, use only that zone; the rest keep both.
// FL: 325xx (Pensacola) is Central, 324xx (Panama City) is mixed, the rest is Eastern.
// TX: 798xx, 799xx and 885xx (far West Texas, partly Mountain) keep both; the rest is Central.
export function zipZones(code, zip) {
  if (zipState(zip) !== code) return undefined;
  const n = Number(String(zip).trim().slice(0, 3));
  if (code === 'FL') return n === 324 ? undefined : n === 325 ? ['America/Chicago'] : ['America/New_York'];
  if (code === 'TX') return [798, 799, 885].includes(n) ? undefined : ['America/Chicago'];
  return undefined;
}
