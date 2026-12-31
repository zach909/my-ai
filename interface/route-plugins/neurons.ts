/** Plugin "neurons-routes". Neuron counts, tool neurons and the Neuri helper. */

import type { ServerPlugin } from '../server-plugins.js';

export const neuronsRoutes: ServerPlugin = {
  id: 'neurons-routes',
  description: 'Neuron counts, tool neurons and the Neuri helper.',
  order: 184,
  routes: [
    // POST /api/neuri — run NeuriLang code
    {
      match: (pathname, method) => pathname === '/api/neuri' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { code?: string } | null;
          const code = body?.code ?? '';
          const { NeuroLangInterpreter } = await import('../../models && skills/core/neuro-lang.js');
          const interp = new NeuroLangInterpreter();
          const parsed = await interp.parse(code);
          if (parsed.errors.length > 0) {
            server.sendJson(res, { errors: parsed.errors }, 400);
            return true;
          }
          const neurons = await interp.evaluate(parsed);
          // Sections 21/22: surface the interpreter's own Code-to-Net self-test
          // and NetSearchEngine results -- previously this endpoint echoed back
          // only the raw parsed flags/code, never actually running either
          // built, unit-tested mechanism.
          //
          // evaluate() connects every neuron to every other by default, so
          // this response body is itself O(n^2) in the number of declared
          // neurons -- materializing each neuron's full connection list is a
          // second synchronous cost on top of evaluate()'s own loop (measured:
          // for 3000 plain neuron declarations, building this array alone took
          // longer than evaluate() itself). Chunked with the same periodic
          // yield so it doesn't reintroduce the freeze evaluate()'s own fix
          // just closed.
          const result: unknown[] = [];
          let entriesSinceYield = 0;
          for (const [name, n] of neurons) {
            const codeNet = interp.getCodeNet(name);
            const codeNetTest = codeNet ? interp.testCodeNet(name) : undefined;
            const netSearchHits = n.isNetSearch && n.netLocation ? interp.netSearch(n.netLocation) : undefined;
            result.push({
              name,
              value: n.value,
              definition: n.definition,
              isNetSearch: n.isNetSearch,
              netLocation: n.netLocation,
              isCodeNet: n.isCodeNet,
              code: n.code,
              connections: Array.from(n.connections.entries()),
              codeNet: codeNet ? { mode: codeNet.mode, arity: codeNet.arity, test: codeNetTest } : undefined,
              netSearchHits,
            });
            entriesSinceYield += n.connections.size;
            if (entriesSinceYield >= 200_000) {
              entriesSinceYield = 0;
              await new Promise<void>(resolve => setImmediate(resolve));
            }
          }
          server.sendJson(res, { neurons: result, printOutputs: parsed.printOutputs });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // GET /api/neurons?q=query — search neurons
    {
      match: (pathname, method) => pathname === '/api/neurons' && method === 'GET',
      handle: async ({ server, req, res }) => {
        const q = new URL(req.url ?? '/', 'http://localhost').searchParams.get('q') ?? '';
        const results = server.runner.getLLM().searchNeurons(q);
        server.sendJson(res, { results: results.slice(0, 50), total: results.length });
        return true;
      },
    },
    // POST /api/zip-loop/file — a file goes straight into the network.
    //
    // The body IS the file: raw bytes, whatever they are. A recording arrives
    // here as a recording rather than as a transcript of itself, which matters
    // because transcribing first throws away everything about it except the
    // words -- and the doorway turns it into bits either way.
    //
    // ?path= chooses where in the archive it lands (default input/), so the
    // same route takes a recording, an image, or anything else without
    // needing a variant per kind of file.
    // GET /api/tool-neurons -- the network's other outputs and inputs.
    //
    // Which neuron each terminal and desktop tool is, which pair of neurons
    // each plugin's results come back in on, and what has fired and been
    // called. Read-only: nothing here drives the network.
    {
      match: (pathname, method) => pathname === '/api/tool-neurons' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const layer = system.toolNeurons;
          if (!layer) {
            server.sendJson(res, { enabled: false, reason: process.env.NEUROCLAW_TOOL_NEURONS === '0' ? 'NEUROCLAW_TOOL_NEURONS=0' : 'not attached' });
            return true;
          }
          server.sendJson(res, {
            enabled: true,
            ...layer.layout(),
            // Every tool's score against the network as it stands -- read-only.
            decision: layer.decide(),
            waiting: layer.fired(),
            stats: layer.getStats(),
            recent: layer.history().slice(-20).map(call => ({
              tool: `${call.plugin}.${call.tool}`,
              origin: call.origin,
              ok: call.ok,
              error: call.error,
              at: call.endedAt,
            })),
          });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // GET /neurons — every neuron that stands for something, with its icon (interface/neurons-page.ts).
    {
      match: (pathname, method) => pathname === '/neurons' && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => {
        try {
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const { neuronsPage } = await import('../neurons-page.js');
          const { writingNeuronsOf, writingNeuronsOn } = await import('../../models && skills/core/writing-neurons.js');
          const system = await getNeuroclawSystem(), engine = system.pipeline.getHyperEngine(), layout = system.toolNeurons?.layout();
          server.sendHtml(res, neuronsPage({
            on: writingNeuronsOn(), ids: engine ? writingNeuronsOf(engine) : null, inMesh: engine?.getNeuronCount() ?? 0,
            tools: layout?.tools ?? [], channels: layout?.channels ?? [],
          }));
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // GET /api/writing-neurons?text= — the neurons a text goes through when a person says it, as places in WRITING_PIECES.
    // Nothing goes into the network.
    {
      match: (pathname, method) => pathname === '/api/writing-neurons' && method === 'GET',
      handle: async ({ server, res, url }) => {
        const { piecesOf, stepsOf, writingNeuronsOn, WRITING_PIECES } = await import('../../models && skills/core/writing-neurons.js');
        const { speakParts } = await import('../../models && skills/core/mesh-code.js');
        const code = speakParts('hear', (url.searchParams.get('text') ?? '').slice(0, 200));
        server.sendJson(res, { on: writingNeuronsOn(), count: WRITING_PIECES.length, code, pieces: piecesOf(code), steps: stepsOf(piecesOf(code)), bits: Buffer.byteLength(code) * 8 });
        return true;
      },
    },
  ],
  start: () => undefined,
};
