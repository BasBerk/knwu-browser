// Page views per rider and club, from Cloudflare Web Analytics. One file per day in the private store: views/<date>.json.
// Rider figures must stay private for now: never publish them, and never log them (the workflow logs are public).
import { profileOf } from '../../site/assets/js/common.js';

const LIMIT = 10_000;
const query = (date, host) => `query ($account: string!) {
  viewer { accounts(filter: { accountTag: $account }) {
    rumPageloadEventsAdaptiveGroups(limit: ${LIMIT},
      filter: { datetime_geq: "${date}T00:00:00Z", datetime_lt: "${addDays(date, 1)}T00:00:00Z", requestHost: "${host}", bot: 0 },
      orderBy: [count_DESC]) { count dimensions { requestPath } }
  } }
}`;
export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** Returns day(date) -> [{ path, count }]. Days are UTC, as in Cloudflare. */
export function createCloudflare({ token, account, host, fetch: get = fetch }) {
  return async (date) => {
    const res = await get('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: query(date, host), variables: { account } }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.errors?.length) throw new Error(`Cloudflare ${res.status}: ${(body?.errors ?? []).map((e) => e.message).join('; ').slice(0, 500)}`);
    const rows = body?.data?.viewer?.accounts?.[0]?.rumPageloadEventsAdaptiveGroups;
    // An unknown account gives an empty list, not an error; saving that as zero views would lose the day.
    if (!rows) throw new Error('Cloudflare: no data for this account');
    if (rows.length >= LIMIT) console.log(`::warning::${date} has more than ${LIMIT} pages; the least viewed are missing`);
    return rows.map((r) => ({ path: r.dimensions.requestPath, count: r.count }));
  };
}

/** Adds up the addresses of one rider or club. Other pages are left out. */
export function countProfiles(rows, excluded = []) {
  const drop = new Set(excluded.map(String));
  const out = { riders: {}, clubs: {} };
  for (const { path, count } of rows) {
    const p = profileOf({ pathname: path, search: '' });
    if (p?.type === 'renner' && /^\d{1,10}$/.test(p.id) && !drop.has(p.id)) out.riders[p.id] = (out.riders[p.id] ?? 0) + count;
    if (p?.type === 'club' && /^[a-z0-9-]{1,100}$/.test(p.id)) out.clubs[p.id] = (out.clubs[p.id] ?? 0) + count;
  }
  return out;
}

/** Saves missing days, and the last two again because late views may still come in. Removes excluded riders from every day. */
export async function collect({ raw, day, from, today, excluded = [], log = console.log }) {
  const names = new Set(await raw.list('views/'));
  const drop = new Set(excluded.map(String));
  if (drop.size) for (const name of names) {
    const old = await raw.get(name);
    const riders = Object.fromEntries(Object.entries(old.riders).filter(([id]) => !drop.has(id)));
    if (Object.keys(riders).length < Object.keys(old.riders).length) await raw.put(name, JSON.stringify({ ...old, riders }));
  }
  const oldest = addDays(today, -30);
  let saved = 0;
  for (let d = from > oldest ? from : oldest; d < today; d = addDays(d, 1)) {
    if (names.has(`views/${d}.json`) && d < addDays(today, -2)) continue;
    await raw.put(`views/${d}.json`, JSON.stringify({ date: d, ...countProfiles(await day(d), excluded) }));
    saved++;
  }
  log(`views: ${saved} days saved`);
}

/**
 * Returns views(key) for 'clubs' or 'riders': views in the last 7, 30 and 365 full days, and the busiest day.
 * month and year are null until there is more history than the shorter period covers.
 */
export function summarise(days, kind, today) {
  const since = days.map((d) => d.date).sort()[0];
  return (key) => {
    const seen = days.filter((d) => d.date < today && d[kind][key]).map((d) => ({ date: d.date, views: d[kind][key] }));
    if (!seen.length) return null;
    const sum = (n) => seen.filter((d) => d.date >= addDays(today, -n)).reduce((a, d) => a + d.views, 0);
    const best = seen.reduce((a, d) => (d.views > a.views || (d.views === a.views && d.date > a.date) ? d : a));
    return { week: sum(7), month: since < addDays(today, -7) ? sum(30) : null, year: since < addDays(today, -30) ? sum(365) : null, best };
  };
}
