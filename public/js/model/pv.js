// Port von PV.py: Zelltemperatur, DC-Ertrag, Wechselrichter-Kennlinie → AC.
import { PV_MODULES, INVERTERS } from './db.js';
import { interp } from './npx.js';
import { cosIncidence, iamBeam, iamDiffuse, iamGround, PVGIS_MINUTE } from './solar.js';

export function calculatePV(df, { n_modules, pv_id = 'jinko_435', inverter_id = 'default_inverter', lat = 0, lng = 0, tilt = 0, azim = 0 }) {
  const pv = PV_MODULES[pv_id];
  const inv = INVERTERS[inverter_id];
  const T2m = df.cols['T_2m_pvgis [°C]'], GTI = df.cols['GTI [W/m²]'];
  const N = df.time.length;
  const Gb = df.cols['Gb_i [W/m²]'], Gd = df.cols['Gd_i [W/m²]'], Gr = df.cols['Gr_i [W/m²]'];
  // Reflexionsverluste am Modulglas (wie PV.py): Direktstrahlung je Einfallswinkel zum PVGIS-Zeitpunkt HH:10 UTC
  const fD = iamDiffuse(tilt), fR = iamGround(tilt);
  const Tc = new Array(N), eta = new Array(N), dc = new Array(N), Geff = new Array(N);
  for (let i = 0; i < N; i++) {
    const ct = cosIncidence(df.time[i] + PVGIS_MINUTE * 60000.0, lat, lng, tilt, azim);
    Geff[i] = Gb[i] * iamBeam(ct) + Gd[i] * fD + Gr[i] * fR;
    Tc[i] = T2m[i] + (GTI[i] / pv.G_NOCT) * (pv.T_NOCT - pv.T_a_NOCT);
    eta[i] = pv.eta_PV_stc * (1 + pv.gamma * (Tc[i] - pv.T_STC)) * 100;
    dc[i] = n_modules * pv.P_MPP * Geff[i] / pv.G_STC * (1 + pv.gamma * (Tc[i] - pv.T_STC)) * pv.eta_PV_sys;
  }

  // Wechselrichter: Fixpunkt P_AC = eta(P_AC/P_r) · P_DC, begrenzt auf P_r (wie PV.py, 30 Iterationen)
  const x0 = inv.f_pts[0], y0 = inv.eta_inv_pts[0];
  const mL = (inv.eta_inv_pts[1] - inv.eta_inv_pts[0]) / (inv.f_pts[1] - inv.f_pts[0]);
  const etaInv = (fi) => Math.min(Math.max(fi < x0 ? y0 + mL * (fi - x0) : interp(fi, inv.f_pts, inv.eta_inv_pts), 0.0), 1.0);

  const ac = new Array(N), fStar = new Array(N), etaStar = new Array(N);
  for (let i = 0; i < N; i++) {
    const k = Math.max(dc[i], 0.0) / inv.P_AC_r;
    let fs = Math.min(k, 1.0);
    for (let j = 0; j < 30; j++) fs = Math.min(etaInv(fs) * k, 1.0);
    fStar[i] = fs;
    ac[i] = fs * inv.P_AC_r;
    etaStar[i] = interp(fs, inv.f_pts, inv.eta_inv_pts);
  }

  // Abregelung durch den Wechselrichter: AC-Energie, die ohne Leistungsgrenze (Wirkungsgrad bei Volllast) entstanden wäre
  const etaFull = interp(1.0, inv.f_pts, inv.eta_inv_pts);
  const clip = dc.map((d) => Math.max(d * etaFull - inv.P_AC_r, 0.0));
  Object.assign(df.cols, {
    'GTI_eff [W/m²]': Geff, 'T_c [°C]': Tc, eta_PV: eta, 'PV_DC [Wh]': dc, 'PV_AC [Wh]': ac, f_star: fStar, eta_star: etaStar, 'PV_clip [Wh]': clip,
  });
  return df;
}
