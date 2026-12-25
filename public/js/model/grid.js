// Port von GRID.py: Netzvergleich vorher (A: gleiche Last ohne PV/Speicher, B: nur Haushalt) / nachher.
export const FLOWS = { A: 'Grid_import_before_A [Wh]', B: 'Grid_import_before_B [Wh]' };

export function compareGrid(df) {
  const c = df.cols;
  // Fehlende Wärme (Direktstrom) zählt vorher A und nachher zum Netzbezug, vorher B heizt fossil (wie GRID.py)
  const un = c['W_unmet [Wh]'] || c['W_total [Wh]'].map(() => 0.0);
  const sb = c['W_bat_standby [Wh]'] || c['W_total [Wh]'].map(() => 0.0); // ohne Speicher kein Standby
  // E-Auto: vorher dieselbe Energie mit voller Leistung (W_EV_ref), wie GRID.py
  const ev = c['W_EV [Wh]'], er = c['W_EV_ref [Wh]'];
  c['Grid_import_before_A [Wh]'] = c['W_total [Wh]'].map((v, i) => v - sb[i] + un[i] - (ev ? ev[i] : 0) + (er ? er[i] : 0));
  c['Grid_import_before_B [Wh]'] = c['W_H25 [Wh]'].map((v, i) => v + (er ? er[i] : 0));
  c['Grid_export_before [Wh]'] = c['W_total [Wh]'].map(() => 0.0);
  c['Grid_import_after [Wh]'] = c['Grid_to_load [Wh]'].map((v, i) => v + un[i]);
  c['Grid_export_after [Wh]'] = c['PV_to_grid [Wh]'].slice();
  c['Grid_import_saved_A [Wh]'] = c['Grid_import_before_A [Wh]'].map((v, i) => v - c['Grid_import_after [Wh]'][i]);
  c['Grid_import_saved_B [Wh]'] = c['Grid_import_before_B [Wh]'].map((v, i) => v - c['Grid_import_after [Wh]'][i]);
  return df;
}

const nanSum = (a) => a.reduce((s, v) => (Number.isNaN(v) ? s : s + v), 0);
const nanMax = (a) => a.reduce((m, v) => (Number.isNaN(v) ? m : Math.max(m, v)), -Infinity);
const count = (a) => a.reduce((n, v) => n + (v > 1e-6 ? 1 : 0), 0);

export function gridKpis(df) {
  const c = df.cols;
  const kwh = (k) => nanSum(c[k]) / 1000;
  const peak = (k) => nanMax(c[k]) / 1000;
  const impAfter = kwh('Grid_import_after [Wh]');
  const expAfter = kwh('Grid_export_after [Wh]');
  const out = {
    'Grid_import_after [kWh]': impAfter,
    'Grid_export_after [kWh]': expAfter,
    'Grid_exchange_after [kWh]': impAfter + expAfter,
    'Peak_import_after [kW]': peak('Grid_import_after [Wh]'),
    'Peak_export_after [kW]': peak('Grid_export_after [Wh]'),
    'Hours_import_after [h]': count(c['Grid_import_after [Wh]']),
  };
  for (const [ref, col] of Object.entries(FLOWS)) {
    const impBefore = kwh(col);
    const saved = impBefore - impAfter;
    const pb = peak(col), pa = out['Peak_import_after [kW]'];
    Object.assign(out, {
      [`Grid_import_before_${ref} [kWh]`]: impBefore,
      [`Grid_import_saved_${ref} [kWh]`]: saved,
      [`Grid_import_saved_${ref} [%]`]: impBefore > 0 ? saved / impBefore * 100 : 0.0,
      [`Grid_exchange_saved_${ref} [kWh]`]: impBefore - (impAfter + expAfter),
      [`Peak_import_before_${ref} [kW]`]: pb,
      [`Peak_import_reduction_${ref} [kW]`]: pb - pa,
      [`Peak_import_reduction_${ref} [%]`]: pb > 0 ? (pb - pa) / pb * 100 : 0.0,
      [`Hours_import_before_${ref} [h]`]: count(c[col]),
    });
  }
  return out;
}
