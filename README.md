# SmartRetro (Browser-Version)

Die SmartRetro-Jahressimulation (8.760 Stunden: PV, Wärmepumpe, Speicher, Bilanz, Netz vorher/nachher) läuft hier komplett **im Browser**. Es gibt keinen Server, der aufwachen muss. Gehostet wird gratis auf **Cloudflare Pages**.

| Teil | Ort | Kosten |
|---|---|---|
| Seiten + Rechenmodell (JS) | `index.html`, `eingabe.html`, `js/` | Cloudflare Pages, gratis |
| Wetter Open-Meteo | direkt aus dem Browser | gratis (nicht-kommerziell, bis 10.000 Abfragen/Tag) |
| Wetter PVGIS | `functions/api/pvgis.js` (Pages Function, Proxy + Cache 1 Jahr) | im Workers-Gratiskontingent (100.000 Anfragen/Tag) |

Das Python-Repo `smartretro` bleibt die **Referenz**. `npm test` prüft, dass JS und Python dieselben Zahlen liefern.

## Aufbau

```
js/model/      1:1-Port der Python-Module
  weather.js   ← weather.py   (Typjahr aus PVGIS 2 J. + Open-Meteo 2 J.)
  pv.js        ← PV.py        (+ database_pv / database_inverter → db.js)
  ti.js        ← Ti.py
  hp.js        ← HP.py        (Heizfenster 9–12 Uhr bleibt)
  slp.js       ← SLP.py       (H25.xlsx → h25.js, AT-Feiertage → holidays.js)
  logic.js     ← LOGIC.py
  grid.js      ← GRID.py      (Referenz A und B)
  aggregate.js ← DA.py
  dex.js       ← DEx.py
  simulate.js  ← app.py /api/convert (gleiches JSON-Format)
js/sim-worker.js   Web Worker, damit die Seite während der Rechnung bedienbar bleibt
functions/api/pvgis.js   PVGIS-Weiterleitung (PVGIS erlaubt keine Browser-Abfragen)
tests/         Paritätstest JS ↔ Python
```

## Paritätstest

Voraussetzung: Node ≥ 18, Python 3 mit den Paketen aus `smartretro/requirements.txt`, das Python-Repo daneben unter `../smartretro` (oder `SMARTRETRO_PY=<pfad>`).

```bash
npm test
```

Der Test ruft die echte Flask-Route `/api/convert` auf, mit synthetischen Wetterdaten in `tests/fixtures/` (gleiches Format wie die APIs, daher ohne Netzwerk). Verglichen werden alle Stundenspalten, Tages-/Wochen-/Monats-/Jahreswerte, Netz-KPIs, Jahreswert-Strings und die AT-Feiertage 2015–2045. Vier Fälle: Standard, ohne Speicher, starkes Kühlen, andere Zeitzone.

## Einrichtung Cloudflare Pages (einmalig, ca. 5 Minuten)

1. <https://dash.cloudflare.com> → **Workers & Pages** → **Create** → Reiter **Pages** → **Connect to Git**.
2. GitHub verbinden und das Repo **smartretro-test** wählen.
3. Build-Einstellungen:
   - Framework preset: **None**
   - Build command: *leer lassen*
   - Build output directory: `/`
   - Production branch: `main`
4. **Save and Deploy**. Der Ordner `functions/` wird automatisch als `/api/pvgis` mit ausgeliefert.
5. Die Seite ist danach unter `https://<projektname>.pages.dev` erreichbar. Jeder Push auf `main` deployt neu, jeder PR bekommt eine eigene Vorschau-URL.
6. **Google Maps:** In der Google Cloud Console beim API-Key unter *Website-Einschränkungen* die neue Domain ergänzen, z. B. `https://<projektname>.pages.dev/*` und `https://*.<projektname>.pages.dev/*` (für Vorschauen). Sonst lädt die Karte nicht (die Seite fällt dann auf Graz zurück).
7. Test: Simulation starten. Im Browser-Netzwerk-Tab sollten `archive-api.open-meteo.com` und `/api/pvgis` erscheinen, sonst nichts.

Wenn `smartretro.pages.dev` später auf diese Version umgestellt werden soll: dort die Datei `_redirects` (leitet aktuell alles auf Render um) entfernen oder das Projekt auf dieses Repo umhängen.

## Bekannte, bewusst übernommene Eigenheiten (Parität zu Python)

- `initial_SoC`: Das Frontend schickt einen Anteil (0,5), `LOGIC.py` teilt nochmals durch 100. Der Speicher startet daher bei 0,5 % statt 50 %.
- `Ti.py`: Ist die Tagestemperatur ganzzahlig (z. B. 21), werden Nacht-/Wochenendwerte auf ganze Grad abgeschnitten (17,5 → 17), weil numpy den Datentyp von `T_day` übernimmt.
- `SLP.py`: Das H25-Profil legt 24 Werte je Tag positionsweise auf den Stundenkalender. Nach der Sommerzeitumstellung verschiebt es sich bis Oktober um eine Stunde.

Diese Punkte sollten in Python und JS gemeinsam behoben werden, damit der Paritätstest grün bleibt.
