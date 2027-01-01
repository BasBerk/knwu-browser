import test from 'node:test';
import assert from 'node:assert/strict';
import { bestResults, clubCard, overviewCard, riderCard, wrap } from '../site/assets/js/share.js';
import { stats } from '../site/assets/js/shared.js';

const row = (o) => ({ position: 1, status: 'Valid', field: 10, date: '2026-05-01T10:00:00', event: 'Ronde', race: 'Elite', discipline: 'Wegwielrennen', rider: 'Jan Jansen', riderId: 1, ...o });
const len = (s) => s.length;

test('best results: position, then field, then newest; no position is left out', () => {
  const rows = [row({ position: 2, field: 90 }), row({ field: 5 }), row({ field: 50 }), row({ field: 50, date: '2026-06-01T10:00:00' }), row({ position: null, status: 'DNF' })];
  assert.deepEqual(bestResults(rows).map((r) => [r.position, r.field, r.date.slice(5, 7)]), [[1, 50, '06'], [1, 50, '05'], [1, 5, '05'], [2, 90, '05']]);
  assert.equal(bestResults(rows, 1).length, 1);
});
test('text wraps and is cut with an ellipsis', () => {
  assert.deepEqual(wrap('een twee drie', 8, 2, len), ['een twee', 'drie']);
  assert.deepEqual(wrap('een twee drie vier', 8, 2, len), ['een twee', 'drie vi…']);
  assert.deepEqual(wrap('abcdefghijkl', 5, 1, len), ['abcd…']);
  assert.deepEqual(wrap('abcdefghijkl mno', 5, 2, len), ['abcd…', 'mno']);
  assert.deepEqual(wrap('', 5, 2, len), []);
});
test('only a rider card names a rider', () => {
  const rows = [row(), row({ position: 4 })];
  const rider = riderCard({ id: 1, name: 'Jan Jansen', club: 'WV Test' }, rows, stats(rows), 'Seizoen 2026');
  assert.equal(rider.title, 'Jan Jansen');
  assert.deepEqual(rider.stats.map((s) => s[1]), ['2', '1', '1', '2']);
  const club = clubCard({ slug: 'wv-test', name: 'WV Test' }, rows, stats(rows), '');
  assert.deepEqual(club.rows, [{ name: 'Wegwielrennen', sub: '1 zege, 1 podium', end: '2 starts' }]);
  const all = overviewCard({ races: 1, starts: 2, riders: 1, clubs: 1, topRiders: [{ name: 'Jan Jansen' }], topClubs: [{ name: 'WV Test', wins: 1, starts: 2 }] }, '');
  assert.ok(!JSON.stringify([club, all]).includes('Jansen'));
});
