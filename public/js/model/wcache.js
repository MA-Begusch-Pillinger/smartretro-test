// Wetter-Cache im Browser (Cache Storage, auch im Web Worker verfügbar).
// Referenzjahr-Daten ändern sich nicht mehr: einmal laden, danach aus dem Cache. Schlüssel = Abfrage-URL.
const NAME = 'smartretro-wetter-v1';
const MAX = 64; // Einträge (je Standort/Ausrichtung 2 Abfragen + Zeitzone + Norm-Außentemperatur)

const origin = () => (typeof self !== 'undefined' && self.location ? self.location.href : 'http://localhost/');

/** fetch-Ersatz mit Cache. Ohne Cache Storage (Node, http ohne localhost) normales fetch. */
export function cachedFetch(base = (u) => fetch(u)) {
  return async (url) => {
    if (typeof caches === 'undefined') return base(url);
    let c;
    const key = new URL(url, origin()).href;
    try {
      c = await caches.open(NAME);
      const hit = await c.match(key);
      if (hit) return hit;
    } catch (e) { return base(url); }
    const r = await base(url);
    if (r.ok) {
      try {
        await c.put(key, r.clone());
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
