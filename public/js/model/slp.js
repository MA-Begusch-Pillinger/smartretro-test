// Port von SLP.py: H25-Standardlastprofil, dynamisiert, auf Jahresverbrauch skaliert.
import { H25_HOURLY } from './h25.js';
import { holidaysAT } from './holidays.js';
import { localParts, dateKey, dayOfYear, weekdayOf } from './time.js';

const dynamicFactor = (t) => (-3.92e-10 * t ** 4 + 3.20e-7 * t ** 3 - 7.02e-5 * t ** 2 + 2.10e-3 * t + 1.24);

export function generateSLP(df, { e_HH, year }) {
  const hol = holidaysAT(year);
  // 24 Werte je lokalem Kalendertag, dann über lokales Datum und lokale Stunde auf den Stundenkalender gelegt
  // (wie SLP.py): Umstellung auf Sommerzeit ohne 02:00, Rückstellung mit 02:00 doppelt. Danach auf e_HH normiert.
  const dayProf = new Map();
  const prof = df.time.map((ms) => {
    const p = localParts(ms, df.tz);
    const k = dateKey(p);
    let d = dayProf.get(k);
    if (!d) {
      const F = dynamicFactor(dayOfYear(p.year, p.month, p.day));
      const wd = weekdayOf(p.year, p.month, p.day);
      const typ = hol.has(k) || wd === 6 ? 1 : wd === 5 ? 0 : 2; // FT=1, SA=0, WT=2
      const ci = 3 * (p.month - 1) + typ;
      d = Array.from({ length: 24 }, (_, h) => H25_HOURLY[h][ci] * F);
      dayProf.set(k, d);
    }
    return d[p.hour];
  });
  let sum = 0;
  for (const v of prof) sum += v;
  const scale = sum !== 0 ? e_HH / sum : 0.0;
  df.cols['W_H25 [Wh]'] = prof.map((v) => v * scale);
  return df;
}
