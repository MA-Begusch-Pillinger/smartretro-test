"""Referenzlauf: ruft die echte Flask-App (/api/convert) des Python-Repos mit Fixture-Wetterdaten auf.

Aufruf: python3 tests/run_python.py <pfad/zum/smartretro-python-repo> <out.json>
Netzwerk wird durch Fixtures ersetzt, das Referenzjahr auf 2026 fixiert.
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
current_tz = {"tz": "Europe/Vienna"}


class Resp:
    def __init__(self, data): self._d = data
    def raise_for_status(self): pass
    def json(self): return self._d


def fake_get(url, params=None, timeout=None):
    if "forecast" in url:
        return Resp({"timezone": current_tz["tz"]})
    m = re.search(r"startyear=(\d+)", url)
    if m:
        return Resp(json.load(open(f"{FIX}/pvgis_{m.group(1)}.json")))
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
    current_tz["tz"] = case["tz"]
    r = client.post("/api/convert", json=case["payload"])
    assert r.status_code == 200, r.data[:500]
    results[case["name"]] = json.loads(r.data)
import holidays  # noqa: E402
results["_holidays"] = {y: sorted(d.isoformat() for d in holidays.country_holidays("AT", years=[y])) for y in range(2015, 2046)}
json.dump(results, open(OUT, "w"))
print("Python-Referenz geschrieben:", OUT)
