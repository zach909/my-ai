/** Plugin "builder-routes". The extension builder: plan, train, merge, build, publish and list extensions. */
import path from 'node:path';
import { builderPage } from '../platform/builder-page.js';
import { publishAndSync } from '../../models && skills/core/store.js';
import { type SkillNeuron } from '../../models && skills/core/net-skill-graft.js';
import type { ServerPlugin } from '../server-plugins.js';

export const builderRoutes: ServerPlugin = {
  id: 'builder-routes',
  description: 'The extension builder: plan, train, merge, build, publish and list extensions.',
  order: 208,
  routes: [
    {
      match: (pathname, method) => (pathname === '/builder' || pathname === '/app/builder') && (method === 'GET' || method === 'HEAD'),
      handle: async ({ server, res }) => {
        server.sendHtml(res, builderPage());
        return true;
      },
    },
    // GET /api/netsearch-generate?q=query — Section 22 Net Search: unlike
    // /api/neurons' plain substring search, this semantically scores every
    // neuron against the query and generates a new neuron wired to the best
    // matches with similarity-weighted edges. LLM.netSearchGenerate() was
    // fully built (extension-builder/builder.js) but had no live caller.
    // Net search now lives in the extension builder: /api/builder/netsearch-generate
    // is its home; /api/netsearch-generate stays as an alias so nothing breaks.
    {
      match: (pathname, method) => (pathname === '/api/builder/netsearch-generate' || pathname === '/api/netsearch-generate') && method === 'GET',
      handle: async ({ server, req, res }) => {
        const q = new URL(req.url ?? '/', 'http://localhost').searchParams.get('q') ?? '';
        const result = server.runner.getLLM().netSearchGenerate(q);
        server.sendJson(res, { result });
        return true;
      },
    },
    // POST /api/train — train LLM on text
    {
      match: (pathname, method) => pathname === '/api/train' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { text?: string } | null;
          if (body?.text !== undefined && typeof body.text !== 'string') {
            server.sendJson(res, { error: 'text must be a string' }, 400);
            return true;
          }
          const text = body?.text ?? '';
          // learnText() (not trainOnText()): trainOnText() rebuilds the model
          // from only this one string, erasing every fact taught by an
          // earlier POST here. See NeuroclawTrainer.learnText() and
          // src/index.ts's learn().
          await server.runner.getLLM().learnText(text);
          const stats = server.runner.getLLM().getStats();
          server.sendJson(res, { ok: true, samplesProcessed: stats.samplesProcessed });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/extension/live-sync -- the Extension Builder building
    // directly into the network. The builder sends its project after each
    // edit; this brings the skill's region of the ONE live mesh in line with
    // it (updateNetSkill: new neurons grafted, edited ones re-placed, removed
    // ones detached, connections rewritten) and makes it routable. Nothing is
    // written to disk here -- Install (/api/extension/register) still saves
    // the project; this is what makes the network change as you build.
    {
      match: (pathname, method) => pathname === '/api/extension/live-sync' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { name?: string; neurons?: SkillNeuron[] } | null;
          const name = (body?.name ?? '').trim();
          if (!name) { server.sendJson(res, { ok: false, error: 'name is required' }, 400); return true; }
          const neurons = Array.isArray(body?.neurons) ? body!.neurons : [];
          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const engine = system.pipeline.ensureBrain();
          const { updateNetSkill } = await import('../../models && skills/core/net-skill-graft.js');
          const result = updateNetSkill(engine, name, neurons);
          server.registerSkillForRouting(system, name, neurons);
          server.sendJson(res, { ok: true, ...result });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/extension/register' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            {
              name?: string;
              /** Doorways beyond the Zip Loop this extension asks for: { inputs: [{name, kind}], outputs: [{name, kind}] }. */
              io?: unknown;
              neurons?: Array<{
                name?: string; value?: number; definition?: string;
                scripts?: Array<{ userSays?: string; response?: string }>;
              }>;
            } | null;
          const name = (body?.name ?? '').trim() || `extension_${Date.now()}`;
          const neurons = Array.isArray(body?.neurons) ? body.neurons : [];
          let doorways: { declared: number; skipped: Array<{ reason: string }> } | undefined;
          if (body?.io !== undefined) {
            const { getNeuroclawSystem } = await import('../../src/index.js');
            const system = await getNeuroclawSystem();
            const result = system.doorways.declareFromExtension(name, body.io);
            doorways = { declared: result.declared.length, skipped: result.skipped.map(s => ({ reason: s.reason })) };
          }

          const path = await import('node:path');
          const { promises: fs } = await import('node:fs');
          const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
          await fs.mkdir(dir, { recursive: true });
          const safe = name.replace(/[^a-zA-Z0-9_-]+/g, '_');
          const filename = `${safe}_${Date.now()}.ext.json`;
          await fs.writeFile(path.join(dir, filename), JSON.stringify(body?.io !== undefined ? { name, io: body.io, neurons } : { name, neurons }, null, 2), 'utf8');

          const { remembered, grafted } = await server.installSkillProject(name, neurons);

          // `grafted` is the part that makes this a NET skill: how many neurons
          // actually joined the running mesh and how many of the skill's own
          // connections came with them. Reported rather than assumed -- a graft
          // that silently did nothing would look exactly like one that worked.
          server.sendJson(res, { ok: true, savedAs: filename, neuronCount: neurons.length, remembered, grafted, ...(doorways ? { doorways } : {}) });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // POST /api/extension/train-pytorch — an ALTERNATIVE training backend to
    // ExtensionBuilder.train()'s hand-rolled JS delta rule
    // (HyperDimensionalEngine.trainDefinitions() in
    // "models && skills/core/onebrain.ts"): this one does genuine
    // torch.autograd/torch.optim gradient descent via a Python subprocess
    // (extension-builder/pytorch_trainer.py), against whatever `torch` is
    // installed in this machine's Python environment (`pip install torch`,
    // per the root requirements.txt) -- no PyTorch source is vendored here.
    //
    // Deliberately NOT wired into extension-builder/builder.js: that file is
    // loaded directly in the browser (see its own header comment) with no
    // build step, so it cannot spawn a subprocess -- only server code can.
    //
    // Deliberately OPTIONAL, never a hard requirement: nothing here adds
    // `torch` to any manifest, and the app's install/build/existing JS
    // training path work identically whether or not a Python/torch
    // environment happens to exist on this machine. If python3 or the torch
    // import is missing, this endpoint reports that plainly (still 200, with
    // ok:false) instead of throwing -- the UI is expected to fall back to
    // the regular Train button, never to block on this being present.
    {
      match: (pathname, method) => pathname === '/api/extension/train-pytorch' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            {
              neurons?: Array<{
                name?: string; definition?: string;
                scripts?: Array<{ userSays?: string; response?: string }>;
              }>;
              epochs?: number; learningRate?: number; tolerance?: number;
            } | null;
          const neurons = Array.isArray(body?.neurons) ? body.neurons : [];
          const dims = 16; // matches builder.js train()'s fixed dims

          const { embedText } = await import('../../models && skills/core/neuro-lang.js');
          // Same fixed, concept-agnostic "recall your definition" drive vector
          // materialize() uses for every @definishon contract (see
          // definitionTrigger() in neuro-lang.ts) -- not exported, so mirrored
          // here rather than adding an export just for this one caller.
          const definitionTrigger = new Array(dims).fill(0.7);

          type Sample = { readout: number; input: number[]; target: number[] };
          const samples: Sample[] = [];
          const readoutNames: string[] = [];
          for (const n of neurons) {
            if (!n.name) continue;
            const def = (n.definition ?? '').trim();
            const scripts = (n.scripts ?? []).filter(
              s => (s.userSays ?? '').trim() && (s.response ?? '').trim()
            );
            if (!def && scripts.length === 0) continue;
            const readout = readoutNames.length;
            readoutNames.push(n.name);
            if (def) {
              samples.push({ readout, input: definitionTrigger, target: embedText(def, dims) });
            }
            for (const s of scripts) {
              samples.push({
                readout,
                input: embedText(s.userSays!.trim(), dims),
                target: embedText(s.response!.trim(), dims),
              });
            }
          }

          if (samples.length === 0) {
            server.sendJson(res, {
              ok: true, backend: 'pytorch', converged: true, epochs: 0,
              satisfied: [], conflicts: [], trainedNeurons: [],
            });
            return true;
          }

          const spec = {
            dims,
            numReadouts: readoutNames.length,
            epochs: body?.epochs ?? 1000,
            learningRate: body?.learningRate ?? 0.05,
            tolerance: body?.tolerance ?? 1e-3,
            samples,
          };

          const path = await import('node:path');
          const scriptPath = path.resolve(process.cwd(), 'extension-builder', 'pytorch_trainer.py');
          // Reuses one already-warm subprocess (torch already imported) across
          // requests instead of spawning + re-importing torch every call --
          // see PyTorchTrainerWorker's doc comment.
          const pytorchResult = await server.pytorchWorker.send(scriptPath, spec);

          if (pytorchResult.ok === false) {
            server.sendJson(res, { ok: false, backend: 'pytorch', error: pytorchResult.error });
            return true;
          }

          // Group per-sample convergence back up to per-neuron, the same
          // "definition AND every script" all-or-nothing rule builder.js's
          // train() applies.
          const satisfiedReadouts = new Set<number>();
          const failedReadouts = new Set<number>();
          samples.forEach((s, i) => {
            if (pytorchResult.sampleConverged[i]) satisfiedReadouts.add(s.readout);
            else failedReadouts.add(s.readout);
          });
          const trainedNeurons = readoutNames.filter(
            (_, i) => satisfiedReadouts.has(i) && !failedReadouts.has(i)
          );

          server.sendJson(res, {
            ok: true,
            backend: 'pytorch',
            torchVersion: pytorchResult.torchVersion,
            converged: pytorchResult.converged,
            epochs: pytorchResult.epochsRun,
            satisfied: trainedNeurons,
            conflicts: [], // per-dimension independent readouts can't collide the way shared-mesh weights can
            trainedNeurons,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          server.sendJson(res, { ok: false, backend: 'pytorch', error: msg }, 500);
        }
        return true;
      },
    },
    // POST /api/extension/generate-coding-skills — execution-grounded
    // training: each instantiation of a fixed code template (JS/Python/
    // Shell arithmetic, NeuroLang @value) is ACTUALLY RUN, and its neuron
    // is trained on the real (code -> result) it produced -- the live,
    // /builder-reachable equivalent of extension-builder/train-coding-
    // skills.mjs's one-time build script (see that file's doc comment for
    // why each instantiation gets its own readout rather than sharing
    // one: a single per-readout linear+tanh transform can't fit many
    // distinct random mappings at once -- an earlier version of the
    // standalone script measured a real, reproducible 0% held-out
    // accuracy trying that). Deliberately scoped to languages this
    // server can already run without new hard dependencies (Node/Python/
    // Shell/NeuroLang) -- see that file's header for the same reasoning.
    {
      match: (pathname, method) => pathname === '/api/extension/generate-coding-skills' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { count?: number } | null;
          const perTemplate = Math.max(1, Math.min(50, body?.count ?? 5)); // capped -- this runs real subprocesses per instantiation

          const vm = await import('node:vm');
          const { spawnSync } = await import('node:child_process');
          const { NeuroLangInterpreter } = await import('../../models && skills/core/neuro-lang.js');
          const neuroLang = new NeuroLangInterpreter();
          const randInt = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));

          type Template = { name: string; lang: string; gen: () => string; run: (code: string) => Promise<string | null> };
          const templates: Template[] = [
            {
              name: 'skill_js_add', lang: 'javascript',
              gen: () => `${randInt(0, 50)} + ${randInt(0, 50)}`,
              run: async (code) => String(vm.runInContext(code, vm.createContext({}), { timeout: 1000 })),
            },
            {
              name: 'skill_python_mul', lang: 'python',
              gen: () => `print(${randInt(0, 15)} * ${randInt(0, 15)})`,
              run: async (code) => {
                const r = spawnSync('python3', ['-c', code], { timeout: 5000, encoding: 'utf8' });
                return r.error || r.status !== 0 ? null : r.stdout.trim();
              },
            },
            {
              name: 'skill_shell_sub', lang: 'shell',
              gen: () => `echo $(( ${randInt(10, 60)} - ${randInt(0, 10)} ))`,
              run: async (code) => {
                const r = spawnSync('bash', ['-c', code], { timeout: 5000, encoding: 'utf8' });
                return r.error || r.status !== 0 ? null : r.stdout.trim();
              },
            },
            {
              name: 'skill_neurolang_value', lang: 'neurolang',
              gen: () => `"n"@value="${(randInt(0, 100) / 100).toFixed(2)}"`,
              run: async (code) => {
                const result = await neuroLang.parse(code);
                const n = result.neurons.get('n');
                return n ? String(n.value) : null;
              },
            },
          ];

          const generated: Array<{ name: string; definition: string; scripts: Array<{ userSays: string; response: string }> }> = [];
          for (const t of templates) {
            for (let i = 0; i < perTemplate; i++) {
              const code = t.gen();
              const result = await t.run(code);
              if (result === null || result === undefined || result === '') continue; // this language's runtime isn't available here -- skip, don't fake it
              generated.push({
                name: `${t.name}_${generated.length}`,
                definition: code,
                scripts: [{ userSays: `What does \`${code}\` output?`, response: result }],
              });
            }
          }

          if (generated.length === 0) {
            server.sendJson(res, { ok: false, error: 'no language runtime (node/python3/bash) produced a result on this server' });
            return true;
          }

          const trainResult = await server.trainNeuronsViaPyTorch(generated, { epochs: 800 });
          if (trainResult.ok === false) {
            server.sendJson(res, { ok: false, error: trainResult.error });
            return true;
          }

          const trainedSet = new Set(trainResult.trainedNeurons);
          server.sendJson(res, {
            ok: true,
            neurons: generated.map(n => ({ ...n, trained: trainedSet.has(n.name) })),
            trainedCount: trainResult.trainedNeurons.length,
            totalCount: generated.length,
            epochs: trainResult.epochsRun,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          server.sendJson(res, { ok: false, error: msg }, 500);
        }
        return true;
      },
    },
    // POST /api/extension/merge-with-saved — real weight averaging
    // ("model soup") between the current /builder project and a
    // previously saved extension: both get trained fresh via PyTorch,
    // then for every neuron NAME present in both, the merged (W, b) row
    // is the genuine elementwise average of the two trained rows -- a
    // name in only one side carries over unchanged. The merged weights
    // are then fine-tuned for real on the union of both sides' samples
    // (not just assumed correct) before being reported back. Same
    // mechanism as extension-builder/merge-networks.mjs, live instead of
    // a one-time build step -- see that file's doc comment for why this
    // only makes sense for PyTorch-trained (@definishon/scripting)
    // neurons, never Code-to-Net's byte-chain ones (project source/config), which
    // have no trained weights to average in the first place.
    {
      match: (pathname, method) => pathname === '/api/extension/merge-with-saved' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            {
              neurons?: Array<{ name?: string; definition?: string; scripts?: Array<{ userSays?: string; response?: string }> }>;
              savedFile?: string;
            } | null;
          const currentNeurons = Array.isArray(body?.neurons) ? body.neurons : [];
          const savedFile = (body?.savedFile ?? '').trim();
          if (!savedFile || /[\\/]|\.\./.test(savedFile)) {
            server.sendJson(res, { ok: false, error: 'savedFile must be a bare filename (no path segments)' }, 400);
            return true;
          }

          const path = await import('node:path');
          const { promises: fs } = await import('node:fs');
          const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
          const savedPath = path.join(dir, savedFile);
          if (path.dirname(savedPath) !== dir) {
            server.sendJson(res, { ok: false, error: 'savedFile resolved outside the extensions directory' }, 400);
            return true;
          }
          let savedData: { neurons?: Array<{ name?: string; definition?: string; scripts?: Array<{ userSays?: string; response?: string }> }> };
          try {
            savedData = JSON.parse(await fs.readFile(savedPath, 'utf8'));
          } catch (err) {
            server.sendJson(res, { ok: false, error: `could not read "${savedFile}": ${err instanceof Error ? err.message : String(err)}` }, 404);
            return true;
          }
          const savedNeurons = Array.isArray(savedData.neurons) ? savedData.neurons : [];

          const [a, b] = await Promise.all([
            server.trainNeuronsViaPyTorch(currentNeurons, { epochs: 800 }),
            server.trainNeuronsViaPyTorch(savedNeurons, { epochs: 800 }),
          ]);
          if (a.ok === false) { server.sendJson(res, { ok: false, error: `current project: ${a.error}` }); return true; }
          if (b.ok === false) { server.sendJson(res, { ok: false, error: `"${savedFile}": ${b.error}` }); return true; }
          if (a.names.length === 0 && b.names.length === 0) {
            server.sendJson(res, { ok: false, error: 'neither side has any trainable (@definishon or scripted) neurons to merge' });
            return true;
          }

          // The actual merge: union of names, elementwise-averaged rows for
          // any name in both.
          const bIndexByName = new Map(b.names.map((n, i) => [n, i]));
          const mergedNames: string[] = [];
          const mergedW: number[][] = [];
          const mergedB: number[][] = [];
          let overlapCount = 0;
          for (let i = 0; i < a.names.length; i++) {
            const name = a.names[i];
            const bi = bIndexByName.get(name);
            if (bi === undefined) {
              mergedNames.push(name); mergedW.push(a.W[i]); mergedB.push(a.b[i]);
            } else {
              overlapCount++;
              mergedNames.push(name);
              mergedW.push(a.W[i].map((v, d) => (v + b.W[bi][d]) / 2));
              mergedB.push(a.b[i].map((v, d) => (v + b.b[bi][d]) / 2));
              bIndexByName.delete(name);
            }
          }
          for (const [name, bi] of bIndexByName) {
            mergedNames.push(name); mergedW.push(b.W[bi]); mergedB.push(b.b[bi]);
          }

          const mergedIndexByName = new Map(mergedNames.map((n, i) => [n, i]));
          const remap = (samples: typeof a.samples, names: string[]) =>
            samples.map(s => ({ ...s, readout: mergedIndexByName.get(names[s.readout])! }));
          const unionSamples = [...remap(a.samples, a.names), ...remap(b.samples, b.names)];

          const pathMod = await import('node:path');
          const scriptPath = pathMod.resolve(process.cwd(), 'extension-builder', 'pytorch_trainer.py');
          const fineTune = await server.pytorchWorker.send(scriptPath, {
            dims: 16, numReadouts: mergedNames.length, epochs: 800, learningRate: 0.05, tolerance: 1e-3,
            samples: unionSamples, initW: mergedW, initB: mergedB,
          });

          const currentByName = new Map(currentNeurons.map(n => [n.name, n]));
          const savedByName = new Map(savedNeurons.map(n => [n.name, n]));
          const trainedSet = new Set(
            fineTune.ok
              ? mergedNames.filter((_, i) => fineTune.sampleConverged
                  .filter((_c, si) => unionSamples[si].readout === i)
                  .every(Boolean))
              : [],
          );
          const mergedNeurons = mergedNames.map(name => {
            const src = currentByName.get(name) ?? savedByName.get(name);
            return {
              name,
              definition: src?.definition ?? '',
              scripts: src?.scripts ?? [],
              trained: trainedSet.has(name),
            };
          });

          server.sendJson(res, {
            ok: true,
            neurons: mergedNeurons,
            totalCount: mergedNeurons.length,
            overlapCount,
            fineTuneOk: fineTune.ok,
            fineTuneError: fineTune.ok === false ? fineTune.error : undefined,
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          server.sendJson(res, { ok: false, error: msg }, 500);
        }
        return true;
      },
    },
    // POST /api/extension/plan-requirements — "here is what I need, make it true"
    //
    // The builder could always build a net skill once you knew which neurons
    // you wanted. This answers the question people actually start with: a list
    // of requirements. It plans a net skill by default -- that is the whole
    // point of the builder -- and reports separately which requirements would
    // be learned better from examples, so training a new network stays an
    // informed choice rather than something that happens to you.
    //
    // The plan is made AGAINST the main model, with the main model frozen. It
    // can see every neuron the main model already has, which is what lets it
    // say "you already have this" instead of rebuilding it, and the freeze is
    // verified rather than merely intended: a digest before, the same digest
    // after. Nothing here writes to the main model, and nothing here installs
    // anything -- the neurons join a mesh when someone installs the skill.
    {
      match: (pathname, method) => pathname === '/api/extension/plan-requirements' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as { requirements?: string[] | string } | null;
          const raw = body?.requirements;
          const requirements = Array.isArray(raw)
            ? raw
            : typeof raw === 'string'
              ? raw.split('\n')
              : [];
          const cleaned = requirements.map(r => String(r).trim()).filter(Boolean);
          if (cleaned.length === 0) {
            server.sendJson(res, { error: 'Give it at least one requirement — there is nothing to make true otherwise.' }, 400);
            return true;
          }

          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();
          const skillMesh = system.pluginRegistry.getSkillMesh?.();

          // One entry per neuron, so a change in neuron count changes the digest
          // too -- a freeze that only noticed renames would miss the failure that
          // actually matters, which is something quietly growing the main mesh.
          const view = {
            neuronNames: () => {
              const names: string[] = [];
              for (const expert of skillMesh?.listSkills() ?? []) {
                for (let i = 0; i < expert.neuronIds.length; i++) names.push(expert.name);
              }
              return names;
            },
          };

          const { planAgainstFrozenModel } = await import('../../models && skills/core/skill-freeze.js');
          const { plan, frozen, verified } = planAgainstFrozenModel(cleaned, view, {
            // The router knows about capabilities the mesh has no neuron named
            // for (a plugin that reads files is not a neuron called "read file"),
            // so it is consulted alongside the frozen model, not instead of it.
            //
            // Its raw score is a rank, not a confidence -- "8" means two matching
            // terms, and feeding that straight in meant nothing ever cleared the
            // planner's threshold, so the plan cheerfully proposed rebuilding
            // capabilities this machine plainly has. What crosses over is the
            // fraction of the requirement the plugin actually declares, on the
            // same 0-100 scale the frozen model reports.
            findExisting: task =>
              system.pluginRegistry
                .rankPlugins(task)
                .slice(0, 3)
                .map(r => ({
                  id: r.id,
                  score: r.inputTerms > 0 ? Math.min(100, Math.round((r.matched / r.inputTerms) * 100)) : 0,
                  reason: r.reason,
                }))
                .filter(r => r.score >= 50),
          });

          server.sendJson(res, {
            ok: true,
            plan,
            neuroLang: plan.neuroLang,
            frozen: { neuronCount: frozen.neuronCount, digest: frozen.digest, frozenAt: frozen.frozenAt },
            mainModelUnchanged: verified,
          });
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    // POST /api/extension/build — build a real extension from NeuroLang and save it
    // POST /api/extension/publish — build a net skill and put it in the store.
    //
    // The Extension Builder builds net skills, and until now its output went to
    // extension-builder/extensions/ and stopped there. So the chain the whole
    // system is built around -- builder makes a net skill, it is published,
    // someone installs it, its neurons join the shared all-to-all mesh -- was
    // broken at the very first link. Anything built here was invisible to
    // everyone else.
    //
    // Publishing is open, like every other publish. It does NOT install: the
    // person on the other machine still chooses, and their install is what
    // wires the neurons into their network.
    {
      match: (pathname, method) => pathname === '/api/extension/publish' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            { name?: string; description?: string; code?: string; quantize?: boolean; bits?: number; author?: string } | null;
          const name = (body?.name ?? '').trim();
          if (!name) {
            server.sendJson(res, { error: 'A net skill needs a name to be published under.' }, 400);
            return true;
          }

          // The main model is frozen for the duration of the build. A skill is
          // built WITH the main model as part of the picture and cannot change
          // it, which is the training system's own rule (§8) applied to the
          // thing people do most often. The interesting failure is not a build
          // that crashes -- it is a build that quietly leaves the general
          // network different than it was, which nobody notices until the model
          // behaves differently and no history explains why. So it is checked,
          // not merely intended.
          const { getNeuroclawSystem: loadSystem } = await import('../../src/index.js');
          const system = await loadSystem();
          const skillMesh = system.pluginRegistry.getSkillMesh?.();
          const mainModel = {
            neuronNames: () => {
              const names: string[] = [];
              for (const expert of skillMesh?.listSkills() ?? []) {
                for (let i = 0; i < expert.neuronIds.length; i++) names.push(expert.name);
              }
              return names;
            },
          };
          const { freezeMainModel, assertMainModelUnchanged, MainModelChanged } =
            await import('../../models && skills/core/skill-freeze.js');
          const frozen = freezeMainModel(mainModel);

          const { ExtensionBuilder } = await import('../../extension-builder/builder.js');
          const builder = new ExtensionBuilder();
          const project = builder.createProject(name, body?.description ?? '');
          const parsed = await builder.parseNeuroLang(project.id, body?.code ?? '');
          if (!parsed.success) {
            // The builder's own errors, not a generic failure: someone fixing
            // their NeuroLang needs to know which line it disliked.
            server.sendJson(res, { errors: parsed.errors }, 400);
            return true;
          }

          const quantize = body?.quantize === true;
          const bits = body?.bits ?? 8;
          const compiled = quantize
            ? await builder.installWithQuantization(project.id, { bits })
            : builder.saveWithoutQuantization(project.id);

          const proj = builder.getProject(project.id);
          const neurons = proj
            ? Array.from(proj.neurons.values()).map(n => ({ name: n.name, value: n.value, definition: n.definition }))
            : [];
          if (neurons.length === 0) {
            server.sendJson(res, { error: 'That built nothing — a net skill with no neurons has nothing to join a network with.' }, 400);
            return true;
          }

          // Both artifacts, for the same reason skill-agent publishes both: the
          // compiled form is what installs, and the source form is what someone
          // reads before deciding to.
          const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || `skill-${Date.now()}`;
          const { publishAndSync } = await import('../../models && skills/core/store.js');
          const { item, sync } = await publishAndSync({
            kind: 'skills',
            name: slug,
            title: name,
            description:
              (body?.description ?? '').trim() ||
              `A net skill built in the Extension Builder: ${neurons.length} neuron${neurons.length === 1 ? '' : 's'}.`,
            author: typeof body?.author === 'string' && body.author.trim() ? body.author.trim() : 'extension-builder',
            files: [
              { filename: `${slug}.skill.json`, content: compiled ?? JSON.stringify({ neurons }) },
              { filename: `${slug}.source.json`, content: JSON.stringify({ neurons, code: body?.code ?? '' }, null, 2) },
            ],
          });

          // Verified after the build, before anyone is told it succeeded: the
          // skill's neurons join a mesh when someone INSTALLS it, never here.
          try {
            assertMainModelUnchanged(frozen, mainModel);
          } catch (err) {
            if (err instanceof MainModelChanged) {
              server.sendJson(res, { error: err.message, published: true, item, mainModelUnchanged: false }, 409);
              return true;
            }
            throw err;
          }

          server.sendJson(res, {
            ok: true,
            item,
            sync,
            neurons: neurons.length,
            quantized: quantize,
            frozenMainModel: { neuronCount: frozen.neuronCount, digest: frozen.digest },
            mainModelUnchanged: true,
          }, 201);
        } catch (err) {
          server.sendJson(res, { error: err instanceof Error ? err.message : String(err) }, 500);
        }
        return true;
      },
    },
    {
      match: (pathname, method) => pathname === '/api/extension/build' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          const body = await server.parseBody(req) as
            { name?: string; description?: string; code?: string; quantize?: boolean; bits?: number } | null;
          const name = (body?.name ?? '').trim() || `extension_${Date.now()}`;
          const code = body?.code ?? '';
          const { ExtensionBuilder } = await import('../../extension-builder/builder.js');
          const builder = new ExtensionBuilder();
          const project = builder.createProject(name, body?.description ?? '');
          const parsed = await builder.parseNeuroLang(project.id, code);
          if (!parsed.success) {
            server.sendJson(res, { errors: parsed.errors }, 400);
            return true;
          }
          if (body?.bits !== undefined && (typeof body.bits !== 'number' || !Number.isFinite(body.bits))) {
            server.sendJson(res, { error: 'bits must be a finite number' }, 400);
            return true;
          }
          const quantize = body?.quantize === true;
          const bits = body?.bits ?? 8;
          const json = quantize
            ? await builder.installWithQuantization(project.id, { bits })
            : builder.saveWithoutQuantization(project.id);

          const path = await import('node:path');
          const { promises: fs } = await import('node:fs');
          const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
          await fs.mkdir(dir, { recursive: true });
          const safe = name.replace(/[^a-zA-Z0-9_-]+/g, '_');
          const filename = `${safe}_${Date.now()}.ext.json`;
          await fs.writeFile(path.join(dir, filename), json ?? '{}', 'utf8');

          const proj = builder.getProject(project.id);
          const neurons = proj
            ? Array.from(proj.neurons.values()).map(n => ({ name: n.name, value: n.value, definition: n.definition }))
            : [];
          server.sendJson(res, {
            ok: true, name, savedAs: filename, quantized: quantize,
            bits: quantize ? bits : null, stats: builder.getStats(project.id), neurons,
          });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
    // GET /api/extension/list — list the extensions saved on disk
    {
      match: (pathname, method) => pathname === '/api/extension/list' && method === 'GET',
      handle: async ({ server, res }) => {
        try {
          const path = await import('node:path');
          const { promises: fs } = await import('node:fs');
          const dir = path.resolve(process.cwd(), 'extension-builder', 'extensions');
          let files: string[] = [];
          try { files = (await fs.readdir(dir)).filter(f => f.endsWith('.ext.json')); } catch { files = []; }
          const extensions: Array<{ file: string; name: string; neurons: number; quantized?: boolean; bits?: number | null }> = [];
          for (const f of files) {
            try {
              const data = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'));
              extensions.push({
                file: f, name: data.project?.name ?? f,
                neurons: Array.isArray(data.neurons) ? data.neurons.length : 0,
                quantized: data.quantized === true, bits: data.bits ?? null,
              });
            } catch { extensions.push({ file: f, name: f, neurons: 0 }); }
          }
          server.sendJson(res, { extensions, total: extensions.length });
        } catch (err) {
          server.sendError(res, err);
        }
        return true;
      },
    },
  ],
  start: () => undefined,
};
