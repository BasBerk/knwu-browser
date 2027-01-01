import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as s from '../site/assets/js/shared.js';

const race = (o = {}) => ({ date: '2027-01-23T12:30:00', discipline: 'Wegwielrennen', classification: 'Regio', categories: [{ name: 'Elite', gender: 'Female' }, { name: 'Klasse 3', gender: 'Unspecified' }], ...o });
const event = (o = {}) => ({ name: 'Ronde van Één', organiser: 'WV Test', region: 'West', start: '2027-01-23T00:00:00', end: '2027-01-23T14:00:00', location: { city: 'Dordrecht' }, races: [race()], ...o });
const hit = (q, e = event()) => s.eventMatches(e, s.parseFilters(q));

test('API copy of shared code is identical', async () => {
  const read = (p) => readFile(new URL(p, import.meta.url), 'utf8');
  assert.equal(await read('../site/assets/js/shared.js'), await read('../api/lib/shared.mjs'));
});
test('category and gender must fit the same category', () => {
  assert.ok(hit({ category: 'Elite' }));
  assert.ok(hit({ category: 'Elite', gender: 'Female' }));
  assert.ok(!hit({ category: 'Elite', gender: 'Male' }));
  assert.ok(hit({ category: 'Klasse 3', gender: 'Male' }));
  assert.ok(hit({ category: 'U9,Elite' }));
});
test('race filters must hold for one race', () => {
  const e = event({ races: [race(), race({ discipline: 'Veldrijden', categories: [{ name: 'U15', gender: 'Male' }] })] });
  assert.ok(!hit({ category: 'Elite', discipline: 'Veldrijden' }, e));
  assert.ok(hit({ category: 'U15', discipline: 'Veldrijden' }, e));
});
test('dates, region and text', () => {
  assert.ok(hit({ from: '2027-01-23', to: '2027-01-23' }));
  assert.ok(!hit({ from: '2027-01-24' }));
  assert.ok(!hit({ to: '2027-01-22' }));
  assert.ok(!hit({ region: 'Zuid' }));
  assert.ok(hit({ q: 'een dordrecht' }));
  assert.ok(!hit({ q: 'een utrecht' }));
  assert.ok(hit({ from: '2027-01-20' }, event({ races: [] })));
  assert.ok(!hit({ category: 'Elite' }, event({ races: [] })));
  assert.equal(s.parseFilters({ from: "x'" }).from, '');
});
test('slugs', () => {
  assert.equal(s.slugify("W.V. 't Één & Co"), 'w-v-t-een-co');
  assert.equal(s.slugify('../../x'), 'x');
  assert.equal(s.slugify('***'), '');
});
test('distance Dordrecht - Almelo', () => {
  assert.ok(Math.abs(s.distanceKm({ lat: 51.8167, lng: 4.748 }, { lat: 52.3424, lng: 6.6416 }) - 142) < 3);
});
test('time in milliseconds', () => {
  assert.equal(s.formatTime(997468), '16:37');
  assert.equal(s.formatTime(3723000), '1:02:03');
  assert.equal(s.formatTime(0), '');
});
test('coming week and month', () => {
  assert.deepEqual(s.periods('2026-12-31'), { week: { from: '2026-12-31', to: '2027-01-06' }, month: { from: '2026-12-31', to: '2027-01-31' } });
  assert.equal(s.periods('2027-01-31').month.to, '2027-02-28');
  assert.equal(s.periods('2028-01-31').month.to, '2028-02-29');
});
test('search ranks and ignores accents', () => {
  const idx = [{ name: 'Tim Andre', results: 9 }, { name: 'André Bos', results: 1 }, { name: 'Alexandre Vos', results: 5 }];
  assert.deepEqual(s.search(idx, 'andre').map((x) => x.name), ['André Bos', 'Tim Andre', 'Alexandre Vos']);
  assert.deepEqual(s.search(idx, 'a'), []);
});
test('stats', () => {
  assert.deepEqual(s.stats([{ position: 1, status: 'Valid' }, { position: 3, status: 'Valid' }, { position: null, status: 'DNF' }, { position: null, status: 'DNS' }]), { starts: 3, wins: 1, podiums: 2, top10: 2 });
});
test('profile', () => {
  const rows = [{ position: 1, status: 'Valid', field: 11 }, { position: 6, status: 'Valid', field: 11 }, { position: 1, status: 'Valid', field: 1 }, { position: null, status: 'DNF', field: 11 }, { position: null, status: 'DNS', field: 11 }];
  assert.deepEqual(s.profile(rows), { starts: 4, wins: 2, podiums: 2, top10: 3, best: 1, dnfRate: 0.25, beaten: 0.75 });
  assert.deepEqual(s.profile([]), { starts: 0, wins: 0, podiums: 0, top10: 0, best: null, dnfRate: null, beaten: null });
});
test('per season: newest first, riders counted once', () => {
  const r = (date, riderId, status = 'Valid') => ({ date, riderId, status, position: status === 'Valid' ? 1 : null, field: 2 });
  const out = s.bySeason([r('2025-01-01', 1), r('2026-01-01', 1), r('2026-02-01', 1), r('2026-02-01', 2), r('2026-02-01', 3, 'DNS')]);
  assert.deepEqual(out.map((x) => [x.key, x.starts, x.riders]), [['2026', 3, 2], ['2025', 1, 1]]);
});
