// raw store -> dist/data
import { readFile, rm } from 'node:fs/promises';
import { buildFiles } from './lib/transform.mjs';
import { fileStore, mapLimit, openStore } from './lib/store.mjs';

const out = process.env.OUT_DIR ?? 'dist/data';
const raw = await openStore('raw');
const { personIds } = JSON.parse(await readFile(new URL('../config/exclude.json', import.meta.url), 'utf8'));
const upcoming = (await raw.get('upcoming.json')) ?? [];
const past = await mapLimit((await raw.list('results/')).sort(), 24, (n) => raw.get(n));
const views = await mapLimit((await raw.list('views/')).sort(), 24, (n) => raw.get(n));
const files = buildFiles({ upcoming, past, excluded: personIds, views });
await rm(out, { recursive: true, force: true });
const dist = fileStore(out);
await mapLimit([...files], 32, ([name, data]) => dist.put(name, JSON.stringify(data)));
console.log(`${files.size} files`, files.get('meta.json').counts);
