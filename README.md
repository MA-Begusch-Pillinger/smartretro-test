# SmartRetro (Browser-Version)

Die SmartRetro-Jahressimulation (8.760 Stunden: PV, Wärmepumpe, Speicher, Bilanz, Netz vorher/nachher) läuft hier komplett **im Browser**. Es gibt keinen Server, der aufwachen muss. Gehostet wird gratis als **Cloudflare Worker mit statischen Dateien**.

| Teil | Ort | Kosten |
|---|---|---|
| Seiten + Rechenmodell (JS) | `public/` (`index.html`, `eingabe.html`, `js/`) | Cloudflare Workers Static Assets, gratis |
| Wetter Open-Meteo | direkt aus dem Browser | gratis (nicht-kommerziell, bis 10.000 Abfragen/Tag) |
| Wetter PVGIS | `src/pvgis.js` (Worker-Route `/api/pvgis`, Proxy + Cache 1 Jahr) | im Workers-Gratiskontingent (100.000 Anfragen/Tag) |

Das Python-Repo `smartretro` bleibt die **Referenz**. `npm test` prüft, dass JS und Python dieselben Zahlen liefern.

## Aufbau

```
public/        alles, was ausgeliefert wird (HTML, Bilder, js/)
js/model/      (unter public/) 1:1-Port der Python-Module
  weather.js   ← weather.py   (Referenzjahr 2023: PVGIS für PV, Open-Meteo als Vergleich + WP-Temperaturen)
  pv.js        ← PV.py        (+ database_pv / database_inverter → db.js)
  ti.js        ← Ti.py
  hp.js        ← HP.py        (Heizfenster einstellbar: heat_start, heat_hours)
  slp.js       ← SLP.py       (H25.xlsx → h25.js, AT-Feiertage → holidays.js)
  logic.js     ← LOGIC.py
  grid.js      ← GRID.py      (Referenz A und B)
  aggregate.js ← DA.py
  dex.js       ← DEx.py
  simulate.js  ← app.py /api/convert (gleiches JSON-Format)
  wcache.js    Wetter-Cache im Browser (Cache Storage, Schlüssel = Abfrage-URL, max. 64 Einträge)
  wstats.js    Wetteransicht: Beschreibung je Größe, Mittel Stunde/Tag/Woche/Monat/Jahr, Prüfungen des Abrufs
wetter.html  (unter public/) eigene Wetterseite: Diagramm, Quellen-Tabelle, Prüftabelle, Wertetabelle + CSV
js/sim-worker.js   (unter public/) Web Worker, damit die Seite während der Rechnung bedienbar bleibt
src/worker.js      Worker-Einstieg: /api/* hier, alles andere aus public/
src/pvgis.js       PVGIS-Weiterleitung (PVGIS erlaubt keine Browser-Abfragen)
wrangler.jsonc     Cloudflare-Konfiguration
tests/         Paritätstest JS ↔ Python
```

## Paritätstest

Voraussetzung: Node ≥ 18, Python 3 mit den Paketen aus `smartretro/requirements.txt`, das Python-Repo daneben unter `../smartretro` (oder `SMARTRETRO_PY=<pfad>`).

```bash
npm test          # Parität + Wetteransicht
npm run test:wetter   # nur Wetteransicht (ohne Python)
```

Der Test ruft die echte Flask-Route `/api/convert` auf, mit synthetischen Wetterdaten in `tests/fixtures/` (gleiches Format wie die APIs, daher ohne Netzwerk). Verglichen werden alle Stundenspalten, Tages-/Wochen-/Monats-/Jahreswerte, Netz-KPIs, Jahreswert-Strings und die AT-Feiertage 2015–2045. Acht Fälle: Standard, ohne Speicher, starkes Kühlen, andere Zeitzone, Heizfenster 9–12 Uhr, Heizfenster 22–6 Uhr, Nordfassade 90°, Azimut außerhalb -180…180. Dazu ein Check, dass die Wetter-URLs den Azimut richtig übergeben (Open-Meteo `azimuth`, PVGIS `aspect`). Dazu die Heiz-KPIs (Unterdeckung).

## Einrichtung Cloudflare (Worker, einmalig)

1. <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → **Import a repository** → GitHub → **smartretro-test**.
2. Worker-Name `rechner` (muss zu `name` in `wrangler.jsonc` passen, sonst bricht der Build ab), Build command leer, Deploy command `npx wrangler deploy`, Branch `main`.
3. Deploy. Die Seite läuft dann unter `https://rechner.smartretro.workers.dev` (Account-Subdomain `smartretro`). Jeder Push auf `main` deployt neu.
4. **Google Maps:** In der Google Cloud Console beim API-Key unter *Website-Einschränkungen* `https://rechner.smartretro.workers.dev/*` ergänzen (für Vorschau-Versionen zusätzlich `https://*-rechner.smartretro.workers.dev/*`). Sonst lädt die Karte nicht (die Seite fällt dann auf Graz zurück).
5. Test: Simulation starten. Im Browser-Netzwerk-Tab sollten `archive-api.open-meteo.com` und `/api/pvgis` erscheinen, sonst nichts.

Lokal: `npx wrangler dev` startet Seite und `/api/pvgis` unter <http://localhost:8787>.

Wenn `smartretro.pages.dev` später auf diese Version umgestellt werden soll: dort die Datei `_redirects` (leitet aktuell alles auf Render um) entfernen oder das Projekt auf dieses Repo umhängen.

## Bekannte, bewusst übernommene Eigenheiten (Parität zu Python)

- `initial_SoC`: Das Frontend schickt einen Anteil (0,5), `LOGIC.py` teilt nochmals durch 100. Der Speicher startet daher bei 0,5 % statt 50 %.
- `Ti.py`: Ist die Tagestemperatur ganzzahlig (z. B. 21), werden Nacht-/Wochenendwerte auf ganze Grad abgeschnitten (17,5 → 17), weil numpy den Datentyp von `T_day` übernimmt.
- `SLP.py`: Das H25-Profil legt 24 Werte je Tag positionsweise auf den Stundenkalender. Nach der Sommerzeitumstellung verschiebt es sich bis Oktober um eine Stunde.

Diese Punkte sollten in Python und JS gemeinsam behoben werden, damit der Paritätstest grün bleibt.
