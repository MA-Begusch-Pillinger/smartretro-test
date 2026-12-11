// Web Worker: rechnet die Simulation im Hintergrund, damit die Seite bedienbar bleibt.
import { simulate } from './model/simulate.js';

self.onmessage = async (e) => {
  try {
    const data = await simulate(e.data);
    self.postMessage({ ok: true, data });
  } catch (err) {
    self.postMessage({ ok: false, error: err.message || String(err) });
  }
};
