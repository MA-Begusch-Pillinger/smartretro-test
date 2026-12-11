// Port von SLP.py: H25-Standardlastprofil, dynamisiert, auf Jahresverbrauch skaliert.
import { H25_HOURLY } from './h25.js';
import { holidaysAT } from './holidays.js';
import { localParts, dateKey, dayOfYear, weekdayOf } from './time.js';

const dynamicFactor = (t) => (-3.92e-10 * t ** 4 + 3.20e-7 * t ** 3 - 7.02e-5 * t ** 2 + 2.10e-3 * t + 1.24);

export function generateSLP(df, { e_HH, year }) {
  const hol = holidaysAT(year);
  // eindeutige lokale Kalendertage in Reihenfolge
  const days = [];
  let last = null;
  for (const ms of df.time) {
    const p = localParts(ms, df.tz);
    const k = dateKey(p);
    if (k !== last) { days.push(p); last = k; }
  }
  // Wie Python: 24 Werte je Tag, positionsweise auf den Stundenkalender gelegt
  // (an Zeitumstellungstagen hat der Tag real 23/25 h).
  const prof = [];
  for (const p of days) {
    const t = dayOfYear(p.year, p.month, p.day);
    const F = dynamicFactor(t);
    const wd = weekdayOf(p.year, p.month, p.day);
    const typ = hol.has(dateKey(p)) || wd === 6 ? 1 : wd === 5 ? 0 : 2; // FT=1, SA=0, WT=2
    const ci = 3 * (p.month - 1) + typ;
    for (let h = 0; h < 24; h++) prof.push(H25_HOURLY[h][ci] * F);
  }
  let sum = 0;
  for (const v of prof) sum += v;
  const scale = sum !== 0 ? e_HH / sum : 0.0;
  const N = df.time.length;
  df.cols['W_H25 [Wh]'] = Array.from({ length: N }, (_, i) => (i < prof.length ? prof[i] * scale : NaN));
  return df;
}
