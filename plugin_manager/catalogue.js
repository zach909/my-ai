/**
 * The plugins this repository is made of (AGENTS.md, "EVERYTHING IS A PLUGIN"). Every file belongs to exactly one.
 *
 *   id     the plugin
 *   what   what it is for
 *   off    how it is turned off or replaced while the app runs. Missing: the others import its code directly or it is not
 *          part of the running app, so it can only be changed as a whole.
 *   files  its files; `folder/*` is everything under that folder. A plugin that is a list of smaller ones (every server
 *          address, every part of the AI) is listed once here; the smaller ones are in GET /api/plugin-host.
 *
 * `node scripts/check-plugins.mjs` fails when a file belongs to no plugin or to two, so a new file needs a line here.
 */
export const CATALOGUE = [
  {
    id: 'plugin-host',
    what: 'The one thing that loads the others: contracts, host, hub, loop chains, registry, this list.',
    files: [
      'plugin_manager/catalogue.js', 'plugin_manager/catalogue.d.ts', 'plugin_manager/host.ts',
      'plugin_manager/kinds.ts', 'plugin_manager/observe.ts', 'plugin_manager/loop.ts', 'plugin_manager/index.ts', 'plugin_manager/sdk.ts',
      'plugin_manager/types.ts', 'plugin_manager/loader.ts', 'plugin_manager/registry.ts',
      'plugin_manager/registry-data.ts', 'plugin_manager/capability-router.ts', 'plugin_manager/jsonl-storage.ts',
      'plugin_manager/__init__.py', 'plugin_manager/manager.py',
    ],
  },
  {
    id: 'start-modes',
    what: 'Ways to start the app: web, chat, run, tui, wb, embedded, cli.',
    off: 'modes.register() in interface/main.ts',
    files: [
      'interface/main.ts', 'interface/index.js', 'interface/index.d.ts', 'interface/types.js', 'interface/types.d.ts',
    ],
  },
  {
    id: 'terminal-commands',
    what: 'The commands of the terminal, one plugin each.',
    off: 'cli.hub',
    files: [
      'interface/cli.ts', 'interface/chat-terminal.ts', 'interface/persistent-shell.js',
      'interface/persistent-shell.d.ts',
    ],
  },
  {
    id: 'system-parts',
    what: 'Every part of the AI, one plugin each: brain, memory, planner, hive, critic, curiosity and the rest.',
    off: 'NEUROCLAW_PARTS_OFF, replaceSystemPart()',
    files: [
      'src/index.ts', 'src/system-parts.ts', 'src/part-watch.ts', 'src/lib/*', 'src/server/*',
    ],
  },
  {
    id: 'answer-steps',
    what: 'Every step of answering a message, one plugin each.',
    off: '/api/loop-plugins, NEUROCLAW_LOOP_OFF',
    files: [
      'interface/runner.ts', 'interface/runner-plugins.ts', 'models && skills/llm.js', 'models && skills/llm.d.ts',
    ],
  },
  {
    id: 'web-server',
    what: 'Listens, checks who is asking, then hands every request to the route plugins.',
    files: [
      'interface/web-server.ts', 'interface/server-kit.ts', 'interface/server-plugins.ts',
      'interface/http-compress.ts', 'interface/captured-response.ts', 'interface/encryption.js', 'interface/encryption.d.ts',
      'interface/capabilities.js', 'interface/capabilities.d.ts',
    ],
  },
  {
    id: 'server-routes',
    what: 'Every other address of the server, one plugin a file.',
    off: '/api/plugin-host/<id>/disable',
    files: [
      'interface/route-plugins/*', 'interface/screen-page.ts',
    ],
  },
  {
    id: 'server-start-jobs',
    what: 'What the server does when it starts, one plugin a job.',
    off: '/api/plugin-host/<id>/disable',
    files: [
      'interface/boot-plugins.ts',
    ],
  },
  {
    id: 'platform',
    what: 'Settings, app info, updates, AI OS, install files, the Store page and the feature contract.',
    off: 'its route plugin in /api/plugin-host',
    files: [
      'interface/platform/adapters.ts', 'interface/platform/ai-os-layers.ts', 'interface/platform/ai-os.ts',
      'interface/platform/app-paths.ts', 'interface/platform/builder-page.ts',
      'interface/platform/desktop-shortcuts.ts', 'interface/platform/embedded-transport.ts',
      'interface/platform/feature-contract.ts', 'interface/platform/icon.ts', 'interface/platform/browser-icon.ts', 'interface/platform/kos-apps.ts',
      'interface/platform/lan-address.ts',
      'interface/platform/os-commands.ts', 'interface/platform/pwa.ts', 'interface/platform/release-manifest.ts',
      'interface/platform/routes.ts', 'interface/platform/self-improvement-page.ts',
      'interface/platform/settings-page.ts', 'interface/platform/settings-store.ts',
      'interface/platform/store-page.ts', 'interface/platform/update.ts', 'interface/platform/version.ts',
    ],
  },
  {
    id: 'accounts-server',
    what: 'Accounts, logging in and hosted mode in the server.',
    off: 'its route plugin in /api/plugin-host',
    files: [
      'interface/accounts-page.ts', 'interface/accounts-routes.ts', 'interface/hosted-routes.ts',
    ],
  },
  {
    id: 'safety-server',
    what: 'Risky tools, approvals, danger level and the agent\'s limits in the server.',
    off: 'its route plugin in /api/plugin-host',
    files: [
      'interface/safety-routes.ts', 'interface/agent-routes.ts', 'interface/system-access.js',
      'interface/system-access.d.ts',
    ],
  },
  {
    id: 'commons-server',
    what: 'Points, projects, the hive and sharing in the server.',
    off: 'its route plugin in /api/plugin-host',
    files: [
      'interface/private-library-routes.ts', 'interface/store-activation.ts',
      'interface/commons-page.ts', 'interface/commons-routes.ts', 'interface/hive-page.ts',
      'interface/sharing-page.ts', 'interface/corona-routes.ts',
    ],
  },
  {
    id: 'memory-server',
    what: 'Memory topics and prompt memory in the server.',
    off: 'its route plugin in /api/plugin-host',
    files: [
      'interface/memory-topics-routes.ts', 'interface/prompt-memory-routes.ts',
    ],
  },
  {
    id: 'weights-server',
    what: 'The weights page, the net maker and the lab.',
    off: 'its route plugin in /api/plugin-host',
    files: [
      'interface/weights-page.ts', 'interface/neurons-page.ts', 'interface/weights-routes.ts', 'interface/editor-page.ts',
      'interface/editor-routes.ts', 'interface/lab-routes.ts', 'interface/self-debug-routes.ts',
      'interface/self-improvement-data.ts', 'interface/rsi-progress.ts', 'interface/learn-task-page.ts',
    ],
  },
  {
    id: 'chat-page',
    what: 'The chat page, popup and what is drawn in them.',
    files: [
      'interface/chat-page.ts', 'interface/chat-kit.ts', 'interface/chat-list.ts', 'interface/people-chat.ts', 'interface/team-mode-picker.ts', 'interface/chat-icons.ts', 'interface/pill-page.ts',
      'interface/ambient.ts', 'interface/depth.ts', 'interface/avatar.ts', 'interface/avatar-body.ts', 'models && skills/core/body-control.ts', 'plugins/body.ts', 'interface/thinking-icon.ts',
      'interface/popup-actions.ts', 'interface/popup-window.ts', 'interface/popup-database-page.ts',
      'models && skills/core/popup-database.ts',
      'interface/chat-page.ts', 'interface/chat-kit.ts', 'interface/chat-list.ts', 'interface/people-chat.ts', 'interface/team-mode-picker.ts', 'interface/hive-tools-bar.ts', 'interface/password-notice.ts', 'interface/chat-icons.ts', 'interface/pill-page.ts',
      'interface/ambient.ts', 'interface/avatar.ts', 'interface/thinking-icon.ts',
      'interface/thinking-page.ts', 'interface/solids.ts', 'interface/command-icons.ts', 'interface/net-skill-icon.ts', 'interface/rsi-icon.ts', 'interface/code-panel.ts', 'interface/voice-orb.ts',
      'interface/visuals.ts', 'interface/prompt-buttons.ts', 'interface/harness-ui.ts', 'interface/sources.ts',
      'interface/uploads.ts', 'interface/chat-context.ts', 'interface/chat-plus.ts', 'interface/chat-neuron.ts', 'interface/collab-panel.ts', 'interface/response-audio.ts', 'interface/response-bundle.ts', 'interface/message-bundle.ts',
      'interface/response-edits.ts', 'interface/response-formats.ts', 'interface/response-prediction.ts',
      'interface/index.html', 'interface/static/*',
    ],
  },
  {
    id: 'voice-skill',
    what: 'The voice net skill: knows the owner\'s taught phrases, listens for a question after a wake phrase, and looks around the computer for it.',
    off: 'boot-voice-skill in /api/plugin-host, or its switch on /popup-database',
    files: [
      'interface/voice-skill.ts', 'models && skills/core/voice-net.ts', 'models && skills/core/voice-look.ts',
    ],
  },
  {
    id: 'voices',
    what: 'The text to voice net skill: reads text aloud in a lot of voices.',
    off: 'its two read-aloud switches on /voices, and "reader" in the list of AIs',
    files: [
      'interface/voices.ts', 'interface/voices-page.ts', 'models && skills/core/voice-box.ts', 'models && skills/core/reading-net.ts',
      'models && skills/core/reading-net-weights.ts', 'models && skills/core/reading-words.ts',
    ],
  },
  {
    id: 'app-launcher',
    what: 'Opening apps on this computer.',
    files: [
      'interface/app-launcher.js', 'interface/app-launcher.d.ts', 'interface/app-launcher.html',
      'interface/multi-desktop.ts',
    ],
  },
  {
    id: 'python-server',
    what: 'The older Python server.',
    files: [
      'interface/server.py', 'interface/seed_skills.py',
    ],
  },
  {
    id: 'agent-harness',
    what: 'The agent\'s tools, sessions, permissions, hooks and tool servers.',
    off: 'NEUROCLAW_AGENT_TOOLS, workbench-routes',
    files: [
      'interface/workbench/split-turn.ts', 'interface/workbench/browser-bridge.ts', 'interface/browser-routes.ts',
      'interface/workbench/agent-executor.ts', 'interface/workbench/agent-tools.ts', 'interface/workbench/agents.ts',
      'interface/workbench/agent-prompter.ts', 'interface/workbench/net-rounds.ts',
      'interface/workbench/autonomy.ts', 'interface/workbench/pulse-neuron.ts', 'interface/workbench/bundles.ts', 'interface/workbench/chat-tools.ts',
      'interface/workbench/blank-files.ts', 'interface/workbench/blank-kinds.ts', 'interface/workbench/checkpoints.ts', 'interface/workbench/cli.ts', 'interface/workbench/commands.ts',
      'interface/workbench/compaction.ts', 'interface/workbench/context-cleaner.ts',
      'interface/workbench/diagnostics.ts', 'interface/workbench/dial-profiles.ts', 'interface/workbench/diff.ts',
      'interface/workbench/extensions.ts', 'interface/workbench/forever-jobs.ts', 'interface/workbench/gate-bridge.ts',
      'interface/workbench/harness-config.ts', 'interface/workbench/harness-max.ts', 'interface/workbench/headless.ts',
      'interface/workbench/hooks.ts', 'interface/workbench/instructions.ts', 'interface/workbench/jsonrpc.ts',
      'interface/workbench/kos-tools.ts', 'interface/workbench/mcp.ts', 'interface/workbench/music-tool.ts', 'interface/workbench/body-tool.ts',
      'interface/workbench/netguard.ts', 'interface/workbench/observers.ts', 'interface/workbench/passwords.ts',
      'interface/workbench/paths.ts', 'interface/workbench/permissions.ts', 'interface/workbench/routes.ts',
      'interface/workbench/routing.ts', 'interface/workbench/runtime-tools.ts', 'interface/workbench/code-lookup.ts', 'interface/workbench/code-tools.ts', 'interface/workbench/loop-tools.ts', 'interface/workbench/self-improve.ts', 'interface/workbench/service.ts',
      'interface/workbench/sessions.ts', 'interface/workbench/task-maker.ts', 'interface/workbench/teams.ts', 'interface/workbench/text-utils.ts',
      'interface/workbench/tool-loop.ts', 'interface/workbench/tool-protocol.ts', 'interface/workbench/trust.ts',
      'interface/workbench/tui.ts', 'interface/workbench/usage.ts', 'interface/workbench/user-actions.ts', 'interface/workbench/user-tools.ts', 'interface/workbench/store-tools.ts', 'interface/workbench/wake-hooks.ts', 'interface/workbench/automations.ts',
      'interface/workbench/workbench.ts', 'interface/agent-page.ts', 'interface/workbench/background-agents.ts',
      'interface/workbench/full-harness.ts', 'interface/workbench/live-turns.ts',
      'interface/workbench/skill-files.ts', 'interface/workbench/slash.ts',
    ],
  },
  {
    id: 'ai-made-plugins',
    what: 'Plugins the AI makes, tests in the sandbox and installs itself.',
    off: 'NEUROCLAW_AI_PLUGINS=0',
    files: [
      'interface/workbench/app-plugins.ts', 'interface/workbench/self-learn.ts', 'interface/workbench/learnables.ts',
      'interface/workbench/self-extend.ts', 'interface/workbench/round-review.ts',
      'interface/workbench/part-notes.ts', 'interface/workbench/known-parts.ts', 'interface/workbench/sandbox.ts',
    ],
  },
  {
    id: 'tool-plugins',
    what: 'The tools the AI can use: files, calendar, camera, desktop, browser, messages and the rest, one plugin a file.',
    off: 'plugin registry: /api/plugins',
    files: [
      'plugins/account-info.ts', 'plugins/app-diagnostics.ts', 'plugins/browser.ts', 'plugins/calendar.ts',
      'plugins/call-history.ts', 'plugins/camera.ts', 'plugins/computer-access.ts', 'plugins/contacts.ts',
      'plugins/desktop.ts', 'plugins/eeg-decoder.ts', 'plugins/eeg.ts', 'plugins/email.ts', 'plugins/file-system.ts',
      'plugins/github-publish.ts', 'plugins/hive.ts', 'plugins/index.ts', 'plugins/linux-permission-plugin.ts',
      'plugins/linux-permission-tools.ts', 'plugins/linux-sandbox.ts', 'plugins/location.ts',
      'plugins/memory-topics.ts', 'plugins/messaging.ts', 'plugins/microphone.ts', 'plugins/multi-input.ts',
      'plugins/notifications.ts', 'plugins/os-commands.ts', 'plugins/other-devices.ts', 'plugins/passkeys.ts',
      'plugins/phone-calls.ts', 'plugins/radios.ts', 'plugins/research.ts', 'plugins/robotics.ts', 'plugins/runtime-commands.ts', 'plugins/command-neurons.ts',
      'plugins/schedule.ts', 'plugins/screenshots.ts', 'plugins/scripts.ts', 'plugins/searxng.ts',
      'plugins/self_replicate.ts', 'plugins/store.ts', 'plugins/tasks.ts', 'plugins/terminal.ts', 'plugins/tools.ts',
      'plugins/voice-activation.ts', 'plugins/wiki.ts',
    ],
  },
  {
    id: 'python-tool-plugins',
    what: 'The Python side\'s tools, one plugin a file.',
    files: [
      'plugins/__init__.py', 'plugins/plugin_base.py', 'plugins/plugin_browser.py', 'plugins/plugin_calendar.py',
      'plugins/plugin_camera.py', 'plugins/plugin_contacts.py', 'plugins/plugin_desktop.py', 'plugins/plugin_email.py',
      'plugins/plugin_filesystem.py', 'plugins/plugin_location.py', 'plugins/plugin_microphone.py',
      'plugins/plugin_notifications.py', 'plugins/plugin_robotics.py', 'plugins/plugin_screenshot.py',
      'plugins/plugin_self_replicate.py', 'plugins/plugin_selfheal.py', 'plugins/plugin_terminal.py',
      'plugins/plugin_voice.py', 'plugins/test_plugin_desktop.py', 'plugins/test_plugin_selfheal.py',
      'plugins/test_plugin_terminal.py', 'plugins/SELF_REPLICATION_GUIDE.md', 'plugins/extensions/*',
    ],
  },
  {
    id: 'ai-brain',
    what: 'The neural mesh the AI thinks with: OneBrain, the unified brain, neurons, islands, the worker pool.',
    files: [
      'models && skills/core/onebrain.ts', 'models && skills/core/unified-brain.ts',
      'models && skills/core/neurons.ts', 'models && skills/core/complex.ts', 'models && skills/core/dual.ts',
      'models && skills/core/effort.ts', 'models && skills/core/mesh-worker-pool.ts',
      'models && skills/core/mesh-worker-thread.ts', 'models && skills/core/weight-islands.ts',
      'models && skills/core/value-range.ts', 'models && skills/core/elastic-core.ts',
      'models && skills/core/elastic-district.ts', 'models && skills/core/elastic-grad.ts',
      'models && skills/core/connectivity-rounding.ts', 'models && skills/core/quantum-pqc.ts',
      'models && skills/core/native-kernels.ts', 'models && skills/core/yes-no.ts', 'models && skills/core/experts.ts',
      'models && skills/core/expert.js', 'models && skills/core/expert.d.ts', 'models && skills/core/rlm.ts',
      'models && skills/core/thorns.js', 'models && skills/core/thorns.d.ts', 'models && skills/core/next-message.ts',
      'models && skills/core/continuous-learning.ts', 'models && skills/core/pipeline.ts',
      'models && skills/core/runtime.ts', 'models && skills/core/index.ts', 'models && skills/core/equation.ts',
      'models && skills/hyperdimensional.js', 'models && skills/hyperdimensional.d.ts', 'models && skills/neuron.js',
      'models && skills/neuron.d.ts', 'models && skills/rlm.js', 'models && skills/rlm.d.ts',
      'models && skills/simulation.js', 'models && skills/simulation.d.ts', 'models && skills/trainer.ts',
      'models && skills/index.js', 'models && skills/index.d.ts', 'models && skills/index.jsonl',
      'models && skills/onebrain-memory.js', 'models && skills/onebrain-memory.d.ts', 'models && skills/onebrain/*',
    ],
  },
  {
    id: 'ai-connection-ops',
    what: 'Math operations a network connection can carry.',
    files: [
      'models && skills/core/connection-ops/*',
    ],
  },
  {
    id: 'ai-alt-components',
    what: 'Alternative network parts, each behind a switch.',
    files: [
      'models && skills/core/alt-components.ts', 'models && skills/core/alt/*',
    ],
  },
  {
    id: 'ai-zip-loop',
    what: 'The Zip Loop: input and output as zip bits, stop marks, speech.',
    files: [
      'models && skills/core/zip-archive.ts', 'models && skills/core/zip-halt.ts',
      'models && skills/core/zip-io-loop.ts', 'models && skills/core/zip-io.ts', 'models && skills/core/zip-review.ts',
      'models && skills/core/zip-speech.ts', 'models && skills/core/tool-zip.ts',
      'models && skills/core/live-unzip.ts', 'models && skills/core/draft-fill.ts',
    ],
  },
  {
    id: 'ai-open-model',
    what: 'The open model: loading, running, converting and teaching it.',
    off: 'NEUROCLAW_OPEN_MODEL=off',
    files: [
      'models && skills/core/open-model/*', 'models && skills/core/hardware-flags.ts', 'models && skills/model-manager.js', 'models && skills/model-manager.d.ts',
    ],
  },
  {
    id: 'ai-quantizer',
    what: 'Making weights smaller and choosing how for this computer.',
    files: [
      'models && skills/core/quantization-config.ts', 'models && skills/core/quantization-hardware.ts',
      'models && skills/core/quantization-scheduler.ts', 'models && skills/core/quantizer.ts',
    ],
  },
  {
    id: 'ai-weight-editor',
    what: 'The weight editor, net maker and compiler.',
    files: [
      'models && skills/core/weight-editor.ts', 'models && skills/core/code-to-net.ts',
      'models && skills/core/neuro-build.ts', 'models && skills/core/neuro-lang.ts',
      'models && skills/core/mod-apply.ts',
    ],
  },
  {
    id: 'ai-net-skills',
    what: 'Net skills: small networks grafted on for one job.',
    files: [
      'models && skills/core/ai-skill-switch.ts', 'models && skills/core/ai-skills.ts',
      'models && skills/core/net-search.ts', 'models && skills/core/net-skill-accuracy.ts',
      'models && skills/core/net-skill-graft.ts', 'models && skills/core/net-skill-mesh.ts',
      'models && skills/core/net-skill-router.ts', 'models && skills/core/net-skill-store.ts',
      'models && skills/core/domain-skills.ts', 'models && skills/core/skill-freeze.ts',
    ],
  },
  {
    id: 'ai-prompting-skills',
    what: 'Prompting skills: guidance called up when a request needs it.',
    files: [
      'models && skills/core/prompting-skill-store.ts', 'models && skills/core/prompting-skill.ts',
      'models && skills/core/prompting-skills.ts', 'models && skills/core/prompt-library.ts',
      'models && skills/core/prompt-optimizer.ts', 'models && skills/core/skill-library.ts',
      'models && skills/core/skill-upload-store.ts', 'models && skills/core/map-prompts.ts',
      'models && skills/core/agent-skill.ts', 'models && skills/core/port-skill.ts',
      'models && skills/core/task-skill.ts', 'models && skills/core/task-training.ts',
    ],
  },
  {
    id: 'ai-memory',
    what: 'What the AI remembers: long-term, working, topics, chat and prompt memory.',
    files: [
      'models && skills/core/long-term-memory.ts', 'models && skills/core/memory-folders.ts',
      'models && skills/core/search-database.ts', 'models && skills/core/working-memory.ts', 'models && skills/core/prompt-memory.ts',
      'models && skills/core/context-compressor.ts', 'models && skills/core/context-replay.ts',
      'models && skills/core/thread-context.ts', 'models && skills/core/user-context.ts',
      'models && skills/core/user-profile-store.ts', 'models && skills/core/folder-tree.ts',
      'models && skills/core/folder-organizer.ts', 'models && skills/core/knowledge-graph.ts',
    ],
  },
  {
    id: 'ai-chat',
    what: 'Chats: history, groups, archive, attachments, shared chats.',
    files: [
      'models && skills/core/split-chat.ts', 'models && skills/core/team-modes.ts', 'models && skills/core/hive-tools.ts', 'models && skills/core/people-chat.ts', 'models && skills/core/chat-stop.ts',
      'models && skills/core/chat-archive.ts', 'models && skills/core/chat-attachments.ts',
      'models && skills/core/chat-group.ts', 'models && skills/core/chat-history-store.ts',
      'models && skills/core/chat-organizer.ts', 'models && skills/core/chat-tidy.ts', 'models && skills/core/shared-chat-store.ts',
      'models && skills/core/thinking-stream.ts', 'models && skills/core/questions.ts',
      'models && skills/core/live-content.ts', 'models && skills/core/os-buttons.ts',
      'models && skills/core/visual-apps.ts', 'models && skills/core/stroke-glyphs.ts',
    ],
  },
  {
    id: 'ai-reasoning',
    what: 'Reasoning, planning, prediction and checking.',
    files: [
      'models && skills/core/reasoning-engine.ts', 'models && skills/core/math-engine.ts',
      'models && skills/core/world-model.ts', 'models && skills/core/imagination.ts',
      'models && skills/core/prediction-engine.ts', 'models && skills/core/plan-tracker.ts',
      'models && skills/core/requirement-planner.ts', 'models && skills/core/critic.ts',
      'models && skills/core/discovery-engine.ts', 'models && skills/core/architecture-mapper.ts',
      'models && skills/core/knowledge-transfer.ts', 'models && skills/core/intent-router.ts',
      'models && skills/core/empathy.ts', 'models && skills/core/mind-reader.ts',
    ],
  },
  {
    id: 'ai-self-improvement',
    what: 'Watching itself, finding mistakes and getting better.',
    files: [
      'models && skills/core/self-debug.ts', 'models && skills/core/self-forecast.ts',
      'models && skills/core/self-healer.ts', 'models && skills/core/self-improvement.ts',
      'models && skills/core/self-model.ts', 'models && skills/core/self-monitor.ts',
      'models && skills/core/mistake-tracker.ts', 'models && skills/core/improvement-loop.ts',
      'models && skills/core/autonomous-learner.ts', 'models && skills/core/curiosity.ts',
      'models && skills/core/referee.ts', 'models && skills/core/code-iteration.ts',
      'models && skills/core/performance-monitor.ts', 'models && skills/core/model-rating.ts',
    ],
  },
  {
    id: 'ai-research',
    what: 'Looking things up and learning from what was found.',
    files: [
      'models && skills/core/research-chain.ts', 'models && skills/core/researcher.ts',
    ],
  },
  {
    id: 'ai-hive',
    what: 'The hive: several AIs learning and working together.',
    files: [
      'models && skills/core/hive-chat.ts',
      'models && skills/core/hive-background.ts', 'models && skills/core/hive-learning.ts',
      'models && skills/core/hive-mind.ts', 'models && skills/core/project-hive.ts',
      'models && skills/core/shared-mesh-sync.ts', 'models && skills/core/shared-mesh.ts',
    ],
  },
  {
    id: 'ai-safety',
    what: 'What the AI may do: danger levels, permissions, approvals, vault.',
    files: [
      'models && skills/core/access-manager.ts', 'models && skills/core/access-settings.ts',
      'models && skills/core/action-log.ts', 'models && skills/core/alignment-veto.ts',
      'models && skills/core/block-list.ts', 'models && skills/core/danger-protocol.ts',
      'models && skills/core/doorway-lock.ts', 'models && skills/core/doorways.ts',
      'models && skills/core/name-scrubber.ts', 'models && skills/core/sandbox-scope.ts', 'models && skills/core/password-detector.ts',
      'models && skills/core/security-model.ts', 'models && skills/core/tool-safety.ts',
      'models && skills/core/vault.ts', 'models && skills/core/linux-access-inspect.ts',
      'models && skills/core/linux-privilege-broker.ts', 'models && skills/core/linux-sandbox-store.ts',
      'models && skills/core/remote-access.ts',
    ],
  },
  {
    id: 'ai-accounts',
    what: 'Accounts, hosted mode, points and projects.',
    files: [
      'models && skills/core/accounts.ts', 'models && skills/core/hosted.ts', 'models && skills/core/points.ts',
      'models && skills/core/projects.ts', 'models && skills/core/github-link.ts',
    ],
  },
  {
    id: 'ai-agent',
    what: 'The agent: its loop, tools, workspace, jobs and timing.',
    files: [
      'models && skills/core/agent-capabilities.ts', 'models && skills/core/agent-loop.ts',
      'models && skills/core/agent-organizer.ts', 'models && skills/core/agent-profile.ts',
      'models && skills/core/agent-workspace.ts', 'models && skills/core/ai-lane.ts',
      'models && skills/core/auto-continue.ts', 'models && skills/core/auto-route.ts',
      'models && skills/core/bun-commands.ts', 'models && skills/core/shell-icons.ts', 'models && skills/core/byte-view.ts', 'models && skills/core/program-file.ts',
      'models && skills/core/runtime-engine.ts', 'models && skills/core/runtime-engine-host.ts', 'models && skills/core/bun-loop.ts', 'models && skills/core/mesh-code.ts', 'models && skills/core/writing-neurons.ts', 'models && skills/core/command-loop.ts', 'models && skills/core/loop-net.ts', 'models && skills/core/loop-net-lessons.ts', 'models && skills/core/loop-net-kernel.ts', 'models && skills/core/loop-net.txt', 'models && skills/core/coding-jobs.ts',
      'models && skills/core/runtime-engine.ts', 'models && skills/core/runtime-engine-host.ts', 'models && skills/core/plain-javascript.ts', 'models && skills/core/bun-loop.ts', 'models && skills/core/mesh-code.ts', 'models && skills/core/command-loop.ts', 'models && skills/core/loop-net.ts', 'models && skills/core/loop-net-lessons.ts', 'models && skills/core/loop-net-kernel.ts', 'models && skills/core/loop-net.txt', 'models && skills/core/coding-jobs.ts',
      'models && skills/core/engine-chooser.ts', 'models && skills/core/engine-router.ts',
      'models && skills/core/task-net-data.ts', 'models && skills/core/task-net.ts', 'models && skills/core/prompt-net-data.ts', 'models && skills/core/prompt-net.ts', 'models && skills/core/forever-guess-data.ts', 'models && skills/core/forever-guess-held.ts', 'models && skills/core/banned-programs.ts', 'models && skills/core/forever-guess.ts',
      'models && skills/core/run-clock.ts', 'models && skills/core/scheduler.ts',
      'models && skills/core/script-runner.ts', 'models && skills/core/tool-neurons.ts', 'models && skills/core/kimi-part.ts',
      'models && skills/core/tool-router.ts', 'models && skills/core/tool-selector.ts',
      'models && skills/core/workspace-store.ts', 'models && skills/core/plugin-library.ts',
      'models && skills/plugin-manager.js', 'models && skills/plugin-manager.d.ts',
      'models && skills/programming-skills.js', 'models && skills/programming-skills.d.ts',
    ],
  },
  {
    id: 'ai-desktop',
    what: 'Seeing and driving the desktop, windows and input devices.',
    files: [
      'models && skills/core/ai-hands.ts', 'models && skills/core/live-screen.ts', 'models && skills/core/live-stream.ts', 'models && skills/core/shared-devices.ts', 'models && skills/core/user-activity.ts',
      'models && skills/core/desktop-control.ts', 'models && skills/core/desktop/*',
      'models && skills/core/app-window.ts', 'models && skills/core/computer-admin.ts',
      'models && skills/core/linux-input-devices.ts', 'models && skills/core/macos-input-devices.ts',
      'models && skills/core/windows-input-devices.ts', 'models && skills/core/image-reader.ts',
    ],
  },
  {
    id: 'ai-ports',
    what: 'Ports and port lanes.',
    files: [
      'models && skills/core/port-lanes.ts', 'models && skills/core/ports.ts',
    ],
  },
  {
    id: 'ai-compute',
    what: 'Apps and compute shared between computers.',
    files: [
      'models && skills/core/app-catalog.ts', 'models && skills/core/compute-market.ts',
      'models && skills/core/compute-share.ts', 'models && skills/core/corona-apps.ts',
      'models && skills/core/data-donor.ts', 'models && skills/core/device-profile.ts',
    ],
  },
  {
    id: 'apps',
    what: 'The apps installed on this computer, by name: find, open, type in, click and close.',
    off: 'off by default: NEUROCLAW_APPS=on, or Settings > Computer access > Apps plugin',
    files: ['models && skills/core/installed-apps.ts', 'plugins/apps.ts'],
  },
  {
    id: 'code',
    what: 'Code files the person and the AI keep together and run in the sandbox: the plugin, the agent tool and the Code page.',
    off: 'plugin registry: /api/plugins (the plugin and the tool); code-routes in /api/plugin-host (the page); running: the switch on the page',
    files: [
      'interface/workbench/code-files.ts', 'plugins/code.ts', 'interface/workbench/code-tool.ts', 'interface/code-page.ts',
    ],
  },
  {
    id: 'binary-editor',
    what: 'The Binary editor: any file on this computer as bytes, for the person, not the AI.',
    off: 'binary-routes in /api/plugin-host',
    files: ['interface/workbench/binary-files.ts', 'interface/binary-page.ts'],
  },
  {
    id: 'databases',
    what: 'Tables of rows the person and the AI keep together: the plugin, the agent tool and the Databases page.',
    off: 'plugin registry: /api/plugins (the plugin and the tool); databases-routes in /api/plugin-host (the page)',
    files: [
      'models && skills/core/databases.ts', 'plugins/database.ts', 'interface/workbench/database-tool.ts',
      'interface/database-page.ts',
    ],
  },
  {
    id: 'studio',
    what: 'The Studio: writing, sheets, slides, boards, 3D models, calendars, tasks and forms beside the chat, linked to each other.',
    off: 'plugin registry: /api/plugins (the plugin and the tool); studio-routes in /api/plugin-host (the panel and the page)',
    files: [
      'models && skills/core/studio-core.ts', 'models && skills/core/studio.ts', 'models && skills/core/studio-files.ts', 'plugins/studio.ts',
      'interface/workbench/studio-tool.ts', 'interface/studio-client.ts', 'interface/studio-editors.ts', 'interface/studio-panel.ts', 'interface/studio-page.ts',
    ],
  },
  {
    id: 'terminal-page',
    what: 'The Terminal page: shells on this computer for the person, not the AI.',
    off: 'off until turned on on /terminal; terminal-page-routes in /api/plugin-host (the page)',
    files: ['interface/terminal-page.ts', 'interface/terminal-screen.ts', 'interface/terminal-sessions.ts'],
  },
  {
    id: 'ai-store',
    what: 'The Store and the wiki.',
    files: [
      'models && skills/core/private-library.ts', 'models && skills/core/private-shelf.ts',
      'models && skills/core/market.ts', 'models && skills/core/store-autonomy.ts',
      'models && skills/core/store-fetch.ts', 'models && skills/core/store-install.ts',
      'models && skills/core/store-offload.ts', 'models && skills/core/store-sync.ts',
      'models && skills/core/store-usage.ts', 'models && skills/core/store.ts', 'models && skills/core/store-automation.ts', 'models && skills/core/wiki-remote.ts',
      'models && skills/core/wiki-store.ts',
    ],
  },
  {
    id: 'ai-formats',
    what: 'Reading and converting file formats.',
    files: [
      'models && skills/core/format-code.ts', 'models && skills/core/format-convert.ts',
      'models && skills/core/format-data.ts', 'models && skills/core/format-image.ts',
      'models && skills/core/format-jpeg.ts', 'models && skills/core/format-registry.ts',
    ],
  },
  {
    id: 'ai-app-files',
    what: 'Safe file writing and updates.',
    files: [
      'models && skills/core/atomic-write.ts', 'models && skills/core/auto-update.ts',
    ],
  },
  {
    id: 'extension-system',
    what: 'Extensions people install, checked before they run.',
    files: [
      'extension_system/*',
    ],
  },
  {
    id: 'extension-builder',
    what: 'Builds extensions and networks.',
    files: [
      'extension-builder/*',
    ],
  },
  {
    id: 'browser-extension',
    what: 'The browser extension.',
    files: [
      'browser-extension/*',
    ],
  },
  {
    id: 'android-app',
    what: 'The Android app.',
    files: [
      'Android/*', 'app/*',
    ],
  },
  {
    id: 'phone-app',
    what: 'The iPhone app, the phone brain and the phone server.',
    files: [
      'mobile/*',
    ],
  },
  {
    id: 'live-usb',
    what: 'The live USB.',
    files: [
      'live-usb/*',
    ],
  },
  {
    id: 'native-code',
    what: 'Fast maths and the app\'s own window.',
    files: [
      'native/*',
    ],
  },
  {
    id: 'atlas',
    what: 'Atlas, the screen-watching helper.',
    files: [
      'atlas/*',
    ],
  },
  {
    id: 'reality',
    what: 'The mapper\'s map of every galaxy down to every particle: the chat commands, the page and its shared wiki pages.',
    off: 'plugin registry: /api/plugins (the commands); reality-routes in /api/plugin-host (the page)',
    files: [
      'models && skills/core/reality.ts', 'plugins/reality.ts', 'interface/reality-page.ts',
    ],
  },
  {
    id: 'python-brain',
    what: 'The Python mesh and its tests.',
    files: [
      'asi_core/*', 'model && skills manager/*',
    ],
  },
  {
    id: 'python-quantizer',
    what: 'The Python quantizer.',
    files: [
      'quantize/*',
    ],
  },
  {
    id: 'training',
    what: 'Curricula and trainers.',
    files: [
      'training/*', 'training_data/*',
    ],
  },
  {
    id: 'benchmarks',
    what: 'Benchmarks and their results.',
    files: [
      'benchmarks/*',
    ],
  },
  {
    id: 'generated-plugins',
    what: 'Plugins and skills the app wrote.',
    files: [
      'generated/*',
    ],
  },
  {
    id: 'ring-model',
    what: 'The ring as a 3D model.',
    files: [
      'ring/*', 'twisted_metal_strip.obj', 'twisted_metal_strip_3pt_profile.html',
    ],
  },
  {
    id: 'wiki',
    what: 'The wiki.',
    files: [
      'wiki/*',
    ],
  },
  {
    id: 'docs',
    what: 'The documentation.',
    files: [
      'docs/*', 'ACCESSIBILITY.md', 'AGENT.md', 'AGENTS.md', 'AI_FOUNDATIONS_COMPARISON.md', 'BUG_REPORT_TEMPLATE.md',
      'CODE_OF_CONDUCT.md', 'CONTRIBUTING.md', 'FEATURE_REQUEST_TEMPLATE.md', 'Ideas.md', 'LICENSE', 'PRIVACY.md',
      'README.md', 'SECURITY.md', 'STRUCTURE.md', 'TERMS.md', 'colaberaters-contributers-opensorce_licences.md',
      'train.md', 'delete this file',
    ],
  },
  {
    id: 'web-files',
    what: 'Icons, the manifest and the service worker.',
    files: [
      'public/*', 'googleeafda764fdc0fcfb.html',
    ],
  },
  {
    id: 'settings-files',
    what: 'Settings the app starts with.',
    files: [
      'config/*', 'shared-skills*', 'daily-improvement/*',
    ],
  },
  {
    id: 'scripts',
    what: 'The commands behind npm run: start, build, release, train, check.',
    files: [
      'scripts/*', 'app.py',
    ],
  },
  {
    id: 'tests',
    what: 'The tests.',
    files: [
      'test/*', 'tests/*',
    ],
  },
  {
    id: 'project-setup',
    what: 'What the build and git read.',
    files: [
      '.bin/*', '.claude/*', '.githooks/*', '.github/*', '.gitattributes', '.gitconfig', '.gitignore',
      '.no-browser-baseline.json', '.bun-loop-baseline.json', '.npmrc', '.stylelintrc.json', '.third-party-allowlist.json', 'components.json',
      'package.json', 'requirements.txt', 'tsconfig.backend.json', 'tsconfig.json',
      'tsconfig.node.json', 'vitest.config.ts',
    ],
  },
];

/** Whether a plugin's file entry covers a path. */
export function covers(entry, file) {
  return entry.endsWith('*') ? file.startsWith(entry.slice(0, -1)) : entry === file;
}

/** The plugins a file belongs to: one, when the catalogue is right. */
export function ownersOf(file) {
  return CATALOGUE.filter(p => p.files.some(e => covers(e, file)));
}
