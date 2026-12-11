// Gerätedaten, 1:1 aus database_*.py (Prozentwerte bereits dezimal).
// price_eur: Richtwert brutto pro Stück (Annahme, nicht aus Python, fließt nicht in die Simulation ein).
export const PV_MODULES = {
  jinko_435: { P_MPP: 435, G_STC: 1000, T_STC: 25, eta_PV_stc: 0.2177, eta_PV_sys: 0.9, gamma: -0.0029, G_NOCT: 800, T_NOCT: 45, T_a_NOCT: 20, price_eur: 200 },
};

export const INVERTERS = {
  default_inverter: {
    P_AC_r: 5000, price_eur: 1300,
    f_pts: [0.050, 0.100, 0.200, 0.300, 0.500, 0.750, 0.900],
    eta_inv_pts: [0.954, 0.972, 0.982, 0.983, 0.985, 0.984, 0.981],
  },
};

export const HEATPUMPS = {
  generic_bws_10k: {
    cop35_a: 4.64, cop35_b: 0.162, cop65_a: 2.49, cop65_b: 0.0929,
    To_Qmax65_pts: [-5, 0, 10, 15], Qmax65_pts: [6100, 7200, 9400, 10500],
    To_Qmax35_pts: [-5, 0, 10, 15], Qmax35_pts: [6600, 7900, 10600, 11700],
    To_Qmin35_pts: [-5, 0, 10, 15], Qmin35_pts: [1900, 1900, 1900, 1850],
    C_d: 0.10, P_cp: 100.0, price_eur: 15000,
  },
};

const bat = (cap) => ({ storage_capacity: cap, eta_charge: 0.9, eta_discharge: 0.9, self_discharge_rate: 0.001, max_charge_power: 3000, max_discharge_power: 3000 });
export const BATTERIES = { no_storage: { ...bat(0), price_eur: 0 }, default_storage: { ...bat(10000), price_eur: 7000 } };

// Montage & Material der PV-Anlage (Unterkonstruktion, Kabel, Elektriker), Richtwert brutto.
export const PV_INSTALL = { base_eur: 1500, per_module_eur: 150 };
// Finanz-Standardwerte (Richtwerte, im Rechner änderbar).
export const FIN_DEFAULTS = {
  price_ct_kwh: 39.2, feed_in_ct_kwh: 7,
  // Heutige Heizung: Brennstoffpreis brutto (Richtwert) und Jahresnutzungsgrad der alten Heizung
  fuels: { gas: { ct: 12, eta: 0.9 }, oil: { ct: 11, eta: 0.85 }, pellets: { ct: 7, eta: 0.85 } },
};
