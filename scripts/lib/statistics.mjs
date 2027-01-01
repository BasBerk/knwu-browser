// Figures over all results: head-to-heads per rider and the national overview.
import { byWins, stats } from '../../site/assets/js/shared.js';

const RIVALS = 10, MIN_MET = 3, RIDERS = 20, CLUBS = 10, FIELDS = 5;

/** Returns rivals(rider). Riders with an equal position, such as a pair in a madison, do not count as a duel. */
export function headToHead(races, riders) {
  const placed = new Map(races.map(({ info, results }) => [info.raceId, results.filter((q) => q.riderId && q.position)]));
  return (rider) => {
    const met = new Map();
    for (const { raceId, position } of rider.results) {
      if (!position) continue;
      for (const q of placed.get(raceId)) {
        if (q.riderId === rider.id || q.position === position) continue;
        let m = met.get(q.riderId);
        if (!m) met.set(q.riderId, (m = { id: q.riderId, met: 0, ahead: 0, behind: 0 }));
        m.met++;
        if (position < q.position) m.ahead++; else m.behind++;
      }
    }
    return [...met.values()].filter((m) => m.met >= MIN_MET).sort((a, b) => b.met - a.met || a.id - b.id).slice(0, RIVALS)
      .map(({ id, ...m }) => ({ id, name: riders.get(id).name, club: riders.get(id).club, ...m }));
  };
}

/** One group per season and discipline; an empty season or discipline stands for all of them. */
export function overview(races, riders, clubNames) {
  const groups = new Map();
  const push = (map, key, row) => { if (map.has(key)) map.get(key).push(row); else map.set(key, [row]); };
  for (const { info, results } of races) {
    const started = results.filter((q) => q.status !== 'DNS');
    if (!started.length) continue;
    const year = info.date.slice(0, 4);
    for (const season of ['', year]) for (const discipline of new Set(['', info.discipline])) {
      const key = `${season}|${discipline}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { season, discipline, starts: 0, dnf: 0, months: Array(12).fill(0), riders: new Map(), clubs: new Map(), races: [] }));
      g.races.push(info);
      g.starts += started.length;
      g.months[Number(info.date.slice(5, 7)) - 1] += started.length;
      for (const q of started) {
        if (q.status === 'DNF') g.dnf++;
        if (q.riderId) push(g.riders, q.riderId, q);
        if (q.clubSlug) push(g.clubs, q.clubSlug, q);
      }
    }
  }
  return [...groups.values()].sort((a, b) => a.season.localeCompare(b.season) || a.discipline.localeCompare(b.discipline)).map((g) => ({
    season: g.season, discipline: g.discipline, races: g.races.length, starts: g.starts, dnf: g.dnf, riders: g.riders.size, clubs: g.clubs.size, months: g.months,
    topRiders: [...g.riders].map(([id, rs]) => ({ id, ...stats(rs) })).sort((a, b) => byWins(a, b) || a.id - b.id).slice(0, RIDERS)
      .map((r) => ({ ...r, name: riders.get(r.id).name, club: riders.get(r.id).club })),
    topClubs: [...g.clubs].map(([slug, rs]) => ({ slug, ...stats(rs) })).sort((a, b) => b.starts - a.starts || (a.slug < b.slug ? -1 : 1)).slice(0, CLUBS)
      .map((c) => ({ ...c, name: clubNames.get(c.slug) })),
    biggest: g.races.sort((a, b) => b.field - a.field || a.raceId - b.raceId).slice(0, FIELDS)
      .map(({ eventId, event, raceId, race, date, discipline, field }) => ({ eventId, event, raceId, race, date, discipline, field })),
  }));
}
