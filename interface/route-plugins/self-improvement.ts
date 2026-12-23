/** Plugin "self-improvement-routes". Self-improvement: its page, the ledgers, and the RSI loop's start and stop. */
import { isSelfImprovementTab, selfImprovementTab } from '../self-improvement-data.js';
import { selfImprovementPage } from '../platform/self-improvement-page.js';
import type { ServerPlugin } from '../server-plugins.js';

export const selfImprovementRoutes: ServerPlugin = {
  id: 'self-improvement-routes',
  description: 'Self-improvement: its page, the ledgers, and the RSI loop\'s start and stop.',
  order: 160,
  routes: [
    {
      match: (pathname, method) => (pathname === '/self-improvement' || pathname === '/app/self-improvement') && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => {
        server.sendHtml(res, selfImprovementPage());
        return true;
      },
    },
    // GET /api/self-improvement/history — the graph data behind
    // src/routes/app/self-improvement.tsx: "I want a graph about how
    // the agent itself is doing on these tasks, and... how good it is
    // at passing the improvement test... a test for the AI and a graph
    // for npm run server." Reads three local, gitignored ledgers
    // directly off disk -- self-improve.mjs's own scoreboard (per-target
    // candidate scores + whether each was rewarded), skill-drill-agent.mjs's
    // quality history (per-skill held-out accuracy before/after each
    // drill + whether it improved), and skill-mesh-metrics.ts's own
    // ledger (every real chat message's direct-skill-match attempt, hit
    // or miss -- see ChatBot.matchSkillMesh()). All three already exist
    // as real, running local state; this endpoint doesn't compute
    // anything new, it just exposes what's already being recorded so
    // the UI can chart it. None of the files existing yet (a fresh
    // install, or the relevant agent disabled) degrades to an
    // empty-but-valid response, not an error.
    {
      match: (pathname, method) => pathname === '/api/self-improvement/history' && method === 'GET',
      handle: async ({ server, res }) => {
        const ledgers = await server.readSelfImprovementLedgers();
        server.sendJson(res, {
          selfImprovement: ledgers.scoreboard.targets ?? {},
          skillDrills: ledgers.drills.skills ?? {},
          skillMeshAttempts: ledgers.attempts,
        });
        return true;
      },
    },
    // GET /api/self-improvement?tab=overview|skills|reasoning|history -- what the Self-improvement page
    // (interface/platform/self-improvement-page.ts) shows, worked out from the same three ledgers
    // (interface/self-improvement-data.ts). Nothing is made up: no ledger yet gives zeros and empty lists.
    {
      match: (pathname, method) => pathname === '/api/self-improvement' && method === 'GET',
      handle: async ({ server, res, url: parsedUrl }) => {
        const tab = parsedUrl.searchParams.get('tab') ?? 'overview';
        if (!isSelfImprovementTab(tab)) {
          server.sendJson(res, { error: 'tab must be overview, skills, reasoning or history' }, 400);
          return true;
        }
        server.sendJson(res, selfImprovementTab(tab, await server.readSelfImprovementLedgers()));
        return true;
      },
    },
    // GET /api/self-improvement/server-status, POST .../server/start,
    // POST .../server/stop -- the "Start RSI Server" button in the
    // Experiments tab of src/routes/app/self-improvement.tsx. See
    // SelfImprovementServerManager's doc comment for why a manual start is
    // needed at all.
    {
      match: (pathname, method) => pathname === '/api/self-improvement/server-status' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, server.selfImprovementServer.status());
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/self-improvement/server/start' && method === 'POST',
      handle: async ({ server, res }) => {
        const result = await server.selfImprovementServer.start();
        server.sendJson(res, result, result.ok ? 200 : 409);
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/self-improvement/server/stop' && method === 'POST',
      handle: async ({ server, res }) => {
        const result = server.selfImprovementServer.stop();
        server.sendJson(res, result, result.ok ? 200 : 409);
        return true;
      },
    },
  ],
  start: () => undefined,
};
