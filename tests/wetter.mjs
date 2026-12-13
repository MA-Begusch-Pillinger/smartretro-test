// Test der Wetteransicht (wstats.js) auf den Fixture-Wetterdaten, ohne Netzwerk.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { buildWeather, REF_YEAR } from '../public/js/model/weather.js';
import { aggregate, annualStats, checks, isoWeek, toCsv, VARS } from '../public/js/model/wstats.js';

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const pvgis = { [REF_YEAR]: JSON.parse(readFileSync(`${FIX}/pvgis_${REF_YEAR}.json`, 'utf8')) };
const om = { [REF_YEAR]: JSON.parse(readFileSync(`${FIX}/openmeteo_${REF_YEAR}.json`, 'utf8')) };
const tz = 'Europe/Vienna', W = buildWeather(REF_YEAR, tz, pvgis, om);

assert.deepEqual(isoWeek(2023, 1, 1), { wy: 2022, w: 52, monday: '2022-12-26' });
assert.deepEqual(isoWeek(2023, 1, 2), { wy: 2023, w: 1, monday: '2023-01-02' });
assert.equal(isoWeek(2023, 12, 31).w, 52);

const h = aggregate(W, 'h'), d = aggregate(W, 'd'), w = aggregate(W, 'w'), m = aggregate(W, 'm');
assert.equal(h.x.length, 8760);
assert.equal(d.x.length, 365);
assert.equal(m.x.length, 12);
assert.equal(w.x.length, 53); // KW 52/2022 (nur 1.1.) + KW 1–52/2023
assert.equal(d.n.reduce((a, b) => a + b, 0), 8760);
assert.deepEqual([d.n[0], d.n[84], d.n[301]], [24, 23, 25]); // 1.1., Sommerzeit 26.3., Winterzeit 29.10.

const st = annualStats(W);
for (const v of VARS) {
  // Jahresmittel = stundengewichtetes Mittel der Monatsmittel
  const mm = m.cols[v.key].reduce((s, x, i) => s + x * m.n[i], 0) / 8760;
  assert.ok(Math.abs(mm - st[v.key].mean) < 1e-9, v.key);
}
// Januar-Mittel direkt nachrechnen
const jan = W.cols['T_2m [°C]'].slice(0, 744).reduce((a, b) => a + b, 0) / 744;
assert.ok(Math.abs(jan - m.cols['T_2m [°C]'][0]) < 1e-9);

const c = checks({ Y: REF_YEAR, tz, pvgis, om }, W, REF_YEAR);
for (const n of ['Stunden geliefert', 'Zeitschritte ≠ 1 h', 'Zeitraum (UTC)']) {
  for (const x of c.filter((x) => x.name === n)) assert.equal(x.status, 'ok', `${x.group}: ${n} = ${x.value}`);
}
assert.equal(c.find((x) => x.group === 'Zeitbezug').status, 'ok', 'Tagesgang PVGIS/Open-Meteo zeitgleich');

const csv = toCsv(m, 'm').split('\r\n');
assert.equal(csv.length, 13);
assert.match(csv[1], /^01\/2023;744;/);

console.log(`✓ Wetteransicht: Aggregation (8760 h, 365 d, 53 KW, 12 M), Jahresmittel, ${c.length} Prüfungen, CSV`);
for (const x of c) console.log(`  ${x.status.padEnd(4)} ${x.group} | ${x.name}: ${x.value}`);
