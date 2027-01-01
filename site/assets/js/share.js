// Share panel. The image is drawn in this browser; no script, pixel or request of a social network is involved.
// A card: { title, sub, period, stats: [[label, value]], heading, rows: [{ bib, name, sub, end }], file }
import { siteName } from './config.js';
import { date, el, number } from './common.js';
import { breakdown, byWins } from './shared.js';

const W = 1080, M = 72;
// Instagram covers the top and bottom of a story with its own buttons, so the content stays between top and bottom.
export const formats = {
  story: { label: 'Story', height: 1920, top: 270, bottom: 1580 },
  post: { label: 'Bericht', height: 1350, top: M, bottom: 1350 - M },
};
const INK = '#14181f', SOFT = '#59616e', LINE = '#dfe2e7', SIGN = '#ffd400';
const MEDALS = { 1: SIGN, 2: '#d5dae1', 3: '#e9b98a' };
const COND = "'Barlow Condensed', 'Arial Narrow', sans-serif", TEXT = 'Barlow, system-ui, sans-serif';

/* ---------- card contents ---------- */
// Best position first; with equal positions the larger field, then the newer race.
export const bestResults = (rows, n = 4) => rows.filter((r) => r.position)
  .sort((a, b) => a.position - b.position || b.field - a.field || b.date.localeCompare(a.date)).slice(0, n);

const count = (n, one, many) => `${number(n)} ${n === 1 ? one : many}`;
const totals = (s) => [['Starts', s.starts], ['Zeges', s.wins], ['Podiums', s.podiums], ['Top 10', s.top10]].map(([k, v]) => [k, number(v)]);

export const riderCard = (p, rows, s, period) => ({
  title: p.name, sub: p.club, period, stats: totals(s), heading: 'Beste uitslagen', file: `renner-${p.id}`,
  rows: bestResults(rows).map((r) => ({ bib: r.position, name: r.event, sub: [r.race, date(r.date, 'num')].filter(Boolean).join(' · '), end: `van ${number(r.field)}` })),
});
// Clubs and the national card name no riders: only riders' own cards do.
export const clubCard = (c, rows, s, period) => ({
  title: c.name, sub: '', period, stats: totals(s), heading: 'Per discipline', file: `club-${c.slug}`,
  rows: breakdown(rows, (r) => r.discipline).sort((a, b) => b.starts - a.starts || byWins(a, b)).slice(0, 4)
    .map((g) => ({ name: g.key || 'Onbekend', sub: `${count(g.wins, 'zege', 'zeges')}, ${count(g.podiums, 'podium', 'podiums')}`, end: count(g.starts, 'start', 'starts') })),
});
export const overviewCard = (g, period) => ({
  title: 'Wielrennen in cijfers', sub: '', period, heading: 'Clubs met de meeste starts', file: 'statistieken',
  stats: [['Wedstrijden', g.races], ['Starts', g.starts], ['Renners', g.riders], ['Clubs', g.clubs]].map(([k, v]) => [k, number(v)]),
  rows: g.topClubs.slice(0, 4).map((c) => ({ name: c.name, sub: count(c.wins, 'zege', 'zeges'), end: count(c.starts, 'start', 'starts') })),
});

/* ---------- drawing ---------- */
/** Splits text over at most max lines; what does not fit ends in an ellipsis. width(text) measures. */
export function wrap(text, room, max, width) {
  const cut = (s) => { let t = s; while (t && width(`${t}…`) > room) t = t.slice(0, -1); return `${t.trimEnd()}…`; };
  const lines = [];
  let line = '';
  const words = text.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (width(next) <= room) { line = next; continue; }
    if (!line) { line = words[i]; if (lines.length < max - 1) { lines.push(cut(line)); line = ''; continue; } return [...lines, cut(words.slice(i).join(' '))]; }
    if (lines.length === max - 1) return [...lines, cut([line, ...words.slice(i)].join(' '))];
    lines.push(line);
    line = '';
    i--;
  }
  return line ? [...lines, line] : lines;
}

async function draw(card, { height, top, bottom }) {
  // Canvas does not wait for fonts by itself.
  await Promise.all(['700 40px "Barlow Condensed"', '400 30px Barlow', '600 30px Barlow'].map((f) => document.fonts.load(f))).catch(() => {});
  const canvas = el('canvas', { width: W, height });
  const c = canvas.getContext('2d');
  const room = W - 2 * M;
  const width = (t) => c.measureText(t).width;
  const write = (text, x, y, font, color, align = 'left') => { c.font = font; c.fillStyle = color; c.textAlign = align; c.fillText(text, x, y); };
  const fit = (text, x, y, font, color, max) => { c.font = font; write(wrap(text, max, 1, width)[0] ?? '', x, y, font, color); };
  const box = (x, y, w, h, r, fill, stroke) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = 3; c.stroke(); } };

  c.fillStyle = SIGN;
  c.fillRect(0, 0, W, height);

  // Brand: the route arrow of the site.
  box(M, top, 84, 64, 8, INK);
  c.fillStyle = SIGN;
  c.beginPath();
  [[0, .34], [.52, .34], [.52, 0], [1, .5], [.52, 1], [.52, .66], [0, .66]].forEach(([x, y]) => c.lineTo(M + 12 + x * 60, top + 12 + y * 40));
  c.fill();
  write(siteName, M + 104, top + 50, `700 56px ${COND}`, INK);

  let y = top + 64 + 56;
  let size = 116, lines;
  for (; ; size -= 8) {
    c.font = `700 ${size}px ${COND}`;
    lines = wrap(card.title, room, 2, width);
    if (size <= 68 || !lines.at(-1).endsWith('…')) break;
  }
  for (const line of lines) { y += size * .9; write(line, M, y, `700 ${size}px ${COND}`, INK); y += size * .1; }
  y += 18;
  for (const [text, font] of [[card.sub, `600 38px ${TEXT}`], [card.period, `400 34px ${TEXT}`]]) if (text) { y += 46; fit(text, M, y, font, INK, room); }
  y += 44;

  // White panel: figures, then rows, closed by a dark strip with the web address.
  const foot = 76;
  const end = bottom - foot;
  const rowH = 118, statH = 168;
  const shown = card.rows.slice(0, Math.max(0, Math.floor((end - y - statH - 100) / rowH)));
  const panelH = statH + (shown.length ? 84 + shown.length * rowH + 12 : 0);
  const spare = Math.max(0, Math.round((end - y - panelH) / 2));
  box(M, y, room, panelH + foot, 20, INK);
  box(M, y, room, panelH, [20, 20, 0, 0], '#fff');
  write(`Bekijk alle uitslagen op ${siteName}`, W / 2, y + panelH + 50, `600 36px ${TEXT}`, SIGN, 'center');
  const col = room / card.stats.length;
  card.stats.forEach(([label, value], i) => {
    const x = M + col * (i + .5);
    let s = 84;
    for (c.font = `700 ${s}px ${COND}`; width(value) > col - 24 && s > 30; s -= 4) c.font = `700 ${s - 4}px ${COND}`;
    write(value, x, y + 92, `700 ${s}px ${COND}`, INK, 'center');
    write(label, x, y + 136, `400 30px ${TEXT}`, SOFT, 'center');
    if (i) { c.fillStyle = LINE; c.fillRect(M + col * i - 1, y + 28, 2, statH - 56); }
  });
  y += statH;
  if (shown.length) {
    c.fillStyle = LINE;
    c.fillRect(M, y, room, 2);
    write(card.heading, M + 32, y + 62, `700 44px ${COND}`, INK);
    y += 84;
  }
  for (const r of shown) {
    let x = M + 32;
    if (r.bib) {
      box(x, y + 20, 84, 68, 8, MEDALS[r.bib] ?? '#fff', INK);
      write(String(r.bib), x + 42, y + 69, `700 46px ${COND}`, INK, 'center');
      x += 108;
    }
    c.font = `600 32px ${TEXT}`;
    const right = W - M - 32, max = right - width(r.end) - 24 - x;
    write(r.end, right, y + 50, `600 32px ${TEXT}`, INK, 'right');
    fit(r.name, x, y + 50, `600 34px ${TEXT}`, INK, max);
    fit(r.sub, x, y + 90, `400 28px ${TEXT}`, SOFT, right - x);
    y += rowH;
  }
  // A short card moves to the middle of the free area.
  if (spare) { c.drawImage(canvas, 0, spare); c.fillStyle = SIGN; c.fillRect(0, 0, W, top + spare); }
  return canvas;
}

/* ---------- panel ---------- */
const canShare = (data) => { try { return !!navigator.canShare?.(data); } catch { return false; } };

function openPanel(card) {
  const url = location.href;
  const heading = el('h2', { id: 'share-title' }, 'Delen');
  const message = el('p', { class: 'msg', role: 'status' });
  const preview = el('div', { class: 'preview' });
  const send = el('button', { type: 'button', class: 'btn' }, 'Deel afbeelding');
  const save = el('button', { type: 'button', class: 'btn alt' }, 'Bewaar afbeelding');
  const link = el('button', { type: 'button', class: 'btn alt' }, navigator.share ? 'Deel link' : 'Kopieer link');
  const dlg = el('dialog', { class: 'share', 'aria-labelledby': 'share-title', onclose: () => dlg.remove() });
  const tabs = el('div', { class: 'tabs', role: 'group', 'aria-label': 'Formaat' }, Object.entries(formats).map(([k, f]) => el('button', { type: 'button', 'data-tab': k, onclick: () => pick(k) }, f.label)));
  let file = null, turn = 0;

  async function pick(k) {
    const mine = ++turn;
    for (const b of tabs.children) b.setAttribute('aria-pressed', b.dataset.tab === k);
    file = null;
    send.disabled = save.disabled = true;
    message.textContent = '';
    try {
      const canvas = await draw(card, formats[k]);
      const blob = await new Promise((done) => { canvas.toBlob(done, 'image/png'); });
      if (mine !== turn) return;
      if (!blob) throw new Error('No image');
      // Made before the tap: browsers only open the share menu directly after one.
      file = new File([blob], `wielerkaart-${card.file}-${k}.png`, { type: 'image/png' });
      // A real image, so that pressing and holding it also offers to save it.
      preview.replaceChildren(el('img', { src: canvas.toDataURL('image/png'), width: W, height: formats[k].height, alt: [card.title, card.period, ...card.stats.map(([l, v]) => `${l}: ${v}`)].filter(Boolean).join(', ') }));
      send.hidden = !canShare({ files: [file] });
      send.disabled = save.disabled = false;
    } catch (e) {
      if (mine !== turn) return;
      console.error(e);
      message.textContent = 'De afbeelding kon niet worden gemaakt. De link delen kan wel.';
    }
  }
  async function share(data) {
    try { await navigator.share(data); } catch (e) { if (e.name !== 'AbortError') { console.error(e); message.textContent = 'Delen lukt nu niet. Bewaar de afbeelding of kopieer het adres uit je browser.'; } }
  }
  // Only the file: with text or a link added, some apps drop the image.
  send.onclick = () => share({ files: [file] });
  save.onclick = () => {
    const href = URL.createObjectURL(file);
    el('a', { href, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  };
  link.onclick = async () => {
    if (navigator.share) { await share({ title: document.title, url }); return; }
    try { await navigator.clipboard.writeText(url); message.textContent = 'De link is gekopieerd.'; }
    catch { message.textContent = `Kopieer deze link: ${url}`; }
  };
  dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
  dlg.append(el('button', { class: 'close', type: 'button', 'aria-label': 'Sluiten', onclick: () => dlg.close() }, '×'), heading,
    el('p', { class: 'note' }, 'De afbeelding wordt in je eigen browser gemaakt. Een app krijgt die pas als jij hem deelt. De link opent de pagina zonder gekozen filters.'),
    tabs, el('p', { class: 'actions' }, send, save, link), message, preview);
  document.body.append(dlg);
  dlg.showModal();
  pick('story');
}

/** A button that opens the panel; makeCard() runs on the tap, so the card follows the chosen filters. */
export const shareButton = (makeCard) => el('button', { type: 'button', class: 'btn sharebtn', onclick: () => openPanel(makeCard()) }, 'Delen');
