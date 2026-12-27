// Test: PVGIS-Wartungsseite (HTML mit Status 200) wird erkannt, nie gecacht und verdrängt keine guten Daten.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const HTML = '<!DOCTYPE html><html><body>temporarily unavailable</body></html>';
const GOOD = JSON.stringify({ outputs: { hourly: [] } });

// Cache-API-Attrappe (Worker: caches.default, Browser: caches.open)
const store = new Map(), k = (r) => (typeof r === 'string' ? r : r.url);
const cache = {
  match: async (r) => store.get(k(r))?.clone(),
  put: async (r, res) => { store.set(k(r), res); },
  delete: async (r) => store.delete(k(r)),
  keys: async () => [...store.keys()],
};
globalThis.caches = { default: cache, open: async () => cache, delete: async () => true };

let upstream; // Antwort des Wetterdienstes
let calls = 0;
globalThis.fetch = async () => { calls++; return upstream(); };
const reply = (body, status = 200) => () => new Response(body, { status });

// --- Worker-Route ---
const { handlePvgis } = await import('../src/pvgis.js');
const ask = async () => {
  const jobs = [];
  const r = await handlePvgis(new Request('https://x.test/api/pvgis?lat=47.07&lon=15.44&year=2023&angle=30&aspect=0'), { waitUntil: (p) => jobs.push(p) });
  await Promise.all(jobs);
  return r;
};
for (const down of [reply(HTML), reply('x', 503), () => { throw new TypeError('network'); }]) {
  upstream = down;
  assert.equal((await ask()).status, 503);
  assert.equal(store.size, 0, 'Ausfall darf nicht gecacht werden');
}
upstream = reply('{"message":"Location over the sea"}', 400);
assert.equal((await ask()).status, 502);
upstream = reply(GOOD);
assert.equal(await (await ask()).text(), GOOD);
assert.equal(store.size, 1);
upstream = reply(HTML);
assert.equal(await (await ask()).text(), GOOD, 'guter Eintrag bleibt trotz Ausfall nutzbar');
const [key] = store.keys();
store.set(key, new Response(HTML)); // Altlast
assert.equal((await ask()).status, 503);
assert.equal(store.size, 0, 'Altlast entfernt');

// --- Browser-Cache ---
const { cachedFetch } = await import('../public/js/model/wcache.js');
const url = 'https://x.test/w', saved = (body) => new Response(body, { headers: { 'x-sr-saved': String(Date.now()) } });
await cachedFetch()(url);
assert.equal(store.size, 0);
store.set(url, saved(HTML));
upstream = reply(GOOD);
assert.equal(await (await cachedFetch()(url)).text(), GOOD);
assert.equal(await store.get(url).clone().text(), GOOD, 'Altlast ersetzt');
calls = 0;
await cachedFetch()(url);
assert.equal(calls, 0, 'guter Eintrag kommt aus dem Cache');

// --- Ersatzrechnung und Fehlermeldung ---
const { buildWeather, loadWeatherRaw, openMeteoAsPvgis } = await import('../public/js/model/weather.js');
const { checks } = await import('../public/js/model/wstats.js');
const fix = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}_2023.json`, import.meta.url), 'utf8'));
const p = { lat: 47.07, lng: 15.44, tilt: 30, azim: 0 }, J = (d) => new Response(JSON.stringify(d));
const net = (pvgis) => async (u) => (u.includes('/api/pvgis') ? pvgis() : u.includes('direct_normal') ? J(fix('openmeteo_rad')) : u.includes('archive') ? J(fix('openmeteo')) : J({ timezone: 'Europe/Vienna' }));
const raw = await loadWeatherRaw(p, { fetch: net(() => new Response(HTML)) });
const W = buildWeather(raw.Y, raw.tz, raw.pvgis, raw.om);
assert.equal(W.pvSource, 'openmeteo');
assert.ok(W.cols['GTI [W/m²]'].every(Number.isFinite));
assert.ok(checks(raw, W, raw.Y).some((c) => c.group === 'PVGIS' && c.status === 'warn'));
assert.equal(buildWeather(2023, raw.tz, { 2023: fix('pvgis') }, raw.om).pvSource, 'pvgis');
// Abgelehnte Abfrage (z. B. Ort außerhalb der Abdeckung) ist kein Ausfall
await assert.rejects(loadWeatherRaw(p, { fetch: net(() => new Response('{}', { status: 502 })) }), /HTTP 502/);
await assert.rejects(loadWeatherRaw(p, { fetch: async (u) => (u.includes('archive-api') ? new Response(HTML) : new Response('{}')) }), { code: 'WEATHER_DOWN' });

// Waagrechte Fläche: Direkt + diffus = DNI·cos(Zenit) + DHI, keine Bodenreflexion
const flat = openMeteoAsPvgis({ ...p, tilt: 0 }, { hourly: { time: ['2023-06-21T11:00', '2023-06-21T12:00'], temperature_2m: [20, 21], shortwave_radiation: [0, 700] } },
  { hourly: { direct_normal_irradiance: [0, 600], diffuse_radiation: [0, 150] } }).outputs.hourly[0];
assert.equal(flat.time, '20230621:1110');
assert.ok(Math.abs(flat['Gd(i)'] - 150) < 1e-9 && flat['Gr(i)'] === 0);
assert.ok(Math.abs(flat['Gb(i)'] - 600 * Math.sin(66 * Math.PI / 180)) < 8, 'Sonnenhöhe Graz 21.6. mittags ≈ 66°');

console.log('✓ Ausfall Wetterdienst: Wartungsseite erkannt, nicht gecacht, Ersatzrechnung mit Open-Meteo');
