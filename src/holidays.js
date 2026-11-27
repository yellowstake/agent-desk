// Legal holidays for the states that ban sales calls on them (AL, LA, PA, RI, UT).
// Conservative by design: federal holidays (on the day and on the weekday observed) plus each state's main extra
// holidays. A state may have holidays this list misses, so callers still note "check the date".
const nth = (y, m, weekday, n) => { // n-th weekday of month (1-based); n = -1 for last
  if (n > 0) { const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7; }
  const last = new Date(Date.UTC(y, m, 0)); return last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7);
};
function easter(y) { // Anonymous Gregorian algorithm
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, month - 1, day);
}
const ymd = (t) => new Date(t).toISOString().slice(0, 10);
const md = (y, m, d) => ymd(Date.UTC(y, m - 1, d));

function federal(y) {
  const fixed = [['New Year’s Day', 1, 1], ['Juneteenth', 6, 19], ['Independence Day', 7, 4], ['Veterans Day', 11, 11], ['Christmas Day', 12, 25]];
  const out = [
    ['Martin Luther King Jr. Day', md(y, 1, nth(y, 1, 1, 3))], ['Presidents’ Day', md(y, 2, nth(y, 2, 1, 3))], ['Memorial Day', md(y, 5, nth(y, 5, 1, -1))],
    ['Labor Day', md(y, 9, nth(y, 9, 1, 1))], ['Columbus Day', md(y, 10, nth(y, 10, 1, 2))], ['Thanksgiving Day', md(y, 11, nth(y, 11, 4, 4))],
  ];
  for (const [name, m, d] of fixed) {
    const t = Date.UTC(y, m - 1, d), wd = new Date(t).getUTCDay();
    out.push([name, ymd(t)]);
    if (wd === 6) out.push([`${name} (observed)`, ymd(t - 864e5)]);
    if (wd === 0) out.push([`${name} (observed)`, ymd(t + 864e5)]);
  }
  return out;
}
const EXTRA = {
  AL: (y) => [['Confederate Memorial Day', md(y, 4, nth(y, 4, 1, 4))], ['Jefferson Davis’ Birthday', md(y, 6, nth(y, 6, 1, 1))], ['Mardi Gras', ymd(easter(y) - 47 * 864e5)]],
  LA: (y) => [['Mardi Gras', ymd(easter(y) - 47 * 864e5)], ['Good Friday', ymd(easter(y) - 2 * 864e5)]],
  PA: (y) => [['Good Friday', ymd(easter(y) - 2 * 864e5)], ['Flag Day', md(y, 6, 14)], ['Election Day', md(y, 11, nth(y, 11, 1, 1) + 1)]],
  RI: (y) => [['Victory Day', md(y, 8, nth(y, 8, 1, 2))]],
  UT: (y) => [['Pioneer Day', md(y, 7, 24)]],
};

// The holiday name if `date` (YYYY-MM-DD, the called person's local date) is a legal holiday in `state`, else null.
export function holidayIn(state, date) {
  const y = Number(date.slice(0, 4));
  const list = [...federal(y), ...federal(y + 1).filter(([n]) => n.startsWith('New Year')), ...(EXTRA[state]?.(y) ?? [])];
  return list.find(([, d]) => d === date)?.[0] ?? null;
}
