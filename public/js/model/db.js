// Gerätedaten, 1:1 aus database_*.py (Prozentwerte bereits dezimal).
// Systemverluste DC [%] ohne Temperatur, Reflexion und Wechselrichter, wie database_pv.PV_LOSSES; eta_PV_sys = Produkt.
export const PV_LOSSES = { Verschmutzung: 2.0, Schnee: 2.0, Mismatch: 2.0, 'DC-Kabel': 1.5, 'Erstdegradation (LID)': 1.5 };
const ETA_PV_SYS = Object.values(PV_LOSSES).reduce((p, v) => p * (1 - v / 100), 1.0);
// price_eur: Richtwert brutto pro Stück (Annahme, nicht aus Python, fließt nicht in die Simulation ein).
export const PV_MODULES = {
  jinko_435: {
    name: 'Jinko JKM435N-54HL4R-V', P_MPP: 435, G_STC: 1000, T_STC: 25, eta_PV_stc: 0.2177, eta_PV_sys: ETA_PV_SYS, gamma: -0.0029, G_NOCT: 800, T_NOCT: 45, T_a_NOCT: 20,
    // Datenblatt JKM435-460N-54HL4R-(V), 435 W: elektrische Werte (STC) für die Stringprüfung
    U_oc: 39.16, U_mpp: 32.59, I_sc: 13.80, I_mpp: 13.35, beta_U: -0.0025, alpha_I: 0.00045, area: 1.762 * 1.134,
    price_eur: 200,
  },
};

// Wechselrichter (generisch, typische Datenblattwerte heutiger String-WR), wie database_inverter.py
const F_PTS = [0.050, 0.100, 0.200, 0.300, 0.500, 0.750, 0.900];
const ETA_3P = [0.954, 0.972, 0.982, 0.983, 0.985, 0.984, 0.981];
const ETA_1P = [0.944, 0.962, 0.972, 0.973, 0.975, 0.974, 0.971];
const inv = (P, phases, price_eur, o = {}) => ({
  P_AC_r: P, phases, f_pts: F_PTS, eta_inv_pts: phases === 1 ? ETA_1P : ETA_3P, price_eur,
  U_dc_max: 1000, U_mpp_min: 160, U_mpp_max: 850, n_mppt: 2, I_mppt_max: 16, I_sc_max: 20, ...o,
});
const ONE_P = { U_dc_max: 600, U_mpp_min: 80, U_mpp_max: 530 };
export const INVERTERS = {
  inv_3k0_1p: inv(3000, 1, 900, ONE_P),
  inv_3k68_1p: inv(3680, 1, 1000, ONE_P),
  inv_4k0_3p: inv(4000, 3, 1150),
  default_inverter: inv(5000, 3, 1300), // bisheriger Standard (5 kW), ID bleibt
  inv_6k0_3p: inv(6000, 3, 1400),
  inv_8k0_3p: inv(8000, 3, 1600, { U_mpp_min: 200 }),
  inv_10k_3p: inv(10000, 3, 1800, { U_mpp_min: 200 }),
  inv_12k_3p: inv(12000, 3, 2100, { U_mpp_min: 200, I_mppt_max: 30, I_sc_max: 40 }),
  inv_15k_3p: inv(15000, 3, 2400, { U_mpp_min: 200, I_mppt_max: 30, I_sc_max: 40 }),
};

// Wärmepumpen: Sole/Wasser, Datenbasis Viessmann Vitocal 333-G BWT 331.A08 (wie database_hp.py).
// Kennlinien über der QUELLtemperatur (Sole-Eintritt). Nennleistung B0/W35 = Qmax35(0 °C).
export const NOMINAL_T_SRC = 0.0;
const BASE_HP = {
  cop35_a: 4.64, cop35_b: 0.162, cop65_a: 2.49, cop65_b: 0.0929,
  To_Qmax65_pts: [-5, 0, 10, 15], Qmax65_pts: [6100, 7200, 9400, 10500],
  To_Qmax35_pts: [-5, 0, 10, 15], Qmax35_pts: [6600, 7900, 10600, 11700],
  To_Qmin35_pts: [-5, 0, 10, 15], Qmin35_pts: [1900, 1900, 1900, 1850],
  C_d: 0.10, P_cp: 100.0, source: 'brine', To_EER_pts: [], EER_pts: [],
};
const scaled = (kw, price_eur) => {
  const s = kw / 7.9;
  return { ...BASE_HP, kw, price_eur, Qmax65_pts: BASE_HP.Qmax65_pts.map((q) => q * s), Qmax35_pts: BASE_HP.Qmax35_pts.map((q) => q * s),
    Qmin35_pts: BASE_HP.Qmin35_pts.map((q) => q * s), P_cp: BASE_HP.P_cp * s };
};
// Reihenfolge = Baureihe aufsteigend; generic_bws_10k ist das 8-kW-Originalgerät (ID aus Kompatibilitätsgründen)
export const HEATPUMPS = {
  bws_6k: scaled(6, 13000),
  generic_bws_10k: { ...BASE_HP, kw: 8, price_eur: 15000 },
  bws_10k: scaled(10, 16500),
  bws_13k: scaled(13, 18500),
  bws_17k: scaled(17, 21000),
  // Luft/Wasser: Lambda EU08L/EU13L (Datenblatt EU-L 2022), Kennlinien über Außenluft, wie database_hp.py
  air_6k: null, air_8k: null, air_10k: null, air_13k: null, air_17k: null,
};
const AIR_08 = {
  source: 'air', cop35_a: 4.8613, cop35_b: 0.1289, cop65_a: 2.6175, cop65_b: 0.0539,
  To_Qmax35_pts: [-15, -7, 2, 7], Qmax35_pts: [6700, 8400, 10300, 10900],
  To_Qmax65_pts: [-15, -7, 2, 7], Qmax65_pts: [6700, 8400, 10300, 10900].map((q) => q * 8.1 / 8.4),
  To_Qmin35_pts: [-7, 2, 7], Qmin35_pts: [2100, 2000, 2200],
  To_EER_pts: [20, 25, 30, 35], EER_pts: [5.92, 5.89, 4.98, 3.89], C_d: 0.10, P_cp: 100.0,
};
const AIR_13 = {
  source: 'air', cop35_a: 4.8958, cop35_b: 0.1256, cop65_a: 2.7238, cop65_b: 0.0613,
  To_Qmax35_pts: [-15, -7, 2, 7], Qmax35_pts: [10800, 12900, 15000, 16800],
  To_Qmax65_pts: [-15, -7, 2, 7], Qmax65_pts: [10800, 12900, 15000, 16800].map((q) => q * 12.4 / 12.9),
  To_Qmin35_pts: [-7, 2, 7], Qmin35_pts: [3300, 2900, 3300],
  To_EER_pts: [20, 25, 30, 35], EER_pts: [6.85, 6.35, 4.96, 3.65], C_d: 0.10, P_cp: 150.0,
};
const scaledAir = (base, kw, baseKw, price_eur) => {
  const s = kw / baseKw;
  return { ...base, kw, price_eur, Qmax65_pts: base.Qmax65_pts.map((q) => q * s), Qmax35_pts: base.Qmax35_pts.map((q) => q * s),
    Qmin35_pts: base.Qmin35_pts.map((q) => q * s), P_cp: base.P_cp * s };
};
// Richtpreise nur Gerät brutto (Luft/Wasser 8–12 kW laut verhandelt.at 8.000–13.000 €); Einbau siehe HP_INSTALL
Object.assign(HEATPUMPS, {
  air_6k: scaledAir(AIR_08, 6, 8.4, 10000), air_8k: { ...AIR_08, kw: 8, price_eur: 11500 },
  air_10k: scaledAir(AIR_13, 10, 12.9, 13000), air_13k: { ...AIR_13, kw: 13, price_eur: 14500 },
  air_17k: scaledAir(AIR_13, 17, 12.9, 17000),
});

// Lade-/Entladeleistung 0,3 C, mindestens 3 kW (wie database_storage.py). Richtpreis inkl. Einbau: 1.500 € + 550 €/kWh
// (Markt 12/2026: 700–1.000 €/kWh installiert, stromliste.at; 10 kWh = 7.000 € liegt am unteren Ende).
// Wirkungsgrad je Richtung 95 % (Round-Trip ca. 90 %), Selbstentladung 2 %/Monat, Eigenverbrauch Elektronik 10 W (wie database_storage.py).
const SELF_DISCHARGE = 2.0 / 730 / 100, STANDBY_W = 10.0;
const bat = (cap) => { const pw = Math.max(3000, 0.3 * cap); return { storage_capacity: cap, eta_charge: 0.95, eta_discharge: 0.95, self_discharge_rate: SELF_DISCHARGE, P_standby: cap ? STANDBY_W : 0.0, max_charge_power: pw, max_discharge_power: pw, price_eur: cap ? 1500 + 0.55 * cap : 0, kwh: cap / 1000 }; };
export const BATTERIES = { no_storage: bat(0), storage_5k: bat(5000), storage_7_5k: bat(7500), default_storage: bat(10000), storage_15k: bat(15000) };

// Montage & Material der PV-Anlage (Unterkonstruktion, Kabel, Elektriker), Richtwert brutto (Stand 12/2026).
// Ergibt mit Modulen und Wechselrichter ca. 1.500 €/kWp bei 10 kWp, 1.600 €/kWp bei 8 kWp, 1.300 €/kWp bei 16 kWp.
// Quellen: solar-mate.at (271 Angebote 2026: 8 kWp 1.580, 11 kWp 1.255, 16,5 kWp 1.020 €/kWp netto), infina.at (1.000–1.800 €/kWp).
export const PV_INSTALL = { base_eur: 4000, per_module_eur: 200 };
// Einbau der Wärmepumpe zusätzlich zum Gerätepreis: Hydraulik, Puffer-/Warmwasserspeicher, Elektrik, Demontage alte Heizung,
// Inbetriebnahme. Richtwert brutto. Quelle: verhandelt.at (Steiermark 9/2026): Luft/Wasser komplett 18.000–28.000 €, Gerät 8–12 kW 8.000–13.000 €.
export const HP_INSTALL = { eur: 9000 };
// Flächenkollektor (Sole-WP): spez. Entzugsleistung 25 W/m² (feuchter Lehm, VDI 4640: 10–35 W/m²), 25 €/m² inkl. Erdarbeiten
// (Anbieter 15–25 €/m², ADAC 3.000–10.000 € je Kollektor; Quelle 42watt.de, Stand 2026). Nur Kosten, fließt nicht in die Simulation ein.
export const GROUND_COLLECTOR = { W_per_m2: 25, eur_per_m2: 25 };
// Finanz-Standardwerte (Richtwerte, im Rechner änderbar).
// Stand 12/2026, brutto, Arbeitspreis ohne Grundgebühr. Quellen:
//   Strom: E-Control (3.500 kWh: 846–1.062 €/a inkl. Grundgebühr, ORF 11/2026), Eurostat H1/2026 32,6 ct → 30 ct.
//   Einspeisung: OeMAG-Marktpreis PV 2026 Jan–Nov Ø 8,9 ct, Sommer 5,7–6,8 ct → 7 ct.
//   Gas: Eurostat H1/2026 12,4 ct, Biomasse-Verband 15,4 ct, +16 % ggü. Vorjahr (Energiepreisindex 10/2026) → 14 ct.
//   Heizöl: 1,61 €/l (EU Oil Bulletin 7.12.2026) bei 10 kWh/l → 16 ct. Pellets: 451 €/t lose (heizpellets24, 15.12.2026)
//   bei 4,8 kWh/kg + Einblaspauschale → 9,5 ct. Fernwärme: Graz Höchstpreis 12,7 ct (Preisbehörde, seit 1.10.2024),
//   Fernwärme +6,5 % ggü. Vorjahr → 13 ct.
//   Gas-Grundgebühr (Energie-Grundpauschale ca. 57 €/a, Beispieltarif Steiermark 2026, + Netz-/Messentgelt): Richtwert 150 €/a,
//   entfällt nur, wenn die Gasheizung ganz wegfällt.
export const FIN_DEFAULTS = {
  price_ct_kwh: 30, feed_in_ct_kwh: 7, gas_fixed_eur: 150,
  // Heutige Heizung: Brennstoffpreis brutto (Richtwert) und Jahresnutzungsgrad der alten Heizung
  fuels: { gas: { ct: 14, eta: 0.9 }, oil: { ct: 16, eta: 0.85 }, pellets: { ct: 9.5, eta: 0.85 }, district: { ct: 13, eta: 1.0 } }, // Fernwärme: Übergabestation ohne Verluste
};
// Förderung (Stand 12/2026). Bund „Kesseltausch“: 5.000 € je Wärmepumpe, wenn sie Öl, Gas, Kohle oder eine Stromheizung
// ersetzt (Registrierung bis 31.12.2026, ab 4.1.2027 gleiche Beträge angekündigt; Energieberatung, Vorlauf ≤ 55 °C, GWP ≤ 750,
// Luft-WP mit GWP 150–750 −20 %, Fernwärme hat Vorrang). +5.000 € nur bei Tiefenbohrung/Brunnen (nicht Flächenkollektor).
// PV/Speicher: EAG-Calls 2026 beendet, Sätze 2027 per Verordnung im Jänner 2027 → noch nicht vorbelegt.
// Land Steiermark: fossil → WP derzeit nicht gefördert. Quellen: verbund.com (Wärmepumpe-/PV-Förderung, 12/2026), steiermark.biz.
export const SUBSIDY = { boiler_swap_eur: 5000, boiler_swap_from: ['gas', 'oil', 'direct'] };
// E-Auto: Wallbox 11 kW inkl. Installation, Richtwert brutto (infina.at 8/2026: 900–2.500 €, smartes Gerät 900–1.500 €).
// Kein Bundeszuschuss mehr für Private; Land Steiermark bis 30 %. Reichweite, Verbrauch, Ladeverluste: siehe EV.py.
// Vergleich Benziner: Eurosuper 1,64 €/l (WKO, 21.12.2026), 7 l/100 km (Annahme).
export const EV_DEFAULTS = { wallbox_eur: 1800, petrol_eur_l: 1.64, petrol_l_100: 7 };
