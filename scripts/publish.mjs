// dist/data -> public store, changed files only.
import { createHash } from 'node:crypto';
import { fileStore, mapLimit, openStore } from './lib/store.mjs';

export async function publish({ dist, target, raw, log = console.log }) {
  const old = (await raw.get('published.json')) ?? {};
  const names = await dist.list();
  if (!names.includes('meta.json')) throw new Error('dist is empty; run the build first');
  const hashes = {};
  const changed = [];
  await mapLimit(names, 32, async (n) => {
    const text = JSON.stringify(await dist.get(n));
    hashes[n] = createHash('sha1').update(text).digest('base64');
    if (hashes[n] !== old[n]) changed.push(n);
  });
  // Indexes and meta go last, so they never point to files that are not there yet.
  const top = (n) => !n.includes('/');
  for (const group of [changed.filter((n) => !top(n)), changed.filter(top)])
    await mapLimit(group, 24, async (n) => target.put(n, JSON.stringify(await dist.get(n))));
  // Listing the target also removes riders who were excluded.
  const stale = (await target.list()).filter((n) => !(n in hashes));
  await mapLimit(stale, 24, (n) => target.remove(n));
  await raw.put('published.json', JSON.stringify(hashes));
  log(`published: ${changed.length} changed, ${stale.length} removed, ${names.length} total`);
  return { changed: changed.length, removed: stale.length };
}

if (process.argv[1]?.endsWith('publish.mjs'))
  await publish({ dist: fileStore(process.env.OUT_DIR ?? 'dist/data'), target: await openStore('public'), raw: await openStore('raw') });
