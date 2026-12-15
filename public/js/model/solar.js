// Port von solar.py: Sonnenstand (NOAA/Spencer) und Reflexionsverluste am Modulglas (Martin & Ruiz wie PVGIS).
export const A_R = 0.16; // Winkelverlust-Koeffizient Modulglas (PVGIS)
const C1 = 4.0 / (3.0 * Math.PI);
const C2 = 0.5 * A_R - 0.154;
export const PVGIS_MINUTE = 10; // PVGIS-SARAH: Momentanwert zur Minute HH:10 UTC
const rad = (d) => d * Math.PI / 180;

/** cos(Einfallswinkel) der Direktstrahlung auf die Modulebene. azim = Abweichung von Süd (-90 Ost, 90 West). */
export function cosIncidence(timeUtcMs, lat, lng, tilt, azim) {
  const t = timeUtcMs / 1000.0;
  const day = Math.floor(t / 86400.0);
  const h = (t - day * 86400.0) / 3600.0;
  const d = new Date(day * 86400000);
  const year = d.getUTCFullYear();
  const doy = Math.round((day * 86400000 - Date.UTC(year, 0, 1)) / 86400000) + 1;
  const ndays = ((year % 4 === 0) && ((year % 100 !== 0) || (year % 400 === 0))) ? 366.0 : 365.0;
  const g = 2.0 * Math.PI / ndays * (doy - 1 + (h - 12.0) / 24.0);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = rad((h * 60.0 + eot + 4.0 * lng) / 4.0 - 180.0);
  const phi = rad(lat);
  const sE = -Math.cos(dec) * Math.sin(ha);
  const sN = Math.sin(dec) * Math.cos(phi) - Math.cos(dec) * Math.sin(phi) * Math.cos(ha);
  const sU = Math.sin(dec) * Math.sin(phi) + Math.cos(dec) * Math.cos(phi) * Math.cos(ha);
  const b = rad(tilt), A = rad(180.0 + azim);
  return Math.sin(b) * Math.sin(A) * sE + Math.sin(b) * Math.cos(A) * sN + Math.cos(b) * sU;
}

/** Transmissionsfaktor Direktstrahlung (0 bei Sonne hinter der Modulebene). */
export function iamBeam(c) {
  if (!(c > 0.0)) return 0.0;
  const loss = (Math.exp(-c / A_R) - Math.exp(-1.0 / A_R)) / (1.0 - Math.exp(-1.0 / A_R));
  return 1.0 - loss;
}

/** Transmissionsfaktor isotrope Himmelsdiffusstrahlung für die Neigung [°]. */
export function iamDiffuse(tilt) {
  const b = rad(tilt);
  const x = Math.sin(b) + (Math.PI - b - Math.sin(b)) / (1.0 + Math.cos(b));
  return 1.0 - Math.exp(-1.0 / A_R * (C1 * x + C2 * x * x));
}

/** Transmissionsfaktor Bodenreflexion für die Neigung [°] (flach: Faktor 1). */
export function iamGround(tilt) {
  const b = rad(tilt);
  if (1.0 - Math.cos(b) < 1e-9) return 1.0;
  const x = Math.sin(b) + (b - Math.sin(b)) / (1.0 - Math.cos(b));
  return 1.0 - Math.exp(-1.0 / A_R * (C1 * x + C2 * x * x));
}
