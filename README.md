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
  ev.js        ← EV.py        (E-Auto mit Wallbox: sofort, nachts, PV-Überschuss)
  logic.js     ← LOGIC.py
  grid.js      ← GRID.py      (Referenz A und B)
  aggregate.js ← DA.py
  dex.js       ← DEx.py
  simulate.js  ← app.py /api/convert (gleiches JSON-Format)
  wcache.js    Wetter-Cache im Browser (Cache Storage, Schlüssel = Abfrage-URL, max. 64 Einträge)
  wstats.js    Wetteransicht: Beschreibung je Größe, Mittel Stunde/Tag/Woche/Monat/Jahr, Prüfungen des Abrufs
wetter.html  (unter public/) eigene Wetterseite: Diagramm, Quellen-Tabelle, Prüftabelle, Wertetabelle + CSV
tipps.html   (unter public/) Energiespartipps: 3 Fragen (oder Angaben aus dem Rechner, sessionStorage `sr_house`), Top 3 in €, Rest nach Aufwand, Merkliste, Schätzspiel
js/tips-model.js   (unter public/) Rechnung dazu, Preise aus db.js; Quellen: klimaaktiv, Umweltbundesamt, eigene Annahmen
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
node tests/ev.mjs     # nur E-Auto (Energiebilanz, Handrechnung; ohne Python)
node tests/tips.mjs   # nur Energiespartipps (ohne Python)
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

## Modellannahmen (Python und JS gleich)

- Simulationsjahr fest = Wetterjahr 2023 (`SIM_YEAR`): Wochentage, Feiertage und Sommerzeit hängen nicht vom heutigen Datum ab.
- Sole-Wärmepumpe (Flächenkollektor): Sole-Eintritt = Erdreich 1–2,55 m minus 5 K, nie unter −5 °C.
- Fehlende Wärme (Heizfenster oder WP zu klein) wird als Direktstrom aus dem Netz bewertet (`W_unmet`): Sie zählt zum Netzbezug vorher A und nachher und zum Bedarf in der Autarkie, aber nicht zu `W_total`.
- Speicher: `initial_SoC`, `SoC_min`, `SoC_max` als Anteil 0..1. Eingabeseite: 10–100 %, einstellbar.
- Einspeise-Limit: immer sichtbar, frei wählbar (Standard 4 kW).
- PVGIS-Ausfall (5xx, Netzwerkfehler, Wartungsseite): Einstrahlung ersatzweise aus Open-Meteo (DNI, DHI, GHI) nach Hay-Davies (`openMeteoAsPvgis`/`openmeteo_as_pvgis`), ohne Geländehorizont, mit Hinweis im Ergebnis. Vergleich Graz 2023 mit PVGIS: S30 +1,3 %, O30 +1,0 %, N30 −4,1 %, S90 −1,6 %, N90 +16,1 % Jahreseinstrahlung.
- PVGIS mit `components=1` (direkt, diffus, reflektiert). Reflexionsverluste am Modulglas nach Martin & Ruiz wie PVGIS (`solar.js`/`solar.py`, Sonnenstand zum PVGIS-Zeitpunkt HH:10 UTC). Graz S30: ca. 3 %.
- DC-Systemverluste als Produkt aus Verschmutzung 2 %, Schnee 2 %, Mismatch 2 %, DC-Kabel 1,5 %, Erstdegradation 1,5 % (= 91,3 %).
- Wechselrichter: AC-Leistung als Fixpunkt P_AC = η(P_AC/P_r) · P_DC (exakt, kein Raster).
- Speicher: 95 % Lade- und Entladewirkungsgrad, Selbstentladung 2 %/Monat, Eigenverbrauch 10 W als Dauerlast (`W_bat_standby`, nicht in „vorher A“).
- E-Auto (`ev_km` = 0: keines): Fahrstrom je Tag nach Temperatur verteilt (+1,25 %/K unter 20 °C, Jahressumme bleibt `ev_km × ev_kwh100`), Ladeverlust 240 W + 4,2 %, Laden bis 80 %, Überschussladen ab 1,4 kW vor dem Hausspeicher, nachts Reserve aus dem Netz. Zählt vorher A, vorher B und nachher; vorher mit voller Leistung geladen (`W_EV_ref`). Stundenmittel: Der Solaranteil ist bei wechselnder Bewölkung real etwas kleiner.
