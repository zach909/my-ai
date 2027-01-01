/** Every route plugin made from what used to be one 5,300-line function in web-server.ts. Order inside a plugin matters; between plugins each path belongs to one. */
import { agentPage } from './agent-page.js';
import { sourceViewerRoutes } from './source-viewer.js';
import { visualAppsRoutes } from './visual-apps.js';
import { osButtonsRoutes } from './os-buttons.js';
import { lookRoutes } from './look.js';
import { loginRoutes } from './login.js';
import { brainSettingsRoutes } from './brain-settings.js';
import { chatGroupsRoutes } from './chat-groups.js';
import { storeRoutes } from './store.js';
import { portsRoutes } from './ports.js';
import { doorwaysRoutes } from './doorways.js';
import { liveRoutes } from './live.js';
import { netSkillsRoutes } from './net-skills.js';
import { aiSkillsRoutes } from './ai-skills.js';
import { accessRoutes } from './access.js';
import { workspacesRoutes } from './workspaces.js';
import { inputDevicesRoutes } from './input-devices.js';
import { updatesRoutes } from './updates.js';
import { profileRoutes } from './profile.js';
import { memoryRoutes } from './memory.js';
import { promptingSkillsRoutes } from './prompting-skills.js';
import { githubPublishRoutes } from './github-publish.js';
import { statusRoutes } from './status.js';
import { openModelRoutes } from './open-model.js';
import { systemInstallRoutes } from './system-install.js';
import { continuousRoutes } from './continuous.js';
import { hiveAgentsRoutes } from './hive-agents.js';
import { selfImprovementRoutes } from './self-improvement.js';
import { healthRoutes } from './health.js';
import { chatRoutes } from './chat.js';
import { autonomyRoutes } from './autonomy.js';
import { hiveToolsRoutes } from './hive-tools.js';
import { automationsRoutes } from './automations.js';
import { wakeHooksRoutes } from './wake-hooks.js';
import { aiExtensionsRoutes } from './ai-extensions.js';
import { selfLearnRoutes } from './self-learn.js';
import { passwordsRoutes } from './passwords.js';
import { harnessTuningRoutes } from './harness-tuning.js';
import { uploadsRoutes } from './uploads.js';
import { chatHistoryRoutes } from './chat-history.js';
import { chatPeopleRoutes } from './chat-people.js';
import { chatContextRoutes } from './chat-context.js';
import { thornsRoutes } from './thorns.js';
import { neuronsRoutes } from './neurons.js';
import { terminalsRoutes } from './terminals.js';
import { terminalPageRoutes } from './terminal-page.js';
import { pluginListsRoutes } from './plugin-lists.js';
import { wikiRoutes } from './wiki.js';
import { realityRoutes } from './reality.js';
import { databasesRoutes } from './databases.js';
import { studioRoutes } from './studio.js';
import { codeRoutes } from './code.js';
import { binaryRoutes } from './binary.js';
import { sharedChatRoutes } from './shared-chat.js';
import { skillUploadsRoutes } from './skill-uploads.js';
import { phoneSyncRoutes } from './phone-sync.js';
import { capturesRoutes } from './captures.js';
import { curiosityRoutes } from './curiosity.js';
import { researchRoutes } from './research.js';
import { taskSkillsRoutes } from './task-skills.js';
import { yesNoRoutes } from './yes-no.js';
import { builderRoutes } from './builder.js';
import { appsRoutes } from './apps.js';
import { bunCommandsRoutes } from './bun-commands.js';
import { thinkingRoutes } from './thinking.js';
import { zipLoopRoutes } from './zip-loop.js';
import { aiMadeRoutes } from './ai-made.js';
import { dashboardRoutes } from './dashboard.js';
import { popupRoutes } from './popup.js';
import { voicesRoutes } from './voices.js';
import { screenRoutes } from './screen.js';
import { pagePlugins } from './pages.js';
import type { ServerPlugin } from '../server-plugins.js';

export const routePlugins: ServerPlugin[] = [
  sourceViewerRoutes,
  visualAppsRoutes,
  osButtonsRoutes,
  lookRoutes,
  loginRoutes,
  brainSettingsRoutes,
  chatGroupsRoutes,
  storeRoutes,
  portsRoutes,
  doorwaysRoutes,
  liveRoutes,
  netSkillsRoutes,
  aiSkillsRoutes,
  accessRoutes,
  workspacesRoutes,
  inputDevicesRoutes,
  updatesRoutes,
  profileRoutes,
  memoryRoutes,
  promptingSkillsRoutes,
  githubPublishRoutes,
  statusRoutes,
  openModelRoutes,
  systemInstallRoutes,
  continuousRoutes,
  hiveAgentsRoutes,
  selfImprovementRoutes,
  healthRoutes,
  chatContextRoutes,
  chatPeopleRoutes,
  chatRoutes,
  autonomyRoutes,
  wakeHooksRoutes,
  hiveToolsRoutes,
  automationsRoutes,
  aiExtensionsRoutes,
  selfLearnRoutes,
  passwordsRoutes,
  harnessTuningRoutes,
  uploadsRoutes,
  chatHistoryRoutes,
  thornsRoutes,
  neuronsRoutes,
  terminalsRoutes,
  terminalPageRoutes,
  pluginListsRoutes,
  wikiRoutes,
  realityRoutes,
  databasesRoutes,
  studioRoutes,
  codeRoutes,
  binaryRoutes,
  sharedChatRoutes,
  skillUploadsRoutes,
  phoneSyncRoutes,
  capturesRoutes,
  curiosityRoutes,
  researchRoutes,
  taskSkillsRoutes,
  yesNoRoutes,
  builderRoutes,
  appsRoutes,
  bunCommandsRoutes,
  agentPage,
  thinkingRoutes,
  zipLoopRoutes,
  aiMadeRoutes,
  screenRoutes,
  ...pagePlugins,
  dashboardRoutes,
  popupRoutes,
  voicesRoutes,
];
