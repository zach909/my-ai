/** Plugin "brain-settings-routes". Brain settings: the quantum backend and its circuit. */
import { HttpClientError } from '../server-kit.js';
import type { ServerPlugin } from '../server-plugins.js';

export const brainSettingsRoutes: ServerPlugin = {
  id: 'brain-settings-routes',
  description: 'Brain settings: the quantum backend and its circuit.',
  order: 120,
  routes: [
    // GET/POST /api/settings/brain -- the Settings page's "Brain Behavior"
    // section. Routed through getNeuroclawSystem()'s singleton, the one
    // real system this.llm now shares its engine with (see the one-brain
    // fix) -- not a second, disconnected LLM instance.
    //
    // predictorMode used to live here too (word-vs-code predictor choice
    // for NeuroclawLLM's OLD char-sampler fallback). "Remember to delete
    // every AI that is not the OneBrain" removed that fallback (and the
    // separate codeTrainer it toggled between) entirely -- there is no
    // second predictor left to choose between, so the setting is gone
    // rather than left pointing at nothing.
    //
    // "add quantum interference always on" -- quantumEnabled is now
    // vestigial: isQuantumEnabled() always returns true and
    // setQuantumEnabled() is a no-op (see unified-brain.ts), so POSTing
    // it has no effect and GET always reports true.
    //
    // quantumBackend is the real switch: "pqc" (parameterised quantum
    // circuits, the default) or "waves" (the wave-interference net). The
    // quantum stage is on either way. `pqc` carries settings (maxQubits,
    // depth, encoding, entangler, shots, noise ...); a bad value answers 400 and
    // nothing changes.
    {
      match: (pathname, method) => pathname === '/api/settings/brain' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          server.sendJson(res, {
            quantumEnabled: system.llm.isQuantumEnabled(),
            quantumBackend: system.llm.getQuantumBackend(),
            quantum: system.llm.quantumStatus(),
          });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/settings/brain' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { quantumEnabled?: unknown; quantumBackend?: unknown; pqc?: unknown } | null;
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          if (typeof body?.quantumEnabled === 'boolean') {
            system.llm.setQuantumEnabled(body.quantumEnabled);
          }
          // A bad value answers 400 and changes nothing: the backend name is
          // checked first, then configurePqc() validates its settings before it
          // changes any, and the backend only switches after both pass.
          if (body?.quantumBackend !== undefined && body.quantumBackend !== 'pqc' && body.quantumBackend !== 'waves') {
            throw new HttpClientError('quantumBackend must be "pqc" or "waves"', 400);
          }
          if (body?.pqc !== undefined && (typeof body.pqc !== 'object' || body.pqc === null || Array.isArray(body.pqc))) {
            throw new HttpClientError('pqc must be an object of settings', 400);
          }
          if (body?.pqc) {
            try {
              system.llm.configurePqc(body.pqc as Record<string, unknown>);
            } catch (err) {
              throw new HttpClientError(err instanceof Error ? err.message : String(err), 400);
            }
          }
          if (body?.quantumBackend) {
            try {
              system.llm.setQuantumBackend(body.quantumBackend as 'pqc' | 'waves');
            } catch (err) {
              throw new HttpClientError(err instanceof Error ? err.message : String(err), 400);
            }
          }
          server.sendJson(res, {
            quantumEnabled: system.llm.isQuantumEnabled(),
            quantumBackend: system.llm.getQuantumBackend(),
            quantum: system.llm.quantumStatus(),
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
