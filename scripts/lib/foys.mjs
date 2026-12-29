// Client for the public JSON API behind mijn.knwu.nl.
const BASE = 'https://api.foys.io/cycling/public-api/v1';
const KNWU = '2e38d9ea-84bb-452a-b58b-669352b0a2c6';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createClient({ requestsPerSecond = 2, retries = 5, fetchImpl = fetch, backoffMs = 1000 } = {}) {
  let nextSlot = 0;
  let requests = 0;

  // Spaces out request starts, whatever the number of parallel callers.
  async function slot() {
    const now = Date.now();
    const at = Math.max(now, nextSlot);
    nextSlot = at + 1000 / requestsPerSecond;
    if (at > now) await sleep(at - now);
  }

  async function get(path, params = {}) {
    const url = new URL(`${BASE}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let last;
    for (let attempt = 0; attempt <= retries; attempt++) {
      await slot();
      requests++;
      let wait = backoffMs * 2 ** attempt;
      try {
        const res = await fetchImpl(url, {
          headers: {
            Accept: 'application/json',
            'User-Agent': 'race-calendar-bot/1.0',
            'X-FederationID': KNWU,
            'X-OrganisationId': KNWU,
          },
          signal: AbortSignal.timeout(60_000),
        });
        if (res.ok) return await res.json();
        last = new Error(`${res.status} on ${url.pathname}${url.search}`);
        last.status = res.status;
        if (res.status < 500 && res.status !== 429 && res.status !== 408) last.fatal = true;
        const after = Number(res.headers.get('retry-after'));
        if (after > 0) wait = Math.min(after * 1000, 120_000);
      } catch (e) {
        last = e;
      }
      if (last.fatal) break;
      if (attempt < retries) await sleep(wait);
    }
    throw last;
  }

  async function listEvents(params) {
    const size = 1000;
    const all = new Map();
    for (let skip = 0; ; skip += size) {
      const page = await get('events', { sorting: 'startDate', ...params, skipCount: skip, maxResultCount: size });
      if (!Array.isArray(page.items)) throw new Error('Unexpected answer for events: no items');
      for (const e of page.items) all.set(e.id, e);
      if (!page.items.length || skip + page.items.length >= page.totalCount) return [...all.values()];
    }
  }

  return {
    get requests() { return requests; },
    listUpcoming: () => listEvents({ isHistoric: false }),
    // The API silently ignores other names for the date filter.
    listPast: (from, to) => listEvents({ isRaceResult: true, isHistoric: true, 'date.from': from, 'date.to': to }),
    async event(id) {
      const [event, races] = await Promise.all([
        get(`events/${id}`),
        get('races', { eventId: id, maxResultCount: 999, sorting: 'date' }),
      ]);
      if (!Array.isArray(races.items)) throw new Error(`Unexpected answer for races of event ${id}`);
      if (!event.address?.latitude) {
        const loc = await get('events/locations', { eventId: id });
        event.address = loc.items?.find((l) => l.latitude) ?? event.address ?? loc.items?.[0] ?? null;
      }
      return { event, races: races.items };
    },
    async results(raceId) {
      const rows = await get('races/race-results', { raceId });
      if (!Array.isArray(rows)) throw new Error(`Unexpected answer for results of race ${raceId}`);
      return rows;
    },
  };
}
