// Paritätstest: JS-Modell gegen die Python-Referenz (Flask /api/convert) auf identischen Fixture-Wetterdaten.
// Aufruf: npm test   (Python-Repo unter ../smartretro oder via SMARTRETRO_PY=<pfad>)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { simulate } from '../public/js/model/simulate.js';
import { holidaysAT } from '../public/js/model/holidays.js';
import { openMeteoUrl, pvgisUrl } from '../public/js/model/weather.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures');
const YEAR = 2026;
const cases = JSON.parse(readFileSync(path.join(HERE, 'cases.json'), 'utf8'));

let pyOutPath = process.env.PY_OUT;
if (!pyOutPath) {
  const pyRepo = process.env.SMARTRETRO_PY || path.resolve(HERE, '../../smartretro');
  pyOutPath = path.join(os.tmpdir(), 'smartretro_py_out.json');
  execFileSync(process.env.PYTHON || 'python3', [path.join(HERE, 'run_python.py'), pyRepo, pyOutPath], { stdio: 'inherit' });
}
const PY = JSON.parse(readFileSync(pyOutPath, 'utf8').replace(/\bNaN\b/g, 'null').replace(/-?Infinity/g, 'null'));

const fixtureFetch = (tz) => async (url) => {
  let data;
  if (url.includes('forecast')) data = { timezone: tz };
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
  const js = await simulate(c.payload, { year: YEAR, fetch: fixtureFetch(c.tz) });
  console.log(`  JS-Rechenzeit: ${(performance.now() - t0).toFixed(0)} ms`);
  const py = PY[c.name];
  compareRows('Stundenwerte', py.df, js.df, new Set(['time']));
  for (const lvl of ['df_daily_agg', 'df_weekly_agg', 'df_monthly_agg', 'df_yearly_agg']) {
    compareRows(lvl, py[lvl], js[lvl], new Set(['date', 'week', 'month', 'year']));
  }
  compareRows('Netz-KPIs', [py.grid], [js.grid]);
  compareRows('Heiz-KPIs (Unterdeckung)', [py.heat], [js.heat]);
  const vb = Object.keys(py.values).filter((k) => py.values[k] !== js.values[k]);
  if (vb.length) { failures += vb.length; console.log('  ✗ Jahreswerte (Strings):', vb.map((k) => `${k}: ${py.values[k]} vs ${js.values[k]}`).join('; ')); }
  else console.log(`  ✓ Jahreswerte (${Object.keys(py.values).length} Strings identisch)`);
}
const hb = Object.entries(PY._holidays).filter(([y, l]) => JSON.stringify(l) !== JSON.stringify([...holidaysAT(+y)].sort()));
if (hb.length) { failures += hb.length; console.log('✗ Feiertage AT abweichend in', hb.map(([y]) => y).join(', ')); }
else console.log(`✓ Feiertage AT identisch mit python-holidays (${Object.keys(PY._holidays).length} Jahre)`);
console.log(failures ? `\n${failures} Abweichung(en)` : '\nAlle Fälle identisch (Toleranz 1e-6 abs + 1e-9 rel).');
process.exit(failures ? 1 : 0);
