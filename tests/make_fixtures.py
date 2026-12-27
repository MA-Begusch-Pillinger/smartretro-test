"""Erzeugt synthetische Roh-Antworten von PVGIS und Open-Meteo (gleiches Format wie die echten APIs).

Damit rechnen Python und JS im Paritätstest auf identischen Eingangsdaten, ohne Netzwerk.
Aufruf: python3 tests/make_fixtures.py  → tests/fixtures/*.json
"""
import json, math, os, random, datetime as dt

OUT = os.path.join(os.path.dirname(__file__), "fixtures")
YEAR = 2026
REF_YEAR = 2023  # Referenzjahr Wetter (weather.py REF_YEAR)
os.makedirs(OUT, exist_ok=True)
rnd = random.Random(42)


def hours(year):
    t = dt.datetime(year, 1, 1)
    while t.year == year:
        yield t
        t += dt.timedelta(hours=1)


def temp(t):
    doy = t.timetuple().tm_yday
    return 9 - 11 * math.cos(2 * math.pi * (doy - 15) / 365) + 4 * math.sin(2 * math.pi * (t.hour - 9) / 24) + rnd.gauss(0, 2)


def irr(t):
    doy = t.timetuple().tm_yday
    elev = math.sin(math.pi * (t.hour + 0.5 - 6 + 2 * math.cos(2 * math.pi * (doy - 172) / 365)) / 12)
    peak = 650 + 350 * math.cos(2 * math.pi * (doy - 172) / 365)
    return max(0.0, elev) * peak * rnd.uniform(0.2, 1.0)


for y in (REF_YEAR,):
    def comps(g):  # wie PVGIS mit components=1: direkt, diffus, reflektiert
        return {"Gb(i)": round(0.6 * g, 2), "Gd(i)": round(0.38 * g, 2), "Gr(i)": round(0.02 * g, 2)}
    hourly = [{"time": t.strftime("%Y%m%d:%H10"), **comps(irr(t)), "H_sun": 0, "T2m": round(temp(t), 2), "WS10m": 2.0, "Int": 0}
              for t in hours(y)]
    json.dump({"outputs": {"hourly": hourly}}, open(f"{OUT}/pvgis_{y}.json", "w"))

for y in (REF_YEAR,):
    ts = list(hours(y))
    T = [round(temp(t), 1) for t in ts]
    soil = [round(10 - 4 * math.cos(2 * math.pi * (t.timetuple().tm_yday - 60) / 365), 1) for t in ts]
    ghi = [round(irr(t), 1) for t in ts]
    gti = [round(g * rnd.uniform(0.9, 1.3), 1) for g in ghi]
    for arr in (T, gti):  # einzelne Lücken wie in echten Daten
        for i in rnd.sample(range(len(ts)), 5):
            arr[i] = None
    json.dump({"hourly": {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in ts], "temperature_2m": T,
                          "soil_temperature_100_to_255cm": soil, "shortwave_radiation": ghi,
                          "global_tilted_irradiance": gti}}, open(f"{OUT}/openmeteo_{y}.json", "w"))
    # Direkt normal und diffus für die Ersatzrechnung bei PVGIS-Ausfall (vereinfachte Aufteilung, mit einzelnen Lücken)
    dni, dhi = [round(0.8 * g, 1) for g in ghi], [round(0.4 * g, 1) for g in ghi]
    for arr in (dni, dhi):
        for i in rnd.sample(range(len(ts)), 5):
            arr[i] = None
    json.dump({"hourly": {"time": [t.strftime("%Y-%m-%dT%H:%M") for t in ts], "direct_normal_irradiance": dni,
                          "diffuse_radiation": dhi}}, open(f"{OUT}/openmeteo_rad_{y}.json", "w"))
print("Fixtures geschrieben:", sorted(os.listdir(OUT)))
