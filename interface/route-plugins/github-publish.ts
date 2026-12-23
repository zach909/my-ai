/** Plugin "github-publish-routes". Publishing to GitHub. */
import { StoreError } from '../../models && skills/core/store.js';
import { isStorePublicRoute } from '../server-kit.js';
import type { ServerPlugin } from '../server-plugins.js';

export const githubPublishRoutes: ServerPlugin = {
  id: 'github-publish-routes',
  description: 'Publishing to GitHub.',
  order: 148,
  routes: [
    // POST /api/github/publish — push something public to GitHub with no
    // sign-up and no sign-in. The GitHub credential belongs to this
    // deployment, never to the caller; see plugins/github-publish.ts for why
    // that is what makes "no sign-in" real rather than a promise. Public like
    // every other publish route here, for the same reason: a publish gated
    // behind logging into THIS app would still be "sign in somewhere first".
    {
      match: (pathname, method) => pathname === '/api/github/publish' && method === 'POST',
      isPublic: (pathname, method) => isStorePublicRoute(pathname, method) && pathname === '/api/github/publish',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as Record<string, unknown> | null;
          if (!body || typeof body.name !== 'string' || !Array.isArray(body.files)) {
            server.sendJson(res, { error: 'Expected "name" (string) and "files" (array).' }, 400);
            return true;
          }
          const { GithubPublishPlugin } = await import('../../plugins/github-publish.js');
          const plugin = new GithubPublishPlugin({
            id: 'github-publish', name: 'GitHub Publish', type: 'api-connection', capabilities: [],
          });
          const result = await plugin.push({
            name: body.name,
            title: typeof body.title === 'string' ? body.title : undefined,
            description: typeof body.description === 'string' ? body.description : undefined,
            author: typeof body.author === 'string' ? body.author : undefined,
            files: body.files as Array<{ filename: string; content: string; encoding?: 'utf8' | 'base64' }>,
          });
          server.sendJson(res, result, result.pushed ? 201 : 202);
        } catch (err) {
          // Every throw from push() -- its own (empty payload, a weight file)
          // or publishAndSync()'s (bad name, too many files, over the size cap)
          // -- is a StoreError, the same distinction /api/store already makes.
          // A failure that is genuinely this server's (git unavailable, no
          // network, a rejected push) never throws: it comes back as
          // { pushed: false, reason } above.
          server.sendJson(
            res,
            { error: err instanceof Error ? err.message : String(err) },
            err instanceof StoreError ? 400 : 500,
          );
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
