// Cloudflare Web Analytics -> raw store. Without a token this does nothing.
import { readFile } from 'node:fs/promises';
import { siteName } from '../site/assets/js/config.js';
import { openStore } from './lib/store.mjs';
import { collect, createCloudflare } from './lib/views.mjs';

const { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
const config = async (name) => JSON.parse(await readFile(new URL(`../config/${name}.json`, import.meta.url), 'utf8'));
if (!token || !account) console.log('views: skipped, CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID is not set');
else {
  await collect({ raw: await openStore('raw'), day: createCloudflare({ token, account, host: siteName }),
    from: (await config('settings')).viewsFrom, today: new Date().toISOString().slice(0, 10), excluded: (await config('exclude')).personIds });
}
