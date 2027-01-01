// Local server: the site plus the same API handlers, on .data/public.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { createReader } from '../api/lib/data.mjs';
import { createHandlers, headers, routes } from '../api/lib/handlers.mjs';

const handlers = createHandlers(createReader({ DATA_DIR: process.env.DATA_DIR ?? '.data' }));
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };
const config = JSON.parse(await readFile('site/staticwebapp.config.json', 'utf8'));
const port = Number(process.env.PORT ?? 4280);

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      const [first, id, extra] = url.pathname.slice(5).split('/').map(decodeURIComponent);
      const name = extra === undefined ? routes[id === undefined ? first : `${first}/{id}`] : undefined;
      if (!name) { res.writeHead(404).end(); return; }
      const r = await handlers[name]({ id, query: Object.fromEntries(url.searchParams) });
      res.writeHead(r.status, headers(r)).end(JSON.stringify(r.body));
      return;
    }
    let path = normalize(decodeURIComponent(url.pathname));
    path = config.routes.find((r) => r.rewrite && path.startsWith(r.route.replace('*', '')))?.rewrite ?? path;
    if (path.endsWith('/')) path += 'index.html';
    if (!extname(path)) path += '.html';
    const body = await readFile(join('site', path));
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', ...config.globalHeaders }).end(body);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500).end(e.code === 'ENOENT' ? 'Niet gevonden' : 'Fout');
  }
}).listen(port, () => console.log(`http://localhost:${port}`));
