// One interface over a local folder (development) or Azure Blob Storage (GitHub Actions).
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';

export async function openStore(container, env = process.env) {
  return env.STORAGE_ACCOUNT ? blobStore(env.STORAGE_ACCOUNT, container, env) : fileStore(join(env.DATA_DIR ?? '.data', container));
}

export function fileStore(root) {
  return {
    async get(name) {
      try { return JSON.parse(await readFile(join(root, name), 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    },
    async put(name, text) {
      const file = join(root, name);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(`${file}.tmp`, text);
      await rename(`${file}.tmp`, file);
    },
    async list(prefix = '') {
      let entries;
      try { entries = await readdir(root, { recursive: true, withFileTypes: true }); }
      catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      return entries
        .filter((e) => e.isFile() && e.name.endsWith('.json'))
        .map((e) => relative(root, join(e.parentPath, e.name)).split(sep).join('/'))
        .filter((n) => n.startsWith(prefix));
    },
    remove: (name) => rm(join(root, name), { force: true }),
  };
}

async function blobStore(account, container, env) {
  const [{ BlobServiceClient }, identity] = await Promise.all([import('@azure/storage-blob'), import('@azure/identity')]);
  // A fresh GitHub token per refresh: the import outlives the one hour an Azure token lasts.
  const credential = env.ACTIONS_ID_TOKEN_REQUEST_URL
    ? new identity.ClientAssertionCredential(env.AZURE_TENANT_ID, env.AZURE_CLIENT_ID, async () => {
        const res = await fetch(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=api://AzureADTokenExchange`, {
          headers: { Authorization: `Bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` },
        });
        if (!res.ok) throw new Error(`GitHub ID token: ${res.status}`);
        return (await res.json()).value;
      })
    : new identity.DefaultAzureCredential();
  return containerStore(new BlobServiceClient(`https://${account}.blob.core.windows.net`, credential).getContainerClient(container));
}

export function containerStore(client) {
  return {
    async get(name) {
      try { return JSON.parse((await client.getBlobClient(name).downloadToBuffer()).toString('utf8')); }
      catch (e) { if (e.statusCode === 404 && e.code !== 'ContainerNotFound') return null; throw e; }
    },
    async put(name, text) {
      await client.getBlockBlobClient(name).upload(text, Buffer.byteLength(text), {
        blobHTTPHeaders: { blobContentType: 'application/json; charset=utf-8' },
      });
    },
    async list(prefix = '') {
      const names = [];
      for await (const b of client.listBlobsFlat({ prefix })) names.push(b.name);
      return names;
    },
    async remove(name) { await client.getBlobClient(name).deleteIfExists(); },
  };
}

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const n = i++; out[n] = await fn(items[n], n); }
  }));
  return out;
}
