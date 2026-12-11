// Kleine numpy-Entsprechungen mit identischer Semantik (inkl. NaN-Verhalten).

/** np.interp: linear, links fp[0], rechts fp[n-1] (sofern nicht anders angegeben). */
export function interp(x, xp, fp, left = fp[0], right = fp[fp.length - 1]) {
  if (Number.isNaN(x)) return NaN;
  const n = xp.length;
  if (x < xp[0]) return left;
  if (x > xp[n - 1]) return right;
  if (x === xp[n - 1]) return fp[n - 1];
  let j = 0;
  while (j < n - 2 && x >= xp[j + 1]) j++;
  const slope = (fp[j + 1] - fp[j]) / (xp[j + 1] - xp[j]);
  return slope * (x - xp[j]) + fp[j];
}

/** Interpolation mit linearer Extrapolation links, rechts konstant (HP.py/PV.py). */
export function interpLeftExtrap(x, xp, fp) {
  let y = interp(x, xp, fp, fp[0], fp[fp.length - 1]);
  if (xp.length >= 2 && x < xp[0]) {
    const mL = (fp[1] - fp[0]) / (xp[1] - xp[0]);
    y = fp[0] + mL * (x - xp[0]);
  }
  return y;
}

// np.maximum/np.minimum propagieren NaN – Math.max/min ebenso.
export const npMax = Math.max;
export const npMin = Math.min;
/** np.clip(v, lo, None) */
export const clipLo = (v, lo) => (Number.isNaN(v) ? NaN : v < lo ? lo : v);
/** Python built-in min/max (für skalare Schleifen in LOGIC.py). */
export const pyMin = (a, b) => (b < a ? b : a);
export const pyMax = (a, b) => (b > a ? b : a);
/** Python round(x, 9) näherungsweise */
export const round9 = (x) => Math.round(x * 1e9) / 1e9;
