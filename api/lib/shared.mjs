// Used by the site and the API. api/lib/shared.mjs is a copy; a test keeps them identical.
export const fold = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

export const slugify = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100).replace(/-+$/, '');

const list = (v) => (Array.isArray(v) ? v : v ? String(v).split(',') : []).map((x) => String(x).trim()).filter(Boolean);

export function parseFilters(q) {
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? '') ? v : '');
  return {
    category: list(q.category), discipline: list(q.discipline), region: list(q.region), type: list(q.type),
    gender: ['Male', 'Female'].includes(q.gender) ? q.gender : '',
    from: date(q.from), to: date(q.to), q: String(q.q ?? '').trim(),
  };
}

const categoryFits = (c, f) =>
  (!f.category.length || f.category.includes(c.name)) &&
  (!f.gender || (c.gender !== 'Male' && c.gender !== 'Female') || c.gender === f.gender);

// Every race-level filter has to hold for one and the same race.
export function raceMatches(race, f) {
  if (f.discipline.length && !f.discipline.includes(race.discipline)) return false;
  if (f.type.length && !f.type.includes(race.classification)) return false;
  const day = race.date.slice(0, 10);
  if ((f.from && day < f.from) || (f.to && day > f.to)) return false;
  if (f.category.length || f.gender) return race.categories.some((c) => categoryFits(c, f));
  return true;
}

export function eventMatches(event, f) {
  if (f.region.length && !f.region.includes(event.region)) return false;
  if (f.q) {
    const text = fold([event.name, event.organiser, event.location?.city, event.location?.venue].join(' '));
    if (!fold(f.q).split(/\s+/).every((w) => text.includes(w))) return false;
  }
  if (event.races.length) return event.races.some((r) => raceMatches(r, f));
  // No programme published yet: only event dates can be compared.
  if (f.category.length || f.gender || f.discipline.length || f.type.length) return false;
  return !((f.from && event.end.slice(0, 10) < f.from) || (f.to && event.start.slice(0, 10) > f.to));
}

// Names starting with the query come first, then names with a word that does.
export function search(index, query, limit = 20) {
  const q = fold(query);
  if (q.length < 2) return [];
  const words = q.split(/\s+/);
  const hits = [];
  for (const item of index) {
    const name = fold(item.name);
    if (!words.every((w) => name.includes(w))) continue;
    const rank = name.startsWith(q) ? 0 : words.every((w) => ` ${name}`.includes(` ${w}`)) ? 1 : 2;
    hits.push([rank, item]);
  }
  return hits.sort((a, b) => a[0] - b[0] || b[1].results - a[1].results).slice(0, limit).map((h) => h[1]);
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export function formatTime(ms) {
  if (!(ms > 0)) return '';
  const s = Math.floor(ms / 1000);
  const p = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:${p(Math.floor(s / 60) % 60)}` : Math.floor(s / 60)}:${p(s % 60)}`;
}

// Today plus six days, and today up to the same day next month (or that month's last day).
export function periods(today) {
  const [y, m, d] = today.split('-').map(Number);
  const iso = (...a) => new Date(Date.UTC(...a)).toISOString().slice(0, 10);
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return { week: { from: today, to: iso(y, m - 1, d + 6) }, month: { from: today, to: iso(y, m, Math.min(d, lastDay)) } };
}

export function stats(results) {
  const pos = results.map((r) => r.position).filter(Boolean);
  return { starts: results.filter((r) => r.status !== 'DNS').length, wins: pos.filter((p) => p === 1).length,
    podiums: pos.filter((p) => p <= 3).length, top10: pos.filter((p) => p <= 10).length };
}

// stats() plus best position, share of starts not finished, and the average share of the field left behind.
// Times are left out on purpose: lapped riders often have a shorter time than the winner.
export function profile(results) {
  const s = stats(results);
  const placed = results.filter((r) => r.position);
  const beaten = placed.filter((r) => r.field > 1).map((r) => Math.min(1, Math.max(0, (r.field - r.position) / (r.field - 1))));
  return { ...s, best: placed.length ? Math.min(...placed.map((r) => r.position)) : null,
    dnfRate: s.starts ? results.filter((r) => r.status === 'DNF').length / s.starts : null,
    beaten: beaten.length ? beaten.reduce((a, b) => a + b, 0) / beaten.length : null };
}

/** One profile per value of key(result), with the number of riders who started. */
export function breakdown(results, key) {
  const by = new Map();
  for (const r of results) {
    const k = key(r);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return [...by].map(([k, rs]) => ({ key: k, ...profile(rs), riders: new Set(rs.filter((r) => r.status !== 'DNS').map((r) => r.riderId ?? r.rider)).size }));
}
export const bySeason = (results) => breakdown(results, (r) => r.date.slice(0, 4)).sort((a, b) => b.key.localeCompare(a.key));

// Order of rankings: wins, then podiums, top 10 and starts.
export const byWins = (a, b) => b.wins - a.wins || b.podiums - a.podiums || b.top10 - a.top10 || b.starts - a.starts;
