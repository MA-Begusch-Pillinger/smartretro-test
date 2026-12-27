// Wetter-Cache im Browser (Cache Storage, auch im Web Worker verfügbar).
// Referenzjahr-Daten ändern sich nicht mehr: einmal laden, danach aus dem Cache. Schlüssel = Abfrage-URL.
const NAME = 'smartretro-wetter-v2'; // v2: mit Speicherzeitpunkt
const MAX = 64; // Einträge (je Standort/Ausrichtung 2 Abfragen + Zeitzone + Norm-Außentemperatur)
const MAX_AGE = 90 * 864e5; // 90 Tage, danach wird neu geladen (Speicherdauer laut Datenschutzerklärung)

const origin = () => (typeof self !== 'undefined' && self.location ? self.location.href : 'http://localhost/');

// Nur JSON gilt als Wetterantwort (PVGIS lieferte bei Wartung eine HTML-Seite mit Status 200).
const isJson = async (r) => (await r.clone().text()).trimStart().startsWith('{');

/** fetch-Ersatz mit Cache. HTTP-Cache des Browsers bleibt außen vor, dort können alte Wartungsseiten liegen. Ohne Cache Storage (Node, http ohne localhost) normales fetch. */
export function cachedFetch(base = (u) => fetch(u, { cache: 'no-store' })) {
  return async (url) => {
    if (typeof caches === 'undefined') return base(url);
    let c;
    const key = new URL(url, origin()).href;
    try {
      c = await caches.open(NAME);
      const hit = await c.match(key);
      if (hit && Date.now() - Number(hit.headers.get('x-sr-saved') || 0) < MAX_AGE && await isJson(hit)) return hit;
      if (hit) await c.delete(key);
    } catch (e) { return base(url); }
    const r = await base(url);
    if (r.ok && await isJson(r)) {
      try {
        const h = new Headers(r.headers); h.set('x-sr-saved', String(Date.now()));
        await c.put(key, new Response(await r.clone().blob(), { status: r.status, headers: h }));
        const keys = await c.keys(); // in Einfügereihenfolge → älteste zuerst löschen
        for (let i = 0; i < keys.length - MAX; i++) await c.delete(keys[i]);
      } catch (e) { /* Speicher voll o. ä.: ohne Cache weiter */ }
    }
    return r;
  };
}

/** Cache leeren (z. B. für Tests). */
export async function clearWeatherCache() {
  if (typeof caches !== 'undefined') await caches.delete(NAME);
}

// Alten Cache ohne Ablaufdatum entfernen
if (typeof caches !== 'undefined') caches.delete('smartretro-wetter-v1').catch(() => {});
