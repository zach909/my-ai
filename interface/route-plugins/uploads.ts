/** Plugin "uploads-routes". Files attached to a message. */
import { UPLOAD_HEADER, isBatchId, storeUpload } from '../uploads.js';
import { dataDir } from '../../models && skills/core/user-context.js';
import type { ServerPlugin } from '../server-plugins.js';

export const uploadsRoutes: ServerPlugin = {
  id: 'uploads-routes',
  description: 'Files attached to a message.',
  order: 178,
  routes: [
    // POST /api/uploads?batch=<hex>&path=<relative path> — one attached file, or one file of a folder.
    // The body IS the file (raw bytes, streamed to disk, never held in memory) and lands in the current
    // user's data folder under uploads/<batch>/<path>. The page sends one request per file, then names the
    // batch in the chat turn. Needs the X-NC-Upload header, which a foreign page cannot send without a
    // preflight this server never grants.
    {
      match: (pathname, method) => pathname === '/api/uploads' && method === 'POST',
      handle: async ({ server, req, res, url: parsedUrl }) => {
        try {
          if (!req.headers[UPLOAD_HEADER]) {
            server.sendJson(res, { error: 'Missing upload header.' }, 400);
            return true;
          }
          const batch = parsedUrl.searchParams.get('batch') ?? '';
          if (!isBatchId(batch)) {
            server.sendJson(res, { error: 'Bad batch id.' }, 400);
            return true;
          }
          const r = await storeUpload(req, dataDir(), batch, parsedUrl.searchParams.get('path') ?? '');
          server.sendJson(res, r.ok ? { ok: true, path: r.path, bytes: r.bytes } : { error: r.error }, r.status);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
