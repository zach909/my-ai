/** Plugin "captures-routes". Pictures and screen captures kept by the app. */
import path from 'node:path';
import { homedir } from 'node:os';
import type { ServerPlugin } from '../server-plugins.js';

export const capturesRoutes: ServerPlugin = {
  id: 'captures-routes',
  description: 'Pictures and screen captures kept by the app.',
  order: 198,
  routes: [
    // POST /api/captures -- a photo taken on the phone app (tap-to-capture),
    // kept as training data. JSON (like every POST here, for CSRF) carrying
    // the image as base64: { image, mime?, note?, capturedAt? }. Saved on
    // this machine only, under ~/.neuroclaw/captures/ (never the repo), as
    // <time>.<ext> plus a <time>.json sidecar with the note and when it was
    // taken. Behind the same login as everything else that writes.
    // GET /api/captures lists what has been saved.
    {
      match: (pathname) => pathname === '/api/captures',
      handle: async ({ server, req, res, method }) => {
        try {
          const dir = process.env.NEUROCLAW_CAPTURES_DIR ?? path.join(homedir(), '.neuroclaw', 'captures');
          const { promises: fs } = await import('node:fs');
          if (method === 'GET') {
            const files = await fs.readdir(dir).catch(() => [] as string[]);
            const items = [];
            for (const f of files.filter((n) => n.endsWith('.json')).sort().reverse().slice(0, 200)) {
              try { items.push(JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))); } catch { /* skip unreadable */ }
            }
            server.sendJson(res, { dir, count: items.length, captures: items });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'GET or POST' }, 405); return true; }
          const body = await server.parseBody(req, 15 * 1024 * 1024) as { image?: string; mime?: string; note?: string; capturedAt?: number } | null;
          const mime = String(body?.mime ?? 'image/jpeg');
          const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[mime];
          if (!ext) { server.sendJson(res, { error: `unsupported image type ${mime}` }, 400); return true; }
          const bytes = Buffer.from(String(body?.image ?? ''), 'base64');
          if (bytes.length === 0) { server.sendJson(res, { error: 'image (base64) is required' }, 400); return true; }
          await fs.mkdir(dir, { recursive: true });
          const capturedAt = typeof body?.capturedAt === 'number' ? body.capturedAt : Date.now();
          const id = `${capturedAt}-${Math.random().toString(36).slice(2, 8)}`;
          await fs.writeFile(path.join(dir, `${id}.${ext}`), bytes);
          const record = { id, file: `${id}.${ext}`, mime, bytes: bytes.length, note: String(body?.note ?? '').slice(0, 2000), capturedAt, receivedAt: Date.now() };
          await fs.writeFile(path.join(dir, `${id}.json`), JSON.stringify(record, null, 2));
          server.sendJson(res, { ok: true, ...record }, 201);
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
