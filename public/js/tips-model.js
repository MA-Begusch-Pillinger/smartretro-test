// Energiespartipps: Ersparnis je Tipp für ein einfaches Haus-Profil (Überschlag, keine Simulation).
// Preise und Wirkungsgrade aus db.js, damit Tipps-Seite und Rechner dieselben Richtwerte verwenden.
import { FIN_DEFAULTS as F } from './model/db.js';

export const KA = 'https://www.klimaaktiv.at/private/energiesparen';
// Nutzwärme für Raumheizung [kWh/m²a], grobe Richtwerte je Bauzustand (Annahme)
export const HEAT_M2 = { old: 180, mid: 130, ren: 85, new: 50 };
// Haushaltsstrom ohne Heizung [kWh/a] je Personenzahl, wie E_PERS in eingabe.html
export const HH_KWH = { 1: 1500, 2: 2500, 3: 3300, 4: 4000, 5: 4700, 6: 5400 };
export const HP_SPF = 3.5; // Jahresarbeitszahl Wärmepumpe (klimaaktiv, Richtig heizen)
const K_WH = 1.163; // Wh je Liter und Kelvin
export const SHOWER = { min: 5, l_min: 12, dT: 28, per_year: 260 }; // 10 → 38 °C, 5 Duschen pro Person und Woche
const DHW_KWH_P = 40 * (60 - 12) * K_WH / 1000 * 365; // 40 l/Tag bei 60 °C, wie sizing.js

export const PRICE = F.price_ct_kwh / 100; // €/kWh Strom
export const heatPrice = (heating) => heating === 'hp' ? PRICE / HP_SPF : heating === 'direct' ? PRICE : F.fuels[heating].ct / 100 / F.fuels[heating].eta;
export const showerKwh = (min = SHOWER.min, l = SHOWER.l_min) => min * l * SHOWER.dT * K_WH / 1000;

const showers = (p) => showerKwh() * SHOWER.per_year * p.persons;
// g: Topf, aus dem gespart wird. heat/shower: Anteil f (mehrere Tipps multiplizieren sich); el: kWh Strom; eur: direkt in €
// effort: 0 = 0 €, sofort; 1 = unter 100 €; 2 = Investition
export const TIPS = [
  { id: 'temp', g: 'heat', f: 0.06, effort: 0, src: '/richtig-heizen' },
  { id: 'air', g: 'heat', f: 0.05, effort: 0, src: '/richtig-heizen' },
  { id: 'balance', g: 'heat', f: 0.10, effort: 2, src: '/richtig-heizen' },
  { id: 'attic', g: 'heat', f: 0.15, effort: 2, src: '/richtig-heizen', if: (p) => p.age === 'old' || p.age === 'mid' },
  { id: 'head', g: 'shower', f: 0.5, effort: 1, src: '/wassersparen' },
  { id: 'minute', g: 'shower', f: 0.2, effort: 0, src: '/wassersparen' },
  { id: 'pump', g: 'el', kwh: () => 250, effort: 2, src: '/richtig-heizen', if: (p) => p.age !== 'new' && !['hp', 'direct'].includes(p.heating) },
  { id: 'dryer', g: 'el', kwh: (p) => 50 * p.persons / 2 * 3.4, effort: 0, src: '/stromsparen/waschen-und-trocknen' },
  { id: 'led', g: 'el', kwh: () => 5 * (46 - 8), effort: 1, src: '/geraetekauf/beleuchtung' },
  { id: 'standby', g: 'el', kwh: () => 20 * 8.76, effort: 1, src: '/stromsparen/heimliche-stromfresser' },
  { id: 'cook', g: 'el', kwh: (p) => HH_KWH[p.persons] * 0.10 * 0.25, effort: 0, src: '/stromsparen/backen-und-kochen' },
  { id: 'wash', g: 'el', kwh: (p) => 52 * p.persons * 0.45, effort: 0, src: '/stromsparen/waschen-und-trocknen' },
  { id: 'fridge', g: 'el', kwh: () => 226 * 0.12, effort: 0, src: '/stromsparen/kuehlen-und-gefrieren' },
  { id: 'noon', g: 'eur', eur: () => 208 * (F.price_ct_kwh - F.feed_in_ct_kwh) / 100, effort: 0, src: '/geraetekauf/intelligent-strom-nutzen', if: (p) => p.pv },
];

/** Wärmepreis [€/kWh]. Mit bekannten Heizkosten (p.bill, €/a inkl. Warmwasser) so skaliert, dass die Summe stimmt. */
const warm = (p) => {
  const c = heatPrice(p.heating);
  return p.bill > 0 ? c * p.bill / ((p.area * HEAT_M2[p.age] + DHW_KWH_P * p.persons) * c) : c;
};

/** Energiekosten heute [€/a]: Heizung, Warmwasser, Haushaltsstrom (ohne Grundgebühren und E-Auto). */
export function base(p) {
  const c = warm(p);
  const heat = p.area * HEAT_M2[p.age] * c, dhw = DHW_KWH_P * p.persons * c, el = HH_KWH[p.persons] * PRICE;
  return { heat, dhw, el, total: heat + dhw + el };
}

/** Passende Tipps mit Ersparnis [€/a], größte zuerst. */
export function rank(p) {
  const heat = base(p).heat, sh = showers(p) * warm(p);
  return TIPS.filter((t) => !t.if || t.if(p)).map((t) => ({ ...t,
    save: t.g === 'heat' ? heat * t.f : t.g === 'shower' ? sh * t.f : t.g === 'el' ? t.kwh(p) * PRICE : t.eur(p) }))
    .sort((a, b) => b.save - a.save);
}

/** Gemeinsame Ersparnis mehrerer Tipps [€/a]. Heiz- bzw. Duschtipps wirken nacheinander, daher weniger als die Summe. */
export function combined(p, ids) {
  const list = rank(p).filter((t) => ids.includes(t.id));
  const left = (g) => list.filter((t) => t.g === g).reduce((a, t) => a * (1 - t.f), 1);
  return base(p).heat * (1 - left('heat')) + showers(p) * warm(p) * (1 - left('shower'))
    + list.filter((t) => t.g === 'el' || t.g === 'eur').reduce((a, t) => a + t.save, 0);
}

/** Aufteilung für die Seite: die drei größten offenen Tipps, der Rest je Aufwand (0, 1, 2), dazu was schon gemacht wird. */
export function split(ranked, done = new Set()) {
  const open = ranked.filter((t) => !done.has(t.id)), rest = open.slice(3);
  return { top: open.slice(0, 3), groups: [0, 1, 2].map((e) => rest.filter((t) => t.effort === e)), had: ranked.filter((t) => done.has(t.id)) };
}

/** Angaben aus dem Rechner (sessionStorage sr_house, siehe eingabe.html) → Teil des Haus-Profils. Ungültiges fällt weg. */
export function fromCalc(h) {
  const o = {};
  if (h?.area >= 30 && h.area <= 5000) o.area = Math.round(h.area);
  // U-Wert der Hülle → nächster Bauzustand; der Rechner schätzt 1,0 / 0,6 / 0,4 / 0,25
  if (h?.U > 0) o.age = h.U >= 0.8 ? 'old' : h.U >= 0.5 ? 'mid' : h.U >= 0.325 ? 'ren' : 'new';
  if (HH_KWH[h?.persons]) o.persons = +h.persons;
  if (['gas', 'oil', 'pellets', 'district', 'hp', 'direct'].includes(h?.heating)) o.heating = h.heating;
  return o;
}

// Schätzspiel: kWh je Seite. win = Index der größeren Zahl, wird berechnet.
export const QUIZ = [
  { id: 'bath', kwh: [150 * SHOWER.dT * K_WH / 1000, 0.015 / 0.8 * 30] },
  { id: 'tv', kwh: [10 * 0.1, showerKwh()] },
  { id: 'dish', kwh: [1.25, 1], rel: true, src: '/stromsparen/geschirrspuelen' },
  { id: 'laundry', kwh: [2 / 3, 1], src: '/stromsparen/waschen-und-trocknen' },
  { id: 'degree', kwh: [140 * HEAT_M2.mid * 0.06, 226], src: '/stromsparen/heimliche-stromfresser' },
].map((q) => ({ ...q, win: q.kwh[0] > q.kwh[1] ? 0 : 1 }));
