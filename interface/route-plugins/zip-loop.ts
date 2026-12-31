/** Plugin "zip-loop-routes". The Zip Loop: a file in, a file out. */
import path from 'node:path';
import { FILE, codeTree, meshCodeOn, runMeshCode, treeCode } from '../../models && skills/core/mesh-code.js';
import { builtInPromptingSkills } from '../../models && skills/core/prompting-skills.js';
import { listInstalled } from '../../models && skills/core/prompting-skill-store.js';
import { type NetworkStateSnapshot } from '../../models && skills/core/onebrain.js';
import type { ServerPlugin } from '../server-plugins.js';

export const zipLoopRoutes: ServerPlugin = {
  id: 'zip-loop-routes',
  description: 'The Zip Loop: a file in, a file out.',
  order: 216,
  routes: [
    {
      match: (pathname, method) => pathname === '/api/zip-loop/file' && method === 'POST',
      handle: async ({ server, req, res, url: parsedUrl }) => {
        // "zip loop no file size limit" -- no ceiling here either. Used to
        // match the transcription route's 25MB cap; removed so a large
        // recording or any other real file goes through the doorway whole.
        const chunks: Buffer[] = [];
        await new Promise<void>((resolve) => {
          req.on('data', (chunk: Buffer) => { chunks.push(chunk); });
          req.on('end', () => resolve());
          req.on('error', () => resolve());
        });
        const bytes = Buffer.concat(chunks);
        if (bytes.length === 0) {
          server.sendJson(res, { error: 'The body was empty — there is no file to send in.' }, 400);
          return true;
        }

        const { ZIP_FOLDERS } = await import('../../models && skills/core/zip-halt.js');
        const requested = parsedUrl.searchParams.get("path") ?? "";
        // Contained to the archive: a path that climbs out of it is not a file
        // in this tree, whatever it is.
        const safe = requested.replace(/\\/g, '/').replace(/(^|\/)\.\.(?=\/|$)/g, '').replace(/^\/+/, '');
        const filePath = safe || `${ZIP_FOLDERS.prompt}file-${Date.now()}`;

        server.sendJson(res, {
          ok: true,
          path: filePath,
          bytes: bytes.length,
          // Handed back ready to send: the caller posts this to
          // /api/zip-loop/run as `binary`, or keeps it for a later run.
          binary: { [filePath]: bytes.toString('base64') },
        });
        return true;
      },
    },
    // POST /api/zip-loop/run — send files in through two neurons and read
    // what comes back, until the network stops ITSELF.
    //
    // What travels is Bun command code (core/mesh-code.ts treeCode; owner,
    // 2026-12-30: everything goes through the Bun loop): hear(`..`) for the
    // prompt, rules(`..`) for skills, file({..}) for every other file, text or
    // not. The answer is say(`..`) and file({..}). `reason` is then "ended",
    // "not-code" (what it sent was no command) or "limit". The archive below is
    // for the Zip Loop runtime (NEUROCLAW_ZIP_LOOP=on).
    //
    // The architecture is all-to-all, so there is no last layer to fall out
    // of: signal goes in and keeps bouncing. Nothing here decides when the
    // work is done. The network says so, by writing a stop call into the
    // plugins/ folder of the archive it is emitting -- and that only counts
    // once it has also gone quiet, because writing "stop" and continuing to
    // type is not finishing.
    //
    // Two honest limits, reported rather than hidden. The ceiling is a
    // termination guarantee, not a halt condition: a network that has not been
    // TRAINED to emit the stop call will hit it every time, and the response
    // says "ceiling" and complete:false so nobody mistakes a cut-off run for a
    // finished one. And every bit is one full settle() of the mesh, so this is
    // slow by construction -- a few hundred ticks, not a few hundred thousand.
    {
      match: (pathname, method) => pathname === '/api/zip-loop/run' && method === 'POST',
      handle: async ({ server, req, res }) => {
        try {
          // No ceiling: "zip loop no file size limit" -- a real file (already
          // base64-encoded by POST /api/zip-loop/file, or a packed archive)
          // is exactly what this body carries, and parseBody()'s ordinary 1MB
          // default exists for small config/command payloads, not this.
          const body = await server.parseBody(req, Number.POSITIVE_INFINITY) as
            {
              files?: Record<string, string>;
              binary?: Record<string, string>;
              archive?: string;
              prompt?: string;
              promptingSkills?: string[];
              plugins?: string[];
              includeHistory?: boolean;
              resume?: boolean;
              /**
               * Which conversation this run belongs to. With it, the stop freezes
               * that conversation's neuron activity (short-term context) and
               * `resume` thaws it, leaving the learned network alone. Without it,
               * `resume` restores the last whole snapshot, as before.
               */
              threadId?: string;
              quietTicks?: number;
              maxTicks?: number;
            } | null;

          const { packZip, unpackZip, ZIP_FOLDERS, STOP_CALL, NETWORK_STATE_FILE, STOP_REPORT_FILE } =
            await import('../../models && skills/core/zip-halt.js');

          // Three ways to say what goes in, because the whole point of an
          // archive doorway is that complicated things fit through it: a plain
          // prompt (dropped into input/ for you), an explicit tree of folders
          // and files, or an already-packed archive as base64 -- which is how
          // real files and folders from a disk get here without being retyped
          // as JSON.
          const files: Record<string, string> = {};
          if (typeof body?.prompt === 'string' && body.prompt.trim()) {
            files[`${ZIP_FOLDERS.prompt}prompt.txt`] = body.prompt;
          }
          for (const [path, content] of Object.entries(body?.files ?? {})) {
            if (typeof content === 'string') files[path] = content;
          }
          // Files that are not text go straight in as files. A recording does not
          // have to become a transcript before the network is allowed to see it
          // -- everything becomes bits at the doorway regardless, and turning
          // audio into words first throws away everything except the words.
          const binary: Record<string, string> = {};
          for (const [filePath, encoded] of Object.entries(body?.binary ?? {})) {
            if (typeof encoded === 'string') binary[filePath] = encoded;
          }

          if (typeof body?.archive === 'string' && body.archive) {
            const unpacked = unpackZip(new Uint8Array(Buffer.from(body.archive, 'base64')));
            if (!unpacked) {
              server.sendJson(res, { error: 'That archive could not be read. Send base64 of a packed zip tree.' }, 400);
              return true;
            }
            Object.assign(files, unpacked.files);
            Object.assign(binary, unpacked.binary ?? {});
          }

          // memory/ is chat history from OTHER conversations -- the network's past
          // across sessions, handed to it through the same doorway as everything
          // else. Opt-in, because a run that did not ask to be given its history
          // should not silently be sending it through the mesh.
          if (body?.includeHistory) {
            const threads = server.chatHistory.listThreads().slice(0, 10);
            for (const thread of threads) {
              const transcript = thread.messages
                .map(m => `${m.role}: ${m.content}`)
                .join('\n');
              files[`${ZIP_FOLDERS.memory}${thread.id}.txt`] = transcript;
            }
          }

          const { getNeuroclawSystem } = await import('../../src/index.js');
          const system = await getNeuroclawSystem();

          // A selected prompting skill goes IN THE ARCHIVE, in its own folder --
          // not spliced into the prompt, where guidance about how to go about
          // something would be indistinguishable from what was actually asked.
          //
          // This is not a net skill and there is no folder for one: a net skill
          // is neurons wired into the mesh, part of the network rather than
          // something handed to it.
          if (Array.isArray(body?.promptingSkills) && body.promptingSkills.length > 0) {
            const { builtInPromptingSkills } = await import('../../models && skills/core/prompting-skills.js');
            const wanted = new Set(body.promptingSkills.map(String));
            // Installed skills first: installing one is how someone replaces a
            // built-in, so the installed version has to win the name.
            const installed = listInstalled();
            const installedNames = new Set(installed.map(skill => skill.name));
            const available = [...installed, ...builtInPromptingSkills().filter(skill => !installedNames.has(skill.name))];
            for (const skill of available) {
              if (!wanted.has(skill.name)) continue;
              // One folder per skill, holding the skill itself -- the same shape
              // a plug-in folder has, so anything reading the archive can walk
              // both the same way.
              files[`${ZIP_FOLDERS.promptingSkills}${skill.name}/SKILL.json`] = JSON.stringify(skill, null, 2);
            }
          }

          // Plug-ins: one folder each, carrying what that plug-in says it can do.
          // A plug-in is a capability with instructions, so what goes in is the
          // instructions -- not a name the network has to already know.
          if (Array.isArray(body?.plugins) && body.plugins.length > 0) {
            const wanted = new Set(body.plugins.map(String));
            for (const definition of system.pluginRegistry.listPlugins()) {
              if (!wanted.has(definition.id)) continue;
              files[`${ZIP_FOLDERS.plugins}${definition.id}/PLUGIN.json`] = JSON.stringify(
                {
                  id: definition.id,
                  name: definition.name,
                  type: definition.type,
                  capabilities: definition.capabilities ?? [],
                },
                null,
                2,
              );
            }
          }

          // The pipeline builds its mesh and engine lazily on first run, and in a
          // default deployment nothing had run it -- so this endpoint answered
          // "the network has not run yet" forever. Building them is a thing a
          // caller can now simply ask for.
          system.pipeline.ensureReady();
          const engine = system.pipeline.getHyperEngine();
          if (!engine) {
            server.sendJson(res, {
              error: 'The network has not run yet, so it has no engine to stream through. Ask it something first.',
            }, 409);
            return true;
          }

          const { meshDoor, piecesOf, stepsOf, WritingDoor } = await import('../../models && skills/core/writing-neurons.js');
          const { runUntilStoppedAsync, runStopCommand, DEFAULT_HALT } = await import('../../models && skills/core/zip-halt.js');
          const zip = meshDoor(engine, system.llm.meshWriters);

          // Capped hard. One settle per bit means an unbounded ceiling here
          // would be a request that never returns.
          const maxTicks = Math.min(Math.max(1, Number(body?.maxTicks) || 512), 4096);
          const quietTicks = Math.min(Math.max(1, Number(body?.quietTicks) || DEFAULT_HALT.quietTicks), maxTicks);

          // Said up front, because it is the number that matters: every bit is
          // one settle() of the mesh, so the send alone costs bytesIn * 8 ticks
          // (one for each piece with NEUROCLAW_WRITING_NEURONS=on) before a single bit of output is read.
          const code = meshCodeOn() ? treeCode({ files, binary }) : null;
          const bytesIn = code === null ? packZip({ files, binary }).length : Buffer.byteLength(code);

          // Pick up where the last run stopped, if asked and if there is anything
          // to pick up. Skipped silently when there is no saved state -- a first
          // run has nothing to resume and that is not a failure.
          let resumed = false;
          const threadId = typeof body?.threadId === 'string' && body.threadId ? body.threadId : undefined;
          if (body?.resume) {
            if (threadId && system.threadContext.has(threadId)) {
              // This conversation's own frozen activity: only the neurons go back.
              resumed = (await system.thawThread(threadId)).thawed;
            } else {
              const saved = await server.readSavedNetworkState();
              if (saved) resumed = engine.restoreNetworkState(saved);
            }
          }

          const runCode = async (source: string) => {
            const run = await system.promptFeed.lock().run(() => runMeshCode(zip, source, { maxBytes: maxTicks, commands: [FILE, ...system.llm.meshCommands()] }));
            const networkState = engine.captureNetworkState();
            return {
              reason: run.end, complete: run.end === 'ended', sawStop: false, ticks: Buffer.byteLength(run.source), raw: Buffer.from(run.source),
              tree: codeTree(run.calls, run.text), code: run.source, networkState, stopReport: runStopCommand(networkState, undefined),
            };
          };
          const result = code === null
            ? { ...(await runUntilStoppedAsync(zip, { files, binary }, { quietTicks, maxTicks })), code: undefined }
            : await runCode(code);

          // The network's other outputs. Any terminal or desktop tool neuron that
          // fired during the run is a call, and its arguments are in the run's own
          // output archive (plugins/<plugin>/<tool>.json) -- the other side of the
          // same Zip Loop. Results go back in on each plugin's own input neurons,
          // queued behind the doorway lock, so this response does not wait for them.
          const toolCalls = system.toolNeurons ? await system.toolNeurons.step(result.tree) : [];

          // When it stops it saves the input of every neuron -- whatever the
          // reason it stopped. A run cut off at the ceiling has MORE worth
          // keeping than one that ended tidily, since its state is the only
          // record of how far it got. Written atomically, because the reason to
          // save state at all is to survive things ending badly.
          let savedNeurons = 0;
          if (result.networkState) {
            savedNeurons = await server.saveNetworkState(result.networkState);
            // The network said stop: freeze this conversation's activity so the
            // next turn can pick up exactly here.
            if (threadId) system.holdThreadActivity(threadId, result.networkState as NetworkStateSnapshot);
          }
          server.sendJson(res, {
            ok: true,
            bytesIn,
            sendTicks: zip instanceof WritingDoor ? (code === null ? bytesIn : stepsOf(piecesOf(code))) : bytesIn * 8,
            // What was actually in the archive. A caller that asked for two
            // prompting skills and a plug-in should be able to see that all
            // three went in, rather than inferring it from a byte count.
            contents: [...Object.keys(files), ...Object.keys(binary)].sort(),
            // What the network has to write to end its own run.
            stopCall: code === null ? STOP_CALL : null,
            reason: result.reason,
            complete: result.complete,
            sawStop: result.sawStop,
            ticks: result.ticks,
            bytesOut: result.raw.length,
            tree: result.tree,
            // The commands it wrote, as it wrote them. Missing on the Zip Loop runtime.
            code: result.code,
            // Where the state went, on disk and inside the archive.
            savedNeurons,
            stateFile: NETWORK_STATE_FILE,
            // What the stop command found when it looked at every neuron.
            stopReport: result.stopReport,
            stopReportFile: STOP_REPORT_FILE,
            resumed,
            toolCalls: toolCalls.map(call => ({
              tool: `${call.plugin}.${call.tool}`,
              ok: call.ok,
              error: call.error,
            })),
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
