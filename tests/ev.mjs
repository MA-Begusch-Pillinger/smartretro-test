// Prüft das E-Auto (ev.js) unabhängig vom Python-Port: Energiebilanz, Handrechnung und Plausibilität.
// Aufruf: node tests/ev.mjs (Teil von npm test)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runModel } from '../public/js/model/simulate.js';
import { getWeather, SIM_YEAR } from '../public/js/model/weather.js';
import { localParts } from '../public/js/model/time.js';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const read = (f) => JSON.parse(readFileSync(`${FIX}/${f}_${SIM_YEAR}.json`, 'utf8'));
const fetchFix = async (url) => ({ ok: true, status: 200,
  json: async () => (url.includes('forecast') ? { timezone: 'Europe/Vienna' } : read(url.startsWith('/api/pvgis') ? 'pvgis' : 'openmeteo')) });
const base = JSON.parse(readFileSync(path.join(FIX, '../cases.json'), 'utf8')).find((c) => c.name === 'heizkoerper_55_bedarf_4p_lueftung').payload;
const weather = await getWeather(base, { year: SIM_YEAR, fetch: fetchFix });
const run = (o) => runModel(weather, { ...base, ...o }, SIM_YEAR);
const sum = (r, k) => r.df.cols[k].reduce((a, b) => a + b, 0) / 1000;
const parts = weather.time.map((t) => localParts(t, weather.tz));

let bad = 0;
const ok = (name, cond, info = '') => { if (!cond) bad++; console.log(`${cond ? '✓' : '✗'} ${name}${info ? ` (${info})` : ''}`); };
// Anfangsladestand = Ladestand nach Stunde 0 minus erste Ladung
const sum0 = (r) => r.df.cols['EV_SoC [Wh]'][0] - r.df.cols['W_EV_ref [Wh]'][0] * 10.298 / 11;
const near = (a, b, tol) => Math.abs(a - b) <= tol;

const none = run({}), EV = { ev_km: 12000, ev_kwh100: 18, ev_battery: 60, ev_power: 11, ev_profile: 'commute' };
const R = Object.fromEntries(['now', 'night', 'pv'].map((m) => [m, run({ ...EV, ev_mode: m })]));

ok('ohne E-Auto: Ladestrom 0', sum(none, 'W_EV [Wh]') === 0);
for (const [m, r] of Object.entries(R)) {
  const c = r.df.cols, W = sum(r, 'W_EV [Wh]'), drive = sum(r, 'E_EV_drive [Wh]');
  ok(`${m}: Fahrstrom = 12.000 km × 18 kWh/100 km`, near(drive, 2160, 1e-6), `${drive.toFixed(1)} kWh`);
  ok(`${m}: Batterie-, Last-, PV- und Speicherbilanz jede Stunde 0`, ['EVFlow (=0)', 'LoadFlow (=0)', 'PVFlow (=0)'].every((k) => c[k].every((v) => Math.abs(v) < 1e-5))
    && c['StorageFlow (=0)'].slice(1).every((v) => Math.abs(v) < 1e-5));
  ok(`${m}: Gesamtlast = Last ohne Auto + Ladestrom`, c['W_total [Wh]'].every((v, i) => near(v, none.df.cols['W_total [Wh]'][i] + c['W_EV [Wh]'][i], 1e-6)));
  ok(`${m}: Ladestand zwischen 10 und 80 %, Leistung ≤ 11 kW`, c['EV_SoC [Wh]'].every((v) => v >= 6000 - 1e-6 && v <= 48000 + 1e-6) && c['W_EV [Wh]'].every((v) => v >= 0 && v <= 11000 + 1e-6));
  ok(`${m}: lädt nie, während das Auto weg ist`, c['W_EV [Wh]'].every((v, i) => { const p = parts[i], we = p.weekday >= 5; return !(v > 0 && (we ? p.hour >= 10 && p.hour < 14 : p.hour >= 10 && p.hour < 14)); }));
  const loss = 1 - drive / W;
  ok(`${m}: Ladeverluste plausibel`, loss > 0.05 && loss < 0.22, `${(loss * 100).toFixed(1)} %, ${W.toFixed(0)} kWh an der Wallbox, ${(sum(r, 'W_EV_solar [Wh]') / W * 100).toFixed(0)} % direkt aus PV`);
  // Kosten: Netzbezug und Einspeisung ändern sich genau um den Ladestrom (inkl. Speicherverlust-Änderung)
  const pvSide = (x) => sum(x, 'PV_to_load [Wh]') + sum(x, 'Storage_to_load [Wh]') + sum(x, 'Grid_to_load [Wh]');
  ok(`${m}: Mehrverbrauch = Ladestrom`, near(pvSide(r) - pvSide(none), W, 1e-6));
  ok(`${m}: vorher A und B enthalten das Auto`, ['A', 'B'].every((x) => near(sum(r, `Grid_import_before_${x} [Wh]`) - sum(none, `Grid_import_before_${x} [Wh]`), sum(r, 'W_EV_ref [Wh]'), 1e-6)));
  ok(`${m}: Vergleichsstrom vorher = Batterie-Energie ÷ 93,6 %`, near(sum(r, 'W_EV_ref [Wh]') * 10.298 / 11, drive + (c['EV_SoC [Wh]'].at(-1) - (m === 'pv' ? sum0(r) : 48000)) / 1000, 1e-6));
}
// Handrechnung: bei 11 kW sind 11 − 0,24 − 0,042·11 = 10,298 kW in der Batterie
ok('now: Ladestrom = Fahrstrom ÷ 93,6 %', near(sum(R.now, 'W_EV [Wh]'), 2160 / (10.298 / 11), 8), `${sum(R.now, 'W_EV [Wh]').toFixed(0)} / ${(2160 / (10.298 / 11)).toFixed(0)} kWh`);
ok('night: lädt nur 22–6 Uhr', R.night.df.cols['W_EV [Wh]'].every((v, i) => v === 0 || parts[i].hour >= 22 || parts[i].hour < 6));
ok('pv: tagsüber nur aus Überschuss', R.pv.df.cols['W_EV [Wh]'].every((v, i) => parts[i].hour >= 22 || parts[i].hour < 6 || near(v, R.pv.df.cols['W_EV_solar [Wh]'][i], 1e-6)));
ok('pv: mehr Sonne im Auto als sofort, nachts am wenigsten', R.pv.ev['W_EV_solar [kWh]'] > R.now.ev['W_EV_solar [kWh]'] && R.now.ev['W_EV_solar [kWh]'] >= R.night.ev['W_EV_solar [kWh]']);
const home = run({ ...EV, ev_mode: 'pv', ev_profile: 'home' }), big = run({ ...EV, ev_mode: 'pv', n_modules: 28, inverter_id: 'inv_12k_3p' }), no = run({ ...EV, ev_mode: 'pv', n_modules: 0 });
ok('pv: mehr Sonne, wenn das Auto meist zu Hause ist', home.ev['W_EV_solar [kWh]'] > R.pv.ev['W_EV_solar [kWh]']);
ok('pv: mehr Sonne mit größerer PV', big.ev['W_EV_solar [kWh]'] > R.pv.ev['W_EV_solar [kWh]']);
ok('pv ohne PV-Anlage: kein Solarstrom, Auto fährt trotzdem', no.ev['W_EV_solar [kWh]'] === 0 && no.ev['E_EV_ext [kWh]'] === 0);
const m = R.now.agg.monthly.map((r) => r['E_EV_drive [kWh]'] / new Date(SIM_YEAR, +r.month.slice(5), 0).getDate());
ok('Winterverbrauch 20–40 % über Sommer', m[0] / m[6] > 1.2 && m[0] / m[6] < 1.4, `Jänner/Juli ${(m[0] / m[6]).toFixed(2)}`);
const far = run({ ...EV, ev_mode: 'now', ev_km: 90000, ev_battery: 40 });
ok('kleine Batterie, viele km: Rest wird unterwegs geladen', far.ev['E_EV_ext [kWh]'] > 0 && far.df.cols['EVFlow (=0)'].every((v) => Math.abs(v) < 1e-5), `${far.ev['E_EV_ext [kWh]'].toFixed(0)} kWh`);
console.log(bad ? `\n✗ E-Auto: ${bad} Prüfung(en) fehlgeschlagen` : '\nE-Auto: alle Prüfungen bestanden.');
process.exit(bad ? 1 : 0);
