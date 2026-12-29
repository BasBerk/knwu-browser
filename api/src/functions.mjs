import { app } from '@azure/functions';
import { createReader } from '../lib/data.mjs';
import { createHandlers, headers, routes } from '../lib/handlers.mjs';

const handlers = createHandlers(createReader());

for (const [route, name] of Object.entries(routes)) {
  app.http(name, {
    route, methods: ['GET'], authLevel: 'anonymous',
    async handler(req, context) {
      let r;
      try {
        r = await handlers[name]({ id: req.params.id, query: Object.fromEntries(req.query) });
      } catch (e) {
        context.error(e.message);
        r = { status: 502, body: { error: 'Gegevens zijn tijdelijk niet beschikbaar' }, maxAge: 0 };
      }
      return { status: r.status, headers: headers(r), body: JSON.stringify(r.body) };
    },
  });
}
