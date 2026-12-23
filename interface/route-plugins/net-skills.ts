/** Plugin "net-skills-routes". Net skills in the mesh: the list, how well each predicts, and its switch. */
import { graftedSkills } from '../../models && skills/core/net-skill-graft.js';
import type { ServerPlugin } from '../server-plugins.js';

export const netSkillsRoutes: ServerPlugin = {
  id: 'net-skills-routes',
  description: 'Net skills in the mesh: the list, how well each predicts, and its switch.',
  order: 132,
  routes: [
    // ── Net skills: switching them on and off ───────────────────────────
    // A skill is switched off automatically when its record of predicting what
    // an input is about stays poor, and back on when it recovers. "mode" is the
    // owner's override: "auto" follows the record, "on" and "off" ignore it.
    {
      match: (pathname, method) => pathname === '/api/net-skills/accuracy' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          server.sendJson(res, { gate: system.skillLedger.gate, skills: system.netSkillAccuracy() });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/net-skills/switch' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = (await server.parseBody(req)) as { id?: unknown; mode?: unknown } | null;
          if (typeof body?.id !== 'string' || !(body.mode === 'auto' || body.mode === 'on' || body.mode === 'off')) {
            server.sendJson(res, { error: 'Expected { id: string, mode: "auto" | "on" | "off" }.' }, 400);
            return true;
          }
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          if (!system.setNetSkillSwitch(body.id, body.mode)) {
            server.sendJson(res, { error: `There is no net skill "${body.id}".` }, 404);
            return true;
          }
          server.sendJson(res, system.skillLedger.status(body.id));
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // GET /api/net-skills — which net skills are actually IN the network, and
    // where each one's neurons live.
    //
    // The question this answers is the one that separates a net skill from a
    // prompting skill, and it used to be unanswerable: installing wrote
    // sentences into memory, so "is my skill part of the network" and "does
    // the agent have a note about my skill" looked identical from outside.
    // Now the mesh's own size and the skill's own neuron ids are the answer.
    {
      match: (pathname, method) => pathname === '/api/net-skills' && method === 'GET',
      handle: async ({ server, res, url: parsedUrl }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const engine = system.pipeline.getHyperEngine();
          if (!engine) {
            server.sendJson(res, { neuronCount: 0, skills: [], note: 'the network has not been built yet' });
            return true;
          }
          // Plus how close the regions have grown to each other. Two skills
          // that keep being active together keep strengthening the connections
          // between them, and until this was reported that was happening where
          // nobody could see it -- which makes "the network develops new
          // combinations of expertise" indistinguishable from a story about a
          // network that does not. Strongest pair first, with the neurons the
          // two hold in common.
          // ?counts=1 is what the page behind every screen asks for, every 20 seconds per open page.
          // It draws one tentacle per skill, sized by how many neurons the skill holds, plus one for
          // each region that has appeared in a pair; it never read the id lists or the pair scores,
          // which are the bulk of this answer and cost O(skills^2 x neurons) to compute. So it gets
          // counts and names. Without the parameter the answer is exactly what it always was.
          if (parsedUrl.searchParams.get('counts') === '1') {
            const names = engine.skillNames();
            server.sendJson(res, {
              neuronCount: engine.getNeuronCount(),
              dimensions: engine.getDimensions(),
              skills: graftedSkills(engine).map(entry => ({ skill: entry.skill, count: engine.neuronsInGroup(entry.skill).length })),
              // A region only showed up through affinity when it had a partner, so a lone one stays out.
              names: names.length >= 2 ? names : [],
            });
            return true;
          }
          server.sendJson(res, {
            neuronCount: engine.getNeuronCount(),
            dimensions: engine.getDimensions(),
            skills: graftedSkills(engine).map(entry => ({
              ...entry,
              neurons: engine.neuronsInGroup(entry.skill),
            })),
            affinity: engine.skillAffinity(),
          });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
