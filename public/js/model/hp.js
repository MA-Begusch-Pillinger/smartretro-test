// Port von HP.py: Wärmepumpe (Warmwasser, Heizen, Kühlen, Teillast, Umwälzpumpe).
import { HEATPUMPS } from './db.js';
import { interp, interpLeftExtrap, clipLo } from './npx.js';
import { localParts, dateKey } from './time.js';

// Warmwasser-Zeitfenster [Start, Stunden] wie HP.py DHW_MODES. "noon" = 1 h mittags, Heizen gesperrt (bisheriges Verhalten);
// sonst Tagesbedarf über das Fenster verteilt, Rückstand im Fenster nachgeholt, Heizen und Warmwasser teilen die Leistung.
export const DHW_MODES = { noon: [12, 1], pv: [11, 4], night: [22, 8], demand: [0, 24] };
export const DHW_L_PER_PERSON = 40; // L je Person und Tag bei 60 °C
const N_AIR = 0.5, ROOM_HEIGHT = 2.5; // wie sizing.heatLoad
// Sole-Eintritt Flächenkollektor: 5 K unter der Erdreichtemperatur 1–2,55 m, nie unter -5 °C (wie HP.py BRINE_DT/BRINE_MIN)
export const BRINE_DT = 5.0, BRINE_MIN = -5.0;
/** Lüftungs-Wärmeverlustkoeffizient H_V [W/K] (EN 12831 vereinfacht). */
export const ventilationH = (livingArea) => 0.34 * N_AIR * livingArea * ROOM_HEIGHT;
export const dhwWindow = (mode = 'noon') => DHW_MODES[mode] || DHW_MODES.noon;
/** Anteil zwischen den Kennlinien 35 °C (0) und 65 °C (1) für die Vorlauftemperatur. */
export const flowFactor = (T_flow = 35) => Math.min(Math.max((Number(T_flow) - 35) / 30, 0), 1);

/** Heizfenster normieren wie HP.py heating_window: Start 0–23 Uhr, Dauer 1–24 h. */
export function heatingWindow(heatStart = 0, heatHours = 24) {
  const pyInt = (v) => Math.trunc(Number(v));
  const start = ((pyInt(heatStart) % 24) + 24) % 24;
  const hours = Math.min(Math.max(pyInt(heatHours), 1), 24);
  return [start, hours];
}

export function generateHP(df, { A_env, U, T_day, T_HL_base, T_CL_base, heat_start = 0, heat_hours = 24, hp_id = 'generic_bws_10k',
  living_area = 0, T_flow = 35, persons = null, dhw_mode = 'noon', cooling = true, heater = 'hp' }) {
  const [heatStart, heatHours] = heatingWindow(heat_start, heat_hours); // Heizfenster, Standard durchgehend
  const monthsHeating = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const [dhwStart, dhwHours] = dhwWindow(dhw_mode);
  const dhwNoon = !(dhw_mode in DHW_MODES) || dhw_mode === 'noon';
  const fflow = flowFactor(T_flow);
  const V_DHW = persons ? DHW_L_PER_PERSON * persons : 170, T_hot = 60, T_cold = 12;
  const hp = HEATPUMPS[hp_id];
  const cp = 4186.0;
  const Q_DHW_max = V_DHW * cp * (T_hot - T_cold) / 3600.0;

  const c = df.cols, N = df.time.length;
  const To = c['T_2m [°C]'], Ti = c['T_i [°C]'];
  // Quelle: Außenluft oder Sole-Eintritt (Erdreich minus Kollektor-Abstand), wie HP.py
  const Tsrc = hp.source === 'air' ? To.slice() : c['T_soil_100to255cm [°C]'].map((v) => Math.max(v - BRINE_DT, BRINE_MIN));
  c['T_src [°C]'] = Tsrc;
  const o = {};
  const col = (k) => (o[k] = new Array(N));
  for (const k of ['COP35 [1]', 'EER [1]', 'COP65 [1]', 'COP_heat [1]', 'Q_DHW_unmet [Wh]', 'Qmax_DHW [W]', 'Q_DHW [Wh]', 'W_DHW [Wh]', 'V_DHW [L]',
    'Q_loss [Wh]', 'Q_heat [Wh]', 'Q_cool [Wh]', 'Qmax_heat [W]', 'Qmin_heat [W]', 'Q_heat_HP [Wh]', 'Q_heat_HR [Wh]',
    'Q_heat_unmet [Wh]',
    'PLR [%]', 'PLF [%]', 'RTF [%]', 'COP_eff [1]', 'W_cp_h [Wh]', 'W_cp_c [Wh]', 'W_cp [Wh]',
    'W_heat_HP [Wh]', 'W_heat_HR [Wh]', 'W_cool [Wh]']) col(k);

  const UA = U * A_env + ventilationH(living_area); // Transmission + Lüftung
  const perH = Q_DHW_max / dhwHours;
  const hourArr = df.time.map((ms) => localParts(ms, df.tz).hour);
  const inDhw = hourArr.map((h) => ((h - dhwStart) % 24 + 24) % 24 < dhwHours);
  const starts = inDhw.map((v, i) => v && (hourArr[i] === dhwStart || i === 0 || !inDhw[i - 1]));
  let backlog = 0;
  const share = new Array(N);
  const dayOf = new Array(N), heatOnArr = new Array(N);
  const day = new Map(); // dateKey → {L: Tagesverlust, LW: Verlust im Fenster, nW: Fensterstunden}
  for (let i = 0; i < N; i++) {
    const p = localParts(df.time[i], df.tz);
    const cop35 = clipLo(hp.cop35_a + hp.cop35_b * Tsrc[i], 1.0);
    const cop65 = clipLo(hp.cop65_a + hp.cop65_b * Tsrc[i], 1.0);
    const eer = hp.EER_pts.length ? interp(To[i], hp.To_EER_pts, hp.EER_pts) : cop35 - 1.0;
    o['COP35 [1]'][i] = cop35; o['EER [1]'][i] = eer; o['COP65 [1]'][i] = cop65;
    o['COP_heat [1]'][i] = clipLo(cop35 + fflow * (cop65 - cop35), 1.0);

    // Warmwasser: je Fensterstunde Q_Tag/Stunden dazu, Laden bis Qmax(65 °C), Rückstand im Fenster nachholen
    const qmaxDHW = interpLeftExtrap(Tsrc[i], hp.To_Qmax65_pts, hp.Qmax65_pts);
    o['Qmax_DHW [W]'][i] = qmaxDHW;
    const dhwOn = inDhw[i];
    const heatOn = ((p.hour - heatStart) % 24 + 24) % 24 < heatHours && monthsHeating.has(p.month) && !(dhwNoon && dhwOn);
    let qDHW = 0, unmetDHW = 0;
    if (dhwOn) {
      if (starts[i]) backlog = 0;
      backlog += perH;
      qDHW = qmaxDHW < backlog ? qmaxDHW : backlog; // wie Python min(backlog, Qmax)
      backlog -= qDHW;
      if (i === N - 1 || !inDhw[i + 1] || starts[i + 1]) { unmetDHW = backlog; backlog = 0; }
    }
    share[i] = dhwNoon ? 0 : (qmaxDHW > 0 ? qDHW / qmaxDHW : 0);
    o['Q_DHW_unmet [Wh]'][i] = unmetDHW;
    const d = dateKey(p);
    o['Q_DHW [Wh]'][i] = qDHW;
    o['W_DHW [Wh]'][i] = qDHW / cop65;
    o['V_DHW [L]'][i] = qDHW * 3600.0 / cp / (T_hot - T_cold);

    // Raumheizen/-kühlen aus Hüllverlusten
    const tHL = T_HL_base + (Ti[i] - T_day);
    const tCL = T_CL_base + (Ti[i] - T_day);
    let qLoss = UA * Math.max(0.0, tHL - To[i]);
    let qCool = cooling ? UA * Math.min(0.0, tCL - To[i]) : 0.0;
    if (To[i] > tHL) qLoss = 0.0;
    if (cooling && To[i] < tCL) qCool = 0.0;
    o['Q_loss [Wh]'][i] = qLoss; o['Q_cool [Wh]'][i] = qCool;

    // Tagessummen für die energietreue Verteilung ins Heizfenster
    dayOf[i] = d; heatOnArr[i] = heatOn;
    let a = day.get(d);
    if (!a) { a = { L: 0, LW: 0, nW: 0 }; day.set(d, a); }
    a.L += qLoss;
    if (heatOn) { a.LW += qLoss; a.nW += 1; }
  }

  for (let i = 0; i < N; i++) {
    const a = day.get(dayOf[i]);
    const qLoss = o['Q_loss [Wh]'][i], qCool = o['Q_cool [Wh]'][i];
    const copH = o['COP_heat [1]'][i], eer = o['EER [1]'][i];
    // Tagesverlust im Fenster nachliefern (Speichermasse puffert), Gewicht = Anteil am Fensterverlust
    const m = heatOnArr[i] ? 1 : 0;
    const w = a.LW > 0 ? (qLoss * m) / a.LW : (a.nW > 0 ? m / a.nW : 0);
    const qHeat = a.L * w;
    o['Q_heat [Wh]'][i] = qHeat;

    // Sole/Wasser-WP: Leistungsgrenzen über der Quelltemperatur (wie HP.py)
    // Qmax bei der Vorlauftemperatur (linear 35 → 65 °C), abzüglich des Anteils, den das Warmwasser belegt (wie HP.py)
    let qmaxH = interpLeftExtrap(Tsrc[i], hp.To_Qmax35_pts, hp.Qmax35_pts);
    qmaxH = (qmaxH + fflow * (interpLeftExtrap(Tsrc[i], hp.To_Qmax65_pts, hp.Qmax65_pts) - qmaxH)) * (1.0 - share[i]);
    const qminH = interp(Tsrc[i], hp.To_Qmin35_pts, hp.Qmin35_pts);
    o['Qmax_heat [W]'][i] = qmaxH; o['Qmin_heat [W]'][i] = qminH;
    // WP bis Qmax, Fenster strikt: Rest ist Unterdeckung (kein Heizstab)
    const qHP = Math.min(qHeat, qmaxH);
    const qHR = 0.0;
    o['Q_heat_HP [Wh]'][i] = qHP; o['Q_heat_HR [Wh]'][i] = qHR;
    o['Q_heat_unmet [Wh]'][i] = a.nW > 0 ? qHeat - qHP : qLoss;

    // Teillast
    const PLR = qHP > 0 && qminH > 0 && qHP < qminH ? qHP / qminH : 1;
    const PLF = 1.0 - hp.C_d * (1.0 - PLR);
    const RTF = PLF > 0 ? PLR / PLF : 0;
    o['PLR [%]'][i] = PLR * 100.0; o['PLF [%]'][i] = PLF * 100.0; o['RTF [%]'][i] = RTF * 100.0;
    const copEff = clipLo(copH * PLF, 1.0);
    o['COP_eff [1]'][i] = copEff;

    const rtfPump = qHP <= 0 ? 0.0 : RTF;
    const wcph = hp.P_cp * rtfPump, wcpc = hp.P_cp * (qCool < 0 ? 1 : 0);
    o['W_cp_h [Wh]'][i] = wcph; o['W_cp_c [Wh]'][i] = wcpc; o['W_cp [Wh]'][i] = wcph + wcpc;

    o['W_heat_HP [Wh]'][i] = copEff > 0 ? qHP / copEff : 0;
    o['W_heat_HR [Wh]'][i] = qHR;
    // Kühlen: elektrische Arbeit positiv (Q_cool bleibt als Wärmestrom negativ)
    o['W_cool [Wh]'][i] = eer !== 0 ? -qCool / eer : 0;
  }
  Object.assign(c, o);
  if (HEATERS_OLD.includes(heater)) oldHeating(df, heater);
  return df;
}

// Ohne neue Wärmepumpe (wie HP.py old_heating): bisherige Heizung deckt Raumwärme und Warmwasser vollständig,
// ohne Heizfenster und ohne Kühlung. "none" = Gas/Öl/Pellets/Fernwärme (kein Strom), "direct" = Strom 1:1.
export const HEATERS_OLD = ['none', 'direct'];
export function oldHeating(df, heater) {
  const c = df.cols, N = df.time.length, el = heater === 'direct' ? 1.0 : 0.0;
  c['Q_DHW [Wh]'] = c['Q_DHW [Wh]'].map((q, i) => q + c['Q_DHW_unmet [Wh]'][i]);
  c['V_DHW [L]'] = c['Q_DHW [Wh]'].map((q) => q * 3600.0 / 4186.0 / (60 - 12));
  c['Q_DHW_unmet [Wh]'] = new Array(N).fill(0);
  c['W_DHW [Wh]'] = c['Q_DHW [Wh]'].map((q) => q * el);
  c['Q_heat [Wh]'] = c['Q_loss [Wh]'].slice();
  c['Q_heat_HR [Wh]'] = c['Q_loss [Wh]'].slice();
  c['W_heat_HR [Wh]'] = c['Q_heat_HR [Wh]'].map((q) => q * el);
  for (const k of ['Q_heat_HP [Wh]', 'Q_heat_unmet [Wh]', 'W_heat_HP [Wh]', 'Q_cool [Wh]', 'W_cool [Wh]', 'W_cp_h [Wh]', 'W_cp_c [Wh]', 'W_cp [Wh]'])
    c[k] = new Array(N).fill(0);
  return df;
}

/** Kennzahlen Raumheizen inkl. Unterdeckung (Port von HP.py heat_kpis). */
export function heatKpis(df, UA) {
  const c = df.cols, N = df.time.length;
  const days = new Map();
  let loss = 0, hp = 0;
  for (let i = 0; i < N; i++) {
    const d = dateKey(localParts(df.time[i], df.tz));
    let a = days.get(d);
    if (!a) { a = { u: 0, n: 0 }; days.set(d, a); }
    a.u += c['Q_heat_unmet [Wh]'][i]; a.n += 1;
    loss += c['Q_loss [Wh]'][i]; hp += c['Q_heat_HP [Wh]'][i];
  }
  let unmet = 0, nDays = 0, dTmax = -Infinity, dTsum = 0;
  for (const a of days.values()) {
    const dT = UA > 0 ? a.u / (UA * a.n) : 0;
    unmet += a.u;
    if (dT > dTmax) dTmax = dT;
    if (a.u > 1e-6) { nDays++; dTsum += dT; }
  }
  return {
    'Q_loss [kWh]': loss / 1000,
    'Q_heat_HP [kWh]': hp / 1000,
    'Q_heat_unmet [kWh]': unmet / 1000,
    'Days_unmet [d]': nDays,
    'dT_unmet_max [K]': days.size ? dTmax : 0,
    'dT_unmet_mean [K]': nDays ? dTsum / nDays : 0,
    'Q_DHW_unmet [kWh]': (c['Q_DHW_unmet [Wh]'] || []).reduce((s, v) => s + v, 0) / 1000,
  };
}

/** Formatierte Jahreswerte (Port von HP.py heat_values). */
export function heatValues(h) {
  return {
    Q_heat_unmet_Year: `${h['Q_heat_unmet [kWh]'].toFixed(0)} kWh`,
    Heat_unmet_days: `${h['Days_unmet [d]']} d`,
    dT_unmet_max: `${h['dT_unmet_max [K]'].toFixed(1)} K`,
    Q_DHW_unmet_Year: `${h['Q_DHW_unmet [kWh]'].toFixed(0)} kWh`,
  };
}
