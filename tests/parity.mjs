// Paritätstest: JS-Modell gegen die Python-Referenz (Flask /api/convert) auf identischen Fixture-Wetterdaten.
// Aufruf: npm test   (Python-Repo unter ../smartretro oder via SMARTRETRO_PY=<pfad>)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { simulate } from '../public/js/model/simulate.js';
import { holidaysAT } from '../public/js/model/holidays.js';
import { openMeteoUrl, pvgisUrl, SIM_YEAR } from '../public/js/model/weather.js';
import * as SZ from '../public/js/model/sizing.js';
import { INVERTERS } from '../public/js/model/db.js';
import * as FIN from '../public/js/model/fin.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures');
const YEAR = SIM_YEAR; // Python rechnet fest im Simulationsjahr (weather.SIM_YEAR)
const cases = JSON.parse(readFileSync(path.join(HERE, 'cases.json'), 'utf8'));

let pyOutPath = process.env.PY_OUT;
if (!pyOutPath) {
  const pyRepo = process.env.SMARTRETRO_PY || path.resolve(HERE, '../../smartretro');
  pyOutPath = path.join(os.tmpdir(), 'smartretro_py_out.json');
  execFileSync(process.env.PYTHON || 'python3', [path.join(HERE, 'run_python.py'), pyRepo, pyOutPath], { stdio: 'inherit' });
}
const PY = JSON.parse(readFileSync(pyOutPath, 'utf8').replace(/\bNaN\b/g, 'null').replace(/-?Infinity/g, 'null'));

const fixtureFetch = (tz, down = false) => async (url) => {
  let data;
  if (url.includes('forecast')) data = { timezone: tz };
  else if (down && url.startsWith('/api/pvgis')) return { ok: false, status: 503 };
  else if (url.includes('direct_normal_irradiance')) data = JSON.parse(readFileSync(`${FIX}/openmeteo_rad_${url.match(/start_date=(\d{4})/)[1]}.json`, 'utf8'));
  else if (url.startsWith('/api/pvgis')) data = JSON.parse(readFileSync(`${FIX}/pvgis_${new URL(url, 'http://x').searchParams.get('year')}.json`, 'utf8'));
  else data = JSON.parse(readFileSync(`${FIX}/openmeteo_${url.match(/start_date=(\d{4})/)[1]}.json`, 'utf8'));
  return { ok: true, status: 200, json: async () => data };
};

const close = (a, b) => {
  const na = a === null || Number.isNaN(a), nb = b === null || Number.isNaN(b);
  if (na || nb) return na && nb;
  if (typeof a === 'boolean' || typeof b === 'boolean') return Number(a) === Number(b);
  return Math.abs(a - b) <= 1e-6 + 1e-9 * Math.max(Math.abs(a), Math.abs(b));
};

let failures = 0;

// Ausrichtung: Open-Meteo braucht "azimuth" (unbekannte Parameter werden still ignoriert → immer Süd), Werte -180..180
{
  const p = { lat: 47, lng: 15, tilt: 90, azim: 270 };
  const om = openMeteoUrl(p, 2023), pv = new URL(pvgisUrl(p, 2023), 'http://x');
  const ok = /[?&]azimuth=-90(&|$)/.test(om) && !/[?&]azim=/.test(om) && pv.searchParams.get('aspect') === '-90';
  if (!ok) { failures++; console.log('✗ Azimut-Parameter in den Wetter-URLs falsch:', om, pv.search); }
  else console.log('✓ Azimut-Parameter (Open-Meteo azimuth, PVGIS aspect, normiert auf -180..180)');
}
function compareRows(label, pyRows, jsRows, skip = new Set()) {
  if (pyRows.length !== jsRows.length) { console.log(`  ✗ ${label}: Zeilen ${pyRows.length} (py) vs ${jsRows.length} (js)`); failures++; return; }
  const bad = new Map();
  for (const k of Object.keys(pyRows[0])) {
    if (skip.has(k)) continue;
    if (!(k in jsRows[0])) { bad.set(k, 'fehlt in JS'); continue; }
    for (let i = 0; i < pyRows.length; i++) {
      if (!close(pyRows[i][k], jsRows[i][k])) { bad.set(k, `Zeile ${i}: py=${pyRows[i][k]} js=${jsRows[i][k]}`); break; }
    }
  }
  for (const k of Object.keys(jsRows[0])) if (!skip.has(k) && !(k in pyRows[0])) bad.set(k, 'fehlt in Python');
  if (bad.size) { failures += bad.size; console.log(`  ✗ ${label}:`); for (const [k, v] of bad) console.log(`      ${k}: ${v}`); }
  else console.log(`  ✓ ${label} (${pyRows.length} Zeilen × ${Object.keys(pyRows[0]).length - skip.size} Spalten)`);
}

for (const c of cases) {
  console.log(`Fall ${c.name} (${c.tz})`);
  const t0 = performance.now();
  const js = await simulate(c.payload, { year: YEAR, fetch: fixtureFetch(c.tz, c.pvgis_down) });
  if (js.pvSource !== (c.pvgis_down ? 'openmeteo' : 'pvgis')) { failures++; console.log('  ✗ pvSource:', js.pvSource); }
  console.log(`  JS-Rechenzeit: ${(performance.now() - t0).toFixed(0)} ms`);
  const py = PY[c.name];
  compareRows('Stundenwerte', py.df, js.df, new Set(['time']));
  for (const lvl of ['df_daily_agg', 'df_weekly_agg', 'df_monthly_agg', 'df_yearly_agg']) {
    compareRows(lvl, py[lvl], js[lvl], new Set(['date', 'week', 'month', 'year']));
  }
  compareRows('Netz-KPIs', [py.grid], [js.grid]);
  compareRows('Heiz-KPIs (Unterdeckung)', [py.heat], [js.heat]);
  compareRows('E-Auto-KPIs', [py.ev], [js.ev]);
  const vb = Object.keys(py.values).filter((k) => py.values[k] !== js.values[k]);
  if (vb.length) { failures += vb.length; console.log('  ✗ Jahreswerte (Strings):', vb.map((k) => `${k}: ${py.values[k]} vs ${js.values[k]}`).join('; ')); }
  else console.log(`  ✓ Jahreswerte (${Object.keys(py.values).length} Strings identisch)`);
}
const hb = Object.entries(PY._holidays).filter(([y, l]) => JSON.stringify(l) !== JSON.stringify([...holidaysAT(+y)].sort()));
if (hb.length) { failures += hb.length; console.log('✗ Feiertage AT abweichend in', hb.map(([y]) => y).join(', ')); }
else console.log(`✓ Feiertage AT identisch mit python-holidays (${Object.keys(PY._holidays).length} Jahre)`);
// Auslegung (sizing.js vs sizing.py)
{
  const P = PY._sizing, C = JSON.parse(readFileSync(path.join(HERE, 'sizing_cases.json'), 'utf8'));
  const deepClose = (a, b) => {
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepClose(x, b[i]));
    if (a && typeof a === 'object') return b && typeof b === 'object' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => deepClose(a[k], b[k]));
    if (typeof a === 'number' || typeof b === 'number') return close(a ?? NaN, b ?? NaN) || (a === b);
    return a === b;
  };
  const fix = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v === Infinity || v === -Infinity ? null : v)));
  let bad = 0;
  const ids = Object.keys(INVERTERS).sort((a, b) => INVERTERS[a].P_AC_r - INVERTERS[b].P_AC_r);
  for (const n of C.n_modules) {
    const js = { suggest: SZ.suggestInverter(n), checks: ids.map((i) => SZ.checkInverter(n, i)) };
    if (!deepClose(fix(P.inverter[n]), fix(js))) { bad++; if (bad < 4) console.log('  ✗ WR n=' + n, JSON.stringify(P.inverter[n]).slice(0, 300), '\n    js', JSON.stringify(js).slice(0, 300)); }
  }
  C.heat.forEach((h, i) => {
    const load = SZ.heatLoad(h.U, h.A_env, h.living, h.T_int, h.T_ne);
    const m = h.dhw_mode ?? 'noon', tf = h.T_flow ?? 35;
    const q = SZ.requiredHpPower(load['Phi_HL [W]'], h.heat_start, h.heat_hours, m, SZ.dhwDayWh(h.persons ?? null));
    const js = { load, hours: SZ.heatingHours(h.heat_start, h.heat_hours, m), q_req: q, hp: SZ.suggestHp(q, null, 'brine', tf), hp_air: SZ.suggestHp(q, h.T_ne, 'air', tf) };
    if (!deepClose(fix(P.heat[i]), fix(js))) { bad++; console.log('  ✗ Heizlast Fall ' + i, JSON.stringify(P.heat[i]), '\n    js', JSON.stringify(fix(js))); }
  });
  const d = P.daily;
  const dt = [SZ.designTemperature(d, 1), SZ.designTemperature(d.concat(d), 2), SZ.designTemperature(Array(20).fill(d).flat(), 20), SZ.designTemperature(Array(5).fill(null).concat(d.slice(0, 40)), 4)];
  if (!deepClose(P.design_T, dt)) { bad++; console.log('  ✗ Norm-Außentemperatur', P.design_T, dt); }
  failures += bad;
  console.log(bad ? `Auslegung: ${bad} Abweichungen` : `✓ Auslegung (WR-Prüfung ${C.n_modules.length}×${ids.length}, Heizlast ${C.heat.length} Fälle, Norm-Außentemperatur: ${dt.map((x) => x.toFixed(2)).join(' / ')} °C)`);
}

// Finanzrechnung (fin.js vs FIN.py)
{
  const P = PY._fin, C = JSON.parse(readFileSync(path.join(HERE, 'fin_cases.json'), 'utf8'));
  let bad = 0, i = 0;
  const same = (a, b) => (a === null || b === null ? a === b : close(a, b));
  if (JSON.stringify(P.scenarios) !== JSON.stringify(FIN.SCENARIOS) || JSON.stringify(P.params) !== JSON.stringify(FIN.FIN_PARAMS) || JSON.stringify(P.co2) !== JSON.stringify(FIN.CO2_G_KWH)) { bad++; console.log('  ✗ Szenarien/Parameter abweichend'); }
  for (const c of C) for (const s of Object.values(FIN.SCENARIOS)) {
    const py = P.cases[i++], js = FIN.finance(c.inp, { years: c.years, rate: c.rate, degr: c.degr, sc: { ...s, fuel: s.fuel[c.fuel] } });
    for (const k of ['npv', 'sum_nominal', 'sum_real', 'payback_dyn', 'payback_nom']) if (!same(py[k], js[k])) { bad++; console.log(`  ✗ Fin Fall ${i}: ${k} py=${py[k]} js=${js[k]}`); }
    if (!same(py.irr, js.irr) && !(py.irr !== null && js.irr !== null && Math.abs(py.irr - js.irr) < 1e-9)) { bad++; console.log(`  ✗ Fin Fall ${i}: irr py=${py.irr} js=${js.irr}`); }
    py.rows.forEach((r, j) => { for (const k of Object.keys(r)) if (!same(r[k], js.rows[j][k])) { bad++; if (bad < 6) console.log(`  ✗ Fin Fall ${i} Jahr ${j + 1}: ${k}`); } });
  }
  failures += bad;
  console.log(bad ? `Finanzrechnung: ${bad} Abweichungen` : `✓ Finanzrechnung (${C.length} Fälle × 3 Szenarien, Jahreswerte, NPV, Amortisation, IRR)`);
}

console.log(failures ? `\n${failures} Abweichung(en)` : '\nAlle Fälle identisch (Toleranz 1e-6 abs + 1e-9 rel).');
process.exit(failures ? 1 : 0);
