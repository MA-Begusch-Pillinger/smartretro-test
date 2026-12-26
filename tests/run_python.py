"""Referenzlauf: ruft die echte Flask-App (/api/convert) des Python-Repos mit Fixture-Wetterdaten auf.

Aufruf: python3 tests/run_python.py <pfad/zum/smartretro-python-repo> <out.json>
Netzwerk wird durch Fixtures ersetzt. Das Simulationsjahr ist im Modell fest (weather.SIM_YEAR).
"""
import datetime as _dt, json, os, re, sys, types

PY_REPO, OUT = os.path.abspath(sys.argv[1]), sys.argv[2]
HERE = os.path.dirname(os.path.abspath(__file__))
FIX = os.path.join(HERE, "fixtures")
CASES = json.load(open(os.path.join(HERE, "cases.json")))
YEAR = 2026

os.chdir(PY_REPO)          # SLP.py liest H25.xlsx relativ
sys.path.insert(0, PY_REPO)


class FixedDT(_dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls(YEAR, 6, 1)


shim = types.SimpleNamespace(datetime=FixedDT, date=_dt.date, timedelta=_dt.timedelta)
current_tz = {"tz": "Europe/Vienna", "down": False}


class Resp:
    def __init__(self, data): self._d, self.status_code = data, 200
    def raise_for_status(self): pass
    def json(self):
        if self._d is None:  # Wartungsseite statt JSON
            raise ValueError("Expecting value")
        return self._d


def fake_get(url, params=None, timeout=None):
    if "forecast" in url:
        return Resp({"timezone": current_tz["tz"]})
    m = re.search(r"startyear=(\d+)", url)
    if m and current_tz["down"]:
        return Resp(None)
    if m:
        return Resp(json.load(open(f"{FIX}/pvgis_{m.group(1)}.json")))
    if "direct_normal_irradiance" in url:
        return Resp(json.load(open(f"{FIX}/openmeteo_rad_{re.search(r'start_date=(\d{4})', url).group(1)}.json")))
    assert "azimuth=" in url and "&azim=" not in url, f"Open-Meteo ohne azimuth: {url}"
    m = re.search(r"start_date=(\d{4})", url)
    return Resp(json.load(open(f"{FIX}/openmeteo_{m.group(1)}.json")))


import weather, Ti, SLP  # noqa: E402
for mod in (weather, Ti, SLP):
    mod.datetime = shim
weather.requests.get = fake_get
import app as flask_app  # noqa: E402

client = flask_app.app.test_client()
results = {}
for case in CASES:
    current_tz.update(tz=case["tz"], down=case.get("pvgis_down", False))
    r = client.post("/api/convert", json=case["payload"])
    assert r.status_code == 200, r.data[:500]
    results[case["name"]] = json.loads(r.data)
import holidays  # noqa: E402
results["_holidays"] = {y: sorted(d.isoformat() for d in holidays.country_holidays("AT", years=[y])) for y in range(2015, 2046)}

# Auslegung (sizing.py): Wechselrichter-Prüfung/-Vorschlag, Heizlast, WP-Vorschlag, Norm-Außentemperatur
import sizing  # noqa: E402
from database_inverter import list_inverters  # noqa: E402
SZ = json.load(open(os.path.join(HERE, "sizing_cases.json")))
om = json.load(open(f"{FIX}/openmeteo_2023.json"))["hourly"]["temperature_2m"]
daily = [sum(om[i:i + 24]) / 24 if None not in om[i:i + 24] else float("nan") for i in range(0, len(om) - 23, 24)]
inv_ids = [i.id for i in list_inverters()]
heat = []
for h in SZ["heat"]:
    hl = sizing.heat_load(h["U"], h["A_env"], h["living"], h["T_int"], h["T_ne"])
    m, tf = h.get("dhw_mode", "noon"), h.get("T_flow", 35)
    q = sizing.required_hp_power(hl["Phi_HL [W]"], h["heat_start"], h["heat_hours"], m, sizing.dhw_day_wh(h.get("persons")))
    heat.append({"load": hl, "hours": sizing.heating_hours(h["heat_start"], h["heat_hours"], m), "q_req": q,
                 "hp": sizing.suggest_hp(q, None, "brine", tf), "hp_air": sizing.suggest_hp(q, h["T_ne"], "air", tf)})
results["_sizing"] = {
    "inverter": {str(n): {"suggest": sizing.suggest_inverter(n), "checks": [sizing.check_inverter(n, i) for i in inv_ids]} for n in SZ["n_modules"]},
    "heat": heat,
    "design_T": [sizing.design_temperature(daily, 1), sizing.design_temperature(daily + daily, 2),
                 sizing.design_temperature(daily * 20, 20), sizing.design_temperature([float("nan")] * 5 + daily[:40], 4)],
    "daily": daily,
}
# Finanzrechnung (FIN.py): alle Fälle × 3 Szenarien
import FIN  # noqa: E402
fin = []
for c in json.load(open(os.path.join(HERE, "fin_cases.json"))):
    for k, s in FIN.SCENARIOS.items():
        fin.append(FIN.finance(c["inp"], c["years"], c["rate"], c["degr"], dict(s, fuel=s["fuel"][c["fuel"]])))
results["_fin"] = {"cases": fin, "scenarios": FIN.SCENARIOS, "params": FIN.FIN_PARAMS, "co2": FIN.CO2_G_KWH}
json.dump(results, open(OUT, "w"))
print("Python-Referenz geschrieben:", OUT)
