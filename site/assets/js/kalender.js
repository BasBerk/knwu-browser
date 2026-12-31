import { distanceKm, eventMatches, parseFilters, periods, raceMatches } from './shared.js';
import { api, date, el, isCancelled, kind, openEvent, showUpdated, today } from './common.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let f = parseFilters(Object.fromEntries(params));
let radius = 0, here = null, events = [], shown = [];
const markers = new Map();

/* ---------- map ---------- */
const map = L.map('map', { zoomControl: false, minZoom: 6 }).setView([52.15, 5.4], 8);
L.control.zoom({ position: 'bottomright', zoomInTitle: 'Inzoomen', zoomOutTitle: 'Uitzoomen' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
const cluster = L.markerClusterGroup({
  maxClusterRadius: 38, showCoverageOnHover: false,
  iconCreateFunction: (c) => L.divIcon({ html: String(c.getChildCount()), className: 'cluster', iconSize: [36, 36] }),
}).addTo(map);
let hereLayer;

const mainKind = (e) => kind((e.races.find((r) => raceMatches(r, f)) ?? e.races[0])?.discipline);
const icon = (e) => L.divIcon({ className: `pin k-${mainKind(e)}${isCancelled(e) ? ' cancelled' : ''}`, iconSize: [22, 22] });

/* ---------- filters ---------- */
const uniq = (fn) => [...new Set(events.flatMap(fn))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'nl', { numeric: true }));
const summaries = [];

function multi(key, label, options) {
  const text = el('span');
  const boxes = options.map((o) => el('label', { class: 'opt' }, el('input', { type: 'checkbox', value: o, checked: f[key].includes(o),
    onchange: (e) => { f[key] = e.target.checked ? [...f[key], o] : f[key].filter((x) => x !== o); update(); } }), el('span', {}, o), el('small', { 'data-count': o })));
  const list = el('div', { class: 'opts' }, boxes);
  const find = options.length > 10 && el('input', { type: 'search', class: 'find', placeholder: `Zoek ${label.toLowerCase()}`, 'aria-label': `Zoek ${label.toLowerCase()}`,
    oninput: (e) => boxes.forEach((b, i) => { b.hidden = !options[i].toLowerCase().includes(e.target.value.toLowerCase()); }) });
  const d = el('details', { class: `multi m-${key}` }, el('summary', {}, text), el('div', { class: 'pop' }, find, list));
  summaries.push(() => {
    const n = f[key].length;
    text.textContent = n === 0 ? label : n === 1 ? f[key][0] : `${label}: ${n}`;
    d.classList.toggle('set', n > 0);
    for (const b of boxes) b.firstChild.checked = f[key].includes(b.firstChild.value);
    if (!d.open) return;
    for (const s of d.querySelectorAll('[data-count]')) {
      const one = { ...f, [key]: [s.dataset.count] };
      s.textContent = events.filter((e) => eventMatches(e, one)).length;
    }
  });
  d.addEventListener('toggle', () => { if (d.open) summaries.forEach((s) => s()); });
  return d;
}

function buildFilters() {
  const input = (key, type, label) => {
    const n = el('input', { type, 'aria-label': label, placeholder: label, onchange: () => { f[key] = n.value; update(); } });
    if (type === 'search') n.addEventListener('input', () => { f[key] = n.value; update(); });
    summaries.push(() => { if (n.value !== f[key]) n.value = f[key]; });
    return n;
  };
  const gender = el('select', { 'aria-label': 'Mannen of vrouwen', onchange: () => { f.gender = gender.value; update(); } },
    [['', 'M en V'], ['Male', 'Mannen'], ['Female', 'Vrouwen']].map(([v, t]) => el('option', { value: v }, t)));
  const { week, month } = periods(today());
  const isPeriod = (p) => f.from === p.from && f.to === p.to;
  const periodBtn = (p, label) => {
    const b = el('button', { type: 'button', class: 'chip', onclick: () => { Object.assign(f, isPeriod(p) ? { from: '', to: '' } : p); update(); } }, label);
    summaries.push(() => b.setAttribute('aria-pressed', isPeriod(p)));
    return b;
  };
  const near = el('select', { 'aria-label': 'Afstand tot mijn locatie', onchange: () => locate(near.value) },
    [['', 'Heel Nederland'], ['all', 'Dichtstbij eerst'], ...[10, 25, 50, 75, 100].map((n) => [n, `Binnen ${n} km van mij`])].map(([v, t]) => el('option', { value: v }, t)));
  const clear = el('button', { type: 'button', class: 'clear', onclick: () => { f = parseFilters({}); radius = 0; here = null; hereLayer?.remove(); near.value = ''; update(); } }, 'Wis filters');
  summaries.push(() => {
    gender.value = f.gender;
    clear.hidden = !(here || f.q || f.gender || f.from || f.to || [f.category, f.discipline, f.region, f.type].some((x) => x.length));
  });
  const more = el('button', { type: 'button', class: 'chip morebtn', 'aria-expanded': 'false', onclick: () => more.setAttribute('aria-expanded', $('filters').classList.toggle('open')) }, 'Meer filters');
  summaries.push(() => {
    const n = [f.discipline.length, f.type.length, f.region.length, (f.from || f.to) && !isPeriod(week) && !isPeriod(month), f.q, here].filter(Boolean).length;
    more.textContent = n ? `Meer filters (${n})` : 'Meer filters';
  });
  $('filters').append(
    multi('category', 'Categorie', uniq((e) => e.races.flatMap((r) => r.categories.map((c) => c.name)))), gender,
    multi('discipline', 'Discipline', uniq((e) => e.races.map((r) => r.discipline))),
    multi('type', 'Soort wedstrijd', uniq((e) => e.races.map((r) => r.classification))),
    multi('region', 'Regio', uniq((e) => [e.region])),
    periodBtn(week, 'Komende 7 dagen'), periodBtn(month, 'Komende maand'), more, el('span', { class: 'range' }, input('from', 'date', 'Vanaf'), 't/m', input('to', 'date', 'Tot en met')),
    near, input('q', 'search', 'Naam, club of plaats'), clear);
  $('filters').onsubmit = (e) => e.preventDefault();
  document.addEventListener('click', (e) => { for (const d of document.querySelectorAll('.multi[open]')) if (!d.contains(e.target)) d.open = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') for (const d of document.querySelectorAll('.multi[open]')) { d.open = false; d.firstChild.focus(); } });

  function locate(value) {
    if (!value) { here = null; radius = 0; hereLayer?.remove(); update(); return; }
    const apply = () => {
      radius = Number(value) || 0;
      hereLayer?.remove();
      hereLayer = L.layerGroup([L.circleMarker(here, { radius: 7, className: 'me-dot' }), radius && L.circle(here, { radius: radius * 1000, className: 'me-ring', interactive: false })].filter(Boolean)).addTo(map);
      if (radius) map.fitBounds(L.latLng(here).toBounds(radius * 2000)); else map.setView(here, 9);
      update();
    };
    if (here) { apply(); return; }
    const failed = () => { near.value = ''; $('count').textContent = 'Je locatie is niet beschikbaar. Sta locatie toe in je browser om op afstand te filteren.'; };
    if (!navigator.geolocation) { failed(); return; }
    navigator.geolocation.getCurrentPosition((p) => { here = { lat: p.coords.latitude, lng: p.coords.longitude }; apply(); }, failed, { timeout: 10_000, maximumAge: 600_000 });
  }
}

/* ---------- list ---------- */
const anyRaceFilter = () => f.category.length || f.gender || f.discipline.length || f.type.length;
const details = (e) => openEvent(e.id, {
  summary: e, selected: (name) => f.category.includes(name), matches: (r) => anyRaceFilter() && raceMatches(r, f),
  onclose: () => { params.delete('event'); saveUrl(); },
});
const open = (e) => { params.set('event', e.id); saveUrl(); details(e); };

function item(e) {
  const fit = e.races.filter((r) => raceMatches(r, f));
  const cats = [...new Set((fit.length ? fit : e.races).flatMap((r) => r.categories.map((c) => c.name)))];
  const first = cats.filter((c) => f.category.includes(c));
  const order = [...first, ...cats.filter((c) => !first.includes(c))];
  const m = markers.get(e.id);
  const pin = (on) => () => cluster.getVisibleParent(m)?.getElement?.()?.classList.toggle('hot', on);
  return el('li', {}, el('button', { type: 'button', class: `item k-${mainKind(e)}`, onclick: () => open(e), onmouseenter: m && pin(true), onmouseleave: m && pin(false) },
    el('span', { class: 'cal-day' }, el('small', {}, date(e.start, 'wd')), el('b', {}, date(e.start, 'day')), el('small', {}, date(e.start, 'month'))),
    el('span', { class: 'body' },
      el('strong', {}, e.name),
      el('span', { class: 'sub' }, [e.location?.city, [...new Set(e.races.map((r) => r.discipline))].join(', '), e.km != null && `${Math.round(e.km)} km`, !e.location?.lat && 'niet op de kaart'].filter(Boolean).join(' · ')),
      isCancelled(e) && el('span', { class: 'off' }, 'Afgelast'),
      order.length > 0 && el('span', { class: 'cats' }, order.slice(0, 5).map((c) => el('span', { class: first.includes(c) ? 'on' : null }, c)), order.length > 5 && el('span', { class: 'more' }, `+${order.length - 5}`)))));
}

function renderList() {
  const box = $('inview').checked && map.getBounds();
  const list = box ? shown.filter((e) => e.location?.lat && box.contains([e.location.lat, e.location.lng])) : shown;
  $('items').replaceChildren(...list.map(item));
  $('count').textContent = list.length ? `${list.length} ${list.length === 1 ? 'wedstrijddag' : 'wedstrijddagen'}` : 'Geen wedstrijden met deze filters. Kies minder filters of een ruimere periode.';
}

function saveUrl() {
  for (const k of ['category', 'discipline', 'region', 'type']) f[k].length ? params.set(k, f[k].join(',')) : params.delete(k);
  for (const k of ['gender', 'from', 'to', 'q']) f[k] ? params.set(k, f[k]) : params.delete(k);
  history.replaceState(null, '', params.size ? `?${params}` : location.pathname);
}

function update() {
  shown = events.filter((e) => eventMatches(e, f));
  for (const e of events) e.km = here && e.location?.lat ? distanceKm(here, e.location) : null;
  if (radius) shown = shown.filter((e) => e.km != null && e.km <= radius);
  if (here) shown.sort((a, b) => (a.km ?? 1e9) - (b.km ?? 1e9));
  cluster.clearLayers();
  cluster.addLayers(shown.map((e) => markers.get(e.id)?.setIcon(icon(e))).filter(Boolean));
  summaries.forEach((s) => s());
  renderList();
  saveUrl();
}

/* ---------- start ---------- */
$('switch').onclick = () => {
  const list = document.body.classList.toggle('show-list');
  $('switch').textContent = list ? 'Toon kaart' : 'Toon lijst';
  if (!list) map.invalidateSize();
};
$('inview').onchange = renderList;
map.on('moveend', () => { if ($('inview').checked) renderList(); });
showUpdated();
try {
  events = (await api('events')).items.filter((e) => e.end.slice(0, 10) >= today());
  for (const e of events) if (e.location?.lat) {
    markers.set(e.id, L.marker([e.location.lat, e.location.lng], { icon: icon(e), title: `${e.name}, ${date(e.start)}`, alt: e.name }).on('click', () => open(e)));
  }
  const names = [['Wegwielrennen', 'Weg'], ['Veldrijden', 'Veldrijden'], ['Mountainbike', 'MTB'], ['BMX Racing', 'BMX'], ['Baanwielrennen', 'Baan'], ['', 'Overig']];
  $('legend').append(...names.map(([d, t]) => el('li', { class: `k-${kind(d)}` }, t)));
  buildFilters();
  update();
  const id = params.get('event');
  if (id) { const e = events.find((x) => String(x.id) === id); if (e) details(e); }
} catch (e) {
  console.error(e);
  $('count').textContent = 'De wedstrijden konden niet worden geladen. Probeer het zo nog eens.';
}
