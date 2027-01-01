import { formatTime } from './shared.js';

// Builds DOM nodes; text never goes through innerHTML.
export function el(tag, props = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'class') n.className = v;
    else if (k in n && typeof v === 'boolean') n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...children.flat(3).filter((c) => c != null && c !== false && c !== ''));
  return n;
}

// Addresses of rider and club pages. staticwebapp.config.json serves uitslagen.html for both.
export const riderUrl = (id) => `/renner/${id}`;
export const clubUrl = (slug) => `/club/${slug}`;
/** Which profile an address shows: { type, id } or null. Also reads the older ?rider= and ?club= links. */
export function profileOf({ pathname, search }) {
  const path = pathname.match(/^\/(renner|club)\/([^/]+)\/?$/);
  if (path) return { type: path[1], id: path[2] }; // still encoded
  const q = new URLSearchParams(search);
  for (const [key, type] of [['rider', 'renner'], ['club', 'club']]) if (q.has(key)) return { type, id: encodeURIComponent(q.get(key)) };
  return null;
}

export async function api(path) {
  const res = await fetch(`/api/${path}`);
  if (!res.ok) throw Object.assign(new Error(`API ${res.status}`), { status: res.status });
  return res.json();
}

const fmt = (o) => new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', ...o });
const formats = {
  short: fmt({ weekday: 'short', day: 'numeric', month: 'short' }), long: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  num: fmt({ day: 'numeric', month: 'short', year: 'numeric' }), day: fmt({ day: 'numeric' }), month: fmt({ month: 'short' }), wd: fmt({ weekday: 'short' }),
};
// KNWU dates are Dutch local time without a zone.
export const date = (iso, f = 'short') => formats[f].format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)).replace('.', '');
export const clock = (iso) => iso.slice(11, 16);
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date());

const kinds = { Wegwielrennen: 'weg', Mountainbike: 'mtb', Veldrijden: 'veld', 'BMX Racing': 'bmx', Baanwielrennen: 'baan' };
export const kind = (d) => kinds[d] ?? 'anders';
export const genderSign = (g) => ({ Male: 'M', Female: 'V' })[g] ?? '';

export async function showUpdated() {
  try {
    const m = await api('meta');
    const at = new Date(m.updated);
    const node = document.getElementById('updated');
    const stale = Date.now() - at > 3 * 864e5;
    node.textContent = `Bijgewerkt ${new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' }).format(at)}`;
    node.classList.toggle('stale', stale);
    return m;
  } catch { return null; }
}

// Same category for men and women becomes one tag, "Elite M/V".
export function categoryTags(categories, on = () => false) {
  const by = new Map();
  for (const c of categories) by.set(c.name, [...(by.get(c.name) ?? []), genderSign(c.gender)]);
  return el('ul', { class: 'tags' }, [...by].map(([name, g]) => el('li', { class: on(name) ? 'on' : null }, name, g.some(Boolean) && el('small', {}, ` ${[...new Set(g.filter(Boolean))].sort().join('/')}`))));
}

function linkify(text) {
  return text.split(/(https?:\/\/[^\s)]+)/).map((p, i) => (i % 2 ? el('a', { href: p, target: '_blank', rel: 'noopener' }, p.replace(/^https?:\/\/(www\.)?/, '').slice(0, 45)) : p));
}

const status = { Canceled: 'Afgelast', Cancelled: 'Afgelast' };
export const isCancelled = (x) => x.status in status;

export const place = (r) => (r.position ? String(r.position) : r.status === 'Valid' ? '–' : r.status);
export const bib = (r) => el('span', { class: `bib${r.position && r.position <= 3 ? ` p${r.position}` : ''}${r.position ? '' : ' none'}` }, place(r));

function resultTable(race, focus) {
  const rows = race.results.map((r) => el('tr', { class: focus?.(r) ? 'me' : null },
    el('td', {}, bib(r)),
    el('td', {}, r.riderId ? el('a', { href: riderUrl(r.riderId) }, r.rider) : r.rider,
      r.club && el('small', {}, r.clubSlug ? el('a', { href: clubUrl(r.clubSlug) }, r.club) : r.club)),
    el('td', { class: 'num' }, formatTime(r.time))));
  return el('table', { class: 'results' }, el('thead', {}, el('tr', {}, el('th', {}, 'Pos.'), el('th', {}, 'Renner'), el('th', { class: 'num' }, 'Tijd'))), el('tbody', {}, rows));
}

function raceBlock(race, { selected, matches, focus, open }) {
  const facts = [race.discipline, race.classification, race.duration && `${race.duration} min${race.laps ? ` ${race.laps.replace(/^\+?(\d+)$/, '+ $1 ronden')}` : ''}`,
    race.length && `${race.length} km`, race.price != null && !race.results && (race.price ? `€ ${race.price.toFixed(2).replace('.', ',')}` : 'Gratis'),
    !race.results && `${race.participants}${race.limit && race.limit < 999 ? ` van ${race.limit}` : ''} ingeschreven`].filter(Boolean);
  return el('section', { class: `race k-${kind(race.discipline)}${matches ? ' match' : ''}`, id: `race-${race.id}` },
    el('h3', {}, el('time', {}, clock(race.date)), race.name),
    isCancelled(race) && el('p', { class: 'off' }, `Afgelast${race.cancelReason ? `: ${race.cancelReason}` : ''}`),
    el('p', { class: 'facts' }, facts.join(' · ')),
    categoryTags(race.categories, selected),
    race.results?.length ? el('details', { open: !!open }, el('summary', {}, `Uitslag, ${race.results.length} renners`), resultTable(race, focus)) : race.results && el('p', { class: 'facts' }, 'Geen uitslag bekend'));
}

/** Opens the panel for one event. opts: summary, selected(name), matches(race), focus(result), raceId, onclose */
export async function openEvent(id, opts = {}) {
  const dlg = document.getElementById('event');
  const close = el('button', { class: 'close', type: 'button', 'aria-label': 'Sluiten', onclick: () => dlg.close() }, '×');
  dlg.replaceChildren(close, el('h2', { id: 'event-title' }, opts.summary?.name ?? 'Laden…'));
  // Braces matter: returning false here would cancel every link in the panel.
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  dlg.onclose = () => opts.onclose?.();
  dlg.dataset.id = id;
  if (!dlg.open) dlg.showModal();
  let e;
  try { e = await api(`events/${id}`); }
  catch (err) {
    if (dlg.dataset.id === String(id)) dlg.append(el('p', { class: 'msg' }, err.status === 404 ? 'Deze wedstrijd staat niet (meer) in de gegevens.' : 'De details konden niet worden geladen. Probeer het zo nog eens.'));
    return;
  }
  if (dlg.dataset.id !== String(id)) return; // another event was opened meanwhile
  const l = e.location;
  const multi = e.end.slice(0, 10) !== e.start.slice(0, 10);
  const raced = e.races.some((r) => r.results?.length);
  dlg.replaceChildren(...[close,
    el('p', { class: 'when' }, date(e.start, 'long'), multi && ` t/m ${date(e.end, 'long')}`),
    el('h2', { id: 'event-title' }, e.name),
    isCancelled(e) && el('p', { class: 'off' }, 'Afgelast'),
    el('p', { class: 'org' }, `Organisatie: ${e.organiser}`),
    l && el('address', {}, [l.venue, l.street, [l.zip, l.city].filter(Boolean).join(' ')].filter(Boolean).map((x) => el('span', {}, x))),
    el('p', { class: 'actions' },
      el('a', { class: 'btn', href: e.source, target: '_blank', rel: 'noopener' }, raced ? 'Bekijk bij KNWU' : 'Inschrijven bij KNWU'),
      l?.lat && el('a', { class: 'btn alt', href: `https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}`, target: '_blank', rel: 'noopener' }, 'Route'),
      e.website && el('a', { class: 'btn alt', href: e.website, target: '_blank', rel: 'noopener' }, 'Website'),
      e.email && el('a', { class: 'btn alt', href: `mailto:${encodeURIComponent(e.email).replace('%40', '@')}` }, 'Mail')),
    el('div', { class: 'races' }, e.races.length ? e.races.map((r) => raceBlock(r, { ...opts, matches: opts.matches?.(r), open: r.id === opts.raceId })) : el('p', { class: 'msg' }, 'Het programma is nog niet bekend.')),
    (e.remark || e.description) && el('div', { class: 'text' }, el('h3', {}, 'Informatie van de organisatie'), [e.remark, e.description].filter(Boolean).map((t) => el('p', {}, linkify(t))))].filter(Boolean));
  if (opts.raceId) document.getElementById(`race-${opts.raceId}`)?.scrollIntoView({ block: 'start' });
  else dlg.scrollTop = 0;
}

/* ---------- statistics ---------- */
export const percent = (x) => (x == null ? '–' : `${Math.round(x * 100)}%`);
export const number = (x) => x.toLocaleString('nl-NL');
export function statRow(pairs) {
  const dl = el('dl', { class: 'stats' }, pairs.map(([k, v]) => el('div', {}, el('dd', {}, String(v)), el('dt', {}, k))));
  dl.style.setProperty('--n', pairs.length);
  return dl;
}
// The first column is text, the others are numbers.
export const table = (head, rows) => el('div', { class: 'scroll' }, el('table', { class: 'people' },
  el('thead', {}, el('tr', {}, head.map((h, i) => el('th', { class: i ? 'num' : null }, h)))),
  el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((c, i) => el('td', { class: i ? 'num' : null }, typeof c === 'number' ? number(c) : c)))))));
