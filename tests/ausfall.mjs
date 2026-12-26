// Test: PVGIS-Wartungsseite (HTML mit Status 200) wird erkannt, nie gecacht und verdrängt keine guten Daten.
import assert from 'node:assert/strict';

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

// --- Fehlermeldung ---
const { loadWeatherRaw } = await import('../public/js/model/weather.js');
const p = { lat: 47.07, lng: 15.44, tilt: 30, azim: 0 };
const load = (bad) => loadWeatherRaw(p, { fetch: async (u) => (u.includes(bad) ? new Response(HTML) : new Response('{}')) });
await assert.rejects(load('/api/pvgis'), { code: 'PVGIS_DOWN' });
await assert.rejects(load('archive-api'), { code: 'WEATHER_DOWN' });

console.log('✓ Ausfall Wetterdienst: Wartungsseite erkannt, nicht gecacht, verständlicher Fehlercode');
