import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileStore } from '../scripts/lib/store.mjs';
import { buildFiles } from '../scripts/lib/transform.mjs';
import { collect, countProfiles, createCloudflare, summarise } from '../scripts/lib/views.mjs';

const store = async () => fileStore(await mkdtemp(join(tmpdir(), 'views-')));
const quiet = () => {};

test('addresses of one profile add up; other pages and excluded riders are left out', () => {
  const rows = [['/renner/1', 3], ['/renner/1/', 2], ['/renner/2', 9], ['/renner/abc', 1], ['/club/wv-test', 4], ['/club/%2e%2e', 1], ['/', 50]].map(([path, count]) => ({ path, count }));
  assert.deepEqual(countProfiles(rows, [2]), { riders: { 1: 5 }, clubs: { 'wv-test': 4 } });
});
test('collect fills gaps, refreshes two days and forgets excluded riders', async () => {
  const raw = await store();
  const asked = [];
  const day = async (d) => { asked.push(d); return [{ path: '/renner/1', count: 1 }, { path: '/renner/2', count: 1 }]; };
  const run = (o) => collect({ raw, day, from: '2027-01-02', today: '2027-01-07', log: quiet, ...o });
  await run();
  assert.deepEqual(asked.splice(0), ['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06']);
  await raw.remove('views/2027-01-03.json');
  await run({ excluded: [2] });
  assert.deepEqual(asked, ['2027-01-03', '2027-01-05', '2027-01-06']);
  assert.deepEqual((await raw.get('views/2027-01-02.json')).riders, { 1: 1 });
});
test('a failing day is not saved', async () => {
  const raw = await store();
  await assert.rejects(collect({ raw, day: async () => { throw new Error('x'); }, from: '2027-01-02', today: '2027-01-04', log: quiet }));
  assert.deepEqual(await raw.list('views/'), []);
});
test('week, month, year and busiest day', () => {
  const d = (date, n) => ({ date, riders: {}, clubs: { a: n } });
  const sum = (days, today) => summarise(days, 'clubs', today)('a');
  assert.deepEqual(sum([d('2027-01-02', 5), d('2027-01-03', 5), d('2027-01-04', 9)], '2027-01-04'), { week: 10, month: null, year: null, best: { date: '2027-01-03', views: 5 } });
  assert.deepEqual(sum([d('2026-01-02', 90), d('2026-06-01', 20), d('2027-02-20', 3), d('2027-02-28', 1)], '2027-03-01'), { week: 1, month: 4, year: 24, best: { date: '2026-01-02', views: 90 } });
  assert.equal(summarise([d('2027-01-02', 5)], 'clubs', '2027-01-04')('b'), null);
});
test('Cloudflare errors and unknown accounts stop the run', async () => {
  const day = (status, body) => createCloudflare({ token: 't', account: 'a', host: 'h', fetch: async () => new Response(JSON.stringify(body), { status }) })('2027-01-02');
  const data = (accounts) => ({ data: { viewer: { accounts } } });
  await assert.rejects(day(200, { errors: [{ message: 'unknown field' }] }), /unknown field/);
  await assert.rejects(day(403, {}), /403/);
  await assert.rejects(day(200, data([])), /account/);
  assert.deepEqual(await day(200, data([{ rumPageloadEventsAdaptiveGroups: [{ count: 2, dimensions: { requestPath: '/' } }] }])), [{ path: '/', count: 2 }]);
});
test('club views are published, rider views are not', () => {
  const event = (results) => ({ event: { id: 4, name: 'Koers', status: 'Finished', startDate: '2026-12-02T10:00:00' }, races: [{ id: 40, name: 'A', date: '2026-12-02T10:00:00', disciplineName: 'Veldrijden', results }] });
  const files = buildFiles({ upcoming: [], now: new Date('2027-01-05T03:00:00Z'), views: [{ date: '2027-01-03', riders: { 1: 987654 }, clubs: { 'wv-test': 7 } }],
    past: [event([{ pos: '1', status: 'Valid', personId: 1, personFullName: 'Test', personLicenseOrganisationName: 'WV Test' }])] });
  assert.equal(files.get('clubs/wv-test.json').views.week, 7);
  assert.ok(!JSON.stringify([...files]).includes('987654'));
  assert.ok(!('views' in files.get('riders/1.json')));
});
