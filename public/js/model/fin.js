// Port von FIN.py: Finanzrechnung über die Lebensdauer (nominal, Jahr 1 = heutige Preise).
// Eingaben und Bedeutung siehe FIN.py. Paritätstest: tests/parity.mjs (fin_cases.json).

// Preisänderung pro Jahr (nominal). Quellen: SOURCES.
export const SCENARIOS = {
  low: { infl: 0.020, el: 0.005, fuel: { gas: 0.010, oil: 0.010, pellets: 0.010, district: 0.010 }, fit: -0.020 },
  base: { infl: 0.022, el: 0.020, fuel: { gas: 0.030, oil: 0.030, pellets: 0.020, district: 0.025 }, fit: 0.000 },
  high: { infl: 0.035, el: 0.040, fuel: { gas: 0.060, oil: 0.060, pellets: 0.030, district: 0.040 }, fit: 0.010 },
};
// CO2-Emissionsfaktoren g/kWh Endenergie (OIB-Richtlinie 6, Ausgabe 2019)
export const CO2_G_KWH = { el: 227, gas: 247, oil: 310, pellets: 17, district: 75 };
export const FIN_PARAMS = { years: 25, rate: 0.03, degr: 0.005, om_pct: 0.01, inv_repl_year: 15 };

function years(inp, n, rate, degr, sc) {
  const rows = [];
  let cum = -inp.invest, cumD = -inp.invest, cumR = -inp.invest;
  for (let t = 1; t <= n; t++) {
    const d = (1 - degr) ** (t - 1);
    const [e, f, r, i] = ['el', 'fuel', 'fit', 'infl'].map((k) => (1 + sc[k]) ** (t - 1));
    const before = inp.before_el * e + inp.before_fuel * f;
    const after = (inp.after_el + inp.pv_self * (1 - d)) * e + (inp.after_fuel || 0) * f - inp.fit * d * r;
    const om = inp.om * i;
    const repl = (inp.repl || []).reduce((s, [y, a]) => (y === t ? s + a : s), 0) * i;
    const cf = before - after - om - repl;
    const cfD = cf / (1 + rate) ** t;
    cum += cf; cumD += cfD; cumR += cf / (1 + sc.infl) ** t;
    rows.push({ year: t, before, after, saving: before - after, om, repl, cf, cf_disc: cfD, cum, cum_disc: cumD, cum_real: cumR });
  }
  return rows;
}

function payback(rows, invest, kCf, kCum) {
  let prev = -invest;
  for (const r of rows) {
    if (r[kCum] >= 0 && prev < 0) return r.year - 1 + (-prev) / r[kCf];
    prev = r[kCum];
  }
  return null;
}

const npv = (inp, n, degr, sc, rate) => years(inp, n, rate, degr, sc).at(-1).cum_disc;

export function irr(inp, n, degr, sc) {
  let lo = -0.99, hi = 1.0, fLo = npv(inp, n, degr, sc, lo);
  const fHi = npv(inp, n, degr, sc, hi);
  if (fLo * fHi > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2, fMid = npv(inp, n, degr, sc, mid);
    if (fLo * fMid <= 0) hi = mid; else { lo = mid; fLo = fMid; }
  }
  return (lo + hi) / 2;
}

export function finance(inp, { years: n = 25, rate = 0.03, degr = 0.005, sc } = {}) {
  const rows = years(inp, n, rate, degr, sc);
  return {
    rows,
    npv: rows.at(-1).cum_disc,
    sum_nominal: rows.at(-1).cum,
    sum_real: rows.at(-1).cum_real,
    payback_dyn: payback(rows, inp.invest, 'cf_disc', 'cum_disc'),
    payback_nom: payback(rows, inp.invest, 'cf', 'cum'),
    irr: irr(inp, n, degr, sc),
  };
}
