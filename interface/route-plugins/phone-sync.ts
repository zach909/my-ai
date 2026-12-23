/** Plugin "phone-sync-routes". What the phone app learned, merged in. */
import path from 'node:path';
import { homedir } from 'node:os';
import type { ServerPlugin } from '../server-plugins.js';

export const phoneSyncRoutes: ServerPlugin = {
  id: 'phone-sync-routes',
  description: 'What the phone app learned, merged in.',
  order: 196,
  routes: [
    // POST /api/extension/register — persist a project built in the *visual*
    // /builder editor (src/features/builder/use-builder.ts's client-side
    // ExtensionBuilder, entirely separate from /api/extension/build above)
    // and, unlike that JSON-in-JSON-out flow, actually wire its defined
    // neurons into this process's live NeuroclawSystem memory so a later
    // chat message can recall them (ReasoningEngine's "analogy" approach —
    // see reasoning-engine.ts) instead of the editor's Save/Install buttons
    // being a complete dead end: previously they only reported a byte count
    // and threw the built project away, wired to neither disk nor chat.
    // POST /api/phone-sync -- the phone app is offline-first: its own copy of
    // the network answers, and this is how it and the PC catch up.
    //   phone -> PC: { turns: [{ message, reply, at }], teach: [{ question,
    //     text, answer }], oneBrainVersion } -- conversations go into the
    //     conversation log the PC's learning agent trains from and into
    //     memory; yes/no examples are taught to the PC's doorway.
    //   PC -> phone: the PC's OneBrain (only when newer than the phone's
    //     oneBrainVersion) and the PC's full yes/no state after the merge.
    // Photos travel separately through POST /api/captures.
    {
      match: (pathname, method) => pathname === '/api/phone-sync' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req, 20 * 1024 * 1024) as {
            turns?: Array<{ message?: string; reply?: string; at?: number }>;
            teach?: Array<{ question?: string; text?: string; answer?: unknown }>;
            oneBrainVersion?: number;
          } | null;
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const { appendConversationTurn } = await import('../../src/lib/conversation-log.js');

          let turns = 0;
          for (const t of Array.isArray(body?.turns) ? body!.turns : []) {
            const message = String(t?.message ?? '').trim();
            if (!message) continue;
            const reply = String(t?.reply ?? '');
            appendConversationTurn(message, reply);
            system.memory.remember(`user: ${message}\nai: ${reply}`, { importance: 0.5, tags: ['chat-turn', 'phone'] });
            turns++;
          }

          const doorway = await server.yesNoDoorway();
          let taught = 0;
          for (const e of Array.isArray(body?.teach) ? body!.teach : []) {
            if (!e?.question || !e?.text || typeof e.answer !== 'boolean') continue;
            doorway.teach(String(e.question), String(e.text), e.answer);
            taught++;
          }
          if (taught > 0) await server.saveYesNo(doorway);

          // The PC's OneBrain: this install's own (what it has learned) if it
          // has one, else the one bundled with the repo.
          const { readOneBrain } = await import('../../models && skills/onebrain-memory.js');
          const own = readOneBrain(path.join(homedir(), '.neuroclaw', 'extensions'));
          const bundled = readOneBrain(path.resolve(process.cwd(), 'models && skills'));
          const pcOneBrain = own ?? bundled;
          const version = pcOneBrain?.model?.modifiedAt ?? 0;
          const phoneVersion = typeof body?.oneBrainVersion === 'number' ? body.oneBrainVersion : 0;

          server.sendJson(res, {
            ok: true,
            received: { turns, taught },
            oneBrain: pcOneBrain && version > phoneVersion ? { version, model: JSON.stringify(pcOneBrain.model) } : null,
            yesNo: doorway.toJSON(),
            syncedAt: Date.now(),
          });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
