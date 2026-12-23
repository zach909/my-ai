/** Plugin "continuous-routes". The never-stopping loop: its state, and text put into it. */

import type { ServerPlugin } from '../server-plugins.js';

export const continuousRoutes: ServerPlugin = {
  id: 'continuous-routes',
  description: 'The never-stopping loop: its state, and text put into it.',
  order: 156,
  routes: [
    // GET /api/continuous/status — Section 4.1's continuous output loop
    // (startContinuous()/injectInput(), now actually running -- see
    // runner.ts's start()) genuinely never terminates; this reports its
    // real, current state (tick count, queued input, zip-io context held)
    // instead of the loop running invisibly with no way for a client to
    // ever observe "there is more, this isn't the whole context" versus
    // "the queue is actually empty right now."
    {
      match: (pathname, method) => pathname === '/api/continuous/status' && method === 'GET',
      handle: async ({ server, res }) => {
        server.sendJson(res, server.runner.getContinuousStatus());
        return true;
      },
    },
    // POST /api/continuous/input — put something into the running loop right
    // now, without waiting for whatever it is currently doing to finish.
    //
    // This is what typing while it is thinking does. The reply to a message
    // still has to wait its turn (two answers racing land in whichever order
    // the network returns them), but the TEXT does not: it goes onto the zip
    // input on the next tick, so a thought you had mid-answer is part of what
    // the network is working on rather than something it hears about after it
    // has finished.
    //
    // Non-blocking by construction -- injectInput() appends and returns; the
    // tick already in flight is never interrupted.
    {
      match: (pathname, method) => pathname === '/api/continuous/input' && method === 'POST',
      handle: async ({ server, req, res }) => {
        const body = await server.parseBody(req) as Record<string, unknown> | null;
        const text = typeof body?.text === 'string' ? body.text.trim() : '';
        if (!text) {
          server.sendJson(res, { error: 'Expected a "text" string.' }, 400);
          return true;
        }
        // Labelled, like every other turn that reaches the loop: the transcript
        // says who said it and a reserved dimension carries the same thing into
        // the embedding.
        const speaker = body?.speaker === 'ai' ? 'ai' : 'user';
        server.runner.injectInput(text, speaker);
        server.sendJson(res, { accepted: true, pending: server.runner.getContinuousStatus().pendingInputCount });
        return true;
      },
    },
  ],
  start: () => undefined,
};
