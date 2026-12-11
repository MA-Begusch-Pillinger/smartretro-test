// Worker-Einstieg: /api/* läuft hier, alles andere liefert Cloudflare direkt aus public/ aus.
import { handlePvgis } from './pvgis.js';

const json = (obj, status) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/pvgis') {
      if (request.method !== 'GET') return json({ error: 'Nur GET' }, 405);
      return handlePvgis(request, ctx);
    }
    if (pathname.startsWith('/api/')) return json({ error: 'Nicht gefunden' }, 404);
    return env.ASSETS.fetch(request);
  },
};
