// Gesetzliche Feiertage Österreich (wie python-holidays, country_holidays("AT")).
import { pad2 } from './time.js';

/** Ostersonntag (Gauß/Meeus, gregorianisch) als [Monat, Tag]. */
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

/** Set von 'YYYY-MM-DD' mit allen AT-Feiertagen des Jahres. */
export function holidaysAT(y) {
  const key = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`; };
  const [em, ed] = easter(y);
  const E = Date.UTC(y, em - 1, ed), DAY = 86400000;
  const fixed = [[1, 1], [1, 6], [5, 1], [8, 15], [10, 26], [11, 1], [12, 8], [12, 25], [12, 26]];
  const s = new Set(fixed.map(([m, d]) => `${y}-${pad2(m)}-${pad2(d)}`));
  for (const off of [1, 39, 50, 60]) s.add(key(E + off * DAY)); // Ostermontag, Christi Himmelfahrt, Pfingstmontag, Fronleichnam
  return s;
}
