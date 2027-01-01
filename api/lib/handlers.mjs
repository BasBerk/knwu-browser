import { eventMatches, parseFilters, search } from './shared.mjs';

const TTL = 10 * 60_000;
const ok = (body, maxAge = 600) => ({ status: 200, body, maxAge });
const fail = (status, error) => ({ status, body: { error }, maxAge: 0 });

export function createHandlers(read, now = Date.now) {
  const memory = new Map();
  async function cached(name) {
    const hit = memory.get(name);
    if (hit && now() - hit.at < TTL) return hit.data;
    try {
      const data = await read(name);
      if (data) memory.set(name, { at: now(), data });
      return data;
    } catch (e) {
      if (hit) return hit.data; // old data beats no data
      throw e;
    }
  }
  const one = (folder, pattern) => async ({ id }) => {
    if (!pattern.test(id ?? '')) return fail(400, 'Ongeldige id');
    const data = await read(`${folder}/${id}.json`);
    return data ? ok(data) : fail(404, 'Niet gevonden');
  };
  const find = (file) => async ({ query }) => {
    const q = String(query.q ?? '').slice(0, 100);
    if (q.trim().length < 2) return fail(400, 'Geef met q minstens 2 tekens op');
    const index = await cached(file);
    return index ? ok({ items: search(index, q) }) : fail(503, 'Nog geen gegevens');
  };
  return {
    async meta() { const m = await cached('meta.json'); return m ? ok(m, 60) : fail(503, 'Nog geen gegevens'); },
    async latest() { const items = await cached('latest.json'); return items ? ok({ items }) : fail(503, 'Nog geen gegevens'); },
    async stats() { const groups = await cached('stats.json'); return groups ? ok({ groups }) : fail(503, 'Nog geen gegevens'); },
    async events({ query }) {
      const all = await cached('events.json');
      if (!all) return fail(503, 'Nog geen gegevens');
      const f = parseFilters(query);
      const items = all.filter((e) => eventMatches(e, f));
      return ok({ total: items.length, items });
    },
    event: one('events', /^\d{1,10}$/),
    rider: one('riders', /^\d{1,10}$/),
    club: one('clubs', /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/),
    riders: find('riders-index.json'),
    clubs: find('clubs-index.json'),
  };
}

export const routes = { 'meta': 'meta', 'latest': 'latest', 'stats': 'stats', 'events': 'events', 'events/{id}': 'event', 'riders': 'riders', 'riders/{id}': 'rider', 'clubs': 'clubs', 'clubs/{id}': 'club' };

export const headers = (r) => ({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': r.maxAge ? `public, max-age=${r.maxAge}` : 'no-store',
  'Access-Control-Allow-Origin': '*',
  'X-Robots-Tag': 'noindex',
});
