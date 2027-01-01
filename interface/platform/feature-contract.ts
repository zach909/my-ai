/**
 * The feature contract: every shared feature, what implements it, what it needs
 * from the platform, where it works, and which tests cover it.
 *
 * Support per platform is DERIVED, not typed in. A feature lists the platform
 * capabilities it needs (`needs`: alternatives, each a set that must all hold)
 * and `featureSupport()` combines that with the adapter table in adapters.ts.
 * So a platform cannot be claimed to support chat without a way to reach an
 * engine, and the parity matrix in docs/PLATFORMS.md is generated from this
 * file (scripts/release/parity-matrix.mjs) and checked by a test.
 *
 * `verifyContract()` checks the parts that can be checked from the file system:
 * that implementation files exist, that each route is actually handled in the
 * server source, and that each named test file exists. A feature that points at
 * something that is not there fails the build.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { ADAPTERS, PLATFORM_IDS, type CapabilityId, type PlatformId, type Support } from './adapters.js';

export interface FeatureTest {
  file: string;
  /** vitest: the repo's existing suite (needs its dev dependencies installed). node-test: runs with plain `node --test`. */
  runner: 'vitest' | 'node-test';
}

export interface Feature {
  id: string;
  title: string;
  description: string;
  /** Files that implement it, relative to the repo root. */
  implementation: string[];
  /** HTTP routes it is reached through (METHOD path). Each must appear in the server source. */
  routes: string[];
  /** Alternatives. The feature works where ANY one set is fully available. */
  needs: CapabilityId[][];
  tests: FeatureTest[];
  /** True when the feature contacts the network to do its job. */
  needsNetwork?: boolean;
  /** When set, the feature only exists on these platforms (it is not "unsupported" elsewhere, it is not applicable). */
  onlyOn?: PlatformId[];
}

const v = (file: string): FeatureTest => ({ file, runner: 'vitest' });
const n = (file: string): FeatureTest => ({ file, runner: 'node-test' });

/** An engine is reachable either on the device or at a server. */
const ENGINE: CapabilityId[][] = [['localEngine'], ['remoteEngine']];

export const FEATURES: Feature[] = [
  {
    id: 'chat', title: 'Chat', description: 'Talk to the agent; the open model writes the replies on Bun commands (text in, commands run by Bun), and the OneBrain mesh runs on every message. The bit-level Zip Loop is behind NEUROCLAW_ZIP_LOOP=on.',
    implementation: ['interface/web-server.ts', 'interface/route-plugins/chat.ts', 'interface/route-plugins/os-buttons.ts', 'interface/route-plugins/pages.ts', 'interface/route-plugins/status.ts', 'interface/chat-page.ts', 'interface/runner.ts', 'interface/visuals.ts', 'interface/prompt-buttons.ts', 'interface/response-bundle.ts', 'interface/message-bundle.ts', 'interface/response-edits.ts', 'interface/response-audio.ts', 'interface/response-formats.ts', 'interface/response-prediction.ts', 'interface/voice-orb.ts', 'interface/pill-page.ts', 'scripts/popup.mjs', 'models && skills/core/os-buttons.ts', 'models && skills/core/visual-apps.ts', 'models && skills/llm.js'],
    routes: ['POST /api/chat', 'POST /api/chat/messages', 'GET /ask/:id', 'GET /api/os-buttons', 'POST /api/chat/correct', 'POST /api/chat/bundle', 'POST /api/chat/bundle/review', 'POST /api/chat/bundle/prediction', 'POST /api/chat/bundle/message', 'POST /api/chat/commands', 'POST /api/chat/orb', 'POST /api/orb/zip', 'GET /pill', 'GET /api/status'],
    needs: ENGINE, tests: [v('test/core/zip-loop-send.test.ts'), n('test/platform/engine.test.mjs'), n('test/platform/visuals.test.mjs'), n('test/platform/prompt-buttons.test.mjs'), v('test/core/response-bundle.test.ts'), n('test/platform/message-zip.test.mjs'), v('test/core/response-edits.test.ts'), v('test/core/response-audio.test.ts'), v('test/core/response-formats.test.ts'), v('test/core/voice-orb.test.ts'), v('test/core/response-prediction.test.ts'), n('test/platform/os-buttons.test.mjs'), n('test/platform/visual-apps.test.mjs')],
  },
  {
    id: 'workbench', title: 'Coding-agent workbench', description: 'Agent modes (build, plan, general, explore) and Markdown sub-agents; slash commands; allow/ask/deny permission rules in layers; lifecycle hooks and formatters; checkpoints with undo, redo and rewind; sessions you can resume, fork, search and share; hierarchical instruction files and auto-memory; context compaction; sub-agents, teams and a shared task list; tool servers (stdio, http, sse); live diagnostics; per-agent routing to the project\'s own engines; offline mode; bundles; headless mode and a terminal interface. Nothing here is third-party code: protocols and parsers are written in this project.',
    implementation: ['interface/workbench/workbench.ts', 'interface/workbench/routes.ts', 'interface/workbench/service.ts', 'interface/workbench/cli.ts', 'interface/workbench/headless.ts', 'interface/workbench/tui.ts', 'interface/workbench/permissions.ts', 'interface/workbench/hooks.ts', 'interface/workbench/checkpoints.ts', 'interface/workbench/sessions.ts', 'interface/workbench/mcp.ts', 'interface/workbench/diagnostics.ts', 'interface/workbench/teams.ts', 'interface/workbench/gate-bridge.ts'],
    routes: ['GET /api/workbench/status', 'POST /api/workbench/run', 'GET /api/workbench/sessions', 'GET /api/workbench/checkpoints', 'POST /api/workbench/undo', 'POST /api/workbench/redo', 'POST /api/workbench/rewind', 'GET /api/workbench/usage', 'GET /api/workbench/mcp'],
    needs: ENGINE, tests: [n('test/platform/workbench-core.test.mjs'), n('test/platform/workbench-clients.test.mjs'), n('test/platform/workbench-turn.test.mjs')],
  },
  {
    id: 'agent-tools', title: 'Agent tool harness', description: 'The tools a big coding agent has, driven by the open model in a tool-call loop: read, write and edit files, list folders, glob and grep, run shell commands, web search (SearXNG) and fetch, a task list, remember and recall, sub-agents, any switched-on plugin, and tool-server tools. Every call goes through the workbench permission rules, hooks and checkpoints; risky ones wait for approval in the agent tool gate. Off by default: NEUROCLAW_AGENT_TOOLS=1 turns it on for workbench turns and chat (where plugins then stop grabbing ordinary messages).',
    implementation: ['interface/workbench/agent-tools.ts', 'interface/workbench/tool-loop.ts', 'interface/workbench/tool-protocol.ts', 'interface/workbench/agent-executor.ts', 'models && skills/core/open-model/chat-format.ts', 'models && skills/core/tool-safety.ts'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/agent-tools.test.mjs')],
  },
  {
    id: 'wake-hooks', title: 'Wake hooks', description: 'Hooks that wake the AI up by itself, right away, to do what the hook says: at a time, every few minutes, daily, by cron, when the app starts; when files change in a folder or a line shows up in a log; when a web address is called with its token (scripts, cron, phone shortcuts, CI); when a check command or a web page changes; when a program starts or stops, a USB device is plugged in, the computer goes online or offline, the charger is plugged or the battery runs low; when the owner comes back or says a phrase; when something the AI notices happens, one of its tasks finishes, or any harness hook event fires (tool use, messages, Stop, TaskDone). The hook\'s prompt goes on the agenda and the autonomy loop runs it at once, through the tool gate and the kill switch. The AI can set its own (wake_me), slower and capped, and its command, url and webhook hooks wait for the owner. Wake hooks tab on the chat page. On unless NEUROCLAW_WAKE_HOOKS=0; with none set, nothing happens.',
    implementation: ['interface/workbench/wake-hooks.ts', 'interface/workbench/hooks.ts', 'interface/workbench/autonomy.ts', 'interface/workbench/agent-executor.ts', 'interface/harness-ui.ts', 'interface/web-server.ts', 'interface/route-plugins/wake-hooks.ts', 'docs/WAKE_HOOKS.md'],
    routes: ['GET /api/wake-hooks', 'POST /api/wake-hooks', 'POST /api/wake/:id'],
    needs: ENGINE, tests: [n('test/platform/wake-hooks.test.mjs')],
  },
  {
    id: 'automations', title: 'TypeScript automations', description: 'Small TypeScript programs that run by themselves when something happens: each file says when (any of the 19 kinds of wake hook) and what, and runs its own code at once without waking the AI, which it can ask, give a job, or leave out. Written on the Automations tab of the chat page from four starters, or by the AI (make_automation). A file does nothing until the owner turns it on, and stops when its text changes. Runs in Bun (or Node) in its own process, one at a time, with a time limit, under the kill switch. NEUROCLAW_AUTOMATIONS=0 turns them off; with none turned on, nothing happens.',
    implementation: ['interface/workbench/automations.ts', 'interface/workbench/wake-hooks.ts', 'interface/route-plugins/automations.ts', 'interface/boot-plugins.ts', 'interface/harness-ui.ts', 'docs/AUTOMATIONS.md'],
    routes: ['GET /api/automations', 'POST /api/automations'],
    needs: ENGINE, tests: [n('test/platform/automations.test.mjs')],
  },
  {
    id: 'forever-guess', title: 'Forever guesser for commands', description: 'Before the AI runs a shell command it guesses whether the command ends by itself or runs forever (a server, a watcher, tail -f, an endless loop), from rules, the real runs on this machine and a small byte-trigram network that learns from every run. A command guessed to run forever is left running as a background job and the AI is told to keep going (job_output and job_stop read and stop it); one guessed to end that prints "listening on" or "ready" while still running is handed to the background too. A guess, not a proof (the halting problem): about 96% right on the commands it was checked on and 81% on a list it was never tuned on. Off by default: NEUROCLAW_FOREVER_GUESS=on.',
    implementation: ['models && skills/core/forever-guess.ts', 'models && skills/core/forever-guess-data.ts', 'interface/workbench/forever-jobs.ts', 'interface/workbench/agent-tools.ts', 'plugins/terminal.ts'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/forever-guess.test.mjs')],
  },
  {
    id: 'runtime-commands', title: 'Runtime and file commands', description: 'Thirteen commands for the AI, each with its own icon and its own neurons (one that runs it, a pair that hears what came back): load a program into memory, start the JavaScript engine, turn TypeScript into bytecode, manage memory, call the operating system, find modules; and open any file as raw bytes, show, move, scroll, search, switch between text, hex and binary, and overwrite and save. Writing, connecting and reading outside the workspace ask first, and no code or program given to them is run. Off by default: NEUROCLAW_RUNTIME_COMMANDS=on.',
    implementation: ['interface/workbench/runtime-tools.ts', 'plugins/runtime-commands.ts', 'models && skills/core/byte-view.ts', 'models && skills/core/program-file.ts', 'models && skills/core/runtime-engine.ts', 'models && skills/core/runtime-engine-host.ts', 'models && skills/core/tool-neurons.ts', 'docs/RUNTIME_COMMANDS.md'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/runtime-commands.test.mjs')],
  },
  {
    id: 'code-tools', title: 'Code tools for the AI', description: 'Five tools for working on code: find a function and show just it, see where a name is used, replace one function by its name, rename something in every file that uses it (one question, one undo), look for mistakes without running the code, and run the project\'s tests and say which failed. Changing files and running tests ask first. Off by default: NEUROCLAW_CODE_TOOLS=on, with NEUROCLAW_AGENT_TOOLS=1.',
    implementation: ['interface/workbench/code-tools.ts', 'interface/workbench/code-lookup.ts', 'interface/workbench/diagnostics.ts', 'docs/AGENT_TOOLS.md'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/code-tools.test.mjs')],
  },
  {
    id: 'command-loops', title: 'Command loops with a seed', description: 'Every command has a neuron of its own and a loop goes from one to the next: at each it asks yes or no, the first yes runs that command, and the loop goes on from there. Each loop has a seed (run1, run2 for run-command loops, zip1, zip2 for zip loops) in front of everything it hears and writes, and a cursor of its own, so several loops can work in one text file at once, taking turns. Fourteen document commands: up, down, left, right, top, bottom, find, write, write above, type, replace, delete, say, done. On the mesh every one of them and every built-in agent command has a neuron too (wired, not taught). Jobs in a file run on the own network by default; the loops on Kimi and in the mesh are off by default: NEUROCLAW_COMMAND_LOOPS=on.',
    implementation: ['models && skills/core/command-loop.ts', 'models && skills/core/open-model/loop-neurons.ts', 'models && skills/core/open-model/loop-neurons-data.ts', 'interface/workbench/loop-tools.ts', 'plugins/command-neurons.ts', 'docs/COMMAND_LOOPS.md'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/command-loop.test.mjs')],
  },
  {
    id: 'writing-neurons', title: 'A neuron for everything there is to write', description: 'The network hears and writes with a neuron for every letter, sign and command (261) and for every tool, not only one for 0 and one for 1. Every one has an icon of its own; /neurons shows them all, and which ones a text goes through. No tokenizer: single bytes and the commands of the code itself. The neurons are wired, not taught, so the network has nothing more to say with them yet. Off by default: NEUROCLAW_WRITING_NEURONS=on.',
    implementation: ['models && skills/core/writing-neurons.ts', 'models && skills/core/mesh-code.ts', 'interface/command-icons.ts', 'interface/neurons-page.ts', 'interface/route-plugins/neurons.ts', 'docs/BUN_LOOP.md'],
    routes: ['GET /neurons', 'GET /api/writing-neurons'],
    needs: ENGINE, tests: [n('test/platform/writing-neurons.test.mjs')],
  },
  {
    id: 'search-database', title: 'Search database at low Neurons', description: 'With the Neurons dial under 50 a question is searched for first in the wiki, your own topic notes and the replies that opened earlier chats. When the search is sure the answer is there in milliseconds, with where it came from, and the AI does not run; otherwise, or when you ask the same again, the AI answers. Hidden, locked and incognito chats are never read. Off: runner.search-database in /api/loop-plugins.',
    implementation: ['models && skills/core/search-database.ts', 'interface/runner-plugins.ts', 'interface/route-plugins/chat.ts'],
    routes: ['POST /api/chat', 'POST /api/loop-plugins'],
    needs: ENGINE, tests: [n('test/platform/search-database.test.mjs')],
  },
  {
    id: 'task-net', title: 'Tasks from what you say', description: 'The prompt optimizer as a small network that runs by itself in the background, like the always-on mapper. Once your chats are quiet it reads what you said, finds the jobs left open ("I still need to find out which bike to get"), writes each as a clear prompt and puts it on the AI\'s task list with Accept / Not now. Your answers teach it. At most 6 tasks a day and 3 waiting; incognito, hidden and locked chats are never read. On by default: the switch is in the quiet dot\'s panel, or NEUROCLAW_TASK_NET=0.',
    implementation: ['models && skills/core/task-net.ts', 'models && skills/core/task-net-data.ts', 'interface/workbench/task-maker.ts', 'interface/workbench/net-rounds.ts', 'interface/workbench/autonomy.ts', 'interface/harness-ui.ts', 'interface/boot-plugins.ts', 'interface/route-plugins/autonomy.ts'],
    routes: ['GET /api/autonomy', 'POST /api/autonomy'],
    needs: ENGINE, tests: [n('test/platform/task-net.test.mjs')],
  },
  {
    id: 'agent-prompter', title: 'Agent prompter', description: 'A small network that prompts the AI by itself, running in the background like the always-on mapper. It reads how the AI\'s own work ended (finished tasks, agent sessions, chat replies), and when something is left to do, went wrong or was never checked, it writes the next prompt and puts it on the AI\'s task list with Accept / Not now. Your answers teach it. At most 3 prompts in a row on one job, 6 a day and 3 waiting; incognito, hidden and locked chats are never read. On by default: the switch is in the quiet dot\'s panel, or NEUROCLAW_AGENT_PROMPTER=0.',
    implementation: ['models && skills/core/prompt-net.ts', 'models && skills/core/prompt-net-data.ts', 'interface/workbench/agent-prompter.ts', 'interface/workbench/net-rounds.ts', 'interface/workbench/autonomy.ts', 'interface/harness-ui.ts', 'interface/boot-plugins.ts', 'interface/route-plugins/autonomy.ts'],
    routes: ['GET /api/autonomy', 'POST /api/autonomy'],
    needs: ENGINE, tests: [n('test/platform/agent-prompter.test.mjs')],
  },
  {
    id: 'pulse-neuron', title: 'Pulsing neuron', description: 'Under Show more in the chat page\'s plus menu. A neuron that makes the AI act by itself: messages, events and its Pulse button add to its pulse, which fades all the time. Above 100 it fires and the AI does one round of its own work, with the usual level, daily cap and checks; otherwise it keeps what it has. After firing it drops to -50, has to get back to 0 and then over 100 again. Autonomous is off by default; off, the neuron is not there.',
    implementation: ['interface/workbench/pulse-neuron.ts', 'interface/chat-neuron.ts', 'interface/workbench/autonomy.ts', 'interface/chat-plus.ts', 'interface/route-plugins/autonomy.ts', 'interface/route-plugins/chat.ts', 'interface/boot-plugins.ts'],
    routes: ['GET /api/autonomy', 'POST /api/autonomy'],
    needs: ENGINE, tests: [n('test/platform/pulse-neuron.test.mjs')],
  },
  {
    id: 'agent-autonomy', title: 'Ideas, texting and autonomy', description: 'The harness beyond answering: KOS tools (apps, AI OS layers, Agent Bridge plans, read-only kos commands); texting (the AI reacts, replies to a message, sends more than one message); Ideas (three things you might say next, tap to use, thumbs feed the watcher); an agenda the AI keeps for itself with chained follow-up tasks; a small watcher network that scores what happens (and the calendar and unread mail) against what you want; invisible triggers planted in the always-on mapper; three levels (ask, auto check by the security model, full control); a stop switch; an audit log behind a quiet dot (Ctrl+Alt+L) with a daily digest; behaviour profiles (work, chill) by time or app; and snapshots that grow a recent memory into the open model\'s weights. Autonomy is off by default: NEUROCLAW_AUTONOMY=1.',
    implementation: ['interface/workbench/kos-tools.ts', 'interface/workbench/chat-tools.ts', 'interface/workbench/autonomy.ts', 'interface/workbench/dial-profiles.ts', 'interface/harness-ui.ts', 'interface/web-server.ts', 'interface/route-plugins/autonomy.ts', 'interface/route-plugins/chat.ts', 'interface/route-plugins/harness-tuning.ts', 'models && skills/core/open-model/open-brain.ts'],
    routes: ['POST /api/chat/ideas', 'GET /api/autonomy', 'POST /api/autonomy', 'GET /api/dials/profiles', 'POST /api/dials/profiles'],
    needs: ENGINE, tests: [n('test/platform/harness-autonomy.test.mjs'), n('test/platform/harness-ui.test.mjs')],
  },
  {
    id: 'agent-expand', title: 'Expandable harness, passwords, context cleaner, self-improvement', description: 'The AI makes its own tools (a template, one shell command, an https read, or a chain of existing tools; anything that runs a command or reads the web waits for Accept), colour skins (no blue, readable), SVG pictures (plain shapes only) and connectors (tool servers, after Accept). A password keeper, encrypted on this computer, makes strong passwords and types a login only into a window that names the site; the AI never sees a password, and any that turns up in a tool result is blanked out. A context cleaner takes repeats, thinking and old tool output out of what the model reads and folds old turns into a summary. Self-improvement runs a frozen suite of ten jobs and keeps a change to the agent\'s own guidance only when it passes more jobs on every seed; the improved agent proposes the next change. As part of the harness, every tool and plugin call\'s input and response go into the Zip Loop\'s plugins/ folder.',
    implementation: ['models && skills/core/tool-zip.ts', 'interface/workbench/extensions.ts', 'interface/workbench/passwords.ts', 'interface/workbench/context-cleaner.ts', 'interface/workbench/self-improve.ts', 'interface/workbench/harness-config.ts', 'interface/harness-ui.ts', 'interface/web-server.ts', 'interface/route-plugins/ai-extensions.ts', 'interface/route-plugins/harness-tuning.ts', 'interface/route-plugins/passwords.ts'],
    routes: ['GET /api/extensions', 'POST /api/extensions', 'GET /api/passwords', 'POST /api/passwords', 'GET /api/self-improve', 'POST /api/self-improve'],
    needs: ENGINE, tests: [n('test/platform/harness-expand.test.mjs'), n('test/platform/harness-ui.test.mjs')],
  },
  {
    id: 'sandbox-self-learn', title: 'Sandbox and self-learning plugins, skills and net skills', description: 'A sandbox where the AI runs commands and code without touching anything else: a fresh empty folder, the system read-only, no home folders, no network, its own processes, time, CPU, memory and file limits (bubblewrap when installed, otherwise Linux namespaces through unshare; it refuses to run when neither works). The AI writes its own plugins (small JavaScript modules with test cases), tests and fixes them in the sandbox until every case passes, and they always run there; failed uses become new cases and trigger a rewrite that is kept only if it passes them all. Prompting skills (guidance called up by words in a request) are scored on how tasks go, kept or switched off after a trial, and rewritten side by side when weak. Tasks that went well become examples that are taught to the open model as a net skill, installed only if held-out text gets better. Everything else learns the same way: any part registers a learnable value (the tool loop\'s step limit and the text of tools the AI made are built in), new values are tried side by side and kept only if tasks go better, and every tool and plugin learns which requests it works for. The harness learns its own guidance lines, tool notes, how much of a tool result it reads and whether the feature skills pick tools; each optional runner and brain loop step learns whether to run, from rated replies only (a thumbs up or down reaction). Off by default: NEUROCLAW_SANDBOX=on (the sandbox_run tool), NEUROCLAW_SELF_LEARN=on (learning).',
    implementation: ['interface/workbench/sandbox.ts', 'interface/workbench/self-learn.ts', 'interface/workbench/learnables.ts', 'interface/workbench/agent-executor.ts', 'interface/web-server.ts', 'interface/route-plugins/self-learn.ts'],
    routes: ['GET /api/self-learn', 'POST /api/self-learn'],
    needs: ENGINE, tests: [n('test/platform/sandbox-self-learn.test.mjs')],
  },
  {
    id: 'popup-voice', title: 'Popup search actions, database and voice net skill', description: 'The Ctrl+Alt+Space popup lists actions as you type: your own answers, NeuroClaw pages, installed apps, and searches of your chats, the wiki and the web. The database holds questions and answers you write and edit on /popup-database; it answers without the AI, only in the popup and when the Neurons dial is low. A small neural net learns your phrases ("hey assistant", "AI", "agent" or any other) from at least 3 recordings each and when it hears one a line goes around the screen, with no window; taught phrases then type their words, send them, or run actions, and the answer is spoken. A spoken question carries one look at the computer: a screenshot, the open windows and their words, commands running, and how the computer is doing (its own switch, on when voice is on). It writes only words it was taught. Off until turned on; no recordings are kept.',
    implementation: ['models && skills/core/popup-database.ts', 'models && skills/core/voice-net.ts', 'models && skills/core/voice-look.ts', 'interface/voice-skill.ts', 'interface/popup-actions.ts', 'interface/popup-window.ts', 'interface/popup-database-page.ts', 'interface/pill-page.ts', 'interface/route-plugins/popup.ts', 'interface/runner-plugins.ts', 'scripts/desktop-launcher.mjs'],
    routes: ['GET /popup-database', 'GET /api/popup/search', 'POST /api/popup/run', 'GET /api/popup/database', 'POST /api/popup/database', 'DELETE /api/popup/database', 'GET /api/voice-skill', 'POST /api/voice-skill', 'GET /api/voice-skill/picture', 'GET /api/voice-skill/level'],
    needs: ENGINE, tests: [n('test/platform/popup-voice.test.mjs')],
  },
  {
    id: 'voices', title: 'Text to voice net skill with a lot of voices', description: 'Reads text aloud in 46 built-in voices, any numbered voice, or voices you make with sliders on /voices. A small neural net learned how English spelling sounds; the voices are our own throat and mouth model, made on this computer with no recordings of anyone. It sounds like a machine and speaks English only. The chosen voice makes the sound file in a reply\'s zip and the voice orb, "say ..." in the Ctrl+Alt+Space popup says the words out loud, and two switches (off until turned on) read every reply aloud in the chat and in the popup.',
    implementation: ['models && skills/core/voice-box.ts', 'models && skills/core/reading-net.ts', 'models && skills/core/reading-words.ts', 'interface/voices.ts', 'interface/voices-page.ts', 'interface/route-plugins/voices.ts', 'interface/response-audio.ts', 'interface/popup-actions.ts', 'interface/pill-page.ts', 'interface/chat-page.ts', 'native/host/gtk.rs'],
    routes: ['GET /voices', 'GET /api/voices', 'POST /api/voices', 'POST /api/voices/say'],
    needs: ENGINE, tests: [n('test/platform/voices.test.mjs'), v('test/core/response-audio.test.ts')],
  },
  {
    id: 'chat-kit', title: 'Text chat basics', description: 'An emoji button and picker (also in the Ctrl+Alt+Space popup), reactions, reply with a quote, copy, edit and delete your own messages, dates between days, a thinking icon while it replies (the ring turning round a glowing sphere; also in the top bar icon, and one per Bun command in the terminal), read receipts, search, clickable links, a draft kept across reloads and pasting a picture to attach it.',
    implementation: ['interface/chat-kit.ts', 'interface/web-server.ts', 'interface/pill-page.ts', 'interface/thinking-icon.ts', 'interface/command-icons.ts', 'models && skills/core/shell-icons.ts', 'scripts/think-icon.mjs', 'scripts/think-icon-worker.mjs'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/chat-kit.test.mjs'), n('test/platform/think-icon.test.mjs')],
  },
  {
    id: 'send-while-working', title: 'Send while the AI works', description: 'The reply is shown live while it is written (the chat page and the popup). The message box stays open, and what you send while Kimi writes is read at once: the reply stops there and it goes on with your new message. While the AI does something that must not be cut off (a tool, a job in a file, several agents) your message is marked "Waiting its turn" and is read right after. A waiting message can still be edited or deleted. Also in the Ctrl+Alt+Space popup and the terminal chat.',
    implementation: ['interface/chat-page.ts', 'interface/pill-page.ts', 'interface/chat-terminal.ts', 'interface/uploads.ts', 'interface/route-plugins/chat-people.ts', 'models && skills/core/chat-stop.ts'],
    routes: ['GET /api/chat/live', 'POST /api/chat/hear'],
    needs: ENGINE, tests: [n('test/platform/send-while-working.test.mjs')],
  },
  {
    id: 'uploads', title: 'Attach a file or a folder', description: 'File and Folder buttons (and drag and drop) beside the message box. Each file goes up as raw bytes into the user\'s own data folder; the chat turn carries small text files whole and lists the rest by name and size.',
    implementation: ['interface/uploads.ts', 'interface/web-server.ts', 'interface/route-plugins/uploads.ts'],
    routes: ['POST /api/uploads'],
    needs: ENGINE, tests: [v('test/core/uploads.test.ts')],
  },
  {
    id: 'chat-context', title: '@ for context, + for tools', description: 'Typing @ in the message box (or pressing the @ button) lists files, wiki pages, earlier chats and messages to send along; typing + lists the tools, and the ones picked run on that message. Hidden and locked chats, files outside the workspace and key files are never offered or read.',
    implementation: ['interface/chat-context.ts', 'interface/chat-page.ts', 'interface/route-plugins/chat-context.ts', 'interface/runner-plugins.ts'],
    routes: ['GET /api/chat/context', 'GET /api/chat/tools'],
    needs: ENGINE, tests: [n('test/platform/chat-context.test.mjs')],
  },
  {
    id: 'sight', title: 'Sight (attached pictures, shared screen and camera)', description: 'The AI is told what an attached picture (JPEG, PNG or BMP), the shared screen and the shared camera show: Kimi K3.1 Pro\'s own eyes, run by this project\'s code, and a small net that turns what they see into words for the message. Off by default (NEUROCLAW_SIGHT=on, after open-model.mjs eyes has fetched the eyes).',
    implementation: ['models && skills/core/open-model/sight.ts', 'models && skills/core/open-model/sight-worker.ts', 'models && skills/core/open-model/sight-eyes.ts', 'models && skills/core/open-model/sight-words.ts', 'models && skills/core/open-model/sight-convert.ts', 'models && skills/core/format-jpeg.ts', 'interface/route-plugins/chat.ts', 'interface/runner-plugins.ts'],
    routes: ['POST /api/chat'],
    needs: ENGINE, tests: [n('test/platform/sight-eyes.test.mjs')],
  },
  {
    id: 'auto-route', title: 'Auto route (effort, where to answer, how much network)', description: 'For each message it picks how hard to try, whether to answer on this device or a bigger computer, and how many islands of the network run (parts that are wired to each other and to nothing else, found from the weights as 0/1). Instant answers fast; Optimize prompt tidies the message first.',
    implementation: ['models && skills/core/auto-route.ts', 'models && skills/core/weight-islands.ts', 'models && skills/core/prompt-optimizer.ts', 'models && skills/core/engine-chooser.ts', 'models && skills/core/engine-router.ts', 'interface/runner.ts'],
    routes: ['POST /api/chat'],
    needs: ENGINE, tests: [n('test/platform/auto-route.test.mjs'), v('test/core/engine-chooser.test.ts'), v('test/core/engine-router.test.ts')],
  },
  {
    id: 'coding-jobs', title: 'Coding jobs (write, explain, debug, technical)', description: 'Reads each message to see whether it is a coding job (write code, explain code, debug an error or a stack trace, or an engineering question) and how hard it looks. A hard job, debugging most of all, gets more of the effort dial (more checks, and at the top a second way tried and compared); a plain one is held at a steady setting. A dial set by hand, or instant, is never adjusted, and it does not change which engine answers. Counts and patterns only, no model and no outside code.',
    implementation: ['models && skills/core/coding-jobs.ts', 'models && skills/core/auto-route.ts', 'interface/web-server.ts', 'interface/route-plugins/chat.ts'],
    routes: ['POST /api/chat'],
    needs: ENGINE, tests: [n('test/platform/coding-jobs.test.mjs'), n('test/platform/auto-route.test.mjs')],
  },
  {
    id: 'tool-scripts', title: 'Tool scripts (a script that runs features and tools)', description: 'A short script, written as "script: ..." in chat, that calls features and tools with tools.call(name, request) instead of one call per message. It runs in a separate, locked-down process (Node\'s own permission model: no files, no programs, no environment, a hard time limit) that can only send plain-text tool requests back, and every request goes through the same approval gate as chat, one at a time: a risky tool is held for you and the script stops there. It fails closed where the runtime cannot start such a process. Node\'s permission model does not restrict the network, which is stated in the file rather than hidden.',
    implementation: ['models && skills/core/script-runner.ts', 'plugins/scripts.ts', 'plugins/index.ts', 'plugin_manager/registry.ts'],
    routes: [],
    needs: [['localEngine']], tests: [n('test/platform/tool-scripts.test.mjs')],
  },
  {
    id: 'chat-history', title: 'Chat history', description: 'Saved threads, search, pinning, export and import.',
    implementation: ['models && skills/core/chat-history-store.ts'],
    routes: ['GET /api/chat-history/threads', 'POST /api/chat-history/save', 'GET /api/chat-history/search', 'GET /api/chat-history/export', 'POST /api/chat-history/import'],
    needs: ENGINE, tests: [v('test/core/chat-history-pin.test.ts'), v('test/core/chat-archive.test.ts')],
  },
  {
    id: 'split-chat', title: 'Split one chat between several agents', description: 'Ask for it ("send two agents: one to ..., another to ...") or turn on Split: each part of the message goes to its own agent (researcher, coder, writer, checker, helper), 2 to 8 of them. They see the conversation, share notes, ask each other questions, can wait for each other\'s results, and their work is put together into one reply that names anything that did not get done.',
    implementation: ['models && skills/core/split-chat.ts', 'interface/workbench/split-turn.ts', 'models && skills/llm.js', 'interface/runner.ts', 'interface/web-server.ts', 'docs/SPLIT_CHAT.md'],
    routes: ['POST /api/chat', 'GET /api/hive-agents'],
    needs: ENGINE, tests: [n('test/platform/split-chat.test.mjs')],
  },
  {
    id: 'team-modes', title: 'Team modes (Subagents, Boost, Workflows, Swarm, Teamwork)', description: 'A picker on the chat page puts more work on a message in one of five ways: Subagents (helpers that start fresh, and a main AI that writes the answer), Boost (answer twice, settle which is right), Workflows (steps in order, yours or a ready-made set), Swarm (up to 8 small quick agents) and Teamwork (agents that read each other\'s work and improve their own). Off until picked, and it shows how long each one is likely to take on this computer. "/swarm ..." and the others work in any message box.',
    implementation: ['models && skills/core/team-modes.ts', 'models && skills/core/split-chat.ts', 'interface/workbench/split-turn.ts', 'interface/team-mode-picker.ts', 'interface/route-plugins/chat.ts', 'docs/TEAM_MODES.md'],
    routes: ['POST /api/chat', 'GET /api/run-clock', 'GET /api/hive-agents'],
    needs: ENGINE, tests: [n('test/platform/team-modes.test.mjs')],
  },
  {
    id: 'hive-tools', title: 'Hive mind tools (suggest a message, vote, submit)', description: 'A row on the chat page: each mind of the hive suggests a message you could send next, the minds vote on them (or on your own choices), and Submit sends the one that won or the one you picked. Nothing runs until you press a button, and nothing is sent until Submit. Also typed: /suggest, /vote and /submit.',
    implementation: ['models && skills/core/hive-tools.ts', 'interface/hive-tools-bar.ts', 'interface/route-plugins/hive-tools.ts', 'interface/chat-page.ts', 'docs/HIVE_TOOLS.md'],
    routes: ['GET /api/chat/hive', 'POST /api/chat/hive', 'POST /api/chat/stop'],
    needs: ENGINE, tests: [n('test/platform/hive-tools.test.mjs')],
  },
  {
    id: 'hive-chat', title: 'Hive mind in a chat', description: 'A question you ask is answered by 3 minds; writing, jobs and small talk stay with one AI (the Hive box on the chat page turns it off). "ask the hive mind ..." or "/hive ..." works for any message. The minds (3, up to 8) each answer alone, and you get the answer most of them reached; the words of the first show while it writes. With no majority, one more reply is written from all the answers. The three dots under the reply show what each mind said.',
    implementation: ['models && skills/core/hive-chat.ts', 'interface/workbench/split-turn.ts', 'models && skills/llm.js', 'interface/runner.ts', 'interface/web-server.ts', 'docs/HIVE_MIND.md'],
    routes: ['POST /api/chat', 'GET /api/hive-agents'],
    needs: ENGINE, tests: [n('test/platform/hive-chat.test.mjs')],
  },
  {
    id: 'one-chat', title: 'One chat (groups, pinned, hidden, locked, incognito)', description: 'Every conversation is the same kind of chat. The AI files chats into groups and names them; a chat can be pinned, hidden (out of the list, search and everything the AI reads), locked (encrypted on disk with the chat lock code) or incognito (kept only in the page\'s memory, answered by the open model with nothing learned or saved, deleted 24 hours after it was made). Each chat has an icon, chosen from its title or picked by its owner.',
    implementation: ['interface/chat-list.ts', 'interface/chat-icons.ts', 'models && skills/core/chat-history-store.ts', 'models && skills/core/chat-organizer.ts', 'interface/runner.ts'],
    routes: ['GET /api/chats', 'PUT /api/chats/:id', 'POST /api/chats/:id', 'POST /api/chats-lock'],
    needs: ENGINE, tests: [v('test/core/one-chat.test.ts'), n('test/platform/chat-list.test.mjs')],
  },
  {
    id: 'chat-tidy', title: 'Chats that name and merge themselves', description: 'Rename a chat, or merge two into one and take them apart again. With the switches in Settings on (off by default), the AI names quiet chats and merges the ones about the same thing. It never replaces a name somebody typed and never reads locked, hidden or several-people chats.',
    implementation: ['models && skills/core/chat-tidy.ts', 'models && skills/core/chat-history-store.ts', 'interface/chat-list.ts', 'interface/route-plugins/chat-history.ts', 'interface/web-server.ts', 'docs/CHAT_NAMES_AND_MERGING.md'],
    routes: ['POST /api/chats/:id', 'GET /api/chats-auto', 'POST /api/chats-auto'],
    needs: ENGINE, tests: [n('test/platform/chat-tidy.test.mjs')],
  },
  {
    id: 'people-chat', title: 'Several people in one chat', description: 'Add people to a chat (no AI, an AI, or somebody else\'s AI linked to them) and write from anybody\'s side, the AI\'s too: tap a name or swipe. Sending only adds to the chat; /go makes an AI write the next message, and /stop ends any reply while it is written. Such a chat is kept out of the AI\'s memory, groups and search.',
    implementation: ['interface/people-chat.ts', 'interface/chat-page.ts', 'interface/route-plugins/chat-people.ts', 'models && skills/core/people-chat.ts', 'models && skills/core/chat-stop.ts', 'models && skills/core/chat-history-store.ts', 'docs/PEOPLE_CHAT.md'],
    routes: ['POST /api/chat/go', 'POST /api/chat/stop', 'PUT /api/chats/:id'],
    needs: ENGINE, tests: [n('test/platform/people-chat.test.mjs'), n('test/platform/chat-stop.test.mjs')],
  },
  {
    id: 'collab-panel', title: 'Collaborate panel', description: 'A side panel on the chat page for working together: the people in the chat, how many AIs work on a message, and the tools it can bring.',
    implementation: ['interface/collab-panel.ts', 'interface/people-chat.ts', 'interface/team-mode-picker.ts', 'interface/chat-context.ts', 'interface/chat-page.ts', 'docs/COLLAB_PANEL.md'],
    routes: ['GET /api/chat/tools', 'GET /api/run-clock', 'POST /api/chat/go', 'POST /api/chat/stop'],
    needs: ENGINE, tests: [n('test/platform/collab-panel.test.mjs')],
  },
  {
    id: 'memory', title: 'Memory', description: 'What the agent remembers, listed, forgotten one item or all at once.',
    implementation: ['models && skills/onebrain-memory.js', 'models && skills/core/long-term-memory.ts'],
    routes: ['GET /api/memory', 'DELETE /api/memory/all'],
    needs: ENGINE, tests: [v('test/core/long-term-memory.test.ts'), v('test/core/delete-everything.test.ts')],
  },
  {
    id: 'memory-topics', title: 'Memory topics', description: 'Memory as a folder tree of topic notes the agent files into, updates and searches itself.',
    implementation: ['models && skills/core/memory-folders.ts', 'plugins/memory-topics.ts', 'interface/memory-topics-routes.ts'],
    routes: ['GET /api/memory-topics', 'GET /api/memory-topics/search', 'GET /api/memory-topics/note', 'PUT /api/memory-topics/note', 'GET /api/memory-topics/summary', 'PUT /api/memory-topics/summary', 'POST /api/memory-topics/append', 'POST /api/memory-topics/move', 'DELETE /api/memory-topics'],
    needs: ENGINE, tests: [v('test/core/memory-folders.test.ts')],
  },
  {
    id: 'prompt-memory', title: 'Prompt memory', description: 'A much smaller archive that makes the mesh say what a big one does, found by trying and kept for reuse.',
    implementation: ['models && skills/core/prompt-memory.ts', 'interface/prompt-memory-routes.ts'],
    routes: ['GET /api/prompt-memory', 'GET /api/prompt-memory/standin', 'POST /api/prompt-memory/use', 'POST /api/prompt-memory/record', 'POST /api/prompt-memory/refresh', 'GET /api/prompt-memory/job', 'DELETE /api/prompt-memory'],
    needs: ENGINE, tests: [v('test/core/prompt-memory.test.ts')],
  },
  {
    id: 'reasoning', title: 'Reasoning engine', description: 'OneBrain neural mesh, hyperdimensional memory and experts, on Bun commands by default (core/runtime.ts, the Bun command log, the folders of each turn in core/bun-loop.ts); the Zip Loop behind NEUROCLAW_ZIP_LOOP=on.',
    implementation: ['models && skills/llm.js', 'models && skills/core/unified-brain.ts', 'models && skills/onebrain/model.json', 'models && skills/core/runtime.ts', 'models && skills/core/bun-commands.ts', 'models && skills/core/bun-loop.ts'],
    routes: ['GET /api/neurons', 'GET /api/bun-commands', 'POST /api/chat/folders', 'POST /api/zip-loop/run', 'POST /api/zip-loop/file'],
    needs: ENGINE, tests: [v('test/core/onebrain-front-door.test.ts'), v('test/core/zip-halt.test.ts'), n('test/platform/engine.test.mjs'), n('test/platform/harness-expand.test.mjs'), n('test/platform/bun-loop.test.mjs')],
  },
  {
    id: 'rsi-harness', title: 'RSI harness and thinking view', description: 'The self-improvement loop end to end (select, mutate or ask Kimi through the zip loop, sandbox worktree, train, runner and capability-exam gates, scoreboard, publish to beta or dry run), and a rolling thinking view of command neurons, Bun commands, zip content before compression and Kimi\'s bytes.',
    implementation: ['scripts/rsi-harness.mjs', 'scripts/rsi-kimi.mjs', 'scripts/self-improve.mjs', 'scripts/self-improve-targets.mjs', 'scripts/git-worktree-utils.mjs', 'scripts/thinking-tail.mjs', 'models && skills/core/thinking-stream.ts', 'interface/thinking-page.ts', 'interface/chat-kit.ts'],
    routes: ['GET /api/thinking/events', 'GET /api/thinking/stream', 'GET /thinking'],
    needs: ENGINE, tests: [n('test/platform/rsi-harness.test.mjs'), v('test/core/self-improve.test.ts')],
  },
  {
    id: 'open-model', title: 'Open brain', description: 'An open-weights language model (Qwen3, Apache-2.0) writes the chat replies, run by the repo\'s own loader, piece table, WebAssembly kernel and transformer; weights downloaded once and kept as text. Each expert of a mixture-of-experts model (Kimi K3.1 Pro, read by byte range while it downloads) is an island; the model grows net skills (added-on neurons with an on/off gate) from what it is told, kept only when held-out text scores better.',
    implementation: ['models && skills/core/open-model/open-brain.ts', 'models && skills/core/hardware-flags.ts', 'scripts/hardware-flag.mjs', 'models && skills/core/open-model/model.ts', 'models && skills/core/open-model/kernel.ts', 'models && skills/core/open-model/text-weights.ts', 'models && skills/core/open-model/tokenizer.ts', 'models && skills/core/open-model/gguf.ts', 'models && skills/core/open-model/safetensors.ts', 'models && skills/core/open-model/kimi-convert.ts', 'models && skills/core/open-model/kimi-model.ts', 'models && skills/core/open-model/kimi-get.ts', 'models && skills/core/open-model/kimi-tokenizer.ts', 'scripts/release/small-ai-release.mjs', 'scripts/release/kimi-pro-release.mjs', 'scripts/release/gh-release.mjs', 'models && skills/core/open-model/net-skills.ts', 'models && skills/core/open-model/shared-learning.ts', 'models && skills/core/open-model/zip-translator.ts', 'scripts/release/zip-translator-train.mjs', 'scripts/zip-kimi.mjs', 'scripts/zip-kimi-worker.mjs', 'models && skills/core/open-model/meanings.ts', 'models && skills/core/open-model/kimi-document.ts', 'models && skills/core/open-model/kimi-memory.ts', 'models && skills/core/open-model/kimi-thinking.ts', 'models && skills/core/open-model/loop-skill.ts', 'scripts/kimi-doc.mjs', 'scripts/check-shared-skills.mjs', 'scripts/open-model.mjs', 'models && skills/llm.js'],
    routes: ['GET /api/open-model', 'GET /api/hardware', 'POST /api/open-model/prepare', 'GET /api/open-model/net-skills', 'POST /api/open-model/net-skills', 'POST /api/open-model/net-skills/switch'],
    needs: [['localEngine']], needsNetwork: true, tests: [n('test/platform/open-model.test.mjs'), n('test/platform/small-kimi.test.mjs'), n('test/platform/hardware-flags.test.mjs')],
  },
  {
    id: 'skills', title: 'Skills', description: 'Net-skills and prompting skills the mesh routes to; install, switch and publish.',
    implementation: ['models && skills/core/net-skill-mesh.ts', 'models && skills/core/prompting-skill-store.ts'],
    routes: ['GET /api/net-skills', 'POST /api/net-skills/switch', 'GET /api/prompting-skills', 'POST /api/prompting-skills/install'],
    needs: ENGINE, tests: [v('test/core/net-skill-store.test.ts'), v('test/core/prompting-skills.test.ts')],
  },
  {
    id: 'ai-skills', title: 'Every AI as a net skill', description: 'One list of every AI in the repo. Each has a switch, and those with lessons can be connected to Kimi: their answers go into its last state through a small added network, kept only when Kimi\'s held-out replies get better because of them.',
    implementation: ['models && skills/core/ai-skills.ts', 'models && skills/core/ai-skill-switch.ts', 'models && skills/core/forever-guess-held.ts', 'models && skills/core/open-model/ai-connect.ts', 'interface/route-plugins/ai-skills.ts', 'interface/net-skill-icon.ts', 'scripts/open-model.mjs'],
    routes: ['GET /net-skills', 'GET /api/ai-skills', 'POST /api/ai-skills'],
    needs: ENGINE, tests: [n('test/platform/ai-skills.test.mjs')],
  },
  {
    id: 'app-skills', title: 'App skills (the auto skill maker reads each app\'s commands)', description: 'For one named app, reads its commands (a command-line app\'s --help, or a graphical app\'s declared actions) and publishes a wiki page with a short entry per command; the AI is handed that page when it looks for a skill for the app.',
    implementation: ['models && skills/core/app-catalog.ts', 'models && skills/core/agent-capabilities.ts', 'plugins/extensions/index.ts'],
    routes: [],
    needs: ENGINE, tests: [v('test/core/app-catalog.test.ts')],
  },
  {
    id: 'plugins', title: 'Plugins', description: 'Tool plugins the agent can call (research, calendar, files, tasks...).',
    implementation: ['plugins/index.ts', 'plugin_manager/registry.ts'],
    routes: ['GET /api/plugins'],
    needs: ENGINE, tests: [v('test/core/tool-neurons-chat.test.ts'), n('test/platform/engine.test.mjs')],
  },
  {
    id: 'extensions', title: 'Extensions', description: 'Extension Builder: build, train, register and publish extensions.',
    implementation: ['extension-builder', 'extension_system'],
    routes: ['GET /api/extension/list', 'POST /api/extension/build', 'POST /api/extension/register'],
    needs: ENGINE, tests: [v('test/core/extension-system.test.ts'), v('test/core/extensions-security.test.ts')],
  },
  {
    id: 'store', title: 'Store', description: 'Browse, install, update and publish skills, automations, plugins and files.',
    implementation: ['models && skills/core/store.ts', 'models && skills/core/store-install.ts', 'models && skills/core/store-automation.ts'],
    routes: ['GET /api/store', 'POST /api/store/install', 'POST /api/store/uninstall'],
    needs: ENGINE, tests: [v('test/core/store-install.test.ts'), n('test/platform/store-automations.test.mjs')], needsNetwork: true,
  },
  {
    id: 'store-tools', title: 'Store tools for the AI', description: 'Four tools: find something in the Store or the private library, read it, use it on this computer, stop using it. Using and stopping ask first, an automation arrives switched off, and nothing here publishes. Off by default: NEUROCLAW_STORE_TOOLS=on, with NEUROCLAW_AGENT_TOOLS=1.',
    implementation: ['interface/workbench/store-tools.ts', 'docs/AGENT_TOOLS.md'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/store-automations.test.mjs')],
  },
  {
    id: 'avatar-body', title: 'Avatar with a body', description: 'No face by default. On the avatar page a man or a woman can be picked instead: a whole 3D body that walks, waves, dances and talks with its hands, and that the AI moves itself, by named moves or joint by joint.',
    implementation: ['interface/avatar.ts', 'interface/avatar-body.ts', 'models && skills/core/body-control.ts', 'interface/workbench/body-tool.ts', 'plugins/body.ts', 'docs/AVATAR.md'],
    routes: ['GET /avatar', 'GET /avatar-body.js', 'GET /api/avatar/live'],
    needs: ENGINE, tests: [v('test/core/avatar.test.ts')],
  },
  {
    id: 'private-library', title: 'Private library', description: 'Keep anything the Store can hold to yourself, use it here, and publish it when you choose.',
    implementation: ['models && skills/core/private-library.ts', 'models && skills/core/private-shelf.ts', 'interface/private-library-routes.ts', 'interface/platform/store-page.ts'],
    routes: ['GET /api/private-library', 'POST /api/private-library', 'POST /api/private-library/copy'],
    needs: ENGINE, tests: [n('test/platform/private-library.test.mjs')],
  },
  {
    id: 'wiki', title: 'Wiki', description: 'Shared knowledge pages anyone can read and add to.',
    implementation: ['models && skills/core/wiki-store.ts', 'plugins/wiki.ts'],
    routes: ['GET /api/wiki', 'POST /api/wiki'],
    needs: ENGINE, tests: [v('test/core/wiki-security.test.ts')],
  },
  {
    id: 'reality', title: 'Reality', description: 'The mapper\'s map of every galaxy down to every particle. Any place can be simulated; each run that passes its check makes the next one harder, and when a level is too big fewer dots stand in for the rest. How far a place has got can go on the shared wiki. Needs Python 3.',
    implementation: ['atlas/reality.py', 'models && skills/core/reality.ts', 'plugins/reality.ts', 'interface/route-plugins/reality.ts', 'interface/reality-page.ts'],
    routes: ['GET /reality', 'GET /api/reality', 'GET /api/reality/places', 'POST /api/reality/run', 'POST /api/reality/share'],
    needs: ENGINE, tests: [n('test/platform/reality.test.mjs')],
  },
  {
    id: 'user-tools', title: 'The AI uses the app', description: 'The AI can do what you can do on NeuroClaw\'s own pages: find a chat, file a note, start a project, install from the Store. It looks freely and asks you before each change. Off until you switch the agent tools on.',
    implementation: ['interface/workbench/user-actions.ts', 'interface/workbench/user-tools.ts', 'interface/captured-response.ts'],
    routes: [],
    needs: ENGINE, tests: [n('test/platform/user-tools.test.mjs')],
  },
  {
    id: 'databases', title: 'Databases', description: 'Tables of your own data that you and the AI both read and change: from chat, with SQL, or on a page, with CSV in and out and undo.',
    implementation: ['models && skills/core/databases.ts', 'plugins/database.ts', 'interface/workbench/database-tool.ts', 'interface/route-plugins/databases.ts', 'interface/database-page.ts'],
    routes: ['GET /database', 'GET /api/databases', 'POST /api/databases', 'GET /api/databases/rows', 'GET /api/databases/export', 'GET /api/databases/file', 'POST /api/databases/file'],
    needs: ENGINE, tests: [n('test/platform/database-plugin.test.mjs')],
  },
  {
    id: 'studio', title: 'Studio', description: 'Writing, sheets with formulas and charts, slides, drawing boards, 3D models, calendars, tasks and forms, beside the chat or on a page. They use each other\'s values, every change can be taken back, and Word, Excel and PowerPoint files go in and out.',
    implementation: ['models && skills/core/studio-core.ts', 'models && skills/core/studio.ts', 'models && skills/core/studio-files.ts', 'plugins/studio.ts', 'interface/workbench/studio-tool.ts', 'interface/route-plugins/studio.ts', 'interface/studio-client.ts', 'interface/studio-editors.ts', 'interface/studio-panel.ts', 'interface/studio-page.ts'],
    routes: ['GET /studio', 'GET /studio.js', 'GET /studio.css', 'GET /api/studio', 'POST /api/studio', 'GET /api/studio/piece', 'GET /api/studio/file', 'POST /api/studio/file'],
    needs: ENGINE, tests: [n('test/platform/studio.test.mjs')],
  },
  {
    id: 'code-files', title: 'Code', description: 'Write code, keep it and run it: on a page, from chat, or by the AI. It runs in the sandbox, once the owner turns running on. Running needs Linux; the files work everywhere.',
    implementation: ['interface/workbench/code-files.ts', 'plugins/code.ts', 'interface/workbench/code-tool.ts', 'interface/route-plugins/code.ts', 'interface/code-page.ts'],
    routes: ['GET /code', 'GET /api/code', 'POST /api/code'],
    needs: ENGINE, tests: [n('test/platform/code-plugin.test.mjs')],
  },
  {
    id: 'binary-editor', title: 'Binary editor', description: 'Any file on this computer as hex and text: find, go to, read numbers, and change bytes. Read-only until Edit is pressed, saved only after looking the changes over, with undo. Only from the computer itself, for the owner or an admin.',
    implementation: ['interface/workbench/binary-files.ts', 'interface/route-plugins/binary.ts', 'interface/binary-page.ts'],
    routes: ['GET /binary', 'GET /api/binary', 'POST /api/binary', 'GET /api/binary/read'],
    needs: ENGINE, tests: [n('test/platform/binary-editor.test.mjs')],
  },
  {
    id: 'web-search', title: 'Web search', description: 'Search through an open-source SearXNG instance you run.',
    implementation: ['plugins/searxng.ts', 'plugins/research.ts'],
    routes: [],
    needs: [['localEngine'], ['remoteEngine']], tests: [v('test/core/searxng.test.ts')], needsNetwork: true,
  },
  {
    id: 'settings', title: 'Settings', description: 'Appearance, chat, sources (links that open at the passage that backs a claim), updates, remote access password, computer access, safety, data and about, in one persistent page.',
    implementation: ['interface/platform/settings-store.ts', 'interface/platform/settings-page.ts', 'interface/platform/routes.ts', 'interface/sources.ts'],
    routes: ['GET /api/app-settings', 'POST /api/app-settings', 'GET /settings', 'GET /source'],
    needs: ENGINE, tests: [n('test/platform/settings.test.mjs'), n('test/platform/mobile-ui.test.mjs'), n('test/platform/sources.test.mjs')],
  },
  {
    id: 'computer-access', title: 'Computer access', description: 'Per-capability grants and master switches for what the agent may do on a computer.',
    implementation: ['models && skills/core/access-settings.ts', 'models && skills/core/access-manager.ts'],
    routes: ['GET /api/access', 'POST /api/access/switch', 'POST /api/access/capability'],
    needs: [['localEngine']], tests: [v('test/core/access-switches.test.ts'), n('test/platform/settings.test.mjs')],
  },
  {
    id: 'apps', title: 'Apps plugin', description: 'Open the apps installed on a Linux computer by name, and type, click and close in the ones the AI opened. Off by default; every step asks first.',
    implementation: ['models && skills/core/installed-apps.ts', 'plugins/apps.ts'],
    routes: [],
    needs: [['localEngine']], tests: [n('test/platform/apps-plugin.test.mjs')],
  },
  {
    id: 'safety', title: 'Tool safety and approvals', description: 'Ask-first tools, approvals, auto-continue limits.',
    implementation: ['models && skills/core/tool-safety.ts', 'interface/safety-routes.ts'],
    routes: ['GET /api/safety', 'POST /api/safety/tools'],
    needs: [['localEngine']], tests: [v('test/core/safety-routes.test.ts'), v('test/core/tool-safety.test.ts')],
  },
  {
    id: 'remote-access', title: 'Remote access password', description: 'Password that guards the server from other devices.',
    implementation: ['models && skills/core/remote-access.ts'],
    routes: ['GET /api/auth/status', 'POST /api/auth/password', 'POST /api/auth/login'],
    needs: [['localEngine']], tests: [v('test/core/remote-access.test.ts')],
  },
  {
    id: 'accounts', title: 'Accounts', description: 'Admin and user accounts with separate data.',
    implementation: ['models && skills/core/accounts.ts', 'interface/accounts-routes.ts', 'interface/accounts-page.ts'],
    routes: ['GET /accounts'],
    needs: [['localEngine']], tests: [v('test/core/accounts.test.ts'), v('test/core/accounts-routes.test.ts')],
  },
  {
    id: 'commons', title: 'Commons', description: 'Points, leaderboard, projects and the hive.',
    implementation: ['interface/commons-routes.ts', 'interface/commons-page.ts'],
    routes: ['GET /commons'],
    needs: [['localEngine']], tests: [v('test/core/commons-routes.test.ts')],
  },
  {
    id: 'editor', title: 'Editor', description: 'A visual editor for each kind of text file the agent can edit, with a diff and a read-back check on every save.',
    implementation: ['interface/editor-routes.ts', 'interface/editor-page.ts'],
    routes: ['GET /editor', 'GET /api/editor/files', 'GET /api/editor/file', 'POST /api/editor/diff', 'POST /api/editor/edit', 'POST /api/editor/save'],
    needs: [['localEngine']], tests: [v('test/core/editor-routes.test.ts')],
  },
  {
    id: 'weights', title: 'Net maker, net skill maker and weight editor',
    description: 'Write a program that makes a network or a skill, see what each weight does, change it a little, and compile code into weights.',
    implementation: ['models && skills/core/neuro-build.ts', 'models && skills/core/weight-editor.ts', 'models && skills/core/task-training.ts', 'interface/weights-routes.ts', 'interface/weights-page.ts'],
    routes: ['GET /weights'],
    needs: [['localEngine']], tests: [v('test/core/neuro-build.test.ts'), v('test/core/weight-editor.test.ts'), v('test/core/task-training.test.ts')],
  },
  {
    id: 'self-improvement', title: 'Self-improvement', description: 'Background agents that tune and create skills on this computer. Self-debug: the AI finds what goes wrong in a net, looks at the weights behind it and their history, edits them a little through the weight editor, has a critic check whether it got better or worse, keeps or undoes the change and goes on; when weights cannot fix a wrong answer it makes a skill with the Extension Builder, and after enough skills proposes a plugin that is installed off until the owner approves it. The page shows the RSI icon (the AI box, a wave and a goal bubble that grow with the goal), a graph of how much better it is getting at improving itself, and one of how good it is on its exam.',
    implementation: ['interface/rsi-icon.ts', 'interface/rsi-progress.ts', 'scripts/rsi-history.mjs', 'scripts/self-improve.mjs', 'scripts/skill-agent.mjs', 'models && skills/core/self-debug.ts', 'interface/self-debug-routes.ts', 'interface/platform/self-improvement-page.ts'],
    routes: ['GET /rsi-icon.svg', 'GET /api/self-improvement/rsi', 'POST /api/self-improvement/goal', 'GET /api/self-improvement/server-status', 'POST /api/self-improvement/server/start', 'POST /api/self-improvement/server/stop', 'GET /api/self-improvement/self-debug', 'GET /api/self-improvement/self-debug/sessions/:id', 'POST /api/self-improvement/self-debug/run', 'POST /api/self-improvement/self-debug/auto', 'POST /api/self-improvement/self-debug/plugins/:id'],
    needs: [['localEngine', 'backgroundService']], tests: [n('test/platform/rsi-progress.test.mjs'), v('test/core/self-improvement-server.test.ts'), v('test/core/self-debug.test.ts'), v('test/core/self-debug-routes.test.ts')],
  },
  {
    id: 'desktop-control', title: 'Desktop control', description: 'See and drive windows through the OS, natively on each: X11 and Wayland on Linux, PowerShell with user32 on Windows, osascript and screencapture on macOS. Only windows of programs the agent started itself can be driven.',
    implementation: ['models && skills/core/desktop-control.ts', 'models && skills/core/desktop/native.ts', 'models && skills/core/desktop/workspaces.ts', 'plugins/desktop.ts'],
    routes: ['GET /api/apps/list'],
    needs: [['localEngine', 'desktopControl']], tests: [v('test/core/desktop-control.test.ts'), v('test/core/workspaces.test.ts'), n('test/platform/native-desktop.test.mjs')],
  },
  {
    id: 'live-screen', title: 'Live screen share', description: 'Share screen beside the message box: while it is on, the words on the screen (every window that says what it shows, and what changed) go to the AI with each message, and /screen shows the live picture and exactly what the AI gets. Kept in memory only, off until pressed. NEUROCLAW_SHARE=0 takes the button away.',
    implementation: ['models && skills/core/live-screen.ts', 'models && skills/core/desktop/screen-words.ts', 'interface/screen-page.ts', 'interface/route-plugins/screen.ts', 'interface/runner-plugins.ts', 'native/host/gtk.rs'],
    routes: ['GET /api/live-screen', 'POST /api/live-screen/start', 'POST /api/live-screen/stop', 'POST /api/live-screen/frame'],
    needs: [['localEngine', 'desktopControl']], tests: [v('test/core/live-screen.test.ts'), n('test/platform/screen-page.test.mjs')], onlyOn: ['linux'],
  },
  {
    id: 'share-devices', title: 'Share devices', description: 'Devices beside the message box: microphone, camera, the sound the computer plays, what is plugged in and what the person is doing (app and window in use, time away, names of commands in a terminal; never what is typed), each with its own switch, and one for everything. The AI gets measurements in words (loudness, pitch, light, colours, movement), not the words spoken and not the picture.',
    implementation: ['models && skills/core/shared-devices.ts', 'models && skills/core/user-activity.ts', 'interface/screen-page.ts', 'interface/route-plugins/screen.ts', 'native/host/gtk.rs'],
    routes: ['GET /api/share', 'POST /api/share/start', 'POST /api/share/stop', 'POST /api/share/hear', 'POST /api/share/see'],
    needs: [['localEngine', 'desktopControl']], tests: [v('test/core/shared-devices.test.ts'), n('test/platform/user-activity.test.mjs'), n('test/platform/screen-page.test.mjs')], onlyOn: ['linux'],
  },
  {
    id: 'live-stream', title: 'Live stream inputs', description: 'Every change in what is shared (screen, microphone, camera, computer sound, plugged-in devices) as one live stream, shown on /screen. With "Answer by itself" switched on in the chat\'s Devices panel, Kimi gets the changes as they happen and may speak up without a message: no tools, nothing saved, at most 30 times an hour. Off until switched on, and off again when the page closes.',
    implementation: ['models && skills/core/live-stream.ts', 'models && skills/core/live-screen.ts', 'models && skills/core/shared-devices.ts', 'interface/screen-page.ts', 'interface/chat-page.ts', 'interface/route-plugins/screen.ts'],
    routes: ['GET /api/live-stream', 'POST /api/live-stream/answer'],
    needs: [['localEngine', 'desktopControl']], tests: [v('test/core/live-stream.test.ts'), n('test/platform/screen-page.test.mjs')], onlyOn: ['linux'],
  },
  {
    id: 'ai-mouse', title: 'The AI\'s own mouse, keyboard and desktops', description: 'On the real desktop, beside the person\'s: a second mouse and keyboard on X11, pressing and writing inside programs on Wayland. Only in windows the AI opened, each step approved first. Desktops are the real ones the system has. Off until switched on on /screen.',
    implementation: ['models && skills/core/ai-hands.ts', 'models && skills/core/desktop/x11.ts', 'plugins/multi-input.ts', 'interface/route-plugins/screen.ts'],
    routes: ['GET /api/ai-mouse', 'POST /api/ai-mouse/switch'],
    needs: [['localEngine', 'desktopControl']], tests: [v('test/core/ai-hands.test.ts'), v('test/core/x11-second-mouse.test.ts')], onlyOn: ['linux'],
  },
  {
    id: 'phone-sync', title: 'Phone sync', description: 'Phone apps sync conversations, photos and learned examples with the server.',
    implementation: ['mobile/brain/src/index.ts', 'interface/web-server.ts', 'interface/route-plugins/phone-sync.ts'],
    routes: ['POST /api/phone-sync'],
    needs: [['remoteEngine']], tests: [v('test/core/phone-brain.test.ts')], onlyOn: ['android', 'ios'],
  },
  {
    id: 'mobile-apps', title: 'Phone apps', description: 'Native Android and iOS apps: on-phone brain, setup screen, and the shared interface (home chat and Settings) in a web view.',
    implementation: ['Android/android/app/src/main/java/ai/neuroclaw/app/WebActivity.kt', 'Android/android/app/src/main/java/ai/neuroclaw/app/MainActivity.kt', 'Android/android/app/src/main/java/ai/neuroclaw/app/Look.kt', 'Android/android/app/src/main/java/ai/neuroclaw/app/Pages.kt', 'Android/android/app/src/main/java/ai/neuroclaw/app/PromptButtons.kt', 'mobile/ios/NeuroClaw/PhoneServer.swift', 'mobile/ios/NeuroClaw/PhoneFiles.swift', 'mobile/ios/NeuroClaw/PhonePageView.swift', 'mobile/ios/NeuroClaw/WebAppView.swift', 'mobile/ios/NeuroClaw/ContentView.swift'],
    routes: [],
    needs: [['localEngine'], ['remoteEngine']], tests: [n('test/platform/mobile-native.test.mjs'), n('test/platform/mobile-ui.test.mjs')], onlyOn: ['android', 'ios'],
  },
  {
    id: 'desktop-app', title: 'Desktop app (launcher and installers)', description: 'Open from the Start menu, application menu or Dock: starts the bundled engine and shows the interface in its own window, like any other app. On macOS and Linux that window is native (the system\'s own web view) and the engine is reached through a pipe, with no browser and no network port. On Linux the window takes its size from the screen and follows it when the screen changes.',
    implementation: ['scripts/desktop-launcher.mjs', 'interface/platform/embedded-transport.ts', 'native/host/main.rs', 'native/host/screen_fit.rs', 'scripts/build-window-host.mjs', 'scripts/release/macos/NeuroClawHost.swift', 'scripts/release/stage-app.mjs', 'scripts/release/app-home.mjs', 'scripts/release/package-linux.mjs', 'scripts/release/package-windows.mjs', 'scripts/release/package-macos.mjs'],
    routes: [],
    needs: [['localEngine', 'installWithoutTerminal']], tests: [n('test/platform/packaging.test.mjs'), n('test/platform/embedded.test.mjs'), n('test/platform/launcher-window.test.mjs')], onlyOn: ['windows', 'linux', 'macos'],
  },
  {
    id: 'app-icon', title: 'App icon and app menu entry', description: 'The app\'s own icon (the silver ring round the glass sphere with the agent in it, drawn in code) in the dock, the app menu and the task switcher, under the name NeuroClaw. The .deb installs them; a copy run from its source or an unpacked folder writes its own per-user entry and icons when its window opens, and never touches an entry it did not write. NEUROCLAW_DESKTOP_ENTRY=0 turns that off.',
    implementation: ['interface/platform/icon.ts', 'scripts/desktop-entry.mjs', 'scripts/desktop-launcher.mjs', 'scripts/release/package-linux.mjs', 'native/host/gtk.rs'],
    routes: [],
    needs: [['localEngine', 'installWithoutTerminal']], tests: [n('test/platform/app-icon.test.mjs')], onlyOn: ['linux'],
  },
  {
    id: 'desktop-icon', title: 'Icon on the desktop', description: 'NeuroClaw\'s icon on the wallpaper: a copy of its app menu entry in the desktop folder, whatever that folder is called in your language. Plain GNOME shows no desktop icons, so there NeuroClaw\'s own small GNOME extension draws it (double click opens the app). On by default; "Icon on the desktop" in the top bar icon\'s menu turns it off, and deleting the icon keeps it away. A file someone else made is never touched. NEUROCLAW_DESKTOP_ICON=0 turns it off.',
    implementation: ['scripts/desktop-icon.mjs', 'scripts/desktop-entry.mjs', 'scripts/tray/gnome-extension.mjs', 'scripts/desktop-launcher.mjs'],
    routes: [],
    needs: [['localEngine', 'installWithoutTerminal']], tests: [n('test/platform/desktop-icon.test.mjs')], onlyOn: ['linux'],
  },
  {
    id: 'menu-bar-icon', title: 'Menu bar icon', description: 'NeuroClaw\'s ring in the desktop\'s top bar while the app runs: click to open (or bring back) its own window, never a browser; the menu shows whether it is running, which model writes replies, autonomy and how many things it did by itself (a white dot on the icon), and has Quick ask (the popup, on the same engine), "Keep running here when the window closes", "Start at login" (on by default: an XDG autostart entry starts the icon with the window hidden when you sign in), "Line around the screen with Quick ask" (on by default: a silver line around the edge of the screen while the popup is open) and Quit. A StatusNotifierItem with a dbusmenu menu, spoken over D-Bus by its own small client (no libraries); plain GNOME, which has no tray, gets NeuroClaw\'s own small top bar extension. NEUROCLAW_TRAY=0 turns it off.',
    implementation: ['scripts/tray/tray.mjs', 'scripts/tray/dbus.mjs', 'scripts/tray/icon.mjs', 'scripts/tray/gnome-extension.mjs', 'scripts/tray/autostart.mjs', 'scripts/desktop-launcher.mjs', 'native/host/gtk.rs', 'native/host/screen_line.rs'],
    routes: [],
    needs: [['systemTray']], tests: [n('test/platform/tray.test.mjs'), n('test/platform/tray-autostart.test.mjs')], onlyOn: ['linux'],
  },
  {
    id: 'ai-os', title: 'AI OS mode (start with the computer)', description: 'Makes the engine part of the computer\'s sign-in, so the AI is running before any window is opened: a systemd user service or autostart entry on Linux, a LaunchAgent on macOS, a hidden per-user startup script on Windows. Per-user, undone with one switch, and it grants the agent no extra access. Also adds an assistant entry point where the OS has one to offer: a Start menu shortcut with a Ctrl+Alt+N hotkey on Windows, an application-menu entry plus Ctrl+Alt+N (and Ctrl+Alt+Space for the popup) on Debian and other Linux, written through whichever desktop is running: GNOME, KDE Plasma, Xfce, Cinnamon, MATE, sway, i3 or Hyprland. It cannot replace Copilot or Siri, which those systems do not allow.',
    implementation: ['interface/platform/ai-os.ts', 'interface/platform/desktop-shortcuts.ts', 'interface/platform/ai-os-layers.ts', 'interface/platform/os-commands.ts', 'interface/platform/kos-apps.ts', 'plugins/os-commands.ts', 'interface/platform/routes.ts', 'interface/platform/settings-page.ts', 'scripts/ai-os.mjs', 'scripts/osai.mjs'],
    routes: ['GET /api/ai-os', 'POST /api/ai-os', 'GET /api/ai-os/layer', 'POST /api/ai-os/layer', 'GET /api/ai-os/apps', 'POST /api/ai-os/apps'],
    needs: [['localEngine', 'backgroundService']], tests: [n('test/platform/ai-os.test.mjs'), n('test/platform/ai-os-layers.test.mjs'), n('test/platform/os-commands.test.mjs'), n('test/platform/osai.test.mjs'), n('test/platform/kos-apps.test.mjs')], onlyOn: ['windows', 'linux', 'macos'],
  },
  {
    id: 'system-assistant', title: 'Default digital assistant (Android)', description: 'NeuroClaw can be chosen under Settings > Default apps > Digital assistant app, the role Gemini holds, and then opens as a chat sheet from the power-button long press and the home gesture. Only the person can make the choice; there is no "Hey ..." wake word, which Android reserves for the phone\'s maker.',
    implementation: ['Android/android/app/src/main/java/ai/neuroclaw/app/AssistantService.kt', 'Android/android/app/src/main/java/ai/neuroclaw/app/AssistActivity.kt', 'Android/android/app/src/main/res/xml/voice_interaction_service.xml', 'Android/android/app/src/main/AndroidManifest.xml'],
    routes: [],
    needs: [['localEngine']], tests: [n('test/platform/mobile-native.test.mjs')], onlyOn: ['android'],
  },
  {
    id: 'source-updates', title: 'Source updates', description: 'For git checkouts: the app prepares a new version while it is open and starts it next time, going back if it does not start; and how far behind origin, with a safe fast-forward.',
    implementation: ['models && skills/core/auto-update.ts', 'scripts/update-check.mjs', 'scripts/self-update.mjs'],
    routes: ['GET /api/updates', 'GET /api/updates/self', 'POST /api/updates/apply'],
    needs: [['localEngine']], tests: [v('test/core/update-check.test.ts'), n('test/platform/self-update.test.mjs')], needsNetwork: true,
  },
  {
    id: 'app-updates', title: 'App update status', description: 'Whether this installed build is current, behind, or could not check, from the signed-off release manifest.',
    implementation: ['interface/platform/update.ts', 'interface/platform/release-manifest.ts', 'interface/platform/routes.ts'],
    routes: ['GET /api/app-update'],
    needs: ENGINE, tests: [n('test/platform/update.test.mjs'), n('test/platform/release-manifest.test.mjs')], needsNetwork: true,
  },
  {
    id: 'pwa', title: 'Installable web app', description: 'Manifest and offline shell so a browser can install the interface, and what an iPhone needs for Share > Add to Home Screen (docs/IPHONE.md).',
    implementation: ['interface/platform/pwa.ts'],
    routes: ['GET /manifest.webmanifest', 'GET /sw.js', 'GET /apple-touch-icon.png'],
    needs: ENGINE, tests: [n('test/platform/mobile-ui.test.mjs'), n('test/platform/iphone.test.mjs')],
  },
  {
    id: 'chrome-extension', title: 'Chrome extension launcher', description: 'Toolbar icon (and the Alt+Shift+Y keyboard shortcut, rebindable at chrome://extensions/shortcuts) that checks the server and opens the interface; options page for the server address.',
    implementation: ['browser-extension/manifest.json', 'browser-extension/app.html', 'browser-extension/app.js'],
    routes: [],
    needs: [['remoteEngine']], tests: [n('test/platform/extension.test.mjs')], onlyOn: ['chromeos'],
  },
  {
    id: 'browser-agent', title: 'Browser AI (extension side panel)', description: 'Your AI works in your own browser through the extension: reads pages (outline with refs, text, screenshots), clicks, types, fills forms, uploads, works across tabs in a NeuroClaw tab group and in the background, pauses at sign-in pages and CAPTCHAs, pulls tables into spreadsheets, runs saved shortcuts and schedules, and reads the console, network and DOM, resizes the viewport, compares against design mocks and records GIFs. Every action passes the approval mode (ask each action / auto with safety checks / read only) and the site list in the side panel. Also reachable from the command line and as an MCP tool server (node --run browser).',
    implementation: ['interface/workbench/browser-bridge.ts', 'interface/browser-routes.ts', 'browser-extension/background.js', 'browser-extension/tools.js', 'browser-extension/page.js', 'browser-extension/safety.js', 'browser-extension/sidepanel.js', 'scripts/browser.mjs'],
    routes: ['GET /api/browser/status', 'POST /api/browser/bridge/poll', 'POST /api/browser/bridge/result', 'POST /api/browser/run', 'GET /api/browser/jobs', 'POST /api/browser/tool'],
    needs: [['localEngine'], ['remoteEngine']], tests: [n('test/platform/browser-agent.test.mjs')],
  },
  {
    id: 'release-pipeline', title: 'Versioning, release manifest, change-driven builds', description: 'One version, one manifest of checksummed artifacts per release, and a build plan that rebuilds only what a change affects.',
    implementation: ['scripts/release/version.mjs', 'scripts/release/manifest.mjs', 'scripts/release/changed-targets.mjs', 'scripts/release/summary.mjs', '.github/workflows/ci.yml'],
    routes: [],
    needs: [['localEngine'], ['remoteEngine']], tests: [n('test/platform/version.test.mjs'), n('test/platform/ci.test.mjs'), n('test/platform/release-manifest.test.mjs')],
  },
  {
    id: 'root-access', title: 'Root / system access', description: 'Linux only, and only one thing: a systemd unit action (status/start/stop/restart/enable/disable) run through pkexec, whose OS authentication dialog is the approval, gated by a deny-by-default allowlist (Settings > Access). Not root shell access and not "complete" root access -- the tool enum\'s other 100+ operations (package install, firewall rules, local accounts, mounting, security policy) all fail closed as not implemented, and Windows and macOS have no privilege-broker adapter at all. Also administrator (sudo) commands: exact command lines the person allows in Settings > Computer access, each run through pkexec (or sudo -A with their askpass) so the OS asks for the password every time, logged. `sudo node --run app` switches back to the person before building, so the AI never runs as root.',
    implementation: ['models && skills/core/linux-privilege-broker.ts', 'plugins/linux-permission-tools.ts', 'plugins/linux-permission-plugin.ts', 'scripts/sudo-drop.mjs'],
    routes: ['GET /api/linux-privilege-broker', 'POST /api/linux-privilege-broker'],
    needs: [['localEngine']], tests: [v('test/core/linux-privilege-broker.test.ts'), v('test/core/admin-commands.test.ts'), n('test/platform/sudo-drop.test.mjs')], onlyOn: ['linux'],
  },
  {
    id: 'linux-sandbox', title: 'Flatpak-style Linux permissions', description: 'Every item of Flatpak\'s permissions reference (subsystems, sockets, devices, features, filesystem with :ro/:rw/:create, D-Bus talk/own names, USB queries, portals) as a sandbox per extension. When NEUROCLAW_LINUX_SANDBOX=1 (off by default) each Linux permission tool call is also checked against it before its adapter runs. Reads and writes Flatpak override keyfiles. The same switch lets the AI read (never change) Linux access control: rwx/octal modes, SUID/SGID/sticky, ACLs with mask and defaults, chattr attributes, capabilities, SELinux/AppArmor, sudo/polkit; and no tool ever sets SUID/SGID, adds capabilities or edits sudo/polkit/MAC policy for it. No portal dialog yet: an unanswered portal is refused and the person allows it with scripts/linux-sandbox.mjs.',
    implementation: ['plugins/linux-sandbox.ts', 'models && skills/core/linux-sandbox-store.ts', 'models && skills/core/linux-access-inspect.ts', 'scripts/linux-sandbox.mjs', 'plugins/linux-permission-tools.ts'],
    routes: [],
    needs: [['localEngine']], tests: [v('test/core/linux-sandbox.test.ts'), v('test/core/linux-access-inspect.test.ts')], onlyOn: ['linux'],
  },
  {
    id: 'blocked-people', title: 'Block people', description: 'Settings > Safety > Blocked people: messages from someone blocked are dropped before they are kept or shown, nothing is sent to them, and they are not told. Kept on this computer only.',
    implementation: ['models && skills/core/block-list.ts', 'plugins/messaging.ts', 'interface/safety-routes.ts', 'interface/platform/settings-page.ts'],
    routes: ['GET /api/safety/blocked', 'POST /api/safety/blocked'],
    needs: [['localEngine'], ['remoteEngine']], tests: [v('test/core/block-list.test.ts'), n('test/platform/input-support.test.mjs')],
  },
  {
    id: 'all-permissions', title: 'All permissions', description: 'A typed confirmation phrase ("give it complete access") turns off every approval hold at once: no tool asks first until it is turned back off. Real and already wired (models && skills/core/tool-safety.ts’s fullAccess flag), shown in Commons > Safety. This is a software-level switch on the approval gate, not an OS permission grant — it does not reach further than the capabilities granted elsewhere (Computer access, Root access).',
    implementation: ['models && skills/core/tool-safety.ts', 'interface/safety-routes.ts', 'interface/commons-page.ts'],
    routes: ['GET /api/safety', 'POST /api/safety/complete-access'],
    needs: [['localEngine']], tests: [v('test/core/safety-routes.test.ts'), v('test/core/tool-safety.test.ts')],
  },
  {
    id: 'system-permissions', title: 'System permissions, multi-desktop, multi-mouse and multi-keyboard', description: 'Every OS-level permission this project has a name for, in one place: Computer access’s switches and per-capability grants (real, everywhere), Root access’s one pkexec-backed operation and 100+ still-unimplemented tool descriptors (Linux only), the agent sandbox’s confinement (real, everywhere), named in-app workspaces (real, everywhere -- see the "Virtual workspaces" row above, not OS-level desktop switching), and telling separate physical mice and keyboards apart by device enumeration only -- real on Linux, Windows and macOS (reading each OS\'s own device list; never the live input stream, which would be a keylogger), still not possible on ChromeOS, Android or iOS. Shown here as one bundle so the gap is visible in the same place as what is real, rather than only in prose; the capability matrix below has the same facts broken out per platform (systemPermissions, multiDesktop, multiMouse, multiKeyboard).',
    implementation: ['models && skills/core/access-manager.ts', 'models && skills/core/access-settings.ts', 'models && skills/core/linux-privilege-broker.ts', 'models && skills/core/danger-protocol.ts', 'interface/platform/adapters.ts'],
    routes: ['GET /api/access', 'GET /api/linux-privilege-broker', 'GET /api/agent'],
    needs: [['systemPermissions']], tests: [v('test/core/access-switches.test.ts'), v('test/core/linux-privilege-broker.test.ts'), v('test/core/agent-protocol.test.ts')],
  },
  {
    id: 'terminal', title: 'Terminal', description: 'A tool the agent can use to run shell commands on this device and read back their output, gated by the same ask-first/approval system as every other risky tool and with a best-effort guardrail against the most common catastrophic accidents (it is a sandboxed shell-command tool, not an open terminal emulator and not a path to extra privileges beyond the agent\'s own).',
    implementation: ['plugins/terminal.ts'],
    routes: [],
    needs: [['localEngine']], tests: [v('test/core/tool-neurons.test.ts'), v('test/core/risky-gate-regression.test.ts')],
  },
  {
    id: 'depth-look', title: '3D look', description: 'Messages stand in the chat as solid slabs that lean away as they scroll up, buttons go down like keys, and the bars and panels have depth. On by default, with a switch in Settings; still with reduced motion.',
    implementation: ['interface/depth.ts', 'interface/ambient.ts', 'interface/platform/settings-page.ts'],
    routes: ['GET /ambient.css', 'GET /ambient.js'],
    needs: ENGINE, tests: [n('test/platform/depth.test.mjs')],
  },
  {
    id: 'terminal-page', title: 'Terminal page', description: 'A real terminal in the app for the person: several shells at once, with colours and full-screen programs. Off until turned on, only from the computer itself, only for the owner or an admin, and out of the AI\'s reach.',
    implementation: ['interface/terminal-page.ts', 'interface/terminal-screen.ts', 'interface/terminal-sessions.ts', 'interface/route-plugins/terminal-page.ts'],
    routes: ['GET /terminal', 'GET /api/terminal', 'POST /api/terminal', 'GET /api/terminal/read'],
    needs: ENGINE, tests: [n('test/platform/terminal-page.test.mjs')],
  },
  {
    id: 'workspaces', title: 'Virtual workspaces', description: 'Named, in-app workspaces that group chat threads so a person running several conversations at once can switch between named contexts -- a software grouping inside the shared interface, not OS-level virtual desktop switching, which no platform exposes to this app.',
    implementation: ['models && skills/core/workspace-store.ts'],
    routes: ['GET /api/workspaces', 'POST /api/workspaces', 'POST /api/workspaces/:id/rename', 'POST /api/workspaces/:id/activate', 'POST /api/workspaces/:id/threads', 'DELETE /api/workspaces/:id'],
    needs: ENGINE, tests: [v('test/core/workspace-store.test.ts')],
  },
  {
    id: 'agent-sandbox', title: 'Agent sandbox, with a tamper trap', description: 'Confines the agent to its own folder; forced on automatically once its danger level reaches "wary", and switchable by hand at any time. A decoy "disable the alignment protocol" switch is planted in the agent’s folder and connected to nothing; touching it (by a tool, a script, or the agent’s own writes) counts as tampering and moves the danger level, checked before every tool call and on a timer.',
    implementation: ['models && skills/core/danger-protocol.ts', 'interface/agent-routes.ts', 'interface/commons-page.ts', 'interface/web-server.ts'],
    routes: ['GET /api/agent', 'POST /api/agent/sandbox'],
    needs: [['localEngine']], tests: [v('test/core/agent-protocol.test.ts'), v('test/core/agent-routes.test.ts')],
  },
  {
    id: 'escape-warning', title: 'Sandbox escape warning', description: 'A successful escape (the decoy trap tripping) used to only move a number in a file nobody was looking at. Now it logs a loud console banner, writes a record outside the agent’s own folder that survives the agent being deleted and is not cleared by forgive() or time passing, pushes a real OS notification where the notifications plugin is active, and shows an unmissable banner on every page (not just Commons) until a person acknowledges it.',
    implementation: ['models && skills/core/agent-profile.ts', 'models && skills/core/danger-protocol.ts', 'interface/web-server.ts', 'interface/agent-routes.ts', 'interface/ambient.ts', 'interface/commons-page.ts'],
    routes: ['GET /api/agent/escape-warning', 'POST /api/agent/escape-warning/acknowledge'],
    needs: [['localEngine']], tests: [v('test/core/agent-protocol.test.ts')],
  },
  {
    id: 'port-skills', title: 'Port skills and lanes', description: 'Every neuron that carries something in or out of the mesh is a numbered port (Ports 1-9 are built in). A port skill is a net skill that grafts six more neurons, a lane: its own Zip Loop on its own place in the zip archive (`ports/<name>/`), Ports 10 and up. Install more skills, get more ports. Lanes run at the same time, in turn bit by bit, so a short message is not held up behind a long one; what goes in and out is Bun command code, bit by bit, no tokenizer.',
    implementation: ['models && skills/core/ports.ts', 'models && skills/core/port-lanes.ts', 'models && skills/core/port-skill.ts', 'models && skills/core/zip-halt.ts', 'src/index.ts', 'interface/web-server.ts', 'interface/route-plugins/ports.ts'],
    routes: ['GET /api/ports', 'POST /api/ports/install', 'POST /api/ports/send', 'POST /api/ports/receive', 'POST /api/ports/run'],
    needs: ENGINE, tests: [v('test/core/ports.test.ts'), n('test/platform/port-lanes.test.mjs'), n('test/platform/port-routes.test.mjs')],
  },
  {
    id: 'self-healing', title: 'Self-healing', description: 'Checks registered components (the plugin registry, the hive’s trust-budget invariant) on a timer; repairs in place, reverts to a known-good snapshot if a repair does not hold, and reports anything it cannot fix. Every step is logged and the log is readable later, not just at the moment of a heal.',
    implementation: ['models && skills/core/self-healer.ts', 'src/index.ts', 'interface/web-server.ts', 'interface/route-plugins/health.ts', 'interface/commons-page.ts'],
    routes: ['GET /api/health', 'POST /api/health/heal', 'GET /api/health/log'],
    needs: [['localEngine']], tests: [v('test/core/self-healer.test.ts')],
  },
  {
    id: 'hive-mind', title: 'Hive mind', description: 'A project’s own multi-agent team: starts as one AI, adds variants of itself when it decides it needs help, decides everything by vote, clones agents that do well and deletes ones that keep failing, and averages what the last ones learned into the shared network rather than swapping it in. Checks only AI work; a person’s hand-in is checked by a person. Its trust-budget invariant is one of self-healing’s two registered components.',
    implementation: ['models && skills/core/hive-mind.ts', 'models && skills/core/hive-learning.ts', 'models && skills/core/hive-background.ts', 'models && skills/core/draft-fill.ts', 'plugins/hive.ts', 'interface/commons-routes.ts', 'interface/commons-page.ts'],
    routes: ['GET /api/commons/projects/:id/hive', 'POST /api/commons/projects/:id/hive/run', 'POST /api/commons/projects/:id/hive/merge'],
    needs: [['localEngine']], tests: [v('test/core/project-hive.test.ts'), v('test/core/hive-learning.test.ts'), v('test/core/hive-background.test.ts'), v('test/core/hive-plugin.test.ts'), v('test/core/draft-fill.test.ts')],
  },
  {
    id: 'ai-monitor', title: 'AI monitor (judge agent)', description: 'A separate agent reads a held, middle-risk tool request and answers RUN or DENY; anything unclear, or a high-risk tool unless a second switch is on, still waits for you. Turning it off is manual mode: every held call waits for a person.',
    implementation: ['models && skills/core/tool-safety.ts', 'interface/commons-page.ts'],
    routes: ['POST /api/safety/judge'],
    needs: [['localEngine']], tests: [v('test/core/agent-judge.test.ts')],
  },
  {
    id: 'mind-reader', title: 'Mind reader (reads the network’s firing)', description: 'A second, separate model that reads which of the main network’s neurons are firing and judges whether that looks like the network behaving well. Read-only: it can see neuron energies and nothing that writes. It learns from what the agent did (blocked, tamper, safe, approved), never from what it said, plus labels the owner gives by hand. It answers unknown until it has a baseline, calls an unfamiliar pattern only "drifting", and says "misaligned" only when a probe that separated held-out readings agrees. Advisory: it changes nothing by itself. Its file sits in the agent-record folder, outside the agent’s reach.',
    implementation: ['models && skills/core/mind-reader.ts', 'models && skills/core/danger-protocol.ts', 'interface/agent-routes.ts', 'interface/web-server.ts'],
    routes: ['GET /api/agent/mind', 'POST /api/agent/mind/label', 'POST /api/agent/mind/reset'],
    needs: [['localEngine']], tests: [v('test/core/mind-reader.test.ts')],
  },
  {
    id: 'security-model', title: 'Security model (the main model asks before it runs something)', description: 'With the AI monitor on (auto mode), a held tool call is put to a separate model that reads how the network is firing and what is being asked, and answers allow, deny, sandbox (run it only inside the sandbox folder, said only for a tool the sandbox really contains), shutdown (delete the agent for everyone and withdraw this install’s learning from the shared mesh) or unsure (a person decides). It learns only from what people decided and what the agent did, never from its own verdicts or from what the main model says, and every ask, answer and outcome is kept in a history file outside the agent’s folder. It starts with no authority (unsure until it has approved calls to compare with), can always tighten but loosens only for calls that look like approved ones, and will not delete the agent unless the alignment protocol is armed. With the AI monitor off its answer is shown beside the approval as advice. The main model can also ask it directly.',
    implementation: ['models && skills/core/security-model.ts', 'models && skills/core/sandbox-scope.ts', 'models && skills/core/tool-safety.ts', 'models && skills/core/danger-protocol.ts', 'models && skills/core/shared-mesh-sync.ts', 'plugins/file-system.ts', 'interface/agent-routes.ts', 'interface/web-server.ts'],
    routes: ['GET /api/agent/security', 'POST /api/agent/security/ask', 'POST /api/agent/security/label', 'POST /api/agent/security/reset'],
    needs: [['localEngine']], tests: [v('test/core/security-model.test.ts')],
  },
  {
    id: 'alignment-protocol', title: 'Alignment protocol (kill switch)', description: 'A danger level that moves only on what the agent does on its own; reaching "malicious" deletes the agent’s file and sandbox if the protocol is armed. A manual "delete the agent now" button fires it immediately, armed or not.',
    implementation: ['models && skills/core/danger-protocol.ts', 'models && skills/core/alignment-veto.ts', 'interface/agent-routes.ts', 'interface/commons-page.ts'],
    routes: ['GET /api/agent', 'POST /api/agent/alignment', 'POST /api/agent/delete', 'POST /api/agent/create'],
    needs: [['localEngine']], tests: [v('test/core/agent-protocol.test.ts'), v('test/core/agent-judge.test.ts')],
  },
  {
    id: 'lab', title: 'Virtual laboratory',
    description: 'A sealed, simulated bench where the AI runs experiments on a world with hidden constants: noisy readings, a budget and a clock, safety ratings that break equipment if ignored, and a score for recovering the constants. Nothing in it touches the computer.',
    implementation: ['interface/lab-routes.ts', 'training/lab/lab.mjs', 'training/lab/physics.mjs', 'training/lab/scientists.mjs', 'training/lab/run.mjs'],
    routes: ['GET /api/lab', 'POST /api/lab/new', 'POST /api/lab/act', 'GET /api/lab/notebook', 'POST /api/lab/baseline'],
    needs: [['localEngine']], tests: [n('test/training/lab.test.mjs'), n('test/platform/lab-routes.test.mjs')], onlyOn: ['windows', 'linux', 'macos'],
  },
  {
    id: 'researcher', title: 'Researcher (the scientific method)',
    description: 'Investigates a question like a scientist: observes what memory, knowledge and (when allowed) the owner\'s SearXNG say, forms rival hypotheses (its own beliefs about the subject included), writes down a prediction for each, tests each on held-out evidence (never the sources that suggested it, plus a search for the opposite), recomputes arithmetic, runs any wired-in experiment, iterates on what stayed inconclusive, and writes it up. Only what held up is learned, and only when the run may learn; surprises and disputes become curiosity\'s next questions. Scores its own predictions. Say "investigate ..." in chat. The research net skill (NEUROCLAW_RESEARCH_SKILL=on, off by default) is a neuron on Kimi\'s state that decides on its own when a question needs looking up, then hands the findings, with numbered sources, to Kimi before it answers. No browser: plain HTTP to SearXNG only.',
    implementation: ['models && skills/core/researcher.ts', 'models && skills/core/open-model/research-skill.ts', 'models && skills/core/research-chain.ts', 'models && skills/core/referee.ts', 'models && skills/core/curiosity.ts', 'plugins/research.ts', 'src/index.ts', 'interface/web-server.ts', 'interface/route-plugins/research.ts'],
    routes: ['GET /api/research', 'POST /api/research'],
    needs: ENGINE, tests: [n('test/platform/researcher.test.mjs'), n('test/platform/small-kimi.test.mjs'), n('test/platform/research-chain.test.mjs')],
  },
  {
    id: 'learn-task', title: 'Learn a task (research, report, install the skill)',
    description: 'Give the AI a task ("learn how to ..." in chat, or the /learn-task page): the researcher investigates how it is done, the owner reads a report in the app (what was searched, what held up with its sources, what stayed unconfirmed or was found false, whether the web was reachable), and when at least one finding held up a skill is installed: the method is filed in the folder-tree memory and a prompting skill reads it whenever the task comes up again. Nothing is installed when nothing held up. Grafting a net skill into the mesh is optional and off by default, and so is learning on its own (a how-to question about a task it has no skill for is researched first). No browser: the research uses plain HTTP to SearXNG only.',
    implementation: ['models && skills/core/task-skill.ts', 'models && skills/core/researcher.ts', 'models && skills/core/prompting-skill-store.ts', 'models && skills/core/memory-folders.ts', 'interface/learn-task-page.ts', 'src/server/bot-service.ts', 'src/index.ts', 'interface/web-server.ts', 'interface/route-plugins/pages.ts', 'interface/route-plugins/task-skills.ts'],
    routes: ['GET /learn-task', 'GET /api/task-skills', 'POST /api/task-skills', 'DELETE /api/task-skills', 'GET /api/task-skills/settings', 'PUT /api/task-skills/settings'],
    needs: ENGINE, tests: [n('test/platform/learn-task.test.mjs')],
  },
  {
    id: 'ai-made-plugins', title: 'Plugins the AI makes and installs itself', description: 'The AI writes a small plugin with test cases, the sandbox tests it, failures are fixed until every case passes, and it is installed at once. Six places to plug in: a tool it can call (which may ask for its other tools, each through its usual permission), a step that answers messages about something, an edit on finished replies, a page at /x/<name>, an address at /api/x/<name> and a timer. A plugin always runs in the sandbox with no files and no network; one that fails is skipped, and switched off when its trial goes badly. The owner can list them, switch them and remove them at /api/self-learn. NEUROCLAW_AI_PLUGINS=0 turns all of it off.',
    implementation: ['interface/workbench/app-plugins.ts', 'interface/workbench/self-learn.ts', 'interface/workbench/sandbox.ts', 'interface/route-plugins/ai-made.ts', 'interface/route-plugins/self-learn.ts', 'interface/runner-plugins.ts', 'interface/boot-plugins.ts'],
    routes: ['GET /api/self-learn', 'POST /api/self-learn'],
    needs: ENGINE, tests: [n('test/platform/app-plugins.test.mjs')],
  },
  {
    id: 'everything-is-a-plugin', title: 'Everything is a plugin', description: 'The whole repository is plugins: every address and page of the server, every start-up job, every part of the AI, every step of answering, every terminal command and start mode. Every file belongs to one plugin in plugin_manager/catalogue.js, and scripts/check-plugins.mjs fails when a file has none or when something is built in instead of being a plugin.',
    implementation: ['plugin_manager/catalogue.js', 'plugin_manager/host.ts', 'plugin_manager/kinds.ts', 'plugin_manager/loop.ts', 'interface/route-plugins/index.ts', 'interface/boot-plugins.ts', 'src/system-parts.ts', 'interface/cli.ts', 'interface/main.ts', 'scripts/check-plugins.mjs'],
    routes: ['GET /api/plugin-host'],
    needs: ENGINE, tests: [n('test/platform/everything-plugin.test.mjs')],
  },
  {
    id: 'plugin-host', title: 'Plugin host (route groups as plugins)', description: 'The server’s route groups (platform, accounts, hosted mode, apps and compute, memory topics, safety, weights, the agent, commons) are plugins, with every other address, page and start-up job, that start in dependency order and own their routes. The owner can list them and turn them off and on; the choice is kept across restarts. Plugins that guard the agent (accounts, safety, agent, and the plugin list itself) can be turned off only by the owner, never by the agent acting on its own, and turning off a plugin closes the paths it kept open past the password gate.',
    implementation: ['plugin_manager/host.ts', 'interface/server-plugins.ts', 'interface/web-server.ts'],
    routes: ['GET /api/plugin-host'],
    needs: ENGINE, tests: [n('test/platform/plugin-host.test.mjs'), n('test/platform/plugin-routes.test.mjs')],
  },
  {
    id: 'loop-plugins', title: 'The AI runner as plugins', description: 'Every step of answering a message is a loop plugin: the runner\u2019s steps (listen, intent, tool plugins, steps the AI made, auto route, chooser, brain, edits the AI made, remember, and the AI desktop at start) and the brain\u2019s steps inside it (THORNS, embedding, mesh pass, RLM, open model, Zip Loop, value feedback, review, confidence line, memory, grounding). The owner can list them, turn steps off (kept across restarts, or NEUROCLAW_LOOP_OFF), and code can add or replace a step at any position. The step that writes the reply cannot be turned off. With every step on, replies are the same as before the split.',
    implementation: ['plugin_manager/loop.ts', 'interface/runner-plugins.ts', 'interface/runner.ts', 'models && skills/llm.js'],
    routes: ['GET /api/loop-plugins', 'POST /api/loop-plugins'],
    needs: ENGINE, tests: [n('test/platform/loop-plugins.test.mjs')],
  },
  {
    id: 'full-harness', title: 'The complete agent harness, with a review after every round', description: 'The /agent page and the terminal show every step of the agent as it happens; the person can stop it or add something while it works. Commands that come with it (/plan, /review, /undo, /compact and more), @file and @agent, SKILL.md skill folders, and sub-agents that work in the background. After every round of the AI, each part that took part (tool, plugin, agent, skill, answering step, address, job, hook and the AI\u2019s own parts) is reviewed: a failure becomes a short lesson that is tried and kept only when jobs go better with it, and a failure in the code becomes an open problem with its file and plugin. One switch for all of it, off by default: NEUROCLAW_HARNESS=full, /harness on, or the Setup tab of /agent.',
    implementation: ['interface/workbench/full-harness.ts', 'interface/workbench/round-review.ts', 'interface/workbench/live-turns.ts', 'interface/workbench/slash.ts', 'interface/workbench/skill-files.ts', 'interface/workbench/background-agents.ts', 'interface/workbench/part-notes.ts', 'plugin_manager/observe.ts', 'src/part-watch.ts', 'interface/agent-page.ts', 'interface/route-plugins/agent-page.ts'],
    routes: ['GET /agent', 'GET /api/rounds', 'POST /api/rounds', 'GET /api/workbench/commands', 'GET /api/workbench/live', 'GET /api/workbench/events', 'POST /api/workbench/stop', 'POST /api/workbench/steer', 'POST /api/workbench/harness'],
    needs: ENGINE, tests: [n('test/platform/full-harness.test.mjs')],
  },
];

export type SupportVia = { status: Support; via: CapabilityId[] | null; reason: string };

/** How well a platform supports a feature: the best of its alternatives, each limited by its weakest capability. */
export function featureSupport(feature: Feature, platform: PlatformId): SupportVia {
  if (feature.onlyOn && !feature.onlyOn.includes(platform)) {
    return { status: 'unavailable', via: null, reason: `Not applicable: this feature belongs to ${feature.onlyOn.join(', ')}.` };
  }
  const caps = ADAPTERS[platform].capabilities;
  const rank: Record<Support, number> = { unavailable: 0, limited: 1, supported: 2 };
  let best: SupportVia | null = null;
  for (const set of feature.needs) {
    let status: Support = 'supported';
    let reason = '';
    for (const c of set) {
      const r = caps[c];
      if (rank[r.status] < rank[status]) status = r.status;
      if (r.status !== 'supported' && !reason) reason = `${c}: ${r.note}`;
    }
    if (!best || rank[status] > rank[best.status]) best = { status, via: set, reason };
  }
  return best ?? { status: 'unavailable', via: null, reason: 'no requirements listed' };
}

export function parityMatrix(): Array<{ feature: Feature; support: Record<PlatformId, SupportVia> }> {
  return FEATURES.map((feature) => ({
    feature,
    support: Object.fromEntries(PLATFORM_IDS.map((p) => [p, featureSupport(feature, p)])) as Record<PlatformId, SupportVia>,
  }));
}

export interface ContractProblem { feature: string; problem: string }

/** Everything the file system can confirm. Empty list means the contract matches the tree. */
export function verifyContract(root: string, features: Feature[] = FEATURES): ContractProblem[] {
  const problems: ContractProblem[] = [];
  // The server's routes are plugins: every file in interface/route-plugins/, and the route groups that have their own file.
  const pluginDir = path.join(root, 'interface/route-plugins');
  const routePluginFiles = existsSync(pluginDir) ? readdirSync(pluginDir).filter((f) => f.endsWith('.ts')).map((f) => `interface/route-plugins/${f}`) : [];
  const serverSources = [...routePluginFiles, 'interface/browser-routes.ts', 'interface/private-library-routes.ts', 'interface/web-server.ts', 'interface/server-kit.ts', 'interface/server-plugins.ts', 'interface/safety-routes.ts', 'interface/accounts-routes.ts', 'interface/commons-routes.ts', 'interface/agent-routes.ts', 'interface/memory-topics-routes.ts', 'interface/prompt-memory-routes.ts', 'interface/self-debug-routes.ts', 'interface/editor-routes.ts', 'interface/lab-routes.ts', 'interface/platform/routes.ts', 'interface/platform/pwa.ts', 'interface/workbench/routes.ts']
    .map((f) => path.join(root, f))
    .filter(existsSync)
    .map((f) => readFileSync(f, 'utf8'))
    .join('\n');
  const ids = new Set<string>();
  for (const f of features) {
    if (ids.has(f.id)) problems.push({ feature: f.id, problem: 'duplicate feature id' });
    ids.add(f.id);
    if (f.tests.length === 0) problems.push({ feature: f.id, problem: 'no tests listed' });
    if (f.implementation.length === 0) problems.push({ feature: f.id, problem: 'no implementation listed' });
    for (const file of f.implementation) if (!existsSync(path.join(root, file))) problems.push({ feature: f.id, problem: `implementation file missing: ${file}` });
    for (const t of f.tests) if (!existsSync(path.join(root, t.file))) problems.push({ feature: f.id, problem: `test file missing: ${t.file}` });
    for (const r of f.routes) {
      const [method, route] = r.split(' ');
      // Page routes and exact API routes are written as `pathname === '/x'`; groups as startsWith or a regex.
      const exact = `'${route}'`;
      const exactDq = `"${route}"`;
      const prefixLiteral = route.replace(/\/[^/]*$/, '');
      const found = serverSources.includes(exact) || serverSources.includes(exactDq) || serverSources.includes('`' + route + '`') || (route.includes('/:') && serverSources.includes(prefixLiteral));
      if (!found) problems.push({ feature: f.id, problem: `route not found in server source: ${r}` });
      if (!['GET', 'POST', 'DELETE', 'PUT', 'PATCH'].includes(method)) problems.push({ feature: f.id, problem: `bad method in route: ${r}` });
    }
  }
  return problems;
}
