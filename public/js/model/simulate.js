// Gesamte Simulationskette wie app.py /api/convert – nur ohne Server.
import { getWeather, buildWeather, SIM_YEAR } from './weather.js';
import { calculatePV } from './pv.js';
import { generateTi } from './ti.js';
import { generateHP, heatKpis, heatValues, ventilationH } from './hp.js';
import { generateSLP } from './slp.js';
import { generateEV, evKpis } from './ev.js';
import { simulateLOGIC } from './logic.js';
import { compareGrid, gridKpis } from './grid.js';
import { aggregateDf } from './aggregate.js';
import { exportDex } from './dex.js';
import { isoLocal } from './time.js';
import { runMatrix } from './matrix.js';

/** Modell auf fertigen Wetterdaten rechnen (rein, ohne Netzwerk). */
export function runModel(weather, p, year) {
  let df = { time: weather.time, tz: weather.tz, cols: { ...weather.cols } };
  df = calculatePV(df, p);
  df = generateTi(df, p);
  df = generateHP(df, p);
  const heat = heatKpis(df, p.U * p.A_env + ventilationH(p.living_area || 0));
  df = generateSLP(df, { e_HH: p.e_HH, year });
  df = generateEV(df, p, year);
  const ev = evKpis(df);
  df = simulateLOGIC(df, p);
  df = compareGrid(df);
  const grid = gridKpis(df);
  const agg = aggregateDf(df);
  const values = { ...exportDex(agg.yearly[0]), ...heatValues(heat) };
  return { df, agg, grid, values, heat, ev };
}

/** Ergebnis im selben JSON-Format wie die bisherige Flask-API. */
export function toApiShape({ df, agg, grid, values, heat, ev }) {
  const keys = Object.keys(df.cols);
  const rows = df.time.map((ms, i) => {
    const r = { time: isoLocal(ms, df.tz) };
    for (const k of keys) r[k] = df.cols[k][i];
    return r;
  });
  return {
    df: rows,
    df_daily_agg: agg.daily,
    df_weekly_agg: agg.weekly,
    df_monthly_agg: agg.monthly,
    df_yearly_agg: agg.yearly,
    values,
    grid,
    heat,
    ev,
  };
}

export async function simulate(p, opts = {}) {
  const year = opts.year ?? SIM_YEAR;
  const weather = await getWeather(p, { ...opts, year });
  return { ...toApiShape(runModel(weather, p, year)), pvSource: weather.pvSource };
}

/** Eigene Variante voll rechnen und dazu die Variantenmatrix auf denselben Wetterdaten (siehe matrix.js). */
export async function simulateWithMatrix(p, spec, opts = {}) {
  const year = opts.year ?? SIM_YEAR;
  const weather = await getWeather(p, { ...opts, year });
  const data = { ...toApiShape(runModel(weather, p, year)), pvSource: weather.pvSource };
  data.matrix = runMatrix(weather, p, year, spec);
  return data;
}

export { buildWeather };
