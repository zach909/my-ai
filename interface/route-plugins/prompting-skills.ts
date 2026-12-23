/** Plugin "prompting-skills-routes". Prompting skills: list, publish, install and remove. */
import { PROMPTING_CATEGORIES, PROMPTING_CATEGORY_LABELS, PromptingSkillError, builtInPromptingSkills } from '../../models && skills/core/prompting-skills.js';
import { installFromStore, installPromptingSkill, isBuiltIn, listInstalled, loadRegistry, publishPromptingSkill, readPublishedPromptingSkill, uninstallPromptingSkill } from '../../models && skills/core/prompting-skill-store.js';
import { isStorePublicRoute } from '../server-kit.js';
import type { ServerPlugin } from '../server-plugins.js';

export const promptingSkillsRoutes: ServerPlugin = {
  id: 'prompting-skills-routes',
  description: 'Prompting skills: list, publish, install and remove.',
  order: 146,
  routes: [
    // ── Prompting skills ────────────────────────────────────────────────
    // The modular functions the agent calls inside its own perceive-think-act
    // loop. Publishing is open (it shares a document); installing is gated,
    // because it changes how this machine's agent actually behaves.
    {
      match: (pathname, method) => pathname === '/api/prompting-skills' && method === 'GET',
      isPublic: (pathname, method) => pathname === '/api/prompting-skills/publish' && isStorePublicRoute(pathname, method),
      handle: async ({ server, res }) => {
        const installed = listInstalled();
        const installedNames = new Set(installed.map(s => s.name));
        server.sendJson(res, {
          categories: PROMPTING_CATEGORIES,
          labels: PROMPTING_CATEGORY_LABELS,
          // The built-ins are reported separately so the UI can show that a
          // fresh install already has a working loop rather than three empty
          // steps -- and can mark which of them the user has since replaced.
          builtIn: builtInPromptingSkills().map(s => ({ ...s, replaced: installedNames.has(s.name) })),
          installed,
          active: loadRegistry().all(),
        });
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/prompting-skills\/([A-Za-z0-9._-]+)$/.test(pathname) && method === 'GET',
      handle: async ({ server, res, pathname }) => {
        const promptingMatch = pathname.match(/^\/api\/prompting-skills\/([A-Za-z0-9._-]+)$/);
        try {
          const published = readPublishedPromptingSkill(promptingMatch[1]);
          if (!published) {
            server.sendJson(res, { error: 'No such published prompting skill.' }, 404);
            return true;
          }
          server.sendJson(res, published);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
    // Publish: open, and pushed like every other publish so everyone who pulls
    // gets it.
    {
      match: (pathname, method) => pathname === '/api/prompting-skills/publish' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req);
          const { item, sync, skill } = await publishPromptingSkill(body);
          server.sendJson(res, { ...item, skill, sync }, 201);
        } catch (err) {
          server.sendJson(
            res,
            { error: err instanceof Error ? err.message : String(err) },
            err instanceof PromptingSkillError ? 400 : 500,
          );
        }
        return true;
      },
    },
    // Install: from the store by name, or straight from a document the user or
    // the agent just wrote. Same endpoint, because both mean "the loop should
    // use this from now on" -- and re-installing under an existing name is how
    // an edit takes effect.
    {
      match: (pathname, method) => pathname === '/api/prompting-skills/install' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as Record<string, unknown> | null;
          if (!body) {
            server.sendJson(res, { error: 'Expected a skill document or { "name": "..." }.' }, 400);
            return true;
          }
          const skill = typeof body.name === 'string' && body.category === undefined
            ? installFromStore(body.name)
            : installPromptingSkill(body);
          server.sendJson(res, { installed: skill, active: loadRegistry().all() }, 201);
        } catch (err) {
          server.sendJson(
            res,
            { error: err instanceof Error ? err.message : String(err) },
            err instanceof PromptingSkillError ? 400 : 500,
          );
        }
        return true;
      },
    },
    {
      match: (pathname, method) => /^\/api\/prompting-skills\/([A-Za-z0-9._-]+)$/.test(pathname) && method === 'DELETE',
      handle: async ({ server, res, pathname }) => {
        const promptingMatch = pathname.match(/^\/api\/prompting-skills\/([A-Za-z0-9._-]+)$/);
        try {
          const name = promptingMatch[1];
          const removed = uninstallPromptingSkill(name);
          server.sendJson(
            res,
            {
              uninstalled: removed,
              // Removing an installed skill that shares a built-in's name
              // restores the built-in rather than leaving a hole, so the UI can
              // say so instead of the skill appearing to come back by itself.
              restoredBuiltIn: removed && isBuiltIn(name),
              active: loadRegistry().all(),
            },
            removed ? 200 : 404,
          );
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 400);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
