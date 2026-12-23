/** Plugin "thinking-routes". The live thinking stream and its page. */
import { injectAmbient } from '../ambient.js';
import { isOwnerOrAdmin } from '../../models && skills/core/user-context.js';
import type { ServerPlugin } from '../server-plugins.js';

export const thinkingRoutes: ServerPlugin = {
  id: 'thinking-routes',
  description: 'The live thinking stream and its page.',
  order: 214,
  routes: [
    // The rolling thinking view (core/thinking-stream.ts): command neurons firing and the commands they issue, Bun
    // commands, Zip archives and Zip I/O chunks as they are BEFORE compression, Kimi's bytes through the zip
    // translator, and the RSI harness's stages (it writes <data folder>/thinking/rsi.jsonl, followed here).
    //   GET /api/thinking/events?since=<seq>&n=   JSON (GET /api/thinking stays the top bar's is-it-thinking check)
    //   GET /api/thinking/stream?since=    Server-Sent Events, one `data:` line per event, as they happen
    //   GET /thinking                      a page that shows the stream full height
    // Owner or admin only: the stream can hold what anyone's chat put through the zip loop.
    {
      match: (pathname, method) => (pathname === '/api/thinking/events' || pathname === '/api/thinking/stream' || pathname === '/thinking') && method === 'GET',
      handle: async ({ server, req, res, pathname, url: parsedUrl }) => {
        if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can watch the thinking stream.' }, 403); return true; }
        const { sharedThinking, defaultThinkingFile, thinkingOn } = await import('../../models && skills/core/thinking-stream.js');
        const { dataRoot } = await import('../platform/app-paths.js');
        const stream = sharedThinking();
        // Follow the RSI harness's file from the first look on (with its last ~200 KB, so the view opens on recent work).
        stream.follow(process.env.NEUROCLAW_THINKING_OUT || defaultThinkingFile(dataRoot()), 500, 200_000);
        stream.pollFollowed();
        const since = Math.max(0, Number(parsedUrl.searchParams.get('since')) || 0);
        if (pathname === '/thinking') {
          const { THINKING_PAGE } = await import('../thinking-page.js');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(injectAmbient(THINKING_PAGE));
          return true;
        }
        if (pathname === '/api/thinking/events') {
          const n = Math.max(1, Math.min(500, Number(parsedUrl.searchParams.get('n')) || 200));
          server.sendJson(res, { on: thinkingOn(), lastSeq: stream.lastSeq, events: stream.since(since, n) });
          return true;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 2000\n: thinking stream (on: ${thinkingOn()})\n\n`);
        const send = (e: unknown) => { try { res.write(`data: ${JSON.stringify(e)}\n\n`); } catch { /* the client went away */ } };
        for (const e of stream.since(since, 200)) send(e);
        const off = stream.subscribe(send);
        const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* closed */ } stream.pollFollowed(); }, 1000);
        const done = () => { clearInterval(ping); off(); };
        req.on('close', done);
        res.on('error', done);
        return true;
      },
    },
  ],
  start: () => undefined,
};
