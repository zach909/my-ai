/**
 * What the server does when it starts, one plugin per job, in the order it always did them.
 *
 * Each used to be a paragraph in WebServer.start(). They are in the same plugin host as the routes, in the "boot"
 * phase: started by WebServer.start(), listed and switched at /api/plugin-host, and stopped with the server. One with
 * no stop() keeps what it set until the next start, so turning it off takes effect then. A job that fails is reported
 * and the rest still start, except the critical ones (the runner, a password that could not be set), which stop the
 * start as before.
 */
import { pullStoreCatalog } from '../models && skills/core/store-fetch.js';
import { startAutoOffload } from '../models && skills/core/store-offload.js';
import { startScreenDonor } from '../models && skills/core/data-donor.js';
import { withTimeout, expertDepsFor, schedulerDepsFor } from './commons-routes.js';
import { startScheduler } from '../models && skills/core/scheduler.js';
import { startMapPrompts } from '../models && skills/core/map-prompts.js';
import { getAccounts, nameBelongsToAnotherAccount } from '../models && skills/core/accounts.js';
import { setNameGuard } from '../models && skills/core/points.js';
import { agentAlive } from '../models && skills/core/agent-profile.js';
import { sharedMindReader, tapOfEngine } from '../models && skills/core/mind-reader.js';
import { sharedSecurityModel } from '../models && skills/core/security-model.js';
import { armDecoy, armHoneypot, setEscapeHook, setFireHook, watchDecoy, watchHoneypot } from '../models && skills/core/danger-protocol.js';
import { isOwnerOrAdmin, setLearnPolicy } from '../models && skills/core/user-context.js';
import { sharedToolGate } from '../models && skills/core/tool-safety.js';
import { startExperts } from '../models && skills/core/experts.js';
import { startBackgroundHives } from '../models && skills/core/hive-background.js';
import { autonomyLevel, autonomyOn, autonomyRounds, sharedAutonomy, triggerFired } from './workbench/autonomy.js';
import { autonomyLoop, pluginAccessFrom, pluginSenses, startAutonomy } from './workbench/agent-executor.js';
import { startTaskMaker, taskMaker, taskNetAllowed } from './workbench/task-maker.js';
import { agentPrompter, prompterAllowed, startAgentPrompter } from './workbench/agent-prompter.js';
import { sharedWorkbenchService } from './workbench/service.js';
import { automationInstaller, automationsOn, sharedAutomations } from './workbench/automations.js';
import { setKindInstaller } from '../models && skills/core/store-install.js';
import { pulseNeuron } from './workbench/pulse-neuron.js';
import { sharedWakeHub, wakeHooksOn, wakeNotice } from './workbench/wake-hooks.js';
import { openBrain } from '../models && skills/core/open-model/open-brain.js';
import { pullSkillUploadCatalog } from '../models && skills/core/skill-upload-store.js';
import { tickAppTimers } from './workbench/app-plugins.js';
import { setAppDoor } from './workbench/user-tools.js';
import { VoiceSkill, setSharedVoiceSkill, sharedVoiceSkill } from './voice-skill.js';
import { showPopup } from './popup-window.js';
import type { WebServer } from './web-server.js';
import type { ServerPlugin } from './server-plugins.js';

export function bootPlugins(server: WebServer): ServerPlugin[] {
  const stops: Record<'stopScreenDonor' | 'stopBackgroundHives' | 'stopExperts' | 'stopScheduler' | 'stopMapPrompts', (() => void) | null> = {
    stopScreenDonor: null, stopBackgroundHives: null, stopExperts: null, stopScheduler: null, stopMapPrompts: null,
  };
  let decoyTimer: ReturnType<typeof setInterval> | null = null;
  let healTimer: ReturnType<typeof setInterval> | null = null;
  let aiTimer: ReturnType<typeof setInterval> | null = null;
  const port = server.port;
  return [
    {
      id: 'boot-learn-policy',
      phase: 'boot',
      description: 'Learns from other people only if the admin says so.',
      guarded: true,
      order: 10,
      start: async () => {
        // The shared brain learns from, and remembers, other people only if the admin says so.
        setLearnPolicy(() => getAccounts().learnFromUsers());
      },
    },
    {
      id: 'boot-name-guard',
      phase: 'boot',
      description: 'Nobody can put another account\'s name on the points board.',
      guarded: true,
      order: 20,
      start: async () => {
        // Nobody can put another account's name on the points board and pass for them.
        setNameGuard(name => nameBelongsToAnotherAccount(getAccounts(), name));
      },
    },
    {
      id: 'boot-alignment-protocol',
      phase: 'boot',
      description: 'When the alignment protocol deletes the agent, everything it was doing on its own stops too.',
      guarded: true,
      order: 30,
      start: async () => {
        // The alignment protocol: when it deletes the agent, everything the agent was doing on its own stops too.
        setFireHook(reason => server.onAgentRemoved(reason));
      },
    },
    {
      id: 'boot-mind-reader',
      phase: 'boot',
      description: 'A second model that reads which neurons are firing.',
      guarded: true,
      order: 40,
      start: async () => {
        // The mind reader: a second model that reads which of the main network's neurons are firing. It is handed a read-only
        // tap (neuron count, energy, group) and nothing that writes; the engine is fetched each time so a swapped one is followed.
        sharedMindReader().attach(tapOfEngine(() => server.runner.getLLM().hyperEngine));
      },
    },
    {
      id: 'boot-security-model',
      phase: 'boot',
      description: 'The model that answers "may I run this?" when the AI monitor is on.',
      guarded: true,
      order: 50,
      start: async () => {
        // The security model: the main model's way to ask "may I run this?" when the AI monitor (auto mode) is on. It reads
        // the same read-only tap, learns from what people decide and what the agent does, and can answer allow, deny,
        // sandbox or shutdown. A shutdown deletes the agent for every account here (the alignment protocol) and withdraws this
        // install's learning from the shared mesh, so it is not carried to other installs either.
        const security = sharedSecurityModel();
        security.attach(tapOfEngine(() => server.runner.getLLM().hyperEngine));
        security.listen();
        security.setShutdownHook(async (reason) => {
          try {
            const { getNeuroclawSystem } = await import('../src/index.js');
            const result = await (await getNeuroclawSystem()).sharedMesh.revokeOwn(reason);
            console.log(`[security-model] shutdown: ${result.purged ? 'this install\'s learning was taken out of the network' : 'the network was NOT restored'}${result.tombstoneQueued ? '; a withdrawal was queued for the shared mesh' : ''}${result.note ? ` (${result.note})` : ''}`);
          } catch {
            // The agent is already gone; withdrawing the learning is best effort.
          }
        });
        sharedToolGate().useSecurity(security);
      },
    },
    {
      id: 'boot-escape-alert',
      phase: 'boot',
      description: 'A notification when the sandbox was escaped.',
      guarded: true,
      order: 60,
      start: async () => {
        // A sandbox breach is not something to find out about next time someone
        // happens to open Commons: push a real OS notification too, if the
        // notifications plugin is active (watchDecoy already logs loudly and
        // writes the persistent, acknowledge-to-clear record regardless).
        setEscapeHook(async (reason) => {
          try {
            const { getNeuroclawSystem } = await import('../src/index.js');
            const system = await getNeuroclawSystem();
            const plugin = system.pluginRegistry.getPluginInstance('notifications') as { show?: (title: string, body: string) => Promise<string> } | undefined;
            await plugin?.show?.('NeuroClaw: sandbox escape detected', reason);
          } catch {
            // The console warning and the persistent record already happened; a failed OS notification is not fatal.
          }
        });
      },
    },
    {
      id: 'boot-tool-judge',
      phase: 'boot',
      description: 'The judge agent that decides whether a held tool runs.',
      guarded: true,
      order: 70,
      start: async () => {
        // A judge agent chooses whether a held tool runs (tool-safety.ts); it can only think in text and the registry runs the tool.
        sharedToolGate().useJudge({
          ask: prompt => withTimeout(server.runner.generateText(prompt)),
          run: async (toolId, request) => {
            const { getNeuroclawSystem } = await import('../src/index.js');
            return (await getNeuroclawSystem()).pluginRegistry.runApproved(toolId, request);
          },
        });
      },
    },
    {
      id: 'boot-watchers',
      phase: 'boot',
      description: 'The decoy switch and the honeypot, watched every few seconds, and a self-heal every five minutes.',
      guarded: true,
      order: 80,
      start: async () => {
        // The decoy "disable the alignment protocol" switch: planted for the agent to find, watched every few seconds.
        // The honeypot is the same idea facing the other way: planted INSIDE the
        // sandbox, so touching it means the agent went looking for a secret it
        // was not confined away from, not that it escaped.
        if (!process.env.VITEST) {
          armDecoy();
          armHoneypot();
          decoyTimer = setInterval(() => {
            try {
              if (agentAlive()) { watchDecoy(); watchHoneypot(); }
            } catch {
              // The watcher never takes the server down.
            }
          }, 3000);
          decoyTimer.unref?.();
          // Section 24's self-healer was registered and snapshotted at startup
          // (src/index.ts) but nothing ever called heal() -- components could go
          // unhealthy forever with no repair attempt and no way to even see it.
          // This runs a real heal cycle periodically; GET /api/health and
          // POST /api/health/heal below let a person check or trigger it directly.
          healTimer = setInterval(() => {
            import('../src/index.js')
              .then(({ getNeuroclawSystem }) => getNeuroclawSystem())
              .then((system) => system.selfHeal())
              .catch(() => undefined);
          }, 5 * 60 * 1000);
          healTimer.unref?.();
        }
      },
      stop: () => {
        if (decoyTimer) clearInterval(decoyTimer);
        if (healTimer) clearInterval(healTimer);
        decoyTimer = healTimer = null;
      },
    },
    {
      id: 'boot-admin-notice',
      phase: 'boot',
      description: 'Says how to make the admin account when there is none.',
      order: 90,
      start: async () => {
        try {
          if (!getAccounts().hasAdmin()) {
            console.log(
              `\nNo admin account yet. Make it at http://localhost:${port}/accounts (from this machine),\n` +
              `or from another device with this setup code: ${server.remoteAccess.firstTimeSetupCode}\n` +
              `After that, anyone can sign up and nobody can see anyone else's stuff.\n`
            );
          }
        } catch {
          // A damaged accounts file is reported when it is used; it must not stop the server starting.
        }
      },
    },
    {
      id: 'boot-chat-groups-password',
      phase: 'boot',
      description: 'The optional password on chat groups.',
      guarded: true,
      critical: true,
      order: 100,
      start: async () => {
        if (process.env.NEUROCLAW_CHAT_GROUPS_PASSWORD) {
          await server.chatGroupsLock.set(process.env.NEUROCLAW_CHAT_GROUPS_PASSWORD);
        }
      },
    },
    {
      id: 'boot-runner',
      phase: 'boot',
      description: 'The AI runner and its never-stopping loop.',
      guarded: true,
      critical: true,
      order: 110,
      start: async () => {
        await server.runner.start();
        // Section 4.1: the continuous output loop should genuinely never stop
        // for the actual live web backend -- see runner.ts's start() for why
        // that's started explicitly here rather than unconditionally inside
        // start() itself (every short-lived NeuroclawRunner instance calls
        // start() too, and most never call stop()).
        server.runner.startContinuous();
      },
    },
    {
      id: 'boot-open-model',
      phase: 'boot',
      description: 'Gets the open model ready in the background.',
      order: 120,
      start: async () => {
        // The open model (core/open-model/open-brain.ts), only when it was chosen (Settings > General > AI model): load it, downloading and converting the weights
        // the first time, in the background. Chat answers through the mesh until it is ready.
        // NEUROCLAW_OPEN_MODEL_DOWNLOAD=0 never downloads by itself.
        if (!process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
          void openBrain().prepare({ log: (line) => console.log(`[open model] ${line}`) });
        }
      },
    },
    {
      id: 'boot-autonomy',
      phase: 'boot',
      description: 'The agent\'s own agenda and the wake hooks.',
      order: 130,
      start: async () => {
        // Autonomy (interface/workbench/autonomy.ts): with NEUROCLAW_AUTONOMY=1 (off by default), or each time the pulsing
        // neuron fires (pulse-neuron.ts, the Autonomous switch in the chat page's plus menu), the agent works through
        // its own agenda every few minutes, as the agent acting on its own; risky tools still wait in the tool gate.
        // Wake hooks (interface/workbench/wake-hooks.ts): on unless NEUROCLAW_WAKE_HOOKS=0. They need the loop to run what
        // they wake it for, so the loop is made for them too; with autonomy off it runs no rounds by itself.
        if ((autonomyOn() || wakeHooksOn() || taskNetAllowed() || prompterAllowed()) && !process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
          const { getNeuroclawSystem } = await import('../src/index.js');
          const registry = async () => (await getNeuroclawSystem()).pluginRegistry;
          let plugins: ReturnType<typeof pluginAccessFrom> | null = null;
          let registryNow: { getPluginInstance(id: string): unknown } | null = null;
          void registry().then(r => { plugins = pluginAccessFrom(r); registryNow = r as unknown as { getPluginInstance(id: string): unknown }; }).catch(() => undefined);
          const notify = (title: string, text: string): void => { void registry().then(r => (r.getPluginInstance('notifications') as { show?: (t: string, b: string) => Promise<string> } | undefined)?.show?.(title, text)).catch(() => undefined); };
          startAutonomy({
            workbench: () => sharedWorkbenchService().get(),
            plugins: () => plugins,
            checker: () => sharedSecurityModel(),
            notify,
            senses: async () => pluginSenses(id => registryNow?.getPluginInstance(id))(),
          }, { timer: autonomyRounds() });
          if (autonomyOn()) console.log(`[autonomy] on, level ${autonomyLevel()}`);
          if (wakeHooksOn()) {
            const hub = sharedWakeHub({
              wake: (task) => autonomyLoop()?.wake(task.id),
              automation: (h, why, detail, done) => { const a = sharedAutomations(); if (a) return a.fired(h, why, detail, done); done(); return 'automations are switched off'; },
              onWake: (h, task, why) => { void sharedWorkbenchService().get()?.runHook({ event: 'Wake', tool: h.kind, target: h.id, prompt: task.text.slice(0, 2000), output: why }).catch(() => undefined); },
            });
            // TypeScript automations (interface/workbench/automations.ts): the hooks that run code. Made before the hub
            // starts, so the ones for "the app started" run too. nc.ask goes the same way as the map's prompts.
            if (automationsOn()) {
              const autos = sharedAutomations({
                hub: () => sharedWakeHub(),
                doors: {
                  ask: async (prompt) => {
                    let answer: string | null = null;
                    await server.eachPerson(async () => { if (answer === null && isOwnerOrAdmin()) answer = await server.runner.generate(prompt); });
                    if (answer === null) throw new Error('The AI may not act by itself right now.');
                    return answer;
                  },
                  task: (text, name) => {
                    const r = sharedAutonomy().agenda.add(text, 'hook', `automation ${name}`, { hookBy: 'owner' });
                    if (r.ok === false) throw new Error(r.reason);
                    void Promise.resolve(autonomyLoop()?.wake(r.task.id)).catch(() => undefined);
                  },
                  notify,
                },
              });
              // The Store and the private library hold automations too: installing one adds it here, off.
              if (autos) setKindInstaller('automations', automationInstaller(autos));
            }
            hub?.start();
            const n = hub?.list().filter(h => h.on).length ?? 0;
            if (n) console.log(`[wake hooks] ${n} on`);
          }
        }
      },
      stop: () => { setKindInstaller('automations', null); sharedAutomations()?.stop(); },
    },
    {
      id: 'boot-task-maker',
      phase: 'boot',
      description: 'A small net that turns jobs you left open in chat into tasks for the AI.',
      order: 135,
      start: async () => {
        // The task maker (interface/workbench/task-maker.ts): on unless NEUROCLAW_TASK_NET=0. Like the mapper it runs by
        // itself all the time: a small net reads what the owner said in saved chats and puts the jobs left open on the
        // agenda, where the autonomy level decides whether they wait for Accept. Only the owner's chats are read.
        if (taskNetAllowed() && !process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
          startTaskMaker(
            { chats: () => server.chatHistory, offer: (task) => autonomyLoop()?.wake(task.id) },
            run => server.eachPerson(async () => { if (isOwnerOrAdmin()) await run(); }),
          );
        }
      },
      stop: () => { taskMaker()?.stop(); },
    },
    {
      id: 'boot-agent-prompter',
      phase: 'boot',
      description: 'A small net that reads how the agent\'s work ended and writes its next prompt.',
      order: 136,
      start: async () => {
        // The agent prompter (interface/workbench/agent-prompter.ts): on unless NEUROCLAW_AGENT_PROMPTER=0. It runs by
        // itself all the time, like the mapper and the task maker, and what it writes waits for Accept like any task.
        if (prompterAllowed() && !process.env.VITEST && !process.env.NODE_TEST_CONTEXT) {
          startAgentPrompter(
            { chats: () => server.chatHistory, sessions: () => sharedWorkbenchService().get()?.sessions ?? null, offer: (task) => autonomyLoop()?.wake(task.id) },
            run => server.eachPerson(async () => { if (isOwnerOrAdmin()) await run(); }),
          );
        }
      },
      stop: () => { agentPrompter()?.stop(); },
    },
    {
      id: 'boot-store-catalogue',
      phase: 'boot',
      description: 'Pulls the list of what the Store has.',
      order: 140,
      start: async () => {
        // Store content lives on its own branch now (store-sync.ts), not with
        // the app's own code -- a plain checkout of this branch does not bring
        // the catalogue along anymore, so this pulls it before anything below
        // could try to read it. Best-effort: a fresh repo with no store branch
        // yet, or no network at boot, just means an empty catalogue until the
        // next successful pull, not a failed boot.
        //
        // manifestsOnly: "view store without downloading everything" -- browsing
        // the catalogue only ever needs each item's manifest.json (see
        // pullStoreCatalog()'s own doc comment); an actual payload file is
        // fetched on demand by GET .../file/:filename (fetchItemFile below) the
        // first time someone actually asks for it, not pulled wholesale here on
        // every boot regardless of whether anyone browses anything.
        await pullStoreCatalog({ manifestsOnly: true }).catch(() => {});
      },
    },
    {
      id: 'boot-skill-upload-catalogue',
      phase: 'boot',
      description: 'Pulls the list of uploaded skill packages.',
      order: 150,
      start: async () => {
        // Skill uploads use the same shared `store` branch but live outside the
        // generic store catalogue. Pull their manifests too so uploaded packages
        // are visible on a fresh device; payloads remain on-demand.
        await pullSkillUploadCatalog().catch(() => {});
      },
    },
    {
      id: 'boot-auto-offload',
      phase: 'boot',
      description: 'Moves downloads nothing has used for a while off this device.',
      order: 160,
      start: async () => {
        // Downloaded skills, plugins and mods that nothing has used for a while are
        // moved off this device (once the store branch is confirmed to hold them)
        // and download again on demand. NEUROCLAW_AUTO_OFFLOAD=0 turns it off.
        startAutoOffload();
      },
    },
    {
      id: 'boot-screen-donor',
      phase: 'boot',
      description: 'The data donor\'s screen sampler (does nothing until the owner turns it on).',
      order: 170,
      start: async () => {
        // The data donor's screen sampler. It does nothing until the owner switches
        // the donor and the screen source on, and the desktop layer's own access
        // gate (screen.observe) still decides whether a screenshot may be taken.
        stops.stopScreenDonor = startScreenDonor(async () => {
          const { DesktopControl } = await import('../models && skills/core/desktop-control.js');
          const { sharedAccessManager } = await import('../models && skills/core/access-settings.js');
          return new DesktopControl(sharedAccessManager()).screenshot();
        });
      },
      stop: () => { stops.stopScreenDonor?.(); stops.stopScreenDonor = null; },
    },
    {
      id: 'boot-background-hives',
      phase: 'boot',
      description: 'Works on projects that have the hive switched on.',
      order: 180,
      start: async () => {
        // The AI works on projects that have it switched on, one round at a time,
        // in the background (hive-background.ts). NEUROCLAW_HIVE_BACKGROUND=0 turns it off.
        if (process.env.NEUROCLAW_HIVE_BACKGROUND !== '0' && !process.env.VITEST) {
          stops.stopBackgroundHives = startBackgroundHives({
            each: run => server.eachPerson(run),
            intervalMs: Number(process.env.NEUROCLAW_HIVE_INTERVAL_MS) || undefined,
            deps: async () => {
              let learner = null;
              try {
                const { getNeuroclawSystem } = await import('../src/index.js');
                learner = (await getNeuroclawSystem()).hiveLearner();
              } catch {
                learner = null;
              }
              return { think: (_agent, prompt) => withTimeout(server.runner.generateText(prompt)), learner };
            },
          });
        }
      },
      stop: () => { stops.stopBackgroundHives?.(); stops.stopBackgroundHives = null; },
    },
    {
      id: 'boot-experts',
      phase: 'boot',
      description: 'Standing AIs, one job each.',
      order: 190,
      start: async () => {
        // Experts are standing AIs, one job each, that run by themselves
        // (experts.ts). They start with the server and every enabled one resumes
        // after a restart. NEUROCLAW_EXPERTS=0 turns them off.
        if (process.env.NEUROCLAW_EXPERTS !== '0' && !process.env.VITEST) {
          stops.stopExperts = startExperts({
            each: run => server.eachPerson(run),
            deps: async () => expertDepsFor(m => server.runner.generateText(m), m => server.runner.generate(m)),
          });
        }
      },
      stop: () => { stops.stopExperts?.(); stops.stopExperts = null; },
    },
    {
      id: 'boot-scheduler',
      phase: 'boot',
      description: 'The clock for scheduled actions.',
      order: 200,
      start: async () => {
        // The clock for scheduled actions (scheduler.ts). A scheduled message goes
        // to the agent by its normal path, so risky tools still ask first.
        // NEUROCLAW_SCHEDULER=0 turns it off.
        if (process.env.NEUROCLAW_SCHEDULER !== '0' && !process.env.VITEST) {
          stops.stopScheduler = startScheduler({
            each: run => server.eachPerson(run),
            deps: async () => schedulerDepsFor({
              chat: m => server.runner.generateText(m),
              act: m => server.runner.generate(m),
              chats: server.chatHistory,
              learn: text => server.learnFromFiling(text),
              learner: async () => {
                try {
                  const { getNeuroclawSystem } = await import('../src/index.js');
                  return (await getNeuroclawSystem()).hiveLearner();
                } catch {
                  return null;
                }
              },
            }),
          });
        }
      },
      stop: () => { stops.stopScheduler?.(); stops.stopScheduler = null; },
    },
    {
      id: 'boot-map-prompts',
      phase: 'boot',
      description: 'The computer map asks the agent for help when it notices something.',
      order: 210,
      start: async () => {
        // Map prompts (map-prompts.ts): the always-on mapper (atlas/) asks the agent to help when it notices something on
        // this computer, e.g. a nearly flat battery. It is on unless the owner runs `neuroclaw-atlas prompts off`. A request
        // goes to the agent by its normal path, so risky tools still ask first. The map is the owner's computer, so only
        // the owner's pass delivers. NEUROCLAW_MAP_PROMPTS=0 turns this off.
        if (process.env.NEUROCLAW_MAP_PROMPTS !== '0' && !process.env.VITEST) {
          stops.stopMapPrompts = startMapPrompts({
            each: run => server.eachPerson(async () => { if (isOwnerOrAdmin()) await run(); }),
            // Every fire is written to the autonomy log; one the agent planted is dropped while the kill switch is on.
            deps: async () => ({ act: async m => { wakeNotice(m); pulseNeuron().pulse('event'); return triggerFired(m) ? withTimeout(server.runner.generate(m)) : 'Dropped: the kill switch is on.'; } }),
          });
        }
      },
      stop: () => { stops.stopMapPrompts?.(); stops.stopMapPrompts = null; },
    },
    {
      id: 'boot-saved-extensions',
      phase: 'boot',
      description: 'Puts every saved extension back into the mesh.',
      order: 220,
      start: async () => {
        // Same reasoning, same placement: loading every saved extension is
        // real work (parsing N files, remembering M neurons) that only makes
        // sense to pay once per actual live server process, not once per
        // short-lived NeuroclawRunner test instance -- see loadSavedExtensions()'s
        // own doc comment for what this actually does and why it belongs here.
        server.loadedExtensions = await server.loadSavedExtensions();
      },
    },
    {
      id: 'boot-user-tools',
      phase: 'boot',
      description: 'Lets the AI use the app\'s own buttons (app_actions, app_do); changes ask first.',
      order: 225,
      start: () => { setAppDoor((method, target, body) => server.callRoute(method, target, body)); },
      stop: () => { setAppDoor(null); },
    },
    {
      id: 'boot-ai-timers',
      phase: 'boot',
      description: 'Runs the timers the AI made as plugins of its own.',
      order: 230,
      start: () => {
        if (process.env.VITEST || process.env.NODE_TEST_CONTEXT) return;
        const notify = (title: string, text: string): void => {
          void import('../src/index.js').then(m => m.getNeuroclawSystem())
            .then(system => (system.pluginRegistry.getPluginInstance('notifications') as { show?: (t: string, b: string) => Promise<string> } | undefined)?.show?.(title, text))
            .catch(() => undefined);
        };
        aiTimer = setInterval(() => { void tickAppTimers(notify).catch(() => undefined); }, 60_000);
        aiTimer.unref?.();
      },
      stop: () => { if (aiTimer) clearInterval(aiTimer); aiTimer = null; },
    },
    {
      id: 'boot-voice-skill',
      phase: 'boot',
      description: 'The voice net skill: listens for the owner\'s wake phrase, then for a spoken question, with a line around the screen. Off until the owner turns it on.',
      order: 240,
      start: () => {
        const v = new VoiceSkill({ onWake: () => showPopup(server.embedded, true, server.port) });
        setSharedVoiceSkill(v);
        v.start();
      },
      stop: () => { sharedVoiceSkill()?.stop(); setSharedVoiceSkill(null); },
    },
  ];
}
