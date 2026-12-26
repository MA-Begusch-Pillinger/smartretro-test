// Worker-Route: /api/pvgis (aufgerufen aus src/worker.js)
// PVGIS erlaubt keine Browser-Abfragen (kein CORS). Diese Funktion leitet weiter und cached die Antwort.
// Ein historisches Jahr ändert sich nie, daher Cache für 1 Jahr.

const UPSTREAM = 'https://re.jrc.ec.europa.eu/api/v5_3/seriescalc';
const YEAR_MIN = 2005, YEAR_MAX = 2023; // PVGIS-SARAH3

// PVGIS liefert bei Wartung eine HTML-Seite mit Status 200. Nur echte Zeitreihen gelten als Antwort und dürfen in den Cache.
const isSeries = (text) => text.trimStart().startsWith('{') && text.includes('"hourly"');
const unavailable = (detail) => new Response(JSON.stringify({ error: 'PVGIS nicht erreichbar', detail }),
  { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const series = (text) => new Response(text, {
  status: 200,
  headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=31536000, immutable' },
});

function param(u, name, min, max) {
  const raw = u.searchParams.get(name);
  const v = Number(raw);
  if (raw === null || raw === '' || !Number.isFinite(v) || v < min || v > max) throw new Error(`Parameter ${name} ungültig`);
  return raw.trim();
}

export async function handlePvgis(request, ctx) {
  const u = new URL(request.url);
  let q;
  try {
    q = {
      // Auf 0,001° (≈ 100 m) runden, auch wenn ein Client genauer fragt: Datenminimierung und gemeinsamer Cache-Eintrag
      lat: String(Math.round(Number(param(u, 'lat', -90, 90)) * 1000) / 1000), lon: String(Math.round(Number(param(u, 'lon', -180, 180)) * 1000) / 1000),
      year: param(u, 'year', YEAR_MIN, YEAR_MAX), angle: param(u, 'angle', 0, 90), aspect: param(u, 'aspect', -180, 180),
    };
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), { status: 400, headers: { 'content-type': 'application/json' } });
  }

  // Gleiche Abfrage wie weather.py
  const target = `${UPSTREAM}?lat=${q.lat}&lon=${q.lon}&startyear=${q.year}&endyear=${q.year}`
    + `&angle=${q.angle}&aspect=${q.aspect}&usehorizon=1&outputformat=json&browser=1`
    + '&raddatabase=PVGIS-SARAH3&pvcalculation=0&components=1';

  const cache = caches.default;
  // c=1: Antwort mit Strahlungskomponenten (eigener Cache-Eintrag, ältere Einträge ohne Komponenten werden nicht genutzt)
  const key = new Request(`${u.origin}/api/pvgis?lat=${q.lat}&lon=${q.lon}&year=${q.year}&angle=${q.angle}&aspect=${q.aspect}&c=1`);
  const hit = await cache.match(key);
  if (hit) {
    const text = await hit.text();
    if (isSeries(text)) return series(text);
    await cache.delete(key); // früher gespeicherte Wartungsseite verwerfen
  }

  let up;
  try { up = await fetch(target, { headers: { accept: 'application/json' } }); } catch (e) { return unavailable('Netzwerkfehler'); }
  if (up.status >= 500) return unavailable(`HTTP ${up.status}`);
  if (!up.ok) {
    return new Response(JSON.stringify({ error: `PVGIS HTTP ${up.status}`, detail: (await up.text()).slice(0, 300) }),
      { status: 502, headers: { 'content-type': 'application/json' } });
  }
  const text = await up.text();
  if (!isSeries(text)) return unavailable('Antwort ist keine Zeitreihe (Wartung?)');
  const res = series(text);
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
