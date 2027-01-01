// Raw KNWU records -> the public files. Every published field is named here; nothing is passed through.
import { slugify } from '../../site/assets/js/shared.js';
import { headToHead, overview } from './statistics.mjs';
import { summarise } from './views.mjs';

const text = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim();
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', euro: '€', eacute: 'é', euml: 'ë', egrave: 'è', iuml: 'ï', ouml: 'ö', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', hellip: '…', bull: '•' };

export function plainText(html) {
  return String(html ?? '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\b[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_, url, label) => (label.includes('://') ? url : `${label} (${url})`))
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>|<\/(p|div|h\d|ul|ol|tr)>/gi, '\n')
    .replace(/<[a-z/!][^>]*>/gi, '')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (m, e) => {
      if (e[0] !== '#') return entities[e.toLowerCase()] ?? m;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    })
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function safeUrl(v) {
  const s = text(v);
  if (!s) return null;
  try {
    const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(s) ? s : `https://${s}`);
    return ['http:', 'https:'].includes(u.protocol) && u.hostname.includes('.') ? u.href : null;
  } catch { return null; }
}

function location(a, fallbackCity) {
  if (!a) return fallbackCity ? { street: '', venue: '', zip: '', city: text(fallbackCity), lat: null, lng: null } : null;
  const ok = Number.isFinite(a.latitude) && Number.isFinite(a.longitude) && a.latitude !== 0;
  return {
    street: text([a.address1, [a.houseNumber, a.houseNumberExtension].filter(Boolean).join('')].filter(Boolean).join(' ')),
    venue: text(a.address2), zip: text(a.zipCode), city: text(a.city || fallbackCity),
    lat: ok ? a.latitude : null, lng: ok ? a.longitude : null,
  };
}

const race = (r) => ({
  id: r.id, name: text(r.name), date: r.date, status: r.status, discipline: text(r.disciplineName),
  type: text(r.raceTypeName), classification: text(r.raceClassificationName),
  duration: Number(r.duration) || null, laps: /[1-9]/.test(r.laps ?? '') ? text(r.laps) : null, length: Number(r.length) || null,
  price: r.racePrice ?? null, participants: r.participantsCount ?? 0, limit: r.registrationLimit || null,
  cancelReason: text(r.cancellationReason) || null,
  categories: (r.raceCategories ?? []).map((c) => ({ name: text(c.categoryName), gender: c.categoryGender })),
});

function baseEvent({ event: e, races }) {
  // Team time trials sometimes lack a discipline; take the event's own when there is just one.
  const known = [...new Set(races.map((r) => text(r.disciplineName)).filter(Boolean))];
  const fallback = known.length === 1 ? known[0] : '';
  return {
    id: e.id, name: text(e.name), status: e.status, start: e.startDate, end: e.endDate ?? e.startDate,
    organiser: text(e.organisationName), region: text(e.regionName), location: location(e.address, e.addressCity),
    races: races.map((r) => race({ ...r, disciplineName: r.disciplineName || fallback })).sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id),
  };
}

const detailEvent = (x) => ({
  ...baseEvent(x), remark: plainText(x.event.remark), description: plainText(x.event.description),
  website: safeUrl(x.event.website), email: text(x.event.contactEmail) || null,
  source: `https://mijn.knwu.nl/calendar/events/${x.event.id}`,
});

const result = (r) => {
  const club = text(r.personLicenseOrganisationName);
  const position = r.status === 'Valid' && /^\d+$/.test(r.pos ?? '') && Number(r.pos) > 0 ? Number(r.pos) : null;
  return {
    position, status: r.status, riderId: r.personId ?? null, rider: text(r.personFullName),
    club, clubSlug: slugify(club) || null, team: text(r.raceTeamName) || null,
    bib: text(r.bib ?? r.startNumber) || null, time: Number(r.time) || null,
  };
};
const order = (a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.rider.localeCompare(b.rider, 'nl') || (a.riderId ?? 0) - (b.riderId ?? 0);

const LATEST = 200; // races on the opening page of the results, plus the other races of the same events

/** @returns {Map<string, object>} file name -> content */
export function buildFiles({ upcoming, past, excluded = [], views = [], now = new Date() }) {
  const files = new Map();
  const drop = new Set(excluded.map(Number));
  const riders = new Map();
  const clubs = new Map();
  let resultCount = 0, raceCount = 0;
  const seasons = new Set();
  const latest = [];
  const raced = [];

  for (const x of past) {
    const event = detailEvent(x);
    const rows = new Map(x.races.map((r) => [r.id, (r.results ?? []).filter((q) => !drop.has(Number(q.personId))).map(result).sort(order)]));
    for (const r of event.races) {
      r.results = rows.get(r.id);
      if (!r.results.length) continue;
      raceCount++;
      seasons.add(r.date.slice(0, 4));
      const field = r.results.filter((q) => q.status !== 'DNS').length;
      const info = { eventId: event.id, event: event.name, raceId: r.id, race: r.name, date: r.date, city: event.location?.city ?? '',
        discipline: r.discipline, classification: r.classification, categories: [...new Set(r.categories.map((c) => c.name))], field };
      raced.push({ info, results: r.results });
      latest.push({ ...info, podium: r.results.filter((q) => q.position && q.position <= 3).map(({ position, riderId, rider, club, time }) => ({ position, riderId, rider, club, time })) });
      for (const q of r.results) {
        resultCount++;
        if (q.riderId) {
          let p = riders.get(q.riderId);
          if (!p) riders.set(q.riderId, (p = { id: q.riderId, name: q.rider, club: q.club, clubSlug: q.clubSlug, latest: '', results: [] }));
          if (r.date > p.latest) Object.assign(p, { name: q.rider, club: q.club, clubSlug: q.clubSlug, latest: r.date });
          p.results.push({ ...info, position: q.position, status: q.status, time: q.time, club: q.club });
        }
        if (q.clubSlug) {
          let c = clubs.get(q.clubSlug);
          if (!c) clubs.set(q.clubSlug, (c = { slug: q.clubSlug, names: new Map(), races: new Map(), results: [] }));
          c.names.set(q.club, (c.names.get(q.club) ?? 0) + 1);
          c.races.set(r.id, info);
          c.results.push({ raceId: r.id, riderId: q.riderId, rider: q.rider, position: q.position, status: q.status, time: q.time });
        }
      }
    }
    files.set(`events/${event.id}.json`, event);
  }

  const events = [];
  for (const x of upcoming) {
    events.push(baseEvent(x));
    if (!files.has(`events/${x.event.id}.json`)) files.set(`events/${x.event.id}.json`, detailEvent(x));
  }
  events.sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id);
  files.set('events.json', events);

  const newest = (a, b) => b.date.localeCompare(a.date) || b.raceId - a.raceId;
  latest.sort(newest);
  const shown = new Set(latest.slice(0, LATEST).map((r) => r.eventId));
  files.set('latest.json', latest.filter((r) => shown.has(r.eventId)));
  const riderIndex = [];
  const rivals = headToHead(raced, riders);
  for (const { latest, ...p } of [...riders.values()].sort((a, b) => a.id - b.id)) {
    p.results.sort(newest);
    files.set(`riders/${p.id}.json`, { ...p, rivals: rivals(p) });
    riderIndex.push({ id: p.id, name: p.name, club: p.club, results: p.results.length });
  }
  const clubIndex = [];
  const clubNames = new Map();
  const clubViews = summarise(views, 'clubs', now.toISOString().slice(0, 10)); // rider views stay private
  for (const c of [...clubs.values()].sort((a, b) => (a.slug < b.slug ? -1 : 1))) {
    const name = [...c.names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    const races = [...c.races.values()].sort(newest);
    const rank = new Map(races.map((r, i) => [r.raceId, i]));
    c.results.sort((a, b) => rank.get(a.raceId) - rank.get(b.raceId) || order(a, b));
    files.set(`clubs/${c.slug}.json`, { slug: c.slug, name, views: clubViews(c.slug), races, results: c.results });
    clubNames.set(c.slug, name);
    clubIndex.push({ slug: c.slug, name, results: c.results.length });
  }
  files.set('riders-index.json', riderIndex);
  files.set('clubs-index.json', clubIndex);
  files.set('stats.json', overview(raced, riders, clubNames));
  files.set('meta.json', { updated: now.toISOString(), seasons: [...seasons].sort(),
    counts: { upcoming: events.length, pastEvents: past.length, races: raceCount, results: resultCount, riders: riders.size, clubs: clubs.size } });
  return files;
}
