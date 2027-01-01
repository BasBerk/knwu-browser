import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { clubUrl, profileOf, riderUrl } from '../site/assets/js/common.js';

const at = (path) => profileOf(new URL(path, 'https://x.nl'));

test('new and older profile links show the same page', () => {
  for (const p of [riderUrl(46760), '/renner/46760/', '/uitslagen.html?rider=46760', '/uitslagen?rider=46760&fbclid=x']) assert.deepEqual(at(p), { type: 'renner', id: '46760' }, p);
  for (const p of [clubUrl('wv-test'), '/uitslagen.html?club=wv-test']) assert.deepEqual(at(p), { type: 'club', id: 'wv-test' }, p);
});
test('other addresses show no profile, and ids stay encoded', () => {
  for (const p of ['/uitslagen.html', '/', '/club/', '/club/a/b']) assert.equal(at(p), null, p);
  assert.equal(at('/uitslagen.html?club=../x').id, '..%2Fx');
});
test('the host serves the results page for both addresses', async () => {
  const { routes } = JSON.parse(await readFile(new URL('../site/staticwebapp.config.json', import.meta.url), 'utf8'));
  for (const url of [riderUrl(1), clubUrl('a')]) assert.equal(routes.find((r) => r.rewrite && url.startsWith(r.route.replace('*', '')))?.rewrite, '/uitslagen.html');
});
