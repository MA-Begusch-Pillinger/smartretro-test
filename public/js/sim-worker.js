// Web Worker: rechnet die Simulation im Hintergrund, damit die Seite bedienbar bleibt.
import { simulate, simulateWithMatrix } from './model/simulate.js';

self.onmessage = async (e) => {
  try {
    // {payload, matrix}: eigene Variante + Variantenvergleich; sonst nur die Payload
    const data = e.data && e.data.matrix ? await simulateWithMatrix(e.data.payload, e.data.matrix) : await simulate(e.data);
    self.postMessage({ ok: true, data });
  } catch (err) {
    self.postMessage({ ok: false, error: err.message || String(err), code: err.code });
  }
};
