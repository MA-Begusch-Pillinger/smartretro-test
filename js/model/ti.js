// Port von Ti.py: Raumtemperatur-Sollprofil (Tag/Nacht/Wochenende).
import { localParts } from './time.js';

export function generateTi(df, { T_day, T_night, T_weekend, night_start, night_end }) {
  // Python: np.full(n, T_day) übernimmt den dtype von T_day. Ist T_day ganzzahlig (JSON "21"),
  // wird das Array int und Nacht-/Wochenendwerte werden abgeschnitten. Für Parität nachgebildet.
  const asInt = Number.isInteger(T_day);
  const cast = (v) => (asInt ? Math.trunc(v) : v);
  df.cols['T_i [°C]'] = df.time.map((ms) => {
    const p = localParts(ms, df.tz);
    const isWeekend = p.weekday >= 5;
    const isNight = night_start < night_end
      ? night_start <= p.hour && p.hour < night_end
      : p.hour >= night_start || p.hour < night_end;
    if (isNight) return cast(T_night);
    if (isWeekend) return cast(T_weekend);
    return T_day;
  });
  return df;
}
