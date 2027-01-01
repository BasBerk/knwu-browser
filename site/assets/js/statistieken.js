import { api, date, el, kind, number, openEvent, percent, showUpdated, statRow, table } from './common.js';
import { overviewCard, shareButton } from './share.js';

const content = document.getElementById('content');
const months = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat('nl-NL', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, i, 1))));

// Every bar carries its own value, so the list is also the table.
function bars(rows) {
  const max = Math.max(...rows.map(([, v]) => v), 1);
  return el('ul', { class: 'bars' }, rows.map(([label, v]) => {
    const bar = el('i', { 'aria-hidden': 'true' });
    bar.style.width = `${(v / max) * 100}%`;
    return el('li', {}, el('span', {}, label), el('span', { class: 'track' }, bar), el('b', {}, number(v)));
  }));
}

function show(groups) {
  const select = (label, all, values) => el('select', { 'aria-label': label, onchange: render }, el('option', { value: '' }, all), values.map((v) => el('option', { value: v }, v)));
  const values = (k) => [...new Set(groups.map((g) => g[k]))].filter(Boolean).sort();
  const season = select('Seizoen', 'Alle seizoenen', values('season').reverse());
  const discipline = select('Discipline', 'Alle disciplines', values('discipline'));
  const out = el('div');
  const current = () => groups.find((x) => x.season === season.value && x.discipline === discipline.value);
  const share = shareButton(() => overviewCard(current(), [season.value ? `Seizoen ${season.value}` : 'Alle seizoenen', discipline.value || 'Alle disciplines'].join(' · ')));

  function render() {
    const g = current();
    share.hidden = !g;
    if (!g) { out.replaceChildren(el('p', { class: 'msg' }, 'Geen uitslagen met deze filters.')); return; }
    const split = discipline.value ? [] : groups.filter((x) => x.season === season.value && x.discipline).sort((a, b) => b.starts - a.starts);
    const club = (c) => c && el('small', { class: 'under' }, c);
    out.replaceChildren(...[
      statRow([['Wedstrijden', number(g.races)], ['Starts', number(g.starts)], ['Renners', number(g.riders)], ['Clubs', number(g.clubs)]]),
      el('p', { class: 'note' }, `Bij ${percent(g.dnf / g.starts)} van de starts haalde de renner de finish niet.`),
      el('h2', {}, 'Starts per maand'), bars(g.months.map((v, i) => [months[i], v])),
      split.length > 1 && el('h2', {}, 'Starts per discipline'), split.length > 1 && bars(split.map((x) => [x.discipline, x.starts])),
      el('h2', {}, 'Renners met de meeste zeges'),
      el('p', { class: 'note' }, 'Alle categorieën tellen even zwaar, van jeugd tot elite. Bij evenveel zeges tellen podiums, dan top 10.'),
      table(['Renner', 'Starts', 'Zeges', 'Podiums', 'Top 10'], g.topRiders.map((r) => [[el('a', { href: `/uitslagen.html?rider=${r.id}` }, r.name), club(r.club)], r.starts, r.wins, r.podiums, r.top10])),
      el('h2', {}, 'Clubs met de meeste starts'),
      table(['Club', 'Starts', 'Zeges', 'Podiums', 'Top 10'], g.topClubs.map((c) => [el('a', { href: `/uitslagen.html?club=${c.slug}` }, c.name), c.starts, c.wins, c.podiums, c.top10])),
      el('h2', {}, 'Grootste startvelden'),
      el('ol', { class: 'rows' }, g.biggest.map((r) => el('li', {}, el('button', { type: 'button', class: `line k-${kind(r.discipline)}`, onclick: () => openEvent(r.eventId, { raceId: r.raceId }) },
        el('span', { class: 'body' }, el('strong', {}, r.event), el('span', { class: 'sub' }, [r.race, r.discipline].filter(Boolean).join(' · '))),
        el('span', { class: 'end' }, el('time', {}, date(r.date, 'num')), el('small', {}, `${r.field} aan de start`)))))),
    ].filter(Boolean));
  }
  render();
  content.replaceChildren(el('div', { class: 'bar' }, season, discipline, share), out);
}

showUpdated();
try {
  const { groups } = await api('stats');
  if (groups.length) show(groups);
  else content.replaceChildren(el('p', { class: 'msg' }, 'Er zijn nog geen uitslagen.'));
} catch (e) {
  console.error(e);
  content.replaceChildren(el('p', { class: 'msg' }, e.status === 503 ? 'De statistieken zijn nog niet berekend. Dat gebeurt bij de volgende nachtelijke update.' : 'De statistieken konden niet worden geladen. Probeer het zo nog eens.'));
}
