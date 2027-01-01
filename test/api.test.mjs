import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandlers } from '../api/lib/handlers.mjs';

const files = { 'meta.json': { updated: 'x' }, 'events.json': [], 'latest.json': [{ raceId: 1 }], 'stats.json': [{ season: '' }], 'riders-index.json': [{ id: 1, name: 'André Bos', results: 2 }], 'riders/1.json': { id: 1 }, 'clubs/wv-test.json': { slug: 'wv-test' } };
const seen = [];
const api = createHandlers(async (n) => { seen.push(n); return files[n] ?? null; });

test('valid requests', async () => {
  assert.equal((await api.rider({ id: '1' })).body.id, 1);
  assert.equal((await api.club({ id: 'wv-test' })).status, 200);
  assert.equal((await api.rider({ id: '2' })).status, 404);
  assert.equal((await api.riders({ query: { q: 'andre' } })).body.items.length, 1);
  assert.deepEqual((await api.latest()).body, { items: [{ raceId: 1 }] });
  assert.deepEqual((await api.stats()).body, { groups: [{ season: '' }] });
  assert.equal((await createHandlers(async () => null).stats()).status, 503);
  assert.deepEqual((await api.events({ query: {} })).body, { total: 0, items: [] });
});
test('ids that are no file name never reach storage', async () => {
  seen.length = 0;
  for (const id of ['../meta', '..', '1/../../x', '1.json', '%2e%2e', '', undefined, '1?x', '-a', 'a\n'])
    for (const h of ['event', 'rider', 'club']) assert.equal((await api[h]({ id })).status, 400, `${h} ${id}`);
  assert.deepEqual(seen, []);
});
test('short query is refused', async () => assert.equal((await api.riders({ query: { q: ' a ' } })).status, 400));
test('old data is served when storage fails', async () => {
  let t = 0, down = false;
  const h = createHandlers(async () => { if (down) throw new Error('down'); return { updated: 1 }; }, () => t);
  await h.meta(); down = true; t = 1e9;
  assert.equal((await h.meta()).status, 200);
});
