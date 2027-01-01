import { breakdown, bySeason, byWins, formatTime, profile, stats } from './shared.js';
import { api, bib, clubUrl, date, el, kind, openEvent, number, percent, profileOf, riderUrl, showUpdated, statRow, table } from './common.js';
import { siteName } from './config.js';
import { clubCard, riderCard, shareButton } from './share.js';

const $ = (id) => document.getElementById(id);
const PAGE = 40;

/* ---------- search ---------- */
const input = $('q'), hits = $('hits');
let timer, turn = 0, active = -1;
const links = () => [...hits.querySelectorAll('a')];
function show(on) { hits.hidden = !on; input.setAttribute('aria-expanded', on); if (!on) { active = -1; input.removeAttribute('aria-activedescendant'); } }
function mark(i) {
  const all = links();
  if (!all.length) return;
  active = (i + all.length) % all.length;
  all.forEach((a, n) => a.setAttribute('aria-selected', n === active));
  all[active].scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', all[active].id);
}
async function find() {
  const q = input.value.trim(), mine = ++turn;
  if (q.length < 2) { show(false); return; }
  try {
    const [clubs, riders] = await Promise.all(['clubs', 'riders'].map((k) => api(`${k}?q=${encodeURIComponent(q)}`)));
    if (mine !== turn) return;
    let n = 0;
    const opt = (href, name, sub) => el('a', { href, role: 'option', id: `hit-${n++}`, 'aria-selected': 'false' }, name, el('small', {}, sub));
    const count = (r) => `${r.results} ${r.results === 1 ? 'uitslag' : 'uitslagen'}`;
    const nodes = [
      clubs.items.length > 0 && el('p', { role: 'presentation' }, 'Clubs'), clubs.items.slice(0, 6).map((c) => opt(clubUrl(c.slug), c.name, count(c))),
      riders.items.length > 0 && el('p', { role: 'presentation' }, 'Renners'), riders.items.map((r) => opt(riderUrl(r.id), r.name, [r.club, count(r)].filter(Boolean).join(' · '))),
    ].flat().filter(Boolean);
    hits.replaceChildren(...(nodes.length ? nodes : [el('p', {}, 'Niets gevonden. Controleer de spelling of zoek op een deel van de naam.')]));
    active = -1;
  } catch { if (mine === turn) hits.replaceChildren(el('p', {}, 'Zoeken lukt nu niet. Probeer het zo nog eens.')); else return; }
  show(true);
}
input.oninput = () => { clearTimeout(timer); timer = setTimeout(find, 180); };
input.onkeydown = (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mark(active + (e.key === 'ArrowDown' ? 1 : active < 0 ? 0 : -1)); }
  else if (e.key === 'Enter') (links()[active] ?? links()[0])?.click();
  else if (e.key === 'Escape') show(false);
};
document.addEventListener('click', (e) => { if (!e.target.closest('.searchbox')) show(false); });

/* ---------- shared parts ---------- */
const counts = (s) => statRow([['Starts', s.starts], ['Zeges', s.wins], ['Podiums', s.podiums], ['Top 10', s.top10]]);
const makeTabs = (names, onpick) => el('div', { class: 'tabs' }, names.map(([k, t]) => el('button', { type: 'button', 'data-tab': k, onclick: () => onpick(k) }, t)));
const markTab = (tabs, tab) => { for (const b of tabs.children) b.setAttribute('aria-pressed', b.dataset.tab === tab); };
const FIELD_NOTE = 'Veld verslagen is het gemiddelde deel van de deelnemers dat achter de renner eindigde. Het telt het hele startveld, ook als categorieën samen reden.';

// Two tables: per season and per discipline. With riders: also how many different riders started.
function breakdowns(rows, withRiders) {
  const make = (label, groups) => table([label, withRiders && 'Renners', 'Starts', 'Zeges', 'Podiums', 'Top 10', 'Uitval', !withRiders && 'Veld verslagen'].filter(Boolean),
    groups.map((g) => [g.key || 'Onbekend', withRiders && g.riders, g.starts, g.wins, g.podiums, g.top10, percent(g.dnfRate), !withRiders && percent(g.beaten)].filter((c) => c !== false)));
  if (!rows.length) return [el('p', { class: 'msg' }, 'Geen uitslagen met deze filters.')];
  return [el('h2', {}, 'Per seizoen'), make('Seizoen', bySeason(rows)),
    el('h2', {}, 'Per discipline'), make('Discipline', breakdown(rows, (r) => r.discipline).sort((a, b) => b.starts - a.starts))];
}
const setTitle = (name) => { $('title').textContent = name; document.title = `${name} | ${siteName}`; };

function filters(rows, onchange, withSeason = true) {
  const make = (label, all, values) => el('select', { 'aria-label': label, onchange }, el('option', { value: '' }, all), values.map((v) => el('option', { value: v }, v)));
  const season = make('Seizoen', 'Alle seizoenen', [...new Set(rows.map((r) => r.date.slice(0, 4)))].sort().reverse());
  const disc = make('Discipline', 'Alle disciplines', [...new Set(rows.map((r) => r.discipline))].sort());
  return { node: el('div', { class: 'bar' }, withSeason && season, disc), fits: (r) => (!season.value || r.date.startsWith(season.value)) && (!disc.value || r.discipline === disc.value),
    label: () => [season.value ? `Seizoen ${season.value}` : 'Alle seizoenen', disc.value || 'Alle disciplines'].join(' · ') };
}

// Renders rows in pages; clubs can have thousands.
function paged(rows, render, empty) {
  const list = el('ol', { class: 'rows' });
  const more = el('button', { type: 'button', class: 'btn alt more' }, 'Toon meer');
  let n = 0;
  const next = () => { list.append(...rows.slice(n, n + PAGE).map(render)); n += PAGE; more.hidden = n >= rows.length; };
  more.onclick = next;
  next();
  return rows.length ? [list, more] : [el('p', { class: 'msg' }, empty)];
}
const raceLine = (r) => el('span', { class: 'body' }, el('strong', {}, r.event), el('span', { class: 'sub' }, [r.race, r.city, r.discipline].filter(Boolean).join(' · ')));

/* ---------- rider ---------- */
async function rider(id) {
  const p = await api(`riders/${id}`);
  setTitle(p.name);
  const out = el('div');
  const flt = filters(p.results, render);
  let tab = 'results';
  // Data from before the first build with statistics has no rivals.
  const tabs = makeTabs([['results', 'Uitslagen'], ['numbers', 'Cijfers'], p.rivals && ['rivals', 'Duels']].filter(Boolean), (k) => { tab = k; render(); });
  const duels = () => (p.rivals.length ? [el('p', { class: 'note' }, 'De renners die het vaakst in dezelfde uitslag staan, vanaf 3 keer. Over alle seizoenen en disciplines; de filters gelden hier niet.'),
    table(['Tegenstander', 'Duels', 'Ervoor', 'Erachter'], p.rivals.map((r) => [[el('a', { href: riderUrl(r.id) }, r.name), r.club && el('small', { class: 'under' }, r.club)], r.met, r.ahead, r.behind]))]
    : [el('p', { class: 'msg' }, 'Nog geen tegenstander die deze renner 3 keer of vaker trof.')]);
  function render() {
    const rows = p.results.filter(flt.fits);
    const s = profile(rows);
    markTab(tabs, tab);
    const results = () => paged(rows, (r) => el('li', {}, el('button', { type: 'button', class: `line k-${kind(r.discipline)}`, onclick: () => openEvent(r.eventId, { raceId: r.raceId, focus: (x) => x.riderId === p.id }) },
      bib(r), raceLine(r), el('span', { class: 'end' }, el('time', {}, date(r.date, 'num')), el('small', {}, [r.position && `van ${r.field}`, formatTime(r.time)].filter(Boolean).join(' · '))))), 'Geen uitslagen met deze filters.');
    const numbers = () => [statRow([['Beste uitslag', s.best ?? '–'], ['Veld verslagen', percent(s.beaten)], ['Uitval', percent(s.dnfRate)]]), el('p', { class: 'note' }, FIELD_NOTE), ...breakdowns(rows, false)];
    out.replaceChildren(counts(s), tabs, ...{ results, numbers, rivals: duels }[tab]());
  }
  render();
  flt.node.append(shareButton(() => { const rows = p.results.filter(flt.fits); return riderCard(p, rows, stats(rows), flt.label()); }));
  $('content').replaceChildren(el('p', { class: 'lead' }, p.clubSlug ? el('a', { href: clubUrl(p.clubSlug) }, p.club) : p.club || 'Geen club bekend'), flt.node, out);
}

/* ---------- club ---------- */
function viewLine(v) {
  if (!v) return null; // not viewed yet, or data from before the first count
  const times = (n) => `${number(n)} keer`;
  return el('p', { class: 'note' }, 'Deze pagina is ', [`${times(v.week)} bekeken in de laatste 7 dagen`, v.month != null && `${times(v.month)} in 30 dagen`, v.year != null && `${times(v.year)} in een jaar`].filter(Boolean).join(', '),
    `. Drukste dag: ${date(v.best.date, 'num')}, ${times(v.best.views)}.`);
}
async function club(slug) {
  const c = await api(`clubs/${slug}`);
  setTitle(c.name);
  const races = new Map(c.races.map((r) => [r.raceId, r]));
  const out = el('div');
  const flt = filters(c.races, render);
  let tab = 'results';
  const tabs = makeTabs([['results', 'Uitslagen'], ['riders', 'Renners'], ['numbers', 'Cijfers']], (k) => { tab = k; render(); });
  const withRace = (rows) => rows.map((r) => ({ ...r, date: races.get(r.raceId).date, discipline: races.get(r.raceId).discipline }));
  const riderLink = (r) => (r.riderId ? el('a', { href: riderUrl(r.riderId) }, r.rider) : r.rider);
  function render() {
    markTab(tabs, tab);
    const rows = c.results.filter((r) => flt.fits(races.get(r.raceId)));
    const by = new Map();
    let list;
    if (tab === 'results') {
      for (const r of rows) by.set(r.raceId, [...(by.get(r.raceId) ?? []), r]);
      list = paged([...by], ([id, rs]) => {
        const r = races.get(id);
        return el('li', { class: 'group' }, el('button', { type: 'button', class: `line k-${kind(r.discipline)}`, onclick: () => openEvent(r.eventId, { raceId: id, focus: (x) => x.clubSlug === c.slug }) },
          raceLine(r), el('span', { class: 'end' }, el('time', {}, date(r.date, 'num')), el('small', {}, `${r.field} aan de start`))),
        el('ul', { class: 'mini' }, rs.map((x) => el('li', {}, bib(x), riderLink(x), el('small', {}, formatTime(x.time))))));
      }, 'Geen uitslagen met deze filters.');
    } else if (tab === 'numbers') {
      list = breakdowns(withRace(rows), true);
    } else {
      for (const r of rows) { const k = r.riderId ?? r.rider; by.set(k, [...(by.get(k) ?? []), r]); }
      const people = [...by.values()].map((rs) => ({ r: rs[0], s: stats(rs) })).sort((a, b) => byWins(a.s, b.s) || a.r.rider.localeCompare(b.r.rider, 'nl'));
      list = [table(['Renner', 'Starts', 'Zeges', 'Podiums', 'Top 10'], people.map(({ r, s }) => [riderLink(r), s.starts, s.wins, s.podiums, s.top10]))];
    }
    out.replaceChildren(counts(stats(rows)), tabs, ...list);
  }
  render();
  flt.node.append(shareButton(() => { const rows = withRace(c.results.filter((r) => flt.fits(races.get(r.raceId)))); return clubCard(c, rows, stats(rows), flt.label()); }));
  $('content').replaceChildren(...[viewLine(c.views), flt.node, out].filter(Boolean));
}

/* ---------- latest ---------- */
const VIEW = 'latest-view'; // the visitor's choice, kept in this browser
const stored = () => { try { return localStorage.getItem(VIEW); } catch { return null; } };
const store = (v) => { try { localStorage.setItem(VIEW, v); } catch { /* storage is blocked: the choice lasts until the page closes */ } };

async function latest() {
  const { items } = await api('latest');
  const out = el('div');
  const flt = filters(items, render, false); // only the newest races, so no choice of season
  const view = el('select', { 'aria-label': 'Weergave', onchange: () => { store(view.value); render(); } },
    [['event', 'Per evenement'], ['race', 'Per wedstrijd']].map(([v, t]) => el('option', { value: v }, t)));
  view.value = stored() === 'race' ? 'race' : 'event';
  flt.node.prepend(view);

  const podium = (r) => el('ul', { class: 'mini' }, r.podium.map((x) => el('li', {}, bib(x), x.riderId ? el('a', { href: riderUrl(x.riderId) }, x.rider) : x.rider, el('small', {}, formatTime(x.time)))));
  const raceButton = (r, body, ...end) => el('button', { type: 'button', class: `line k-${kind(r.discipline)}`, onclick: () => openEvent(r.eventId, { raceId: r.raceId }) },
    body, el('span', { class: 'end' }, end, el('small', {}, `${r.field} aan de start`)));
  const raceRow = (r) => el('li', { class: 'group' }, raceButton(r, raceLine(r), el('time', {}, date(r.date, 'num'))), podium(r));

  function eventRow(races) {
    const [r] = races; // newest race of the event
    const disciplines = [...new Set(races.map((x) => x.discipline))].filter(Boolean);
    const days = new Set(races.map((x) => x.date.slice(0, 10))).size;
    return el('li', {}, el('details', { class: 'event' },
      el('summary', { class: `line k-${kind(r.discipline)}` },
        el('span', { class: 'body' }, el('strong', {}, r.event), el('span', { class: 'sub' }, [r.city, ...disciplines].filter(Boolean).join(' · '))),
        el('span', { class: 'end' }, el('time', {}, date(r.date, 'num')), el('small', {}, `${races.length} ${races.length === 1 ? 'wedstrijd' : 'wedstrijden'}`))),
      el('ul', { class: 'races' }, races.map((x) => el('li', {},
        raceButton(x, el('span', { class: 'body' }, el('strong', {}, x.race), disciplines.length > 1 && el('span', { class: 'sub' }, x.discipline)), days > 1 && el('time', {}, date(x.date, 'num'))),
        podium(x))))));
  }

  function render() {
    const rows = items.filter(flt.fits);
    const empty = 'Geen uitslagen met deze filters.';
    if (view.value === 'race') { out.replaceChildren(...paged(rows, raceRow, empty)); return; }
    const events = new Map();
    for (const r of rows) events.set(r.eventId, [...(events.get(r.eventId) ?? []), r]);
    out.replaceChildren(...paged([...events.values()], eventRow, empty));
  }
  render();
  $('content').append(el('h2', {}, 'Laatste uitslagen'), flt.node, out);
}

/* ---------- start ---------- */
const shown = profileOf(location);
// Older links get the new address, so sharing and visitor statistics use one address per profile.
if (shown?.id && location.search) history.replaceState(null, '', (shown.type === 'renner' ? riderUrl : clubUrl)(shown.id) + location.hash);
const metaReady = showUpdated();
try {
  if (shown?.type === 'renner') await rider(shown.id);
  else if (shown?.type === 'club') await club(shown.id);
  else {
    const m = await metaReady;
    const n = (x) => x.toLocaleString('nl-NL');
    $('content').append(el('p', { class: 'lead' }, m?.counts.results ? `${n(m.counts.results)} uitslagen van ${n(m.counts.riders)} renners en ${n(m.counts.clubs)} clubs, seizoen ${new Intl.ListFormat('nl').format(m.seasons)}.` : 'Zoek op naam om alle uitslagen van een renner of club te zien.'));
    // Search still works without this list, for example before the first build that has it.
    if (m?.counts.results) await latest().catch(console.error);
  }
} catch (e) {
  console.error(e);
  $('content').replaceChildren(el('p', { class: 'msg' }, e.status === 404 || e.status === 400 ? 'Deze renner of club staat niet in de gegevens. Zoek hierboven op naam.' : 'De uitslagen konden niet worden geladen. Probeer het zo nog eens.'));
}
