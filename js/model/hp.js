// Port von HP.py: Wärmepumpe (Warmwasser, Heizen, Kühlen, Teillast, Umwälzpumpe).
import { HEATPUMPS } from './db.js';
import { interp, interpLeftExtrap, clipLo } from './npx.js';
import { localParts, dateKey } from './time.js';

export function generateHP(df, { A_env, U, T_day, T_HL_base, T_CL_base, hp_id = 'generic_bws_10k' }) {
  const hoursHeating = [9, 12];          // Heizfenster 9–12 Uhr (bewusst so)
  const monthsHeating = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const hoursDHW = [12, 13];
  const V_DHW = 170, T_hot = 60, T_cold = 12;
  const hp = HEATPUMPS[hp_id];
  const cp = 4186.0;
  const Q_DHW_max = V_DHW * cp * (T_hot - T_cold) / 3600.0;

  const c = df.cols, N = df.time.length;
  const Tsrc = c['T_soil_100to255cm [°C]'], To = c['T_2m [°C]'], Ti = c['T_i [°C]'];
  const o = {};
  const col = (k) => (o[k] = new Array(N));
  for (const k of ['COP35 [1]', 'EER [1]', 'COP65 [1]', 'Qmax_DHW [W]', 'Q_DHW [Wh]', 'W_DHW [Wh]', 'V_DHW [L]',
    'Q_heat [Wh]', 'Q_cool [Wh]', 'Qmax_heat [W]', 'Qmin_heat [W]', 'Q_heat_HP [Wh]', 'Q_heat_HR [Wh]',
    'PLR [%]', 'PLF [%]', 'RTF [%]', 'COP_eff [1]', 'W_cp_h [Wh]', 'W_cp_c [Wh]', 'W_cp [Wh]',
    'W_heat_HP [Wh]', 'W_heat_HR [Wh]', 'W_cool [Wh]']) col(k);

  let cum = 0, prevCum = 0, prevDate = null;
  const UA = U * A_env;
  for (let i = 0; i < N; i++) {
    const p = localParts(df.time[i], df.tz);
    const cop35 = clipLo(hp.cop35_a + hp.cop35_b * Tsrc[i], 1.0);
    const cop65 = clipLo(hp.cop65_a + hp.cop65_b * Tsrc[i], 1.0);
    const eer = cop35 - 1.0;
    o['COP35 [1]'][i] = cop35; o['EER [1]'][i] = eer; o['COP65 [1]'][i] = cop65;

    // Warmwasser (Vorrang vor Heizen), Tageslimit
    const qmaxDHW = interpLeftExtrap(To[i], hp.To_Qmax65_pts, hp.Qmax65_pts);
    o['Qmax_DHW [W]'][i] = qmaxDHW;
    const dhwOn = p.hour >= hoursDHW[0] && p.hour < hoursDHW[1];
    const heatOn = p.hour >= hoursHeating[0] && p.hour < hoursHeating[1] && monthsHeating.has(p.month) && !dhwOn;
    const qStep = qmaxDHW * 1.0 * (dhwOn ? 1 : 0);
    // pandas: groupby(date).cumsum().shift(1) – Shift über die ganze Serie
    const d = dateKey(p);
    if (d !== prevDate) { cum = 0; prevDate = d; }
    const cumBefore = i === 0 ? 0 : prevCum;
    cum += Number.isNaN(qStep) ? 0 : qStep; // cumsum überspringt NaN
    prevCum = Number.isNaN(qStep) ? NaN : cum;
    const remaining = clipLo(Q_DHW_max - cumBefore, 0);
    const qDHW = Math.min(qStep, remaining);
    o['Q_DHW [Wh]'][i] = qDHW;
    o['W_DHW [Wh]'][i] = qDHW / cop65;
    o['V_DHW [L]'][i] = qDHW * 3600.0 / cp / (T_hot - T_cold);

    // Raumheizen/-kühlen aus Hüllverlusten
    const tHL = T_HL_base + (Ti[i] - T_day);
    const tCL = T_CL_base + (Ti[i] - T_day);
    let qHeat = UA * Math.max(0.0, tHL - To[i]);
    let qCool = UA * Math.min(0.0, tCL - To[i]);
    if (To[i] > tHL) qHeat = 0.0;
    if (To[i] < tCL) qCool = 0.0;
    qHeat *= heatOn ? 1 : 0;
    o['Q_heat [Wh]'][i] = qHeat; o['Q_cool [Wh]'][i] = qCool;

    const qmaxH = interpLeftExtrap(To[i], hp.To_Qmax35_pts, hp.Qmax35_pts);
    const qminH = interp(To[i], hp.To_Qmin35_pts, hp.Qmin35_pts);
    o['Qmax_heat [W]'][i] = qmaxH; o['Qmin_heat [W]'][i] = qminH;
    const qHP = Math.min(qHeat, qmaxH);
    const qHR = clipLo(qHeat - qHP, 0.0);
    o['Q_heat_HP [Wh]'][i] = qHP; o['Q_heat_HR [Wh]'][i] = qHR;

    // Teillast
    const PLR = qHP > 0 && qminH > 0 && qHP < qminH ? qHP / qminH : 1;
    const PLF = 1.0 - hp.C_d * (1.0 - PLR);
    const RTF = PLF > 0 ? PLR / PLF : 0;
    o['PLR [%]'][i] = PLR * 100.0; o['PLF [%]'][i] = PLF * 100.0; o['RTF [%]'][i] = RTF * 100.0;
    const copEff = clipLo(cop35 * PLF, 1.0);
    o['COP_eff [1]'][i] = copEff;

    const rtfPump = qHP <= 0 ? 0.0 : RTF;
    const wcph = hp.P_cp * rtfPump, wcpc = hp.P_cp * (qCool < 0 ? 1 : 0);
    o['W_cp_h [Wh]'][i] = wcph; o['W_cp_c [Wh]'][i] = wcpc; o['W_cp [Wh]'][i] = wcph + wcpc;

    o['W_heat_HP [Wh]'][i] = copEff > 0 ? qHP / copEff : 0;
    o['W_heat_HR [Wh]'][i] = qHR;
    // Kühlen: elektrische Arbeit positiv (Q_cool bleibt als Wärmestrom negativ)
    o['W_cool [Wh]'][i] = eer !== 0 ? -qCool / eer : 0;
  }
  Object.assign(c, o);
  return df;
}
