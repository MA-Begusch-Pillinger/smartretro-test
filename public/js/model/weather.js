// Port von weather.py: PVGIS (2 Jahre, Typjahr) + Open-Meteo (2 Jahre) → mittleres Jahr pro "MM-DD HH:MM".
import { hourlyCalendar, localParts, mdhKey, isLeap } from './time.js';

export const COLS_PVGIS = ['T_2m_pvgis [°C]', 'GTI_pvgis_horizon [W/m²]'];
export const COLS_OM = ['T_2m [°C]', 'T_soil_100to255cm [°C]', 'GHI [W/m²]', 'GTI [W/m²]'];

export const pvgisYears = (Y) => [Y - 10, Y - 9];
export const openMeteoYears = (Y) => [Y - 3, Y - 2];

/** PVGIS läuft über die eigene Pages Function (CORS + Cache). */
export function pvgisUrl({ lat, lng, tilt, azim }, year, base = '/api/pvgis') {
  const q = new URLSearchParams({ lat, lon: lng, year, angle: tilt, aspect: azim });
  return `${base}?${q}`;
}

export function openMeteoUrl({ lat, lng, tilt, azim }, year) {
  return 'https://archive-api.open-meteo.com/v1/archive'
    + `?latitude=${lat}&longitude=${lng}`
    + `&start_date=${year}-01-01&end_date=${year}-12-31`
    + '&hourly=temperature_2m,soil_temperature_100_to_255cm,shortwave_radiation,global_tilted_irradiance'
    + `&tilt=${tilt}&azim=${azim}&timezone=UTC`;
}

export function timezoneUrl({ lat, lng }) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&timezone=auto&forecast_days=1`;
}

const num = (v) => (v === null || v === undefined ? NaN : Number(v));

/** Mittelwert je mdh (NaN wird ignoriert wie pandas mean). records: [{ms, vals:[...]}] */
function meanByMdh(records, nCols, tz, dropFeb29) {
  const acc = new Map();
  for (const { ms, vals } of records) {
    const k = mdhKey(localParts(ms, tz));
    if (dropFeb29 && k.startsWith('02-29')) continue;
    let a = acc.get(k);
    if (!a) { a = { s: new Array(nCols).fill(0), n: new Array(nCols).fill(0) }; acc.set(k, a); }
    for (let j = 0; j < nCols; j++) {
      const v = vals[j];
      if (!Number.isNaN(v)) { a.s[j] += v; a.n[j] += 1; }
    }
  }
  const out = new Map();
  for (const [k, a] of acc) out.set(k, a.s.map((s, j) => (a.n[j] ? s / a.n[j] : NaN)));
  return out;
}

/** "20160101:0010" (UTC) → ms, auf volle Stunde abgerundet. */
function parsePvgisTime(s) {
  const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8), H = +s.slice(9, 11);
  return Date.UTC(y, m - 1, d, H);
}

/**
 * Reine Aufbereitung (ohne Netzwerk), damit sie testbar ist.
 * pvgis: {year: json}, om: {year: json}. Gibt {time:[ms], tz, cols:{...}} zurück.
 */
export function buildWeather(Y, tz, pvgis, om) {
  const dropFeb29 = !isLeap(Y);
  const time = hourlyCalendar(Y, tz);
  const keys = time.map((ms) => mdhKey(localParts(ms, tz)));
  const cols = {};

  const recP = [];
  for (const y of pvgisYears(Y)) {
    const hourly = pvgis[y]?.outputs?.hourly;
    if (!hourly) throw new Error(`PVGIS Antwort für ${y} enthält keine 'outputs.hourly' Struktur.`);
    for (const r of hourly) recP.push({ ms: parsePvgisTime(r.time), vals: [num(r.T2m), num(r['G(i)'])] });
  }
  const mP = meanByMdh(recP, 2, tz, dropFeb29);
  COLS_PVGIS.forEach((c, j) => { cols[c] = keys.map((k) => (mP.has(k) ? mP.get(k)[j] : NaN)); });

  const recO = [];
  for (const y of openMeteoYears(Y)) {
    const h = om[y]?.hourly;
    if (!h) throw new Error(`Open-Meteo Antwort für ${y} enthält kein 'hourly' Feld.`);
    for (let i = 0; i < h.time.length; i++) {
      recO.push({
        ms: Date.parse(h.time[i] + 'Z'),
        vals: [num(h.temperature_2m[i]), num(h.soil_temperature_100_to_255cm[i]), num(h.shortwave_radiation[i]), num(h.global_tilted_irradiance[i])],
      });
    }
  }
  const mO = meanByMdh(recO, 4, tz, dropFeb29);
  COLS_OM.forEach((c, j) => { cols[c] = keys.map((k) => (mO.has(k) ? mO.get(k)[j] : NaN)); });

  return { time, tz, cols };
}

async function getJson(fetchFn, url, what) {
  const r = await fetchFn(url);
  if (!r.ok) throw new Error(`${what} API-Abfrage fehlgeschlagen (HTTP ${r.status})`);
  return r.json();
}

/** Lädt alle Wetterdaten. opts: {year, fetch, pvgisBase} */
export async function getWeather(p, opts = {}) {
  const { lat, lng } = p;
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) throw new Error(`Ungültige Koordinaten: lat=${lat}, lng=${lng}`);
  const f = opts.fetch || fetch;
  const Y = opts.year ?? new Date().getFullYear();

  let tz = 'Europe/Vienna';
  try { tz = (await getJson(f, timezoneUrl(p), 'Zeitzone')).timezone || tz; } catch (e) { /* Fallback wie Python */ }

  const [pv, om] = await Promise.all([
    Promise.all(pvgisYears(Y).map((y) => getJson(f, pvgisUrl(p, y, opts.pvgisBase), `PVGIS ${y}`))),
    Promise.all(openMeteoYears(Y).map((y) => getJson(f, openMeteoUrl(p, y), `Open-Meteo ${y}`))),
  ]);
  const pvgis = Object.fromEntries(pvgisYears(Y).map((y, i) => [y, pv[i]]));
  const omj = Object.fromEntries(openMeteoYears(Y).map((y, i) => [y, om[i]]));
  return buildWeather(Y, tz, pvgis, omj);
}
