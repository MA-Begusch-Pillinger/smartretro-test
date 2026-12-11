// Port von PV.py: Zelltemperatur, DC-Ertrag, Wechselrichter-Kennlinie → AC.
import { PV_MODULES, INVERTERS } from './db.js';
import { interp } from './npx.js';

export function calculatePV(df, { n_modules, pv_id = 'jinko_435', inverter_id = 'default_inverter' }) {
  const pv = PV_MODULES[pv_id];
  const inv = INVERTERS[inverter_id];
  const T2m = df.cols['T_2m_pvgis [°C]'], GTI = df.cols['GTI [W/m²]'];
  const N = df.time.length;
  const Tc = new Array(N), eta = new Array(N), dc = new Array(N);
  for (let i = 0; i < N; i++) {
    Tc[i] = T2m[i] + (GTI[i] / pv.G_NOCT) * (pv.T_NOCT - pv.T_a_NOCT);
    eta[i] = pv.eta_PV_stc * (1 + pv.gamma * (Tc[i] - pv.T_STC)) * 100;
    dc[i] = n_modules * pv.P_MPP * GTI[i] / pv.G_STC * (1 + pv.gamma * (Tc[i] - pv.T_STC)) * pv.eta_PV_sys;
  }

  // Wechselrichter: größtes f auf 201er-Gitter mit f <= eta(f)*k
  const G = 201, step = 1.0 / (G - 1);
  const f = Array.from({ length: G }, (_, i) => (i === G - 1 ? 1.0 : i * step));
  const x0 = inv.f_pts[0], y0 = inv.eta_inv_pts[0];
  const mL = (inv.eta_inv_pts[1] - inv.eta_inv_pts[0]) / (inv.f_pts[1] - inv.f_pts[0]);
  const etaG = f.map((fi) => {
    let e = interp(fi, inv.f_pts, inv.eta_inv_pts);
    if (fi < x0) e = y0 + mL * (fi - x0);
    return Math.min(Math.max(e, 0.0), 1.0);
  });

  const ac = new Array(N), fStar = new Array(N), etaStar = new Array(N);
  for (let i = 0; i < N; i++) {
    const k = dc[i] / inv.P_AC_r;
    let fs = 0.0;
    for (let j = G - 1; j >= 0; j--) {
      if (f[j] <= etaG[j] * k) { fs = f[j]; break; }
    }
    fStar[i] = fs;
    ac[i] = Math.min(fs * inv.P_AC_r, inv.P_AC_r);
    etaStar[i] = interp(fs, inv.f_pts, inv.eta_inv_pts);
  }

  // Abregelung durch den Wechselrichter: AC-Energie, die ohne Leistungsgrenze (Wirkungsgrad bei Volllast) entstanden wäre
  const etaFull = interp(1.0, inv.f_pts, inv.eta_inv_pts);
  const clip = dc.map((d) => Math.max(d * etaFull - inv.P_AC_r, 0.0));
  Object.assign(df.cols, {
    'T_c [°C]': Tc, eta_PV: eta, 'PV_DC [Wh]': dc, 'PV_AC [Wh]': ac, f_star: fStar, eta_star: etaStar, 'PV_clip [Wh]': clip,
  });
  return df;
}
