/** Plugin "reality-routes". The map of reality (/reality): look at any place, simulate it, and share how far it has got. */
import { RealityError, anywhere, look, run, share, sharedPlaces, visited } from '../../models && skills/core/reality.js';
import { REALITY_PAGE } from '../reality-page.js';
import type { ServerPlugin, ServerRouteContext } from '../server-plugins.js';

/** Sends what `fn` gives; a RealityError is for the person to read. */
const answers = (fn: (c: ServerRouteContext) => Promise<unknown>) => async (c: ServerRouteContext): Promise<boolean> => {
  try { c.server.sendJson(c.res, await fn(c)); } catch (e) {
    if (e instanceof RealityError) c.server.sendJson(c.res, { error: e.message }, e.status);
    else c.server.sendError(c.res, e);
  }
  return true;
};
const body = async (c: ServerRouteContext): Promise<{ path?: unknown; power?: unknown }> => (await c.parseBody(c.req) ?? {}) as { path?: unknown; power?: unknown };

export const realityRoutes: ServerPlugin = {
  id: 'reality-routes',
  description: 'The map of reality: every galaxy to every particle, with simulations.',
  order: 191,
  routes: [
    {
      match: (pathname, method) => pathname === '/reality' && method === 'GET',
      handle: async ({ server, res }) => { server.sendHtml(res, REALITY_PAGE); return true; },
    },
    // GET /api/reality?path=galaxy-0/star-0&from=12 : one place and what is inside it. ?go=1 : somewhere at random.
    {
      match: (pathname, method) => pathname === '/api/reality' && method === 'GET',
      handle: answers(c => (c.url.searchParams.get('go') ? anywhere() : look(c.url.searchParams.get('path'), Number(c.url.searchParams.get('from') ?? 0)))),
    },
    // GET /api/reality/places : the ones run on this computer, and the ones on the shared wiki.
    {
      match: (pathname, method) => pathname === '/api/reality/places' && method === 'GET',
      handle: answers(async () => ({ mine: await visited(), shared: await sharedPlaces() })),
    },
    // POST /api/reality/run { path, power } : the next level of a place. POST /api/reality/share { path } : its wiki page.
    {
      match: (pathname, method) => pathname === '/api/reality/run' && method === 'POST',
      handle: answers(async c => { const b = await body(c); return run(b.path, b.power ?? 'normal'); }),
    },
    {
      match: (pathname, method) => pathname === '/api/reality/share' && method === 'POST',
      handle: answers(async c => share((await body(c)).path)),
    },
  ],
  start: () => undefined,
};
