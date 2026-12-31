/** Plugin "self-improvement-routes". Self-improvement: its page, the ledgers, and the RSI loop's start and stop. */
import { isSelfImprovementTab, selfImprovementTab } from '../self-improvement-data.js';
import { selfImprovementPage } from '../platform/self-improvement-page.js';
import { readGoal, readJsonLines, rsiProgress, rsiTries, saveGoal } from '../rsi-progress.js';
import { rsiIconSvg } from '../rsi-icon.js';
import { dataFile } from '../../models && skills/core/user-context.js';
import type { ServerPlugin } from '../server-plugins.js';

const goalFile = (): string => dataFile('rsi-goal.json');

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
    // for node --run server." Reads three local, gitignored ledgers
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
    // GET /api/self-improvement/rsi -- the goal and the two graphs at the top of the page (interface/rsi-progress.ts).
    {
      match: (pathname, method) => pathname === '/api/self-improvement/rsi' && method === 'GET',
      handle: async ({ server, res }) => {
        const tries = rsiTries(
          await server.readSelfImprovementLedgers(),
          readJsonLines('extension-builder/rsi-history.jsonl'),
          readJsonLines('daily-improvement/log.jsonl'),
        );
        server.sendJson(res, { goal: readGoal(goalFile()), ...rsiProgress(tries) });
        return true;
      },
    },
    // POST /api/self-improvement/goal {target: 1..100, text?} -- the goal that sizes the RSI icon.
    {
      match: (pathname, method) => pathname === '/api/self-improvement/goal' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const goal = saveGoal(goalFile(), await server.parseBody(req, 4096) as { text?: unknown; target?: unknown } | null);
        if (goal) server.sendJson(res, goal);
        else server.sendJson(res, { error: 'target must be a whole number from 1 to 100, and text at most 200 characters' }, 400);
        return true;
      },
    },
    // GET /rsi-icon.svg[?goal=0..100] -- the RSI icon as a picture; without a goal it is drawn at the saved one.
    {
      match: (pathname, method) => pathname === '/rsi-icon.svg' && method === 'GET',
      handle: async ({ res, url }) => {
        const asked = url.searchParams.get('goal');
        res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(rsiIconSvg(asked === null || !Number.isFinite(Number(asked)) ? readGoal(goalFile()).target : Number(asked), 200));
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
