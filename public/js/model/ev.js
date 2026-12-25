// Port von EV.py: stündlicher Ladestrom des E-Autos an der Wallbox. Annahmen und Quellen siehe EV.py.
import { BATTERIES } from './db.js';
import { holidaysAT } from './holidays.js';
import { localParts, dateKey, weekdayOf } from './time.js';

const LOSS_FIX_W = 240.0, LOSS_VAR = 0.042, P_MIN_W = 1400.0;
const SOC_TARGET = 0.8, SOC_EMPTY = 0.1, SOC_RESERVE = 0.3;
const WINTER_PER_K = 0.0125, T_REF = 20.0, NIGHT = [22, 6];
// Abwesenheit [Abfahrt, Rückkehr) in Ortszeit: Wochentag, Wochenende/Feiertag
export const AWAY = { commute: [[7, 17], [10, 14]], home: [[9, 11], [10, 14]] };
const LOADS = ['W_H25 [Wh]', 'W_heat_HP [Wh]', 'W_heat_HR [Wh]', 'W_DHW [Wh]', 'W_cp [Wh]', 'W_cool [Wh]'];
const NAMES = ['W_EV [Wh]', 'W_EV_ref [Wh]', 'W_EV_solar [Wh]', 'E_EV_drive [Wh]', 'E_EV_ext [Wh]', 'EV_SoC [Wh]', 'EVFlow (=0)'];

/** Kalender je Stunde (Tagindex, Ortsstunde), je Tag Abwesenheit und Wintergewicht. Für die Matrix wiederverwendbar. */
export function evPlan(df, profile, year) {
  const hol = holidaysAT(year), T = df.cols['T_2m [°C]'];
  const hours = [], idx = [], away = [], tsum = [], tn = [];
  let last = null;
  df.time.forEach((ms, i) => {
    const p = localParts(ms, df.tz), k = dateKey(p);
    if (k !== last) {
      last = k;
      const free = hol.has(k) || weekdayOf(p.year, p.month, p.day) >= 5;
      away.push(AWAY[profile][free ? 1 : 0]);
      tsum.push(0); tn.push(0);
    }
    const d = away.length - 1, x = T[i];
    if (x !== null && x !== undefined && !Number.isNaN(x)) { tsum[d] += x; tn[d]++; }
    hours.push(p.hour); idx.push(d);
  });
  const w = tsum.map((s, d) => (tn[d] ? 1 + WINTER_PER_K * Math.max(0, T_REF - s / tn[d]) : 1));
  return { hours, idx, away, w };
}

/** Laden mit Leistung p [W] bis höchstens room [Wh] in der Batterie, max. 1 Stunde → [Netz-Wh, Batterie-Wh]. */
function charge(p, room) {
  const stored = p - LOSS_FIX_W - LOSS_VAR * p;
  if (stored <= 0 || room <= 0) return [0, 0];
  const f = Math.min(1, room / stored);
  return [p * f, stored * f];
}

export function generateEV(df, { storage_id, ev_km = 0, ev_kwh100 = 18, ev_battery = 60, ev_power = 11, ev_profile = 'commute', ev_mode = 'now' }, year, plan) {
  const c = df.cols, N = df.time.length;
  const out = Object.fromEntries(NAMES.map((n) => [n, new Array(N).fill(0)]));
  if (!(ev_km > 0)) return Object.assign(c, out), df;
  if (!['now', 'night', 'pv'].includes(ev_mode)) throw new Error(`Unbekannter Lademodus: ${ev_mode}`);

  const { hours, idx, away, w } = plan || evPlan(df, ev_profile, year);
  const eYear = ev_km / 100 * ev_kwh100 * 1000; // Wh ab Fahrzeugbatterie
  const wsum = w.reduce((a, b) => a + b, 0), trip = w.map((x) => eYear * x / wsum);
  const cap = ev_battery * 1000, pMax = ev_power * 1000, target = SOC_TARGET * cap;
  const standby = BATTERIES[storage_id].P_standby, pv = c['PV_AC [Wh]'], loads = LOADS.map((k) => c[k]);
  const reserve = (d) => Math.min(target, SOC_RESERVE * cap + trip[Math.min(d, trip.length - 1)]);

  const etaFull = 1 - LOSS_VAR - LOSS_FIX_W / pMax; // Wirkungsgrad bei voller Wallbox-Leistung
  let soc = ev_mode === 'pv' ? reserve(0) : target;
  for (let i = 0; i < N; i++) {
    const h = hours[i], d = idx[i], [leave, back] = away[d], prev = soc;
    let ac = 0, dc = 0, drive = 0, ext = 0;
    if (h === leave) {
      drive = trip[d];
      ext = Math.max(0, drive - Math.max(0, soc - SOC_EMPTY * cap));
      soc -= drive - ext;
    }
    const surplus = Math.max(0, pv[i] - (loads.reduce((s, l) => s + l[i], 0) + standby));
    if (!(leave <= h && h < back)) {
      const night = h >= NIGHT[0] || h < NIGHT[1];
      if (ev_mode === 'pv') {
        if (surplus >= P_MIN_W) [ac, dc] = charge(Math.min(surplus, pMax), target - soc);
        else if (night) [ac, dc] = charge(pMax, reserve(h >= NIGHT[0] ? d + 1 : d) - soc);
      } else if (ev_mode === 'now' || night) [ac, dc] = charge(pMax, target - soc);
      soc += dc;
    }
    out['W_EV [Wh]'][i] = ac;
    out['W_EV_ref [Wh]'][i] = dc / etaFull; // dieselbe Energie mit voller Leistung geladen (vorher A/B)
    out['W_EV_solar [Wh]'][i] = Math.min(ac, surplus);
    out['E_EV_drive [Wh]'][i] = drive;
    out['E_EV_ext [Wh]'][i] = ext;
    out['EV_SoC [Wh]'][i] = soc;
    out['EVFlow (=0)'][i] = Math.round((prev + dc + ext - drive - soc) * 1e6) / 1e6;
  }
  Object.assign(c, out);
  return df;
}

/** Jahreswerte E-Auto in kWh (wie EV.py ev_kpis). */
export function evKpis(df) {
  const c = df.cols, kwh = (k) => c[k].reduce((s, v) => s + v, 0) / 1000;
  return {
    'W_EV [kWh]': kwh('W_EV [Wh]'), 'W_EV_ref [kWh]': kwh('W_EV_ref [Wh]'), 'W_EV_solar [kWh]': kwh('W_EV_solar [Wh]'),
    'E_EV_drive [kWh]': kwh('E_EV_drive [Wh]'), 'E_EV_ext [kWh]': kwh('E_EV_ext [Wh]'),
    'EV_peak [kW]': c['W_EV [Wh]'].reduce((m, v) => Math.max(m, v), 0) / 1000,
  };
}
