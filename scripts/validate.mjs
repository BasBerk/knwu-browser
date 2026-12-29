// Stops publication when the new data looks broken. --force accepts a large drop on purpose.
import { fileStore, openStore } from './lib/store.mjs';

export function problems({ meta, events, previous, force = false }) {
  const out = [];
  if (!meta || !Array.isArray(events)) return ['meta.json or events.json is missing'];
  if (!events.length) out.push('no upcoming events');
  const located = events.filter((e) => e.location?.lat).length;
  if (events.length && located < events.length * 0.5) out.push(`only ${located} of ${events.length} events have coordinates`);
  // A few incomplete records are normal; many mean that KNWU changed its format.
  const bad = events.filter((e) => !e.id || !e.name || !e.start || e.races.some((r) => !r.id || !r.date));
  if (bad.length > events.length * 0.05) out.push(`${bad.length} events miss a required field, such as ${bad[0].id}`);
  const races = events.flatMap((e) => e.races);
  const bare = races.filter((r) => !r.discipline).length;
  if (bare > races.length * 0.2) out.push(`${bare} of ${races.length} races have no discipline`);
  if (events.length > 10 && !events.some((e) => e.races.some((r) => r.categories.length))) out.push('no race has categories');
  const was = previous?.counts.results ?? 0;
  if (!force && meta.counts.results < was * 0.9) out.push(`results dropped from ${was} to ${meta.counts.results}`);
  return out;
}

if (process.argv[1]?.endsWith('validate.mjs')) {
  const dist = fileStore(process.env.OUT_DIR ?? 'dist/data');
  const found = problems({ meta: await dist.get('meta.json'), events: await dist.get('events.json'),
    previous: await (await openStore('public')).get('meta.json'), force: process.argv.includes('--force') });
  if (found.length) { console.error(`Not publishing:\n- ${found.slice(0, 20).join('\n- ')}`); process.exit(1); }
  console.log('Data is valid');
}
