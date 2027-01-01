import type { NeuronMesh } from "../models && skills/core/onebrain.js";
import type { PluginDefinition, ExtensionManifest, SkillDefinition } from "../plugin_manager/types.js";
import { LocationPlugin } from "./location.js";
import { CameraPlugin } from "./camera.js";
import { MicrophonePlugin } from "./microphone.js";
import { VoiceActivationPlugin } from "./voice-activation.js";
import { NotificationsPlugin } from "./notifications.js";
import { AccountInfoPlugin } from "./account-info.js";
import { MultiInputPlugin } from "./multi-input.js";
import { ContactsPlugin } from "./contacts.js";
import { CalendarPlugin } from "./calendar.js";
import { PhoneCallsPlugin } from "./phone-calls.js";
import { CallHistoryPlugin } from "./call-history.js";
import { EmailPlugin } from "./email.js";
import { TasksPlugin } from "./tasks.js";
import { MessagingPlugin } from "./messaging.js";
import { RadiosPlugin } from "./radios.js";
import { OtherDevicesPlugin } from "./other-devices.js";
import { AppDiagnosticsPlugin } from "./app-diagnostics.js";
import { ScreenshotsPlugin } from "./screenshots.js";
import { BrowserPlugin } from "./browser.js";
import { FileSystemPlugin } from "./file-system.js";
import { PasskeysPlugin } from "./passkeys.js";
import { RoboticsPlugin } from "./robotics.js";
import { CodingExtension } from "./extensions/coding.js";
import { ImageExtension, VideoExtension, GameExtension, SelfHealExtension, SkillMakerExtension, PluginMakerExtension, UniversalLanguageSkill } from "./extensions/index.js";
import { ResearchPlugin } from "./research.js";
import { WikiPlugin } from "./wiki.js";
import { DatabasePlugin } from "./database.js";
import { StudioPlugin } from "./studio.js";
import { CodePlugin } from "./code.js";
import { MemoryTopicsPlugin } from "./memory-topics.js";
import { TerminalPlugin } from "./terminal.js";
import { DesktopPlugin } from "./desktop.js";
import { AppsPlugin } from "./apps.js";
import { appsPluginOn } from "../models && skills/core/installed-apps.js";
import { ToolsPlugin } from "./tools.js";
import { StorePlugin } from "./store.js";
import { GithubPublishPlugin } from "./github-publish.js";
import { ComputerAccessPlugin } from "./computer-access.js";
import { HivePlugin } from "./hive.js";
import { SchedulePlugin } from "./schedule.js";
import { EegPlugin } from "./eeg.js";
import { RealityPlugin } from "./reality.js";
import { BodyPlugin } from "./body.js";
import { ScriptsPlugin } from "./scripts.js";
import { LinuxPermissionToolsPlugin } from "./linux-permission-plugin.js";
import { OsCommandsPlugin } from "./os-commands.js";
import { RuntimeCommandsPlugin } from "./runtime-commands.js";
import { CommandNeuronsPlugin } from "./command-neurons.js";
import { COMMAND_NEURONS, commandLoopsOn } from "../models && skills/core/command-loop.js";
import { runtimeCommandsOn } from "../interface/workbench/runtime-tools.js";
import type { BasePlugin } from "../plugin_manager/sdk.js";

export { LocationPlugin } from "./location.js";
export { CameraPlugin } from "./camera.js";
export { MicrophonePlugin } from "./microphone.js";
export { VoiceActivationPlugin } from "./voice-activation.js";
export { NotificationsPlugin } from "./notifications.js";
export { AccountInfoPlugin } from "./account-info.js";
export { ContactsPlugin } from "./contacts.js";
export { CalendarPlugin } from "./calendar.js";
export { PhoneCallsPlugin } from "./phone-calls.js";
export { CallHistoryPlugin } from "./call-history.js";
export { EmailPlugin } from "./email.js";
export { TasksPlugin } from "./tasks.js";
export { MessagingPlugin } from "./messaging.js";
export { RadiosPlugin } from "./radios.js";
export { OtherDevicesPlugin } from "./other-devices.js";
export { AppDiagnosticsPlugin } from "./app-diagnostics.js";
export { ScreenshotsPlugin } from "./screenshots.js";
export { BrowserPlugin } from "./browser.js";
export { FileSystemPlugin } from "./file-system.js";
export { PasskeysPlugin } from "./passkeys.js";
export { RoboticsPlugin } from "./robotics.js";
export { MultiInputPlugin } from "./multi-input.js";
export { CodingExtension } from "./extensions/coding.js";
export { ImageExtension, VideoExtension, GameExtension, SelfHealExtension, SkillMakerExtension, PluginMakerExtension, UniversalLanguageSkill } from "./extensions/index.js";
export { ResearchPlugin } from "./research.js";
export { WikiPlugin } from "./wiki.js";
export { DatabasePlugin } from "./database.js";
export { StudioPlugin } from "./studio.js";
export { CodePlugin } from "./code.js";
export { MemoryTopicsPlugin } from "./memory-topics.js";
export { TerminalPlugin } from "./terminal.js";
export { DesktopPlugin } from "./desktop.js";
export { AppsPlugin } from "./apps.js";
export { ToolsPlugin } from "./tools.js";
export { StorePlugin } from "./store.js";
export { GithubPublishPlugin } from "./github-publish.js";
export { ComputerAccessPlugin } from "./computer-access.js";
export { HivePlugin } from "./hive.js";
export { SchedulePlugin } from "./schedule.js";
export { EegPlugin } from "./eeg.js";
export { RealityPlugin } from "./reality.js";
export { ScriptsPlugin } from "./scripts.js";
export { LinuxPermissionToolsPlugin } from "./linux-permission-plugin.js";
export { OsCommandsPlugin } from "./os-commands.js";

export function createPluginInstance(
  name: string,
  definition: PluginDefinition,
  skillDefinition?: SkillDefinition,
  /** The agent's one shared NeuronMesh, for plugins that allocate their own neurons. */
  sharedMesh?: NeuronMesh,
): BasePlugin {
  const lower = name.toLowerCase();
  if (lower === "location") return new LocationPlugin(definition);
  if (lower === "camera") return new CameraPlugin(definition);
  if (lower === "microphone") return new MicrophonePlugin(definition);
  if (lower === "voice activation" || lower === "voice-activation") return new VoiceActivationPlugin(definition);
  if (lower === "notifications") return new NotificationsPlugin(definition);
  if (lower === "account info" || lower === "account-info") return new AccountInfoPlugin(definition);
  if (lower === "contacts") return new ContactsPlugin(definition);
  if (lower === "calendar") return new CalendarPlugin(definition);
  if (lower === "phone calls" || lower === "phone-calls") return new PhoneCallsPlugin(definition);
  if (lower === "call history" || lower === "call-history") return new CallHistoryPlugin(definition);
  if (lower === "email") return new EmailPlugin(definition);
  if (lower === "tasks") return new TasksPlugin(definition);
  if (lower === "messaging") return new MessagingPlugin(definition);
  if (lower === "radios") return new RadiosPlugin(definition);
  if (lower === "other devices" || lower === "other-devices") return new OtherDevicesPlugin(definition);
  if (lower === "app diagnostics" || lower === "app-diagnostics") return new AppDiagnosticsPlugin(definition);
  if (lower === "screenshots" || lower === "screenshots and screen recording") return new ScreenshotsPlugin(definition);
  if (lower === "browser") return new BrowserPlugin(definition);
  if (lower === "file system" || lower === "file-system") return new FileSystemPlugin(definition);
  if (lower === "passkeys") return new PasskeysPlugin(definition);
  if (lower === "robotics" || lower === "robotics-api") return new RoboticsPlugin(definition);
  if (lower.includes("coding")) return new CodingExtension(definition, skillDefinition!);
  if (lower.includes("image")) return new ImageExtension(definition);
  if (lower.includes("video")) return new VideoExtension(definition);
  if (lower.includes("game")) return new GameExtension(definition);
  if (lower === "self heal" || lower === "self-heal") return new SelfHealExtension(definition);
  if (lower.includes("skill maker") || lower.includes("skill-maker")) return new SkillMakerExtension(definition);
  if (lower.includes("plugin maker") || lower.includes("plugin-maker")) return new PluginMakerExtension(definition);
  // Exact match, and ahead of the multi-input line below: that one claims any
  // name merely containing "desktop", which would hand the desktop tools'
  // plugin to multi-input instead.
  if (lower === "desktop") return new DesktopPlugin(definition);
  if (lower === "apps") return new AppsPlugin(definition);
  if (lower === "multi-input" || lower === "multi input" || lower === "multiinput" || lower.includes("desktop")) return new MultiInputPlugin(definition);
  if (lower.includes("language") || lower.includes("universal-language")) return new UniversalLanguageSkill(definition, sharedMesh);
  if (lower === "research") return new ResearchPlugin(definition);
  if (lower === "wiki") return new WikiPlugin(definition);
  if (lower === "database") return new DatabasePlugin(definition);
  if (lower === "studio") return new StudioPlugin(definition);
  if (lower === "code") return new CodePlugin(definition);
  if (lower === "memory-topics" || lower === "memory topics") return new MemoryTopicsPlugin(definition);
  if (lower === "terminal") return new TerminalPlugin(definition);
  if (lower === "tools") return new ToolsPlugin(definition);
  if (lower === "store") return new StorePlugin(definition);
  if (lower === "github" || lower === "github-publish" || lower === "github publish") return new GithubPublishPlugin(definition);
  if (lower === "computer access" || lower === "computer-access") return new ComputerAccessPlugin(definition);
  if (lower === "hive") return new HivePlugin(definition);
  if (lower === "schedule") return new SchedulePlugin(definition);
  if (lower === "eeg") return new EegPlugin(definition);
  if (lower === "body") return new BodyPlugin(definition);
  if (lower === "reality") return new RealityPlugin(definition);
  if (lower === "scripts") return new ScriptsPlugin(definition);
  if (lower === "linux permission tools" || lower === "linux-permission-tools") return new LinuxPermissionToolsPlugin(definition);
  if (lower === "os commands" || lower === "os-commands") return new OsCommandsPlugin(definition);
  if (lower === "command neurons" || lower === COMMAND_NEURONS) return new CommandNeuronsPlugin(definition);
  if (lower === "runtime commands" || lower === "runtime-commands") return new RuntimeCommandsPlugin(definition);
  throw new Error(`Unknown plugin: ${name}`);
}

const pluginExtensions: Record<string, PluginDefinition> = {
  location: { id: "location", name: "Location", type: "api-connection", capabilities: ["location"] },
  camera: { id: "camera", name: "Camera", type: "api-connection", capabilities: ["camera"] },
  microphone: { id: "microphone", name: "Microphone", type: "api-connection", capabilities: ["microphone"] },
  "voice-activation": { id: "voice-activation", name: "Voice Activation", type: "api-connection", capabilities: ["voice-activation"] },
  notifications: { id: "notifications", name: "Notifications", type: "api-connection", capabilities: ["notifications"] },
  "account-info": { id: "account-info", name: "Account Info", type: "api-connection", capabilities: ["account-info"] },
  contacts: { id: "contacts", name: "Contacts", type: "api-connection", capabilities: ["contacts"] },
  calendar: { id: "calendar", name: "Calendar", type: "api-connection", capabilities: ["calendar"] },
  "phone-calls": { id: "phone-calls", name: "Phone Calls", type: "api-connection", capabilities: ["phone-calls"] },
  "call-history": { id: "call-history", name: "Call History", type: "api-connection", capabilities: ["call-history"] },
  email: { id: "email", name: "Email", type: "api-connection", capabilities: ["email"] },
  tasks: { id: "tasks", name: "Tasks", type: "api-connection", capabilities: ["tasks"] },
  messaging: { id: "messaging", name: "Messaging", type: "api-connection", capabilities: ["messaging"] },
  radios: { id: "radios", name: "Radios", type: "api-connection", capabilities: ["radios"] },
  "other-devices": { id: "other-devices", name: "Other Devices", type: "api-connection", capabilities: ["other-devices"] },
  "app-diagnostics": { id: "app-diagnostics", name: "App Diagnostics", type: "api-connection", capabilities: ["app-diagnostics"] },
  screenshots: { id: "screenshots", name: "Screenshots", type: "api-connection", capabilities: ["screenshots-screen-recording"] },
  "file-system": { id: "file-system", name: "File System", type: "api-connection", capabilities: ["file-system"] },
  passkeys: { id: "passkeys", name: "Passkeys", type: "api-connection", capabilities: ["passkeys"] },
  browser: { id: "browser", name: "Browser", type: "api-connection", capabilities: ["browser"] },
  robotics: { id: "robotics", name: "Robotics", type: "api-connection", capabilities: ["robotics", "robot-control", "sensors"] },
  coding: { id: "coding", name: "Coding Skill", type: "skill-expert", capabilities: ["coding"] },
  image: { id: "image", name: "Image Skill", type: "skill-expert", capabilities: ["image-generation"] },
  video: { id: "video", name: "Video Skill", type: "skill-expert", capabilities: ["video-generation"] },
  game: { id: "game", name: "Game Skill", type: "skill-expert", capabilities: ["game-development"] },
  "self-heal": { id: "self-heal", name: "Self Heal", type: "api-connection", capabilities: ["self-heal"] },
  "multi-input": { id: "multi-input", name: "Multi Input", type: "api-connection", capabilities: ["multi-desktop", "multi-input", "virtual-devices"] },
  "skill-maker": { id: "skill-maker", name: "Skill Maker", type: "api-connection", capabilities: ["skill-maker"] },
  "plugin-maker": { id: "plugin-maker", name: "Plugin Maker", type: "api-connection", capabilities: ["plugin-maker"] },
  "universal-language-skill": { id: "universal-language-skill", name: "Universal Language Skill", type: "skill-expert", capabilities: ["language-support", "code-detection", "neuron-clusters"] },
  research: { id: "research", name: "Research", type: "api-connection", capabilities: ["memory-search", "drive-search", "web-search"] },
  wiki: { id: "wiki", name: "Wiki", type: "api-connection", capabilities: ["wiki"] },
  // Tables of rows the person and the AI keep together, in SQLite files in the data folder (models && skills/core/databases.ts).
  database: { id: "database", name: "Database", type: "api-connection", capabilities: ["database", "tables", "sql"], description: 'Tables of data the person keeps. Request "database help" lists the commands.' },
  // Writing, sheets, slides, boards, 3D models, calendars, tasks and forms, beside the chat (models && skills/core/studio.ts).
  studio: { id: "studio", name: "Studio", type: "api-connection", capabilities: ["studio", "documents", "spreadsheets", "slides", "3d-modeling"], description: 'Writing, sheets, slides, boards, 3D models, calendars, tasks and forms. Request "studio help" lists the commands.' },
  // Code files the person and the AI keep together, run in the sandbox once the owner allows it (interface/workbench/code-files.ts).
  code: { id: "code", name: "Code", type: "api-connection", capabilities: ["code-files"], description: 'Code files the person keeps, and running them. Request "code help" lists the commands.' },
  // Memory as a tree of topic folders with notes in them, which the agent files into, updates and searches itself.
  "memory-topics": { id: "memory-topics", name: "Memory Topics", type: "api-connection", capabilities: ["memory-topics", "memory-search"] },
  // Already referenced as a dispatch candidate in plugin_manager/registry.ts's
  // intentToPlugins `command` bucket (['self-heal', 'terminal', 'file-system'])
  // but never actually implemented/registered on the TS side -- 'terminal'
  // could never be reached even though the routing already named it.
  terminal: { id: "terminal", name: "Terminal", type: "api-connection", capabilities: ["terminal", "shell"] },
  // The graphical desktop layer as named tools -- the other half of the
  // computer from the terminal above. Each tool is one output neuron (see
  // models && skills/core/tool-neurons.ts).
  desktop: { id: "desktop", name: "Desktop", type: "api-connection", capabilities: ["desktop-control", "screen-observe"] },
  // The installed apps by name: find, open, type in, click, close. Not there at all unless it is switched on.
  ...(appsPluginOn() ? { apps: { id: "apps", name: "Apps", type: "api-connection" as const, capabilities: ["apps", "desktop-control"], description: 'Opens and uses the apps installed on this computer. Request "apps help" lists the commands.' } } : {}),
  // The graphical desktop layer and the terminal/file layer, behind one set
  // of switches. Both modules existed before this entry; neither was reachable.
  "computer-access": {
    id: "computer-access",
    name: "Computer Access",
    type: "api-connection",
    capabilities: ["desktop-control", "terminal", "file-system", "screen-observe"],
  },
  store: { id: "store", name: "Store", type: "api-connection", capabilities: ["store", "publish", "share"] },
  "github-publish": { id: "github-publish", name: "GitHub Publish", type: "api-connection", capabilities: ["github", "push", "publish", "share"] },
  tools: { id: "tools", name: "Tools", type: "api-connection", capabilities: ["tools", "calculator", "hashing", "encoding", "units"] },
  // "in any chat an ai can summon a hive teammate or a sub ai or sub team" --
  // the chat-command front door to HiveMind (models && skills/core/hive-mind.ts),
  // already wired into NeuroclawSystem via collaborate()/solve()/
  // autonomousTask() but previously unreachable by name from a plain message.
  hive: { id: "hive", name: "Hive", type: "api-connection", capabilities: ["hive", "delegate", "summon"] },
  // "schedule so it can schedule actions": the chat front door to the scheduler
  // (models && skills/core/scheduler.ts). It only records the schedule; the
  // action runs later by the normal path, so risky tools still ask first.
  schedule: { id: "schedule", name: "Schedule", type: "api-connection", capabilities: ["schedule", "timer"] },
  // Decodes recorded or simulated EEG (band power, focus/relaxation/drowsiness, blinks, clenches) from the eeg drop folder. Reads nothing else.
  eeg: { id: "eeg", name: "EEG", type: "api-connection", capabilities: ["eeg", "brain-signals"] },
  // The mapper's map of every galaxy down to every particle, and simulations of any place on it (models && skills/core/reality.ts).
  body: { id: "body", name: "Body", type: "api-connection", capabilities: ["body", "avatar"] },
  reality: { id: "reality", name: "Reality", type: "api-connection", capabilities: ["reality", "simulation"] },
  // A short script that runs several tools in one go (models && skills/core/script-runner.ts). It runs in a
  // locked-down child process and every tool call it makes goes through the same approval gate as chat.
  scripts: { id: "scripts", name: "Scripts", type: "api-connection", capabilities: ["scripts", "script"] },
  // The deepest AI OS layer, native on Linux, Windows and macOS (interface/platform/os-commands.ts).
  "os-commands": { id: "os-commands", name: "OS Commands", type: "api-connection", capabilities: ["os-commands", "services", "processes", "system-info"] },
  // Zach's 13 runtime and file commands, each with its own neurons. Not there at all unless NEUROCLAW_RUNTIME_COMMANDS=on.
  ...(runtimeCommandsOn() ? { "runtime-commands": { id: "runtime-commands", name: "Runtime Commands", type: "api-connection" as const, capabilities: ["runtime", "binary-files"] } } : {}),
  // A neuron for every document command and every built-in agent command. Not there unless NEUROCLAW_COMMAND_LOOPS=on.
  ...(commandLoopsOn() ? { [COMMAND_NEURONS]: { id: COMMAND_NEURONS, name: "Command Neurons", type: "api-connection" as const, capabilities: ["command-neurons"] } } : {}),
  "linux-permission-tools": { id: "linux-permission-tools", name: "Linux Permission Tools", type: "api-connection", capabilities: ["linux-permissions", "linux-file-read", "linux-file-write", "linux-chmod", "linux-acl-read", "linux-acl-write", "linux-service-control", "linux-selinux-context-read", "linux-apparmor-status-read", "lennox-admin-controls", "lennox-ordering", "lennox-inventory", "lennox-pricing-visibility", "lennox-warranty-returns"] },
};

const allExtensions: ExtensionManifest[] = Object.entries(pluginExtensions).map(([key, def]) => ({
  id: def.id,
  name: def.name,
  version: "1.0.0",
  description: `${def.name} plugin`,
  permissions: def.capabilities as any[],
  author: "Neuroclaw",
  entrypoint: `./plugins/${key}.js`,
}));

export { pluginExtensions, allExtensions as ALL_EXTENSIONS };
