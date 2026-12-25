// Port von LOGIC.py: stündliche Energiebilanz mit Speicher.
import { BATTERIES } from './db.js';
import { pyMin, pyMax, round9 } from './npx.js';

export function simulateLOGIC(df, { storage_id, feed_in_limit, initial_SoC, SoC_min, SoC_max }) {
  const c = df.cols, N = df.time.length;
  const bat = BATTERIES[storage_id];
  if (!bat) throw new Error(`Unbekannter Speicher: ${storage_id}`);
  // Eigenverbrauch des Speichersystems als Dauerlast (wie LOGIC.py)
  c['W_bat_standby [Wh]'] = new Array(N).fill(bat.P_standby);
  const Wt = new Array(N);
  for (let i = 0; i < N; i++) {
    Wt[i] = c['W_H25 [Wh]'][i] + c['W_heat_HP [Wh]'][i] + c['W_heat_HR [Wh]'][i] + c['W_DHW [Wh]'][i] + c['W_cp [Wh]'][i] + c['W_cool [Wh]'][i]
      + c['W_bat_standby [Wh]'][i];
    if (c['W_EV [Wh]']) Wt[i] += c['W_EV [Wh]'][i]; // Ladestrom E-Auto (ev.js)
  }
  c['W_total [Wh]'] = Wt;
  // Fehlende Wärme als Direktstrom aus dem Netz (1 kWh je kWh Wärme), nicht in W_total (wie LOGIC.py)
  const qh = c['Q_heat_unmet [Wh]'], qd = c['Q_DHW_unmet [Wh]'];
  c['W_unmet [Wh]'] = Array.from({ length: N }, (_, i) => (qh ? qh[i] : 0) + (qd ? qd[i] : 0));

  let SoC = bat.storage_capacity * initial_SoC; // Anteil 0..1 wie SoC_min/SoC_max

  const names = ['SoC [Wh]', 'PV_used [Wh]', 'PV_to_load [Wh]', 'PV_to_storage [Wh]', 'PV_to_grid [Wh]', 'PV_unused [Wh]', 'Storage_to_load [Wh]', 'Grid_to_load [Wh]'];
  const r = Object.fromEntries(names.map((n) => [n, new Array(N)]));
  for (let i = 0; i < N; i++) {
    SoC *= (1 - bat.self_discharge_rate);
    const pv_ac = c['PV_AC [Wh]'][i];
    const load = Wt[i];
    const pv_to_load = pyMin(pv_ac, load);
    let pv_remain = pv_ac - pv_to_load;

    const headroom = SoC_max * bat.storage_capacity - SoC;
    const store_limit = headroom / bat.eta_charge;
    const charge_limit = pyMin(bat.max_charge_power, store_limit);
    const pv_to_storage = pyMax(0, pyMin(pv_remain, charge_limit));
    SoC += pv_to_storage * bat.eta_charge;
    pv_remain -= pv_to_storage;

    const pv_to_grid = pyMin(pv_remain, feed_in_limit);
    pv_remain -= pv_to_grid;
    const pv_unused = pv_remain;

    const remaining_load = load - pv_to_load;
    const needed_draw = remaining_load / bat.eta_discharge;
    const available = SoC - (SoC_min * bat.storage_capacity);
    const draw_limit = pyMin(available, bat.max_discharge_power);
    const draw = pyMax(0, pyMin(needed_draw, draw_limit));
    const storage_to_load = draw * bat.eta_discharge;
    SoC -= draw;
    const grid_to_load = remaining_load - storage_to_load;
    const pv_used = pv_to_load + pv_to_storage + pv_to_grid;

    r['SoC [Wh]'][i] = SoC; r['PV_used [Wh]'][i] = pv_used; r['PV_to_load [Wh]'][i] = pv_to_load;
    r['PV_to_storage [Wh]'][i] = pv_to_storage; r['PV_to_grid [Wh]'][i] = pv_to_grid; r['PV_unused [Wh]'][i] = pv_unused;
    r['Storage_to_load [Wh]'][i] = storage_to_load; r['Grid_to_load [Wh]'][i] = grid_to_load;
  }
  Object.assign(c, r);

  // Wie Python: Prüfspalten numerisch machen, NaN → 0 (überschreibt die Spalten)
  const z = (v) => (Number.isNaN(v) ? 0 : v);
  for (const k of ['PV_to_load [Wh]', 'Storage_to_load [Wh]', 'Grid_to_load [Wh]', 'PV_AC [Wh]', 'PV_to_storage [Wh]',
    'PV_to_grid [Wh]', 'PV_unused [Wh]', 'SoC [Wh]', 'W_total [Wh]']) c[k] = c[k].map(z);

  // Bilanzprüfungen (= 0)
  c['LoadFlow (=0)'] = c['W_total [Wh]'].map((w, i) => round9(c['PV_to_load [Wh]'][i] + c['Storage_to_load [Wh]'][i] + c['Grid_to_load [Wh]'][i] - w));
  c['PVFlow (=0)'] = c['PV_AC [Wh]'].map((a, i) => round9(a - c['PV_to_load [Wh]'][i] - c['PV_to_storage [Wh]'][i] - c['PV_to_grid [Wh]'][i] - c['PV_unused [Wh]'][i]));
  const soc = c['SoC [Wh]'];
  c['StorageFlow (=0)'] = soc.map((s, i) => {
    const prev = i === 0 ? soc[0] : soc[i - 1];
    return round9(s - prev + prev * bat.self_discharge_rate - c['PV_to_storage [Wh]'][i] * bat.eta_charge + c['Storage_to_load [Wh]'][i] / bat.eta_discharge);
  });

  // inf → NaN (df.replace([inf, -inf], nan))
  for (const k of Object.keys(c)) if (c[k].some((v) => v === Infinity || v === -Infinity)) c[k] = c[k].map((v) => (Number.isFinite(v) || Number.isNaN(v) ? v : NaN));
  return df;
}
