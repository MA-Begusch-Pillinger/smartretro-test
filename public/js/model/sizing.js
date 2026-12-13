// Port von sizing.py: Norm-Außentemperatur, Norm-Heizlast, Wärmepumpen- und Wechselrichter-Vorschlag.
import { HEATPUMPS, INVERTERS, PV_MODULES, NOMINAL_T_SRC } from './db.js';
import { interpLeftExtrap } from './npx.js';
import { heatingWindow, dhwWindow, flowFactor, DHW_L_PER_PERSON } from './hp.js';

export const DHW_HOURS = [12, 13];
const T_UOC = -10.0, T_UMPP_MIN = 70.0, T_UMPP_MAX = 15.0;
export const FACTOR_TARGET = 1.10; // DC/AC möglichst nahe 110 % (PV*SOL: ≥ 100 %, über 115 % Abregelverluste)
export const FACTOR_WARN = [0.9, 1.3];
// ERA5 (Open-Meteo-Archiv) glättet Kälteseen: 20-Jahres-Wert im Mittel 3,8 K wärmer als ÖNORM (Wien, Linz,
// Salzburg, Innsbruck, Bregenz). Korrektur gerundet −4 K, wie sizing.py.
export const ERA5_OFFSET = -4.0;

// ---------------------------------------------------------------- Heizlast

/** Norm-Außentemperatur: (n_years/2)-tiefstes Zweitagesmittel, Ereignisse ±2 Tage entkoppelt. */
export function designTemperature(dailyMean, nYears) {
  const t = dailyMean.map((v) => (v === null || v === undefined ? NaN : Number(v)));
  if (t.length < 2) return NaN;
  const m = [];
  for (let i = 0; i < t.length - 1; i++) {
    const v = (t[i] + t[i + 1]) / 2.0;
    m.push(Number.isNaN(v) ? Infinity : v);
  }
  const k = Math.max(1, Math.floor(Math.trunc(nYears) / 2));
  let val = NaN;
  for (let n = 0; n < k; n++) {
    let i = 0;
    for (let j = 1; j < m.length; j++) if (m[j] < m[i]) i = j;
    if (!Number.isFinite(m[i])) break;
    val = m[i];
    for (let j = Math.max(0, i - 2); j < Math.min(m.length, i + 3); j++) m[j] = Infinity;
  }
  return val;
}

/** Norm-Heizlast vereinfacht nach EN 12831: (H_T + H_V)·(θ_int − θ_e) in W. */
export function heatLoad(U, A_env, livingArea, T_int, T_ne, nAir = 0.5, roomHeight = 2.5) {
  const V = livingArea * roomHeight;
  const H_T = U * A_env, H_V = 0.34 * nAir * V;
  const dT = Math.max(T_int - T_ne, 0.0);
  return { 'H_T [W/K]': H_T, 'H_V [W/K]': H_V, 'Phi_HL [W]': (H_T + H_V) * dT };
}

/** Stunden pro Tag, in denen die WP heizen darf (Heizfenster; im Modus "noon" ohne die Warmwasser-Vorrangstunde). */
export function heatingHours(heatStart = 0, heatHours = 24, dhwMode = 'noon') {
  const [s, h] = heatingWindow(heatStart, heatHours);
  const noon = dhwMode === 'noon' || dhwWindow(dhwMode) === dhwWindow('noon');
  let n = 0;
  for (let hr = 0; hr < 24; hr++) if (((hr - s) % 24 + 24) % 24 < h && !(noon && hr >= DHW_HOURS[0] && hr < DHW_HOURS[1])) n++;
  return n;
}

/** Warmwasser-Wärme pro Tag [Wh] wie HP.py: 40 L je Person (ohne Angabe 170 L), 12 → 60 °C. */
export const dhwDayWh = (persons = null) => (persons ? DHW_L_PER_PERSON * persons : 170) * 4186.0 * (60 - 12) / 3600.0;

/** Heizleistung, die die WP im Heizfenster liefern muss [W]. Teilen sich Heizen und Warmwasser die Leistung
 *  (alle Modi außer "noon"), kommt die Warmwasser-Tageswärme in denselben Stunden dazu (wie sizing.py). */
export function requiredHpPower(phiHL, heatStart = 0, heatHours = 24, dhwMode = 'noon', qDhwDay = 0.0) {
  const h = heatingHours(heatStart, heatHours, dhwMode);
  const extra = dhwMode === 'noon' ? 0.0 : qDhwDay;
  return h > 0 ? (phiHL * 24.0 + extra) / h : Infinity;
}

/** Heizleistung bei Quelltemperatur T; Vorlauf über 35 °C linear zur 65-°C-Kennlinie (wie sizing.py hp_qmax35). */
export const hpQmax35 = (id, T, T_flow = 35) => {
  const hp = HEATPUMPS[id], q35 = interpLeftExtrap(T, hp.To_Qmax35_pts, hp.Qmax35_pts), f = flowFactor(T_flow);
  return f > 0 ? q35 + f * (interpLeftExtrap(T, hp.To_Qmax65_pts, hp.Qmax65_pts) - q35) : q35;
};

/** Kleinste WP der Baureihe, die im Auslegungspunkt den Bedarf deckt (Sole: B0/W35, Luft: Norm-Außentemperatur). */
export function suggestHp(qReq, tNe = null, source = 'brine', T_flow = 35) {
  const tEval = source === 'air' ? tNe : NOMINAL_T_SRC;
  const rows = Object.keys(HEATPUMPS).filter((id) => HEATPUMPS[id].source === source).map((id) => {
    const q = hpQmax35(id, tEval, T_flow);
    return { id, 'Qmax [W]': q, coverage: qReq > 0 ? q / qReq : Infinity, ok: q >= qReq };
  });
  const ok = rows.filter((r) => r.ok);
  return { suggested: (ok[0] || rows[rows.length - 1]).id, enough: ok.length > 0, rows };
}

// ---------------------------------------------------------------- Wechselrichter

export function stringVoltages(L, pv) {
  return {
    U_oc_cold: L * pv.U_oc * (1 + pv.beta_U * (T_UOC - pv.T_STC)),
    U_mpp_hot: L * pv.U_mpp * (1 + pv.beta_U * (T_UMPP_MIN - pv.T_STC)),
    U_mpp_cool: L * pv.U_mpp * (1 + pv.beta_U * (T_UMPP_MAX - pv.T_STC)),
  };
}

function stringOk(L, inv, pv) {
  const v = stringVoltages(L, pv);
  if (v.U_oc_cold > inv.U_dc_max) return 'U_dc_max';
  if (v.U_mpp_hot < inv.U_mpp_min) return 'U_mpp_min';
  if (v.U_mpp_cool > inv.U_mpp_max) return 'U_mpp_max';
  return null;
}

/** Module auf Strings/MPP-Tracker verteilen (wie sizing.py string_layout). */
export function stringLayout(n, inverterId, pvId = 'jinko_435') {
  const inv = INVERTERS[inverterId], pv = PV_MODULES[pvId];
  n = Math.trunc(n);
  const pMax = Math.min(Math.floor(inv.I_mppt_max / pv.I_mpp), Math.floor(inv.I_sc_max / pv.I_sc));
  if (n < 1 || pMax < 1) return { ok: false, reason: pMax < 1 ? 'I_max' : 'n', strings: [], parallel: 0 };
  let last = null;
  for (let s = 1; s <= Math.min(n, inv.n_mppt * pMax); s++) {
    const q = Math.floor(n / s), r = n - q * s;
    const trackers = Math.ceil(r / pMax) + Math.ceil((s - r) / pMax);
    if (trackers > inv.n_mppt) continue;
    const lengths = [...Array(r).fill(q + 1), ...Array(s - r).fill(q)];
    const errs = [...new Set(lengths)].sort((a, b) => a - b).map((L) => stringOk(L, inv, pv)).filter(Boolean);
    if (!errs.length) {
      const per = s <= inv.n_mppt ? 1 : Math.min(pMax, Math.max(r, s - r));
      return { ok: true, reason: null, strings: lengths, parallel: per };
    }
    last = errs[0];
    if (last === 'U_mpp_min') break;
  }
  return { ok: false, reason: last || 'U_dc_max', strings: [], parallel: 0 };
}

export function checkInverter(n, inverterId, pvId = 'jinko_435') {
  const inv = INVERTERS[inverterId], pv = PV_MODULES[pvId];
  const factor = n * pv.P_MPP / inv.P_AC_r;
  const warn = factor < FACTOR_WARN[0] ? 'small' : factor > FACTOR_WARN[1] ? 'large' : null;
  return { id: inverterId, factor, warn, ...stringLayout(n, inverterId, pvId) };
}

/** WR, der die Stringprüfung besteht und dessen DC/AC-Faktor am nächsten an 110 % liegt (Gleichstand: kleinerer). */
export function suggestInverter(n, pvId = 'jinko_435') {
  const ids = Object.keys(INVERTERS).sort((a, b) => INVERTERS[a].P_AC_r - INVERTERS[b].P_AC_r);
  const checks = ids.map((id) => checkInverter(n, id, pvId));
  const ok = checks.filter((c) => c.ok);
  const best = ok.reduce((b, c) => (b === null || Math.abs(c.factor - FACTOR_TARGET) < Math.abs(b.factor - FACTOR_TARGET) ? c : b), null);
  return { suggested: best ? best.id : null, rows: checks };
}
