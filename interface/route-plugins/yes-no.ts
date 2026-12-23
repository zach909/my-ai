/** Plugin "yes-no-routes". The yes/no neurons: teach and ask. */
import { aiSkillOn } from '../../models && skills/core/ai-skill-switch.js';
import type { ServerPlugin } from '../server-plugins.js';

export const yesNoRoutes: ServerPlugin = {
  id: 'yes-no-routes',
  description: 'The yes/no neurons: teach and ask.',
  order: 206,
  routes: [
    // Yes/no questions with a probability (models && skills/core/yes-no.ts):
    //   GET  /api/yes-no        -- the questions taught so far
    //   POST /api/yes-no/teach  -- { question, text, answer: boolean }
    //   POST /api/yes-no/ask    -- { question, text } -> answer + probability
    // Each question is a region of the one live mesh. What was taught is saved
    // to ~/.neuroclaw/yes-no.json and restored into the mesh on first use.
    {
      match: (pathname) => pathname === '/api/yes-no' || pathname === '/api/yes-no/teach' || pathname === '/api/yes-no/ask',
      handle: async ({ server, req, res, pathname, method }) => {
        try {
          const doorway = await server.yesNoDoorway();
          if (pathname === '/api/yes-no' && method === 'GET') {
            server.sendJson(res, { questions: doorway.questions() });
            return true;
          }
          if (method !== 'POST') { server.sendJson(res, { error: 'POST required' }, 405); return true; }
          const body = await server.parseBody(req) as { question?: string; text?: string; answer?: unknown } | null;
          const question = String(body?.question ?? '').trim();
          const text = String(body?.text ?? '');
          if (!question || !text) { server.sendJson(res, { error: 'question and text are required' }, 400); return true; }
          if (pathname === '/api/yes-no/teach') {
            if (typeof body?.answer !== 'boolean') { server.sendJson(res, { error: 'answer must be true or false' }, 400); return true; }
            const result = doorway.teach(question, text, body.answer);
            await server.saveYesNo(doorway);
            server.sendJson(res, { ok: true, ...result });
            return true;
          }
          if (!aiSkillOn('yes-no')) { server.sendJson(res, { error: 'The yes/no questions are switched off (/net-skills).' }, 409); return true; }
          server.sendJson(res, doorway.ask(question, text));
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
