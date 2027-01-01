import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFiles, plainText, safeUrl } from '../scripts/lib/transform.mjs';
import { createClient } from '../scripts/lib/foys.mjs';
import { fileStore } from '../scripts/lib/store.mjs';
import { scrape } from '../scripts/scrape.mjs';
import { publish } from '../scripts/publish.mjs';
import { problems } from '../scripts/validate.mjs';

const row = (o) => ({ pos: '1', status: 'Valid', time: '60000', bib: '7', personId: 1, personFullName: 'Test Renner', personLicenseOrganisationName: 'WV Test', personAge: 9, personNationality: 'NED', ...o });
const raw = (id, date, results = []) => ({
  event: { id, name: `Koers ${id}`, status: 'Finished', startDate: date, endDate: date, organisationName: 'WV Test', regionName: 'West', website: 'www.test.nl', contactEmail: 'org@example.nl', description: '<p>Hoi &amp; welkom</p>', secret: 'SECRET', address: { address1: 'Weg', houseNumber: '1', city: 'Ede', latitude: 52, longitude: 5 } },
  races: [{ id: id * 10, name: 'A', date, disciplineName: 'Veldrijden', raceClassificationName: 'Regio', raceCategories: [{ categoryName: 'U9', categoryGender: 'Male' }], results }],
});
const rows = [row(), row({ pos: '2', personId: 2, personFullName: 'Ander', personLicenseOrganisationName: 'W.V. Test' }), row({ pos: null, status: 'DNF', personId: null, personFullName: 'Zonder Id' }), row({ pos: null, status: 'DNS', personId: 3, personFullName: 'Niet Gestart' })];

test('build publishes only allowlisted fields', () => {
  const files = buildFiles({ upcoming: [raw(5, '2027-01-02T10:00:00')], past: [raw(4, '2026-01-02T10:00:00', rows)] });
  const all = JSON.stringify([...files]);
  for (const bad of ['SECRET', 'personAge', 'Nationality', 'NED', '"age"']) assert.ok(!all.includes(bad), bad);
  const race = files.get('events/4.json').races[0];
  assert.deepEqual(race.results.map((r) => r.position), [1, 2, null, null]);
  const rider = files.get('riders/1.json');
  assert.equal(rider.results[0].field, 3); // DNS does not count
  assert.equal(files.get('riders-index.json').length, 3);
  assert.equal(files.get('clubs/wv-test.json').results.length, 3);
  assert.ok(files.has('clubs/w-v-test.json'));
  assert.equal(files.get('events/5.json').website, 'https://www.test.nl/');
  assert.equal(files.get('meta.json').counts.results, 4);
});
test('latest results: newest race first, podium only, no empty races', () => {
  const past = [raw(1, '2026-01-02T10:00:00', rows), raw(2, '2026-03-02T10:00:00', rows), raw(3, '2026-04-02T10:00:00')];
  const latest = buildFiles({ upcoming: [], past, excluded: [2] }).get('latest.json');
  assert.deepEqual(latest.map((r) => r.eventId), [2, 1]);
  assert.deepEqual(latest[0].podium.map((r) => r.rider), ['Test Renner']);
});
test('latest results never cut an event in half', () => {
  const big = raw(1, '2026-03-02T10:00:00', rows);
  big.races = Array.from({ length: 205 }, (_, i) => ({ ...big.races[0], id: 1000 + i }));
  const latest = buildFiles({ upcoming: [], past: [big, raw(2, '2026-01-02T10:00:00', rows)] }).get('latest.json');
  assert.equal(latest.length, 205);
  assert.ok(latest.every((r) => r.eventId === 1));
});
test('missing discipline comes from the event when unambiguous', () => {
  const x = raw(5, '2027-01-02T10:00:00');
  x.races.push({ ...x.races[0], id: 51, disciplineName: null });
  assert.equal(buildFiles({ upcoming: [x], past: [] }).get('events.json')[0].races[1].discipline, 'Veldrijden');
});
test('excluded riders vanish from every file', () => {
  const files = buildFiles({ upcoming: [], past: [raw(4, '2026-01-02T10:00:00', rows)], excluded: [1] });
  assert.ok(!files.has('riders/1.json'));
  assert.ok(!JSON.stringify([...files]).includes('Test Renner'));
});
test('text and link cleaning', () => {
  assert.equal(plainText('<p>A&nbsp;&amp; b</p><ul><li>c</li></ul><script>x()</script>'), 'A & b\n\n• c');
  assert.equal(plainText('<a href="https://x.nl/a" target="_blank">deze link</a>'), 'deze link (https://x.nl/a)');
  assert.equal(plainText('tijd < 5 & > 3'), 'tijd < 5 & > 3');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('geen'), null);
});
test('client retries server errors, not 404', async () => {
  let n = 0;
  const opts = { requestsPerSecond: 1000, backoffMs: 1 };
  const flaky = createClient({ ...opts, fetchImpl: async () => (++n < 3 ? new Response('', { status: 503 }) : Response.json([])) });
  assert.deepEqual(await flaky.results(1), []);
  assert.equal(n, 3);
  n = 0;
  await assert.rejects(createClient({ ...opts, fetchImpl: async () => (n++, new Response('', { status: 404 })) }).results(1));
  assert.equal(n, 1);
});

const temp = async () => fileStore(await mkdtemp(join(tmpdir(), 'knwu-')));
function fakeApi({ breakOn } = {}) {
  const past = [[1, '2026-01-10'], [2, '2026-06-10'], [3, '2026-12-28']].map(([id, d]) => raw(id, `${d}T10:00:00`, rows));
  const calls = [];
  return { calls, requests: 0, listUpcoming: async () => [{ id: 9 }], listPast: async () => past.map((x) => x.event),
    async event(id) { calls.push(id); if (id === breakOn) throw new Error('down'); const x = id === 9 ? raw(9, '2027-02-01T10:00:00') : past.find((p) => p.event.id === id); return { event: x.event, races: x.races.map(({ results, ...r }) => r) }; },
    results: async () => rows };
}
const settings = { importFrom: '2025-01-01', refetchDays: 14, timeBudgetMinutes: 5 };
const now = Date.parse('2026-12-29T03:00:00Z');
const quiet = { settings, now, log() {} };

test('import resumes, daily refetches only recent events', async () => {
  const store = await temp();
  await scrape({ ...quiet, api: fakeApi({ breakOn: 2 }), raw: store, mode: 'import' });
  assert.deepEqual((await store.list('results/')).sort(), ['results/1.json', 'results/3.json']);
  assert.ok(!JSON.stringify(await store.get('results/1.json')).includes('personAge'));
  const again = fakeApi();
  await scrape({ ...quiet, api: again, raw: store, mode: 'import' });
  assert.deepEqual(again.calls, [9, 2]);
  const daily = fakeApi();
  await scrape({ ...quiet, api: daily, raw: store, mode: 'daily' });
  assert.deepEqual(daily.calls, [9, 3]);
});
test('publish uploads changes only and removes stale files', async () => {
  const [dist, target, store] = [await temp(), await temp(), await temp()];
  for (const n of ['meta.json', 'riders/1.json', 'riders/2.json']) await dist.put(n, '{"a":1}');
  const args = { dist, target, raw: store, log() {} };
  assert.deepEqual(await publish(args), { changed: 3, removed: 0 });
  assert.deepEqual(await publish(args), { changed: 0, removed: 0 });
  await dist.remove('riders/2.json');
  assert.deepEqual(await publish(args), { changed: 0, removed: 1 });
  assert.equal(await target.get('riders/2.json'), null);
});
test('validation', () => {
  const files = buildFiles({ upcoming: [raw(5, '2027-01-02T10:00:00')], past: [] });
  const base = { meta: files.get('meta.json'), events: files.get('events.json') };
  assert.deepEqual(problems(base), []);
  assert.equal(problems({ ...base, events: [] }).length, 1);
  assert.equal(problems({ ...base, events: [{ ...base.events[0], name: '' }] }).length, 1);
  assert.equal(problems({ ...base, events: [{ ...base.events[0], races: [{ id: 1, date: 'x', categories: [] }] }] }).length, 1);
  const previous = { counts: { results: 100 } };
  assert.equal(problems({ ...base, previous }).length, 1);
  assert.equal(problems({ ...base, previous, force: true }).length, 0);
});
test('duels: at least 3, equal positions do not count, excluded riders are gone', () => {
  const same = [row(), row({ personId: 2, personFullName: 'Ander' })];
  const past = [1, 2, 3].map((id) => raw(id, `202${id + 3}-01-02T10:00:00`, rows));
  const rivals = (races, excluded) => buildFiles({ upcoming: [], past: races, excluded }).get('riders/1.json').rivals;
  assert.deepEqual(rivals([...past, raw(4, '2026-02-02T10:00:00', same)]), [{ id: 2, name: 'Ander', club: 'WV Test', met: 3, ahead: 3, behind: 0 }]);
  assert.deepEqual(rivals([past[0], past[1], raw(4, '2026-02-02T10:00:00', same)]), []);
  assert.deepEqual(rivals(past, [2]), []);
});
test('national overview per season and discipline', () => {
  const past = [raw(1, '2025-01-02T10:00:00', rows), raw(2, '2026-03-02T10:00:00', rows)];
  const groups = buildFiles({ upcoming: [], past }).get('stats.json');
  assert.deepEqual(groups.map((g) => `${g.season}|${g.discipline}`), ['|', '|Veldrijden', '2025|', '2025|Veldrijden', '2026|', '2026|Veldrijden']);
  const [all] = groups;
  assert.deepEqual([all.races, all.starts, all.dnf, all.riders, all.clubs], [2, 6, 2, 2, 2]); // DNS is no start
  assert.deepEqual(all.months.slice(0, 4), [3, 0, 3, 0]);
  assert.deepEqual(all.topRiders.map((r) => [r.name, r.wins]), [['Test Renner', 2], ['Ander', 0]]);
  assert.equal(all.topClubs[0].name, 'WV Test');
  assert.ok(!JSON.stringify(buildFiles({ upcoming: [], past, excluded: [1] }).get('stats.json')).includes('Test Renner'));
});
