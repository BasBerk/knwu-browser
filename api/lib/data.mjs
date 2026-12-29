import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// DATA_SAS_URL: container URL with a read-only SAS. DATA_DIR: local folder for development.
export function createReader(env = process.env) {
  return async (name) => {
    if (env.DATA_SAS_URL) {
      const url = new URL(env.DATA_SAS_URL);
      url.pathname = `${url.pathname.replace(/\/$/, '')}/${name}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`storage answered ${res.status} for ${name}`); // never log the URL: it holds the SAS
      return res.json();
    }
    try { return JSON.parse(await readFile(join(env.DATA_DIR ?? '../.data', 'public', name), 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  };
}
