/** Plugin "agent-page". The agent's page, and what it learned from every round. */
import { AGENT_PAGE } from '../agent-page.js';
import type { ServerPlugin } from '../server-plugins.js';
import type { KnownPart } from '../workbench/known-parts.js';

export const agentPage: ServerPlugin = {
  id: 'agent-page',
  description: 'The agent\'s page, and what it learned from every round.',
  order: 214,
  routes: [
    {
      match: (pathname, method) => pathname === '/agent' && (method === 'GET' || method === 'HEAD'),
      handle: ({ server, res }) => { server.sendHtml(res, AGENT_PAGE); return true; },
    },
    // /api/rounds: the review after every round (interface/workbench/round-review.ts). For the owner or an admin.
    //   GET              { on, totals, rounds, issues, trying, kept, plugins }
    //   GET ?parts=1     { parts }  every part there is and how it has gone; one that never ran says so
    //   GET ?files=1     { files }  the folder's files, for @ on the page
    //   POST { action: "close", id }   close a problem;   { action: "feedback", good }   thumbs on the last round
    {
      match: (pathname) => pathname === '/api/rounds',
      handle: async ({ server, req, res, method, url }) => {
        try {
          const { isOwnerOrAdmin } = await import('../../models && skills/core/user-context.js');
          if (!isOwnerOrAdmin()) { server.sendJson(res, { error: 'Only the owner or an admin can see this.' }, 403); return true; }
          const { roundReview } = await import('../workbench/round-review.js');
          const review = roundReview();
          if (method === 'POST') {
            const b = (await server.parseBody(req, 4096) ?? {}) as { action?: unknown; id?: unknown; good?: unknown };
            const ok = b.action === 'close' ? review.closeIssue(String(b.id ?? '')) : b.action === 'feedback' && typeof b.good === 'boolean' ? !!review.feedback(b.good) : null;
            server.sendJson(res, ok === null ? { error: 'Give action: close (with id) or feedback (with good).' } : { ok }, ok === null ? 400 : ok ? 200 : 404);
            return true;
          }
          if (method !== 'GET') { server.sendJson(res, { error: 'Method not allowed.' }, 405); return true; }
          if (url.searchParams.get('files') === '1') {
            const { listFiles } = await import('../workbench/tui.js');
            const { sharedWorkbenchService } = await import('../workbench/service.js');
            server.sendJson(res, { files: listFiles(sharedWorkbenchService().get().root) });
            return true;
          }
          const { knownParts } = await import('../workbench/known-parts.js');
          const seen = review.parts();
          const has = new Set(seen.map(p => `${p.kind}:${p.id}`));
          const known: KnownPart[] = await knownParts(server);
          if (url.searchParams.get('parts') === '1') {
            server.sendJson(res, { parts: [...seen, ...known.filter(p => !has.has(`${p.kind}:${p.id}`)).map(p => ({ ...p, uses: 0, ok: 0, held: 0, avgMs: 0, lastAt: 0 }))] });
            return true;
          }
          const { learnablesSummary } = await import('../workbench/learnables.js');
          const items = learnablesSummary().items;
          const all = review.rounds(1000);
          server.sendJson(res, {
            on: review.listening,
            totals: { rounds: all.length, good: all.filter(r => r.verdict === 'good').length, parts: known.filter(p => has.has(`${p.kind}:${p.id}`)).length, known: known.length },
            rounds: all.slice(0, 40), issues: review.issues().slice(0, 60),
            trying: items.filter(i => i.trying).map(i => ({ id: i.id, about: i.about, value: i.trying!.value, now: i.value, uses: i.trying!.uses, ok: i.trying!.ok, why: i.trying!.why })),
            kept: items.filter(i => i.history.length).map(i => ({ id: i.id, about: i.about, value: i.value, why: i.history[i.history.length - 1].why })),
            plugins: review.plugins(),
          });
        } catch (err) { server.sendError(res, err); }
        return true;
      },
    },
  ],
  start: () => undefined,
};
