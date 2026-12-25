// Port von DA.py: Tages-, Wochen-, Monats-, Jahreswerte inkl. JAZ (SPF), Autarkie, Eigenverbrauchsquote.
import { localParts, dateKey, weekdayOf, pad2 } from './time.js';

export const AGG = {
  'T_2m [°C]': 'mean', 'T_soil_100to255cm [°C]': 'mean', 'GHI [W/m²]': 'sum', 'GTI [W/m²]': 'sum', 'GTI_eff [W/m²]': 'sum',
  'GTI_openmeteo [W/m²]': 'sum', 'T_2m_pvgis [°C]': 'mean', 'T_i [°C]': 'mean', 'T_c [°C]': 'mean',
  eta_PV: 'mean', 'PV_DC [Wh]': 'sum', 'Qmax_DHW [W]': 'mean', 'Q_DHW [Wh]': 'sum', 'W_DHW [Wh]': 'sum',
  'V_DHW [L]': 'sum', 'Q_heat [Wh]': 'sum', 'Q_cool [Wh]': 'sum', 'Qmax_heat [W]': 'sum', 'Qmin_heat [W]': 'sum',
  'Q_heat_HP [Wh]': 'sum', 'Q_heat_HR [Wh]': 'sum', 'Q_loss [Wh]': 'sum', 'Q_heat_unmet [Wh]': 'sum', 'Q_DHW_unmet [Wh]': 'sum', 'PLR [%]': 'mean', 'PLF [%]': 'mean', 'RTF [%]': 'mean',
  'W_cp_h [Wh]': 'sum', 'W_cp_c [Wh]': 'sum', 'W_cp [Wh]': 'sum', 'W_heat_HP [Wh]': 'sum', 'W_heat_HR [Wh]': 'sum',
  'W_cool [Wh]': 'sum', 'W_H25 [Wh]': 'sum', 'W_EV [Wh]': 'sum', 'W_EV_ref [Wh]': 'sum', 'W_EV_solar [Wh]': 'sum', 'E_EV_drive [Wh]': 'sum', 'E_EV_ext [Wh]': 'sum', 'EV_SoC [Wh]': 'last', 'W_total [Wh]': 'sum', 'W_unmet [Wh]': 'sum', 'W_bat_standby [Wh]': 'sum', 'SoC [Wh]': 'last', 'PV_AC [Wh]': 'sum', 'PV_clip [Wh]': 'sum',
  'PV_used [Wh]': 'sum', 'PV_to_load [Wh]': 'sum', 'PV_to_storage [Wh]': 'sum', 'PV_to_grid [Wh]': 'sum',
  'PV_unused [Wh]': 'sum', 'Storage_to_load [Wh]': 'sum', 'Grid_to_load [Wh]': 'sum',
  'Grid_import_before_A [Wh]': 'sum', 'Grid_import_before_B [Wh]': 'sum', 'Grid_export_before [Wh]': 'sum',
  'Grid_import_after [Wh]': 'sum', 'Grid_export_after [Wh]': 'sum', 'Grid_import_saved_A [Wh]': 'sum',
  'Grid_import_saved_B [Wh]': 'sum', 'LoadFlow (=0)': 'sum', 'PVFlow (=0)': 'sum', 'StorageFlow (=0)': 'sum', 'EVFlow (=0)': 'sum',
};

export const WH_COLUMNS = ['GHI [W/m²]', 'GTI [W/m²]', 'GTI_eff [W/m²]', 'GTI_openmeteo [W/m²]', 'PV_DC [Wh]', 'Qmax_DHW [W]',
  'Q_DHW [Wh]', 'W_DHW [Wh]', 'V_DHW [L]', 'Q_heat [Wh]', 'Q_cool [Wh]', 'Qmax_heat [W]', 'Qmin_heat [W]',
  'W_cp_h [Wh]', 'W_cp_c [Wh]', 'W_cp [Wh]', 'Q_heat_HP [Wh]', 'Q_heat_HR [Wh]', 'Q_loss [Wh]', 'Q_heat_unmet [Wh]', 'Q_DHW_unmet [Wh]', 'W_heat_HP [Wh]', 'W_heat_HR [Wh]',
  'W_cool [Wh]', 'W_H25 [Wh]', 'W_EV [Wh]', 'W_EV_ref [Wh]', 'W_EV_solar [Wh]', 'E_EV_drive [Wh]', 'E_EV_ext [Wh]', 'EV_SoC [Wh]', 'W_total [Wh]', 'W_unmet [Wh]', 'W_bat_standby [Wh]', 'SoC [Wh]', 'PV_AC [Wh]', 'PV_clip [Wh]', 'PV_used [Wh]', 'PV_to_load [Wh]',
  'PV_to_storage [Wh]', 'PV_to_grid [Wh]', 'PV_unused [Wh]', 'Storage_to_load [Wh]', 'Grid_to_load [Wh]',
  'Grid_import_before_A [Wh]', 'Grid_import_before_B [Wh]', 'Grid_export_before [Wh]', 'Grid_import_after [Wh]',
  'Grid_export_after [Wh]', 'Grid_import_saved_A [Wh]', 'Grid_import_saved_B [Wh]'];

const FN = {
  sum: (a) => a.reduce((s, v) => (Number.isNaN(v) ? s : s + v), 0),
  mean: (a) => { let s = 0, n = 0; for (const v of a) if (!Number.isNaN(v)) { s += v; n++; } return n ? s / n : NaN; },
  last: (a) => { for (let i = a.length - 1; i >= 0; i--) if (!Number.isNaN(a[i])) return a[i]; return NaN; },
};

/** Gruppiert Zeilen (Objekte) nach keyFn, aggregiert laut AGG. keyName wird als Spalte gesetzt. */
function groupAgg(rows, keyFn, keyName) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return [...groups.keys()].sort().map((k) => {
    const g = groups.get(k);
    const out = { [keyName]: k };
    for (const [c, f] of Object.entries(AGG)) out[c] = FN[f](g.map((r) => r[c]));
    return out;
  });
}

function rename(rows, withLiters) {
  const map = {};
  for (const c of WH_COLUMNS) {
    let n = c.replace('[Wh]', '[kWh]').replace('[W/m²]', '[kWh/m²]');
    if (withLiters) n = n.replace('[L]', '[m³]');
    map[c] = n;
  }
  return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [map[k] || k, v])));
}

function kpis(rows) {
  for (const r of rows) {
    let Q = r['Q_heat_HP [kWh]'] + r['Q_DHW [kWh]'];
    let W = r['W_heat_HP [kWh]'] + r['W_DHW [kWh]'] + r['W_cp_h [kWh]'];
    r['SPF_HP [1]'] = W > 0 ? Q / W : NaN; // ohne WP-Strom (bisherige Heizung) keine JAZ
    Q = Q + r['Q_heat_HR [kWh]'];
    W = W + r['W_heat_HR [kWh]'];
    r['SPF [1]'] = W > 0 ? Q / W : NaN;
    const self = r['PV_to_load [kWh]'] + r['Storage_to_load [kWh]'];
    const ges = self + r['Grid_to_load [kWh]'] + r['W_unmet [kWh]']; // inkl. fehlender Wärme (wie DA.py)
    r['Autarky [%]'] = ges > 0 ? self / ges * 100 : 0.0;
    r['SCR [%]'] = ges > 0 ? self / r['PV_used [kWh]'] * 100 : 0.0;
  }
  return rows;
}

export function aggregateDf(df) {
  const N = df.time.length, cols = Object.keys(AGG);
  const hourly = new Array(N);
  for (let i = 0; i < N; i++) {
    const r = { _date: dateKey(localParts(df.time[i], df.tz)) };
    for (const c of cols) r[c] = df.cols[c][i];
    hourly[i] = r;
  }
  const daily = groupAgg(hourly, (r) => r._date, 'date');
  for (const r of daily) for (const c of WH_COLUMNS) r[c] = r[c] / 1000;

  const weekStart = (d) => {
    const [y, m, dd] = d.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, dd) - weekdayOf(y, m, dd) * 86400000);
    return `${t.getUTCFullYear()}-${pad2(t.getUTCMonth() + 1)}-${pad2(t.getUTCDate())}`;
  };
  const weekly = groupAgg(daily, (r) => weekStart(r.date), 'week');
  const monthly = groupAgg(daily, (r) => r.date.slice(0, 7), 'month');
  const yearly = groupAgg(monthly, (r) => r.month.slice(0, 4), 'year').map((r) => ({ ...r, year: +r.year }));

  return {
    daily: kpis(rename(daily, false)),
    weekly: kpis(rename(weekly, true)),
    monthly: kpis(rename(monthly, true)),
    yearly: kpis(rename(yearly, true)),
  };
}
