// KNWU -> raw store. Both modes skip events already stored, so a stopped run simply resumes.
//   --mode import   everything since importFrom that is not stored yet
//   --mode daily    the same, plus a refetch of the last refetchDays days
//   --minutes N      stop fetching past events after N minutes
//   --rate N         requests per second for this run, at most 5
//   --only 1,2      only these past event ids (development)
//   --limit-upcoming N, --limit-past N   only the first N events (development)
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createClient } from './lib/foys.mjs';
import { mapLimit, openStore } from './lib/store.mjs';

// Ages, nationalities and the like are never stored.
const KEEP = ['pos', 'status', 'time', 'bib', 'startNumber', 'personId', 'personFullName', 'personLicenseOrganisationName', 'raceTeamName'];
const slim = (r) => Object.fromEntries(KEEP.map((k) => [k, r[k]]));

export const day = (d) => d.toISOString().slice(0, 10);
export const isRecent = (event, now, days) => (event.endDate ?? event.startDate).slice(0, 10) >= day(new Date(now - days * 864e5));

export async function scrape({ api, raw, settings, mode, only, limitUpcoming, limitPast, now = Date.now(), log = console.log }) {
  const deadline = Date.now() + settings.timeBudgetMinutes * 60_000;
  const failed = [];

  let upcoming = await api.listUpcoming();
  if (limitUpcoming) upcoming = upcoming.slice(0, limitUpcoming);
  const previous = new Map(((await raw.get('upcoming.json')) ?? []).map((x) => [x.event.id, x]));
  const details = await mapLimit(upcoming, 4, async (e) => {
    try { return await api.event(e.id); }
    catch (err) { failed.push(e.id); log(`upcoming ${e.id}: ${err.message}`); return previous.get(e.id); }
  });
  await raw.put('upcoming.json', JSON.stringify(details.filter(Boolean)));
  log(`upcoming: ${details.filter(Boolean).length} events`);

  const past = only ? only.map((id) => ({ id })) : await api.listPast(settings.importFrom, day(new Date(now + 864e5)));
  const stored = new Set((await raw.list('results/')).map((n) => Number(n.slice(8, -5))));
  const todo = past
    .filter((e) => only || !stored.has(e.id) || (mode === 'daily' && isRecent(e, now, settings.refetchDays)))
    .reverse() // newest first, so the site is useful early in the import
    .slice(0, limitPast);
  log(`past: ${past.length} events, ${todo.length} to fetch`);

  let done = 0, skipped = 0;
  await mapLimit(todo, 3, async (e) => {
    if (Date.now() > deadline) { skipped++; return; }
    try {
      const { event, races } = await api.event(e.id);
      const withResults = [];
      for (const race of races) withResults.push({ ...race, results: (await api.results(race.id)).map(slim) });
      await raw.put(`results/${e.id}.json`, JSON.stringify({ event, races: withResults }));
      if (++done % 50 === 0) log(`${done}/${todo.length} events, ${api.requests} requests`);
    } catch (err) {
      failed.push(e.id);
      log(`event ${e.id}: ${err.message}`);
    }
  });
  log(`done: ${done} fetched, ${failed.length} failed, ${skipped} left for the next run`);
  const total = upcoming.length + todo.length - skipped;
  return { done, failed, skipped, ok: failed.length <= Math.max(3, total * 0.05) };
}

if (import.meta.main ?? process.argv[1]?.endsWith('scrape.mjs')) {
  const { values: a } = parseArgs({ options: {
    mode: { type: 'string', default: 'daily' }, only: { type: 'string' }, 'limit-upcoming': { type: 'string' }, 'limit-past': { type: 'string' }, minutes: { type: 'string' }, rate: { type: 'string' },
  } });
  if (!['import', 'daily'].includes(a.mode)) throw new Error('--mode must be import or daily');
  const settings = JSON.parse(await readFile(new URL('../config/settings.json', import.meta.url), 'utf8'));
  if (Number(a.minutes) > 0) settings.timeBudgetMinutes = Number(a.minutes);
  if (Number(a.rate) > 0) settings.requestsPerSecond = Math.min(Number(a.rate), 5);
  const r = await scrape({
    api: createClient(settings), raw: await openStore('raw'), settings, mode: a.mode,
    only: a.only?.split(',').map(Number), limitUpcoming: Number(a['limit-upcoming']) || undefined,
    limitPast: Number(a['limit-past']) || undefined,
  });
  if (!r.ok) { console.error('Too many failures'); process.exit(1); }
}
