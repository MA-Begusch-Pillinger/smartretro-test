// Prüft die Variantenmatrix (matrix.js) gegen die volle Simulation (runModel) auf Fixture-Wetterdaten:
// Jede geprüfte Variante muss dieselben Jahreswerte liefern wie eine eigene, vollständige Rechnung.
// Aufruf: node tests/matrix.mjs (Teil von npm test)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runModel } from '../public/js/model/simulate.js';
import { runMatrix, yearSums } from '../public/js/model/matrix.js';
import { getWeather, SIM_YEAR } from '../public/js/model/weather.js';
import { suggestInverter } from '../public/js/model/sizing.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures');
const fixtureFetch = (tz) => async (url) => {
  let data;
  if (url.includes('forecast')) data = { timezone: tz };
  else if (url.startsWith('/api/pvgis')) data = JSON.parse(readFileSync(`${FIX}/pvgis_${new URL(url, 'http://x').searchParams.get('year')}.json`, 'utf8'));
  else data = JSON.parse(readFileSync(`${FIX}/openmeteo_${url.match(/start_date=(\d{4})/)[1]}.json`, 'utf8'));
  return { ok: true, status: 200, json: async () => data };
};

const p = {
  lat: 47.0707, lng: 15.4395, A_env: 400, U: 0.5, e_HH: 3300000, T_day: 21, T_night: 21, T_weekend: 21, night_start: 22, night_end: 6,
  T_HL_base: 15, T_CL_base: 24, n_modules: 10, tilt: 30, azim: 0, feed_in_limit: 4000, storage_id: 'storage_5k', initial_SoC: 0.5,
  SoC_min: 0.1, SoC_max: 0.9, heat_start: 0, heat_hours: 24, inverter_id: 'default_inverter', hp_id: 'air_8k', pv_id: 'jinko_435',
  living_area: 150, T_flow: 55, persons: 3, dhw_mode: 'demand', cooling: false, heater: 'hp',
  ev_km: 12000, ev_kwh100: 18, ev_battery: 60, ev_power: 11, ev_profile: 'commute', ev_mode: 'pv',
};
const weather = await getWeather(p, { year: SIM_YEAR, fetch: fixtureFetch('Europe/Vienna') });
const pv = [0, 7, 14, 21, 28].map((n) => ({ n, inverter_id: n ? suggestInverter(n).suggested : 'default_inverter' }));
const spec = { pv, storages: ['no_storage', 'storage_5k', 'default_storage', 'storage_15k'], heaters: ['hp', 'none'], cooling: false };

let t = performance.now();
const M = runMatrix(weather, p, SIM_YEAR, spec);
const ms = performance.now() - t;
console.log(`Matrix: ${M.length} Varianten in ${ms.toFixed(0)} ms (${(ms / M.length).toFixed(1)} ms je Variante)`);

let bad = 0, n = 0;
const pick = M.filter((_, i) => i % 3 === 0 || i === M.length - 1);
for (const m of pick) {
  const full = runModel(weather, { ...p, n_modules: m.n, inverter_id: m.inverter_id, storage_id: m.storage_id, heater: m.heater, cooling: false }, SIM_YEAR);
  const ref = yearSums(full.df.cols), y = full.agg.yearly[0];
  // Zusätzlich gegen die Jahreswerte der Ergebnisseite (aggregate.js)
  const agg = { toLoad: y['Grid_to_load [kWh]'], beforeA: y['Grid_import_before_A [kWh]'], pvToGrid: y['PV_to_grid [kWh]'], autarky: y['Autarky [%]'] };
  const diffs = Object.keys(ref).filter((k) => Math.abs(ref[k] - m.s[k]) > 1e-6 * Math.max(1, Math.abs(ref[k])))
    .concat(Object.keys(agg).filter((k) => Math.abs(agg[k] - m.s[k]) > 1e-6 * Math.max(1, Math.abs(agg[k]))).map((k) => k + ' (agg)'));
  n++;
  if (diffs.length) { bad++; console.log(`  ✗ n=${m.n} ${m.storage_id} ${m.heater}: ${diffs.join(', ')}`); }
}
console.log(bad ? `✗ ${bad} von ${n} Varianten weichen ab` : `✓ ${n} Varianten identisch mit voller Simulation`);
if (bad) process.exit(1);
