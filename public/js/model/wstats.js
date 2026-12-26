// Wetteransicht: Beschreibung der Größen, Mittelwerte (Stunde/Tag/Woche/Monat/Jahr) und Plausibilitätsprüfung.
// Rein, ohne Netzwerk und DOM, damit testbar. Verändert das Modell nicht.
import { localParts, pad2 } from './time.js';

/** Alle Wettergrößen, die das Modell nutzt. key = Spaltenname aus weather.js. */
export const VARS = [
  {
    key: 'T_2m [°C]', name: 'Lufttemperatur 2 m (Open-Meteo)', unit: '°C', kind: 'T', color: '#2B8FB3',
    src: 'Open-Meteo Historical Weather API (archive-api.open-meteo.com), Parameter temperature_2m',
    data: 'Reanalyse ERA5 / ERA5-Land (ECMWF, Copernicus), Raster ca. 9–25 km',
    time: 'Momentanwert zur vollen Stunde',
    what: 'Außenlufttemperatur 2 m über Grund. Bestimmt Wärmeverlust, Heiz-/Kühlgrenze und bei der Luft/Wasser-Wärmepumpe Leistung und COP.',
    use: 'Heizlast, Raumtemperatur, Wärmepumpe (Quelle Luft)', range: [-40, 45],
  },
  {
    key: 'T_2m_pvgis [°C]', name: 'Lufttemperatur 2 m (PVGIS)', unit: '°C', kind: 'T', color: '#C8553D',
    src: 'PVGIS 5.3 seriescalc (JRC, EU-Kommission), Feld T2m, über /api/pvgis',
    data: 'ERA5-Reanalyse, von PVGIS mitgeliefert',
    time: 'Stundenwert, Stempel HH:10 UTC',
    what: 'Außenlufttemperatur aus demselben PVGIS-Datensatz wie die Einstrahlung. Daraus folgt die Modultemperatur.',
    use: 'PV: Modultemperatur und Temperaturverlust', range: [-40, 45],
  },
  {
    key: 'T_soil_100to255cm [°C]', name: 'Bodentemperatur 1,00–2,55 m', unit: '°C', kind: 'T', color: '#7A5C3E',
    src: 'Open-Meteo Historical Weather API, Parameter soil_temperature_100_to_255cm',
    data: 'Reanalyse ERA5 / ERA5-Land, Bodenschicht 4',
    time: 'Momentanwert zur vollen Stunde',
    what: 'Mittlere Temperatur der Bodenschicht 1,00 bis 2,55 m. Ändert sich nur langsam über das Jahr. Näherung für die Quelltemperatur eines Flächenkollektors (ca. 1,5 m tief).',
    use: 'Wärmepumpe (Quelle Erdreich/Sole)', range: [-5, 30],
  },
  {
    key: 'GTI [W/m²]', name: 'Einstrahlung Modulebene (PVGIS)', unit: 'W/m²', kind: 'G', color: '#FF6F00',
    src: 'PVGIS 5.3 seriescalc, G(i) = Gb(i) + Gd(i) + Gr(i), mit Neigung (angle), Ausrichtung (aspect) und Geländehorizont',
    data: 'PVGIS-SARAH3 (Satellit, EUMETSAT CM SAF), Jahr 2023',
    time: 'Momentanwert zur Satellitenzeit (HH:10 UTC), als Stundenmittel HH:00–HH:59 verwendet',
    what: 'Globalstrahlung (direkt + diffus + reflektiert) auf die geneigte Modulfläche. Die wichtigste Größe für den PV-Ertrag.',
    use: 'PV-Ertrag (Berechnung)', range: [0, 1400],
  },
  {
    key: 'GTI_openmeteo [W/m²]', name: 'Einstrahlung Modulebene (Open-Meteo)', unit: 'W/m²', kind: 'G', color: '#7B61A8',
    src: 'Open-Meteo Historical Weather API, Parameter global_tilted_irradiance mit tilt und azimuth',
    data: 'Reanalyse ERA5, Umrechnung auf die Modulebene durch Open-Meteo',
    time: 'Mittel der Vorstunde, auf den Stundenbeginn verschoben',
    what: 'Gleiche Größe wie oben aus einer zweiten, unabhängigen Quelle. Dient nur zum Vergleich.',
    use: 'Nur Vergleich, nicht in der Rechnung', range: [0, 1400],
  },
  {
    key: 'GHI [W/m²]', name: 'Globalstrahlung horizontal', unit: 'W/m²', kind: 'G', color: '#E0A100',
    src: 'Open-Meteo Historical Weather API, Parameter shortwave_radiation',
    data: 'Reanalyse ERA5',
    time: 'Mittel der Vorstunde, auf den Stundenbeginn verschoben',
    what: 'Sonnenstrahlung auf eine waagrechte Fläche. Üblicher Kennwert für Standortvergleiche (Österreich ca. 1.100–1.350 kWh/m² im Jahr).',
    use: 'Nur Anzeige und Vergleich', range: [0, 1200],
  },
];

/** Beschreibung passend zur Quelle: Bei PVGIS-Ausfall kommen Einstrahlung und Modultemperatur ersatzweise aus Open-Meteo. */
export const varsFor = (weather) => (weather?.pvSource !== 'openmeteo' ? VARS : VARS.map((v) => {
  if (v.key === 'GTI [W/m²]') return { ...v, name: 'Einstrahlung Modulebene (Ersatz)', src: 'Open-Meteo Historical Weather API, Parameter direct_normal_irradiance, diffuse_radiation, shortwave_radiation', data: 'Reanalyse ERA5, Umrechnung auf die Modulebene nach Hay-Davies, ohne Geländehorizont', time: 'Mittel der Vorstunde, auf den Stundenbeginn verschoben' };
  if (v.key === 'T_2m_pvgis [°C]') return { ...v, name: 'Lufttemperatur 2 m (Ersatz)', src: 'Open-Meteo Historical Weather API, Parameter temperature_2m', data: 'Reanalyse ERA5 / ERA5-Land', time: 'Momentanwert zur vollen Stunde', what: 'Gleiche Werte wie Open-Meteo, weil PVGIS nicht erreichbar ist. Daraus folgt die Modultemperatur.' };
  return v;
}));

export const RES = { h: 'Stunde', d: 'Tag', w: 'Woche', m: 'Monat' };

/** ISO-Kalenderwoche eines Datums → {wy, w, monday:'YYYY-MM-DD'} */
export function isoWeek(y, m, d) {
  const t = Date.UTC(y, m - 1, d), wd = (new Date(t).getUTCDay() + 6) % 7, thu = new Date(t + (3 - wd) * 864e5);
  const wy = thu.getUTCFullYear(), w = 1 + Math.floor((thu - Date.UTC(wy, 0, 1)) / (7 * 864e5));
  const mo = new Date(t - wd * 864e5);
  return { wy, w, monday: `${mo.getUTCFullYear()}-${pad2(mo.getUTCMonth() + 1)}-${pad2(mo.getUTCDate())}` };
}

/** Gruppenschlüssel und Beschriftung je Auflösung. */
function groupOf(p, res) {
  const date = `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
  if (res === 'd') return { k: date, x: date, label: `${pad2(p.day)}.${pad2(p.month)}.${p.year}` };
  if (res === 'm') return { k: `${p.year}-${pad2(p.month)}`, x: `${p.year}-${pad2(p.month)}-15`, label: `${pad2(p.month)}/${p.year}` };
  const iw = isoWeek(p.year, p.month, p.day);
  return { k: `${iw.wy}-W${pad2(iw.w)}`, x: iw.monday, label: `KW ${iw.w}/${iw.wy}` };
}

/**
 * Mittelwerte je Auflösung. weather: {time:[ms], tz, cols}. res: 'h'|'d'|'w'|'m'.
 * Rückgabe: {x:[ISO-String lokal], label:[...], n:[Stunden je Gruppe], cols:{key:[Mittel]}}
 */
export function aggregate(weather, res, keys = VARS.map((v) => v.key)) {
  const { time, tz, cols } = weather;
  if (res === 'h') {
    const x = [], label = [];
    for (const ms of time) {
      const p = localParts(ms, tz), s = `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:00`;
      x.push(s); label.push(s);
    }
    return { x, label, n: time.map(() => 1), cols: Object.fromEntries(keys.map((k) => [k, cols[k].slice()])) };
  }
  const idx = new Map(), out = { x: [], label: [], n: [], cols: Object.fromEntries(keys.map((k) => [k, []])) }, sums = [];
  time.forEach((ms, i) => {
    const g = groupOf(localParts(ms, tz), res);
    let j = idx.get(g.k);
    if (j === undefined) {
      j = out.x.length; idx.set(g.k, j); out.x.push(g.x); out.label.push(g.label); out.n.push(0);
      sums.push(Object.fromEntries(keys.map((k) => [k, [0, 0]])));
    }
    out.n[j]++;
    for (const k of keys) { const v = cols[k][i]; if (Number.isFinite(v)) { sums[j][k][0] += v; sums[j][k][1]++; } }
  });
  for (const k of keys) out.cols[k] = sums.map((s) => (s[k][1] ? s[k][0] / s[k][1] : NaN));
  return out;
}

/** Jahreskennwerte je Größe: Mittel, Min, Max, bei Strahlung Jahressumme in kWh/m². */
export function annualStats(weather, keys = VARS.map((v) => v.key)) {
  const r = {};
  for (const k of keys) {
    const a = weather.cols[k].filter(Number.isFinite);
    const sum = a.reduce((s, v) => s + v, 0);
    r[k] = { mean: a.length ? sum / a.length : NaN, min: Math.min(...a), max: Math.max(...a), n: a.length, kwh: sum / 1000 };
  }
  return r;
}

/** Stunde (lokal) mit dem höchsten mittleren Wert im Tagesgang. */
export function peakHour(weather, key) {
  const s = new Array(24).fill(0), n = new Array(24).fill(0);
  weather.time.forEach((ms, i) => { const h = localParts(ms, weather.tz).hour, v = weather.cols[key][i]; if (Number.isFinite(v)) { s[h] += v; n[h]++; } });
  const m = s.map((v, h) => (n[h] ? v / n[h] : -Infinity));
  return m.indexOf(Math.max(...m));
}

const isNum = (v) => v !== null && v !== undefined && Number.isFinite(Number(v));
const fmtN = (v, d = 1) => (Number.isFinite(v) ? v.toLocaleString('de-AT', { maximumFractionDigits: d, minimumFractionDigits: d }) : '–');

function stepsNot1h(ms) {
  let bad = 0;
  for (let i = 1; i < ms.length; i++) if (ms[i] - ms[i - 1] !== 3600e3) bad++;
  return bad;
}
function corr(a, b) {
  const n = a.length, ma = a.reduce((s, v) => s + v, 0) / n, mb = b.reduce((s, v) => s + v, 0) / n;
  let sab = 0, sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; sa += da * da; sb += db * db; }
  return sab / Math.sqrt(sa * sb);
}

/**
 * Prüfungen auf Rohdaten (raw: {Y, tz, pvgis, om} aus loadWeatherRaw) und aufbereiteten Daten (weather aus buildWeather).
 * Status: 'ok' | 'warn' | 'err'. Rückgabe: [{group, name, value, status, note}]
 */
export function checks(raw, weather, year) {
  const out = [], add = (group, name, value, status, note) => out.push({ group, name, value, status, note });
  const expH = (((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 366 : 365) * 24;

  // --- PVGIS ---
  const sub = raw.pvgis[year]?.source === 'openmeteo', ph = sub ? [] : raw.pvgis[year]?.outputs?.hourly || [];
  if (sub) add('PVGIS', 'Erreichbarkeit', 'nicht erreichbar', 'warn', 'Einstrahlung ersatzweise aus Open-Meteo berechnet. Vergleiche zwischen den Quellen entfallen.');
  else add('PVGIS', 'Stunden geliefert', `${ph.length} von ${expH}`, ph.length === expH ? 'ok' : 'err', 'Ein volles Jahr in UTC.');
  if (ph.length) {
    add('PVGIS', 'Zeitraum (UTC)', `${ph[0].time} … ${ph[ph.length - 1].time}`, ph[0].time.startsWith(`${year}0101`) && ph[ph.length - 1].time.startsWith(`${year}1231`) ? 'ok' : 'err', 'Erster und letzter Zeitstempel.');
    const ms = ph.map((r) => Date.UTC(+r.time.slice(0, 4), +r.time.slice(4, 6) - 1, +r.time.slice(6, 8), +r.time.slice(9, 11), +r.time.slice(11, 13)));
    const gaps = stepsNot1h(ms);
    add('PVGIS', 'Zeitschritte ≠ 1 h', String(gaps), gaps ? 'err' : 'ok', 'Lücken oder doppelte Stunden.');
    const gi = (r) => Number(r['Gb(i)']) + Number(r['Gd(i)']) + Number(r['Gr(i)']); // Komponenten (components=1)
    const nul = ph.filter((r) => !isNum(gi(r)) || !isNum(r.T2m)).length;
    add('PVGIS', 'Fehlende Werte G(i), T2m', String(nul), nul ? 'err' : 'ok', 'Leere oder ungültige Felder.');
    const rec = ph.filter((r) => Number(r.Int) === 1).length;
    add('PVGIS', 'Rekonstruierte Stunden (Int = 1)', String(rec), rec > expH * 0.02 ? 'warn' : 'ok', 'Von PVGIS aufgefüllte Satellitenlücken. Unter 2 % unkritisch.');
    const night = ph.filter((r) => Number(r.H_sun) <= 0 && gi(r) > 20).length;
    add('PVGIS', 'Einstrahlung bei Sonne unter Horizont', String(night), night ? 'warn' : 'ok', 'G(i) > 20 W/m² bei Sonnenhöhe ≤ 0°. Sollte 0 sein (Dämmerung ausgenommen).');
  }

  // --- Open-Meteo ---
  const om = raw.om[year] || {}, h = om.hourly || {}, t = h.time || [];
  add('Open-Meteo', 'Stunden geliefert', `${t.length} von ${expH}`, t.length === expH ? 'ok' : 'err', 'Ein volles Jahr in UTC.');
  if (t.length) {
    add('Open-Meteo', 'Zeitraum (UTC)', `${t[0]} … ${t[t.length - 1]}`, t[0] === `${year}-01-01T00:00` && t[t.length - 1] === `${year}-12-31T23:00` ? 'ok' : 'err', 'Erster und letzter Zeitstempel.');
    const gaps = stepsNot1h(t.map((s) => Date.parse(s + 'Z')));
    add('Open-Meteo', 'Zeitschritte ≠ 1 h', String(gaps), gaps ? 'err' : 'ok', 'Lücken oder doppelte Stunden.');
  }
  if (om.timezone !== undefined) add('Open-Meteo', 'Zeitzone der Antwort', `${om.timezone} (${(om.utc_offset_seconds ?? 0) / 3600} h)`, om.timezone === 'GMT' || om.timezone === 'UTC' ? 'ok' : 'err', 'Abfrage in UTC, Umrechnung auf Ortszeit danach.');
  const U = om.hourly_units;
  if (U) {
    const exp = { temperature_2m: '°C', soil_temperature_100_to_255cm: '°C', shortwave_radiation: 'W/m²', global_tilted_irradiance: 'W/m²' };
    const bad = Object.entries(exp).filter(([k, u]) => U[k] !== u).map(([k]) => `${k}=${U[k]}`);
    add('Open-Meteo', 'Einheiten', bad.length ? bad.join(', ') : '°C, °C, W/m², W/m²', bad.length ? 'err' : 'ok', 'Wie vom Modell erwartet.');
  }
  for (const [p, name] of [['temperature_2m', 'Lufttemperatur'], ['soil_temperature_100_to_255cm', 'Bodentemperatur'], ['shortwave_radiation', 'GHI'], ['global_tilted_irradiance', 'GTI']]) {
    const a = h[p] || [], nul = a.filter((v) => !isNum(v)).length;
    add('Open-Meteo', `Fehlende Werte ${name}`, String(nul), nul ? (nul > 24 ? 'err' : 'warn') : 'ok', nul ? 'Werden linear aufgefüllt.' : 'Keine Lücken.');
  }

  // --- Aufbereitete Stundenreihe (wie im Modell) ---
  const st = annualStats(weather);
  for (const v of varsFor(weather)) {
    const s = st[v.key], okR = s.min >= v.range[0] && s.max <= v.range[1];
    add('Plausibilität', `${v.name}: Min / Max`, `${fmtN(s.min)} / ${fmtN(s.max)} ${v.unit}`, okR ? 'ok' : 'warn', `Erwarteter Bereich ${v.range[0]} bis ${v.range[1]} ${v.unit}.`);
  }
  const g = st['GHI [W/m²]'].kwh;
  add('Plausibilität', 'Globalstrahlung horizontal, Jahressumme', `${fmtN(g, 0)} kWh/m²`, g >= 900 && g <= 1600 ? 'ok' : 'warn', 'Österreich typisch 1.100–1.350 kWh/m², Mitteleuropa 900–1.600.');
  const ta = st['T_2m [°C]'].mean;
  add('Plausibilität', 'Lufttemperatur, Jahresmittel', `${fmtN(ta)} °C`, ta >= -2 && ta <= 16 ? 'ok' : 'warn', 'Österreich: Tallagen 9–12 °C (2023 warmes Jahr), Gebirge tiefer.');

  if (sub) return out; // nur eine Quelle, kein Vergleich möglich

  // Zeitbezug: Tagesgang-Maximum der Strahlung sollte um den Sonnenmittag liegen und in beiden Quellen gleich sein.
  const pk = { p: peakHour(weather, 'GTI [W/m²]'), o: peakHour(weather, 'GTI_openmeteo [W/m²]'), g: peakHour(weather, 'GHI [W/m²]') };
  add('Zeitbezug', 'Stunde mit höchster Einstrahlung (Ortszeit, Jahresmittel)', `PVGIS ${pk.p} Uhr, Open-Meteo ${pk.o} Uhr, GHI ${pk.g} Uhr`,
    Math.abs(pk.p - pk.o) <= 1 && Math.abs(pk.g - pk.o) <= 2 ? 'ok' : 'err', 'Stundenbeginn. Gleiche Stunde in beiden Quellen = kein Zeitversatz. Süddach: 11–12 Uhr (Sommerzeit verschiebt um +1 h).');

  // Quervergleich der beiden Quellen
  const a = weather.cols['T_2m [°C]'], b = weather.cols['T_2m_pvgis [°C]'];
  let d = 0, q = 0; for (let i = 0; i < a.length; i++) { d += a[i] - b[i]; q += (a[i] - b[i]) ** 2; }
  const md = d / a.length, rmse = Math.sqrt(q / a.length), r = corr(a, b);
  add('Vergleich', 'Lufttemperatur Open-Meteo − PVGIS', `Mittel ${fmtN(md)} K, RMSE ${fmtN(rmse)} K, r = ${fmtN(r, 3)}`,
    Math.abs(md) <= 1.5 && r >= 0.95 ? 'ok' : 'warn', 'Beide aus ERA5, aber anderes Raster und Höhenkorrektur. Erwartet: |Mittel| < 1,5 K, r > 0,95.');
  const dev = st['GTI_openmeteo [W/m²]'].kwh / st['GTI [W/m²]'].kwh * 100 - 100;
  add('Vergleich', 'Einstrahlung Modulebene Open-Meteo ggü. PVGIS', `${dev >= 0 ? '+' : ''}${fmtN(dev)} %`, Math.abs(dev) <= 15 ? 'ok' : 'warn', 'Satellit (PVGIS) gegen Reanalyse (ERA5). Bis ±15 % üblich, bei steilen oder Nordflächen mehr.');
  return out;
}

/** CSV (Semikolon, Dezimalkomma) für Excel in Österreich. */
export function toCsv(agg, res, vars = VARS) {
  const head = [RES[res] === 'Stunde' ? 'Zeit (Ortszeit)' : RES[res], 'Stunden', ...vars.map((v) => `${v.name} [${v.unit}]`)];
  const rows = agg.label.map((l, i) => [l, agg.n[i], ...vars.map((v) => {
    const x = agg.cols[v.key][i]; return Number.isFinite(x) ? x.toFixed(2).replace('.', ',') : '';
  })]);
  return [head, ...rows].map((r) => r.join(';')).join('\r\n');
}
