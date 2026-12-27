// Port von weather.py: PVGIS + Open-Meteo für ein Referenzjahr, abgebildet auf das Simulationsjahr pro "MM-DD HH:MM".
// PV rechnet mit PVGIS, Open-Meteo dient als Wettervergleich (+ Temperatur/Boden für die WP).
import { hourlyCalendar, localParts, mdhKey, isLeap } from './time.js';
import { cachedFetch } from './wcache.js';
import { cosIncidence } from './solar.js';

// GTI = Summe der Komponenten direkt, diffus, reflektiert (für die Reflexionsverluste, pv.js)
export const COLS_PVGIS = ['T_2m_pvgis [°C]', 'GTI [W/m²]', 'Gb_i [W/m²]', 'Gd_i [W/m²]', 'Gr_i [W/m²]'];
export const COLS_OM = ['T_2m [°C]', 'T_soil_100to255cm [°C]', 'GHI [W/m²]', 'GTI_openmeteo [W/m²]'];

/** Referenzjahr für alle Wetterdaten (PVGIS-SARAH3 reicht bis 2023). */
export const REF_YEAR = 2023;
/** Simulationsjahr (Wochentage, Feiertage, Sommerzeit) fest = Wetterjahr, unabhängig vom heutigen Datum (wie weather.py). */
export const SIM_YEAR = REF_YEAR;
export const pvgisYears = () => [REF_YEAR];
export const openMeteoYears = () => [REF_YEAR];

/** Azimut als Abweichung von Süd auf -180..180 normieren (0 = Süd, -90 = Ost, 90 = West, ±180 = Nord). */
export const normAzim = (a) => ((((Number(a) + 180) % 360) + 360) % 360) - 180;

/** Datenminimierung: Koordinaten gerundet an die Wetterdienste (wie weather.py).
 * Open-Meteo sieht die IP-Adresse → 0,01° ≈ 1 km (feiner als das ERA5-Raster von 9–25 km).
 * PVGIS läuft ohne IP über unseren Worker → 0,001° ≈ 100 m, weil der Geländehorizont vom genauen Ort abhängt.
 * Gleichzeitig die Toleranz des Wetter-Caches: Innerhalb dieser Raster gilt ein Standort als gleich. */
export const roundOM = (x) => Math.round(Number(x) * 100) / 100;
export const roundPV = (x) => Math.round(Number(x) * 1000) / 1000;

/** PVGIS läuft über die eigene Worker-Route (CORS + Cache). */
export function pvgisUrl({ lat, lng, tilt, azim }, year, base = '/api/pvgis') {
  const q = new URLSearchParams({ lat: roundPV(lat), lon: roundPV(lng), year, angle: tilt, aspect: normAzim(azim), components: 1 });
  return `${base}?${q}`;
}

export function openMeteoUrl({ lat, lng, tilt, azim }, year) {
  return 'https://archive-api.open-meteo.com/v1/archive'
    + `?latitude=${roundOM(lat)}&longitude=${roundOM(lng)}`
    + `&start_date=${year}-01-01&end_date=${year}-12-31`
    + '&hourly=temperature_2m,soil_temperature_100_to_255cm,shortwave_radiation,global_tilted_irradiance'
    + `&tilt=${tilt}&azimuth=${normAzim(azim)}&timezone=UTC`;
}

/** Direkt- und Diffusstrahlung für die Ersatzrechnung (nur bei PVGIS-Ausfall abgefragt). */
export function openMeteoRadUrl({ lat, lng }, year) {
  return 'https://archive-api.open-meteo.com/v1/archive'
    + `?latitude=${roundOM(lat)}&longitude=${roundOM(lng)}`
    + `&start_date=${year}-01-01&end_date=${year}-12-31`
    + '&hourly=direct_normal_irradiance,diffuse_radiation&timezone=UTC';
}

const ALBEDO = 0.2;          // Bodenreflexion (wie PVGIS)
const COS_Z_MIN = 0.0872;    // Sonnenhöhe ≥ 5°: darunter keine zirkumsolare Umrechnung (Rb wird sonst beliebig groß)
/**
 * Ersatz bei PVGIS-Ausfall (Port von weather.py openmeteo_as_pvgis): Einstrahlung auf die Modulebene aus Open-Meteo (ERA5)
 * nach Hay-Davies, im Format der PVGIS-Antwort. Sonnenstand zur Stundenmitte, ohne Geländehorizont.
 */
export function openMeteoAsPvgis({ lat, lng, tilt, azim }, om, rad) {
  const h = om?.hourly, q = rad?.hourly;
  if (!h || !q) throw new Error("Open-Meteo Antwort enthält kein 'hourly' Feld.");
  const n = h.time.length, az = normAzim(azim), cosB = Math.cos(tilt * Math.PI / 180);
  const sky = (1.0 + cosB) / 2.0, ground = ALBEDO * (1.0 - cosB) / 2.0;
  // Mittel der Vorstunde → auf den Stundenbeginn umlegen (wie buildWeather)
  const next = (arr, i) => (i + 1 < n ? num(arr[i + 1]) : 0.0);
  const hourly = h.time.map((t, i) => {
    const ms = Date.parse(t + 'Z'), mid = ms + 1800000;
    const dni = next(q.direct_normal_irradiance, i), dhi = next(q.diffuse_radiation, i), ghi = next(h.shortwave_radiation, i);
    const ct = Math.max(cosIncidence(mid, lat, lng, tilt, az), 0.0), cz = cosIncidence(mid, lat, lng, 0.0, 0.0);
    const doy = Math.floor((ms - Date.UTC(new Date(ms).getUTCFullYear(), 0, 1)) / 86400000) + 1;
    const I0 = 1361.0 * (1.0 + 0.033 * Math.cos(2.0 * Math.PI * doy / 365.0));
    const high = cz >= COS_Z_MIN, A = high ? Math.min(dni / I0, 1.0) : 0.0, Rb = high ? ct / cz : 0.0;
    return {
      time: `${t.slice(0, 10).replaceAll('-', '')}:${t.slice(11, 13)}10`, T2m: num(h.temperature_2m[i]),
      'Gb(i)': dni * ct, 'Gd(i)': dhi * (A * Rb + (1.0 - A) * sky), 'Gr(i)': ghi * ground,
    };
  });
  return { source: 'openmeteo', outputs: { hourly } };
}

export function timezoneUrl({ lat, lng }) {
  return `https://api.open-meteo.com/v1/forecast?latitude=${roundOM(lat)}&longitude=${roundOM(lng)}&timezone=auto&forecast_days=1`;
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
  // Referenzjahr ist kein Schaltjahr: 29.02. bekommt die Werte vom 28.02.
  const keys = time.map((ms) => mdhKey(localParts(ms, tz)).replace(/^02-29/, '02-28'));
  const cols = {};

  const recP = [];
  for (const y of pvgisYears(Y)) {
    const hourly = pvgis[y]?.outputs?.hourly;
    if (!hourly) throw new Error(`PVGIS Antwort für ${y} enthält keine 'outputs.hourly' Struktur.`);
    for (const r of hourly) {
      const gb = num(r['Gb(i)']), gd = num(r['Gd(i)']), gr = num(r['Gr(i)']);
      recP.push({ ms: parsePvgisTime(r.time), vals: [num(r.T2m), gb + gd + gr, gb, gd, gr] });
    }
  }
  const mP = meanByMdh(recP, COLS_PVGIS.length, tz, dropFeb29);
  COLS_PVGIS.forEach((c, j) => { cols[c] = keys.map((k) => (mP.has(k) ? mP.get(k)[j] : NaN)); });

  const recO = [];
  for (const y of openMeteoYears(Y)) {
    const h = om[y]?.hourly;
    if (!h) throw new Error(`Open-Meteo Antwort für ${y} enthält kein 'hourly' Feld.`);
    // Open-Meteo-Strahlung ist der Mittelwert der VORHERIGEN Stunde (Stempel = Ende) → auf den Stundenbeginn umlegen.
    const n = h.time.length, next = (arr, i) => (i + 1 < n ? num(arr[i + 1]) : 0.0); // letzte Stunde (Nacht) = 0
    for (let i = 0; i < n; i++) {
      recO.push({
        ms: Date.parse(h.time[i] + 'Z'),
        vals: [num(h.temperature_2m[i]), num(h.soil_temperature_100_to_255cm[i]), next(h.shortwave_radiation, i), next(h.global_tilted_irradiance, i)],
      });
    }
  }
  const mO = meanByMdh(recO, 4, tz, dropFeb29);
  COLS_OM.forEach((c, j) => { cols[c] = keys.map((k) => (mO.has(k) ? mO.get(k)[j] : NaN)); });

  // Einzelne Lücken (fehlende Stunden, DST-Sprung) linear füllen wie pandas interpolate(limit_direction='both')
  for (const c of Object.keys(cols)) cols[c] = fillLinear(cols[c]);
  // pvSource: 'pvgis' oder 'openmeteo' (Ersatz bei PVGIS-Ausfall), für den Hinweis in der Oberfläche
  return { time, tz, cols, pvSource: pvgisYears(Y).some((y) => pvgis[y].source === 'openmeteo') ? 'openmeteo' : 'pvgis' };
}

function fillLinear(a) {
  const idx = [];
  a.forEach((v, i) => { if (!Number.isNaN(v)) idx.push(i); });
  if (!idx.length || idx.length === a.length) return a;
  const out = a.slice();
  for (let i = 0; i < idx[0]; i++) out[i] = a[idx[0]];
  for (let i = idx[idx.length - 1] + 1; i < a.length; i++) out[i] = a[idx[idx.length - 1]];
  for (let k = 0; k + 1 < idx.length; k++) {
    const i0 = idx[k], i1 = idx[k + 1];
    for (let i = i0 + 1; i < i1; i++) out[i] = a[i0] + (a[i1] - a[i0]) * (i - i0) / (i1 - i0);
  }
  return out;
}

/** Wetterdienst antwortet nicht oder nicht mit Daten (Ausfall, Wartungsseite). Die Oberfläche erkennt den Fall am code. */
function serviceDown(what) {
  const e = new Error(`${what}: Der Wetterdienst ist derzeit nicht erreichbar.`);
  e.code = what.startsWith('PVGIS') ? 'PVGIS_DOWN' : 'WEATHER_DOWN';
  return e;
}

async function getJson(fetchFn, url, what) {
  let r;
  try { r = await fetchFn(url); } catch (e) { throw serviceDown(what); }
  if (r.status >= 500 && r.status !== 502) throw serviceDown(what); // 502 = Worker meldet abgelehnte PVGIS-Abfrage
  if (!r.ok) throw new Error(`${what} API-Abfrage fehlgeschlagen (HTTP ${r.status})`);
  try { return await r.json(); } catch (e) { throw serviceDown(what); }
}

/** Lädt die Rohantworten (Zeitzone, PVGIS, Open-Meteo) ohne Aufbereitung. opts: {year, fetch, pvgisBase} */
export async function loadWeatherRaw(p, opts = {}) {
  const { lat, lng } = p;
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180)) throw new Error(`Ungültige Koordinaten: lat=${lat}, lng=${lng}`);
  const f = opts.fetch || cachedFetch(); // Browser: einmal laden, danach aus dem Cache
  const Y = opts.year ?? SIM_YEAR;

  let tz = 'Europe/Vienna';
  try { tz = (await getJson(f, timezoneUrl(p), 'Zeitzone')).timezone || tz; } catch (e) { /* Fallback wie Python */ }

  const down = (e) => { if (e.code === 'PVGIS_DOWN') return null; throw e; }; // Ausfall → Ersatz, andere Fehler melden
  const [pv, om] = await Promise.all([
    Promise.all(pvgisYears(Y).map((y) => getJson(f, pvgisUrl(p, y, opts.pvgisBase), `PVGIS ${y}`).catch(down))),
    Promise.all(openMeteoYears(Y).map((y) => getJson(f, openMeteoUrl(p, y), `Open-Meteo ${y}`))),
  ]);
  await Promise.all(pvgisYears(Y).map(async (y, i) => {
    if (!pv[i]) pv[i] = openMeteoAsPvgis(p, om[openMeteoYears(Y).indexOf(y)], await getJson(f, openMeteoRadUrl(p, y), `Open-Meteo ${y}`));
  }));
  const pvgis = Object.fromEntries(pvgisYears(Y).map((y, i) => [y, pv[i]]));
  const omj = Object.fromEntries(openMeteoYears(Y).map((y, i) => [y, om[i]]));
  return { Y, tz, pvgis, om: omj };
}

/** Lädt alle Wetterdaten. opts: {year, fetch, pvgisBase} */
export async function getWeather(p, opts = {}) {
  const { Y, tz, pvgis, om } = await loadWeatherRaw(p, opts);
  return buildWeather(Y, tz, pvgis, om);
}
