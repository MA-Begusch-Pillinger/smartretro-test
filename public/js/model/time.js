// Zeitzonen-Hilfen ohne Bibliothek (Intl). Entspricht pandas tz-aware Zeitstempeln.
const HOUR = 3600 * 1000;
const fmtCache = new Map();

function formatter(tz) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WD = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }; // wie Python weekday()

/** Lokale Kalenderteile eines UTC-Zeitpunkts (ms) in Zeitzone tz. */
export function localParts(ms, tz) {
  const p = {};
  for (const { type, value } of formatter(tz).formatToParts(new Date(ms))) p[type] = value;
  return {
    year: +p.year, month: +p.month, day: +p.day, hour: +p.hour % 24, minute: +p.minute,
    weekday: WD[p.weekday],
  };
}

/** UTC-Offset (ms) der Zeitzone zum Zeitpunkt ms. */
function offsetAt(ms, tz) {
  const p = localParts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(ms / 60000) * 60000;
}

/** UTC-ms von lokal Mitternacht am 1.1. des Jahres (wie pd.Timestamp(year,1,1,tz=tz)). */
export function localMidnightJan1(year, tz) {
  const guess = Date.UTC(year, 0, 1);
  let t = guess - offsetAt(guess, tz);
  t = guess - offsetAt(t, tz);
  return t;
}

/** Stündlicher Kalender wie pd.date_range(start, end, freq='h', tz=tz, inclusive='left'). */
export function hourlyCalendar(year, tz) {
  const start = localMidnightJan1(year, tz);
  const end = localMidnightJan1(year + 1, tz);
  const out = [];
  for (let t = start; t < end; t += HOUR) out.push(t);
  return out;
}

export const pad2 = (n) => String(n).padStart(2, '0');
export const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
export const dateKey = (p) => `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
export const mdhKey = (p) => `${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;

/** Tag im Jahr (1..366) eines Kalenderdatums. */
export function dayOfYear(y, m, d) {
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86400000) + 1;
}

/** Wochentag (Mo=0) eines Kalenderdatums. */
export function weekdayOf(y, m, d) {
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** ISO-String mit lokalem Offset, z. B. 2026-01-01T00:00:00+01:00. */
export function isoLocal(ms, tz) {
  const p = localParts(ms, tz);
  const off = Math.round(offsetAt(ms, tz) / 60000);
  const s = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return `${dateKey(p)}T${pad2(p.hour)}:${pad2(p.minute)}:00${s}${pad2(Math.floor(a / 60))}:${pad2(a % 60)}`;
}
