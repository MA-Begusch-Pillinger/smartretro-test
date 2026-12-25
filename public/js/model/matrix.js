// Variantenmatrix: viele Kombinationen aus PV-Größe, Speicher und Wärmepumpe auf denselben Wetterdaten.
// Jede Variante läuft über alle 8.760 Stunden mit denselben Funktionen wie runModel (simulate.js).
// Gespart wird nur Doppelarbeit: Raumtemperatur, Wärmepumpe und Haushaltslast einmal je Heizungsart,
// PV einmal je Modulanzahl, dann je Kombination nur E-Auto (ev.js), Speicher-/Netzbilanz (logic.js, grid.js) und Jahressummen.
// Prüfung: tests/matrix.mjs (gleiche Jahreswerte wie runModel).
import { calculatePV } from './pv.js';
import { generateTi } from './ti.js';
import { generateHP } from './hp.js';
import { generateSLP } from './slp.js';
import { evPlan, generateEV } from './ev.js';
import { simulateLOGIC } from './logic.js';
import { compareGrid } from './grid.js';

const PV_COLS = ['GTI_eff [W/m²]', 'T_c [°C]', 'eta_PV', 'PV_DC [Wh]', 'PV_AC [Wh]', 'f_star', 'eta_star', 'PV_clip [Wh]'];
const SUM = {
  H25: 'W_H25 [Wh]', beforeA: 'Grid_import_before_A [Wh]', toLoad: 'Grid_to_load [Wh]', pvToGrid: 'PV_to_grid [Wh]',
  pvToLoad: 'PV_to_load [Wh]', stToLoad: 'Storage_to_load [Wh]', pvAC: 'PV_AC [Wh]', pvUsed: 'PV_used [Wh]',
  unmet: 'W_unmet [Wh]', total: 'W_total [Wh]', qHeatUnmet: 'Q_heat_unmet [Wh]', qDhwUnmet: 'Q_DHW_unmet [Wh]',
  ev: 'W_EV [Wh]', evRef: 'W_EV_ref [Wh]',
};
const nanSum = (a) => { let s = 0; for (const v of a) if (!Number.isNaN(v)) s += v; return s; };

/** Jahressummen in kWh und Kennzahlen wie aggregate.js (Autarkie inkl. fehlender Wärme). */
export function yearSums(cols) {
  const s = {};
  for (const [k, c] of Object.entries(SUM)) s[k] = cols[c] ? nanSum(cols[c]) / 1000 : 0;
  const self = s.pvToLoad + s.stToLoad, ges = self + s.toLoad + s.unmet;
  s.self = self;
  s.autarky = ges > 0 ? self / ges * 100 : 0;
  s.scr = s.pvUsed > 0 ? self / s.pvUsed * 100 : 0;
  return s;
}

/**
 * spec: { pv: [{n, inverter_id}], storages: [storage_id], heaters: ['hp'|'none'|'direct'], cooling: bool (nur mit Wärmepumpe) }
 * p: Payload wie für simulate(); Varianten überschreiben n_modules, inverter_id, storage_id, heater.
 * Ohne PV kein Speicher. Rückgabe: [{n, inverter_id, storage_id, heater, s: yearSums}]
 */
export function runMatrix(weather, p, year, spec) {
  const w = { time: weather.time, tz: weather.tz, cols: { ...weather.cols } };
  const pvCols = new Map();
  for (const { n, inverter_id } of spec.pv) {
    const d = calculatePV({ time: w.time, tz: w.tz, cols: { ...w.cols } }, { ...p, n_modules: n, inverter_id });
    pvCols.set(n, Object.fromEntries(PV_COLS.map((k) => [k, d.cols[k]])));
  }
  const out = [];
  const plan = p.ev_km > 0 ? evPlan(w, p.ev_profile || 'commute', year) : null;
  for (const heater of spec.heaters) {
    const hp = { ...p, heater, cooling: heater === 'hp' ? !!spec.cooling : false };
    // Ti/HP/SLP hängen nicht von der PV ab: einmal je Heizungsart rechnen
    let base = { time: w.time, tz: w.tz, cols: { ...w.cols, ...pvCols.get(spec.pv[0].n) } };
    base = generateTi(base, hp);
    base = generateHP(base, hp);
    base = generateSLP(base, { e_HH: p.e_HH, year });
    for (const { n, inverter_id } of spec.pv) {
      for (const storage_id of n > 0 ? spec.storages : ['no_storage']) {
        const df = { time: w.time, tz: w.tz, cols: { ...base.cols, ...pvCols.get(n) } };
        generateEV(df, { ...hp, storage_id }, year, plan); // Überschussladen hängt von PV und Speicher ab
        simulateLOGIC(df, { ...hp, storage_id });
        compareGrid(df);
        out.push({ n, inverter_id, storage_id, heater, s: yearSums(df.cols) });
      }
    }
  }
  return out;
}
