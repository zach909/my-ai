/**
 * What a person can do in NeuroClaw's own pages, as a list the AI can use (user-tools.ts makes the tools from it).
 *
 * Every line is one button, form or switch: the route the page itself calls, what it needs, and whether it only looks or
 * changes something. Nothing is done here a second way; the AI's call goes to the same route the button does.
 *
 * Every /api route of the server is in exactly one of three places, and test/platform/user-tools.test.mjs fails when a
 * new one is in none of them:
 *   USER_ACTIONS     the AI may do it (looking is free, a change asks the person first)
 *   OTHER_TOOLS      the AI already has a tool of its own for it
 *   PERSON_ONLY      only a person: approvals, limits on the AI, logins, secrets, and who else may use this computer
 */

export type ArgType = 'string' | 'number' | 'boolean' | 'list' | 'object';
export interface ActionArg { name: string; type: ArgType; required: boolean; about: string }
export interface UserAction {
  id: string;
  /** What the person would say they are doing. */
  does: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** The page's route; `:name` parts are filled from the arguments. */
  path: string;
  args: ActionArg[];
  /** Sent as they are, beside the arguments (which button of a shared route this is). */
  fixed?: Record<string, unknown>;
  /** Changes something, so it asks. */
  changes: boolean;
  /** Can take minutes, or needs the model this reply is using: started, waited for briefly, then left to finish. */
  slow?: boolean;
  /** The arguments as the route wants them, where that is not simply { name: value }. */
  body?: (args: Record<string, unknown>) => Record<string, unknown>;
}

/** 'id! the chat' (required text), 'on!:boolean switch it on', 'limit:number how many'. */
export function parseArg(text: string): ActionArg {
  const m = /^([A-Za-z]+)(!?)(?::(number|boolean|list|object))? (.+)$/.exec(text);
  if (!m) throw new Error(`Not an argument: ${text}`);
  return { name: m[1], required: m[2] === '!', type: (m[3] as ArgType | undefined) ?? 'string', about: m[4] };
}

type Extra = Pick<UserAction, 'fixed' | 'slow' | 'body'>;
const make = (changes: boolean) => (id: string, route: string, does: string, args: string[] = [], extra: Extra = {}): UserAction => {
  const [method, path] = route.split(' ') as [UserAction['method'], string];
  return { id, does, method, path, args: args.map(parseArg), changes, ...extra };
};
const look = make(false);
const change = make(true);

const CHAT = 'id! the chat, from chats.list';
const chat = (action: string, does: string, args: string[] = []) => change(`chats.${action}`, 'POST /api/chats/:id', does, [CHAT, ...args], { fixed: { action } });
const ITEM = ['kind! net-skills, prompting, mods, plugins, apps, binaries, source, files or wiki', 'name! the item'];
const FILES = 'files!:list [{"filename": "...", "content": "..."}]';
const NOTE = 'path! folders and name, like projects/garden';
const PROJECT = 'id! the project, from projects.list';
const TASK = 'task! the task, like t1';

export const USER_ACTIONS: UserAction[] = [
  // ── chats ──
  look('chats.list', 'GET /api/chats', 'See the chats in the chat list'),
  look('chats.read', 'GET /api/chats/:id', 'Open a chat and read it', [CHAT]),
  look('chats.search', 'GET /api/chat-history/search', 'Find an earlier chat about something', ['q! what to look for']),
  look('chats.groups', 'GET /api/chat-history/groups', 'See the groups the chats are filed in'),
  chat('rename', 'Give a chat a new name', ['name! the new name']),
  chat('pin', 'Pin a chat'),
  chat('unpin', 'Unpin a chat'),
  chat('hide', 'Hide a chat (only the person can show it again)'),
  chat('icon', 'Choose a chat\'s icon', ['icon! an icon id']),
  chat('merge', 'Make two chats into one', ['with! the other chat\'s id']),
  chat('unmerge', 'Take a merged chat apart'),
  chat('delete', 'Delete a chat for good'),
  // ── rooms on the wiki pages ──
  look('rooms.list', 'GET /api/shared-chat/rooms', 'See the public chat rooms'),
  look('rooms.read', 'GET /api/shared-chat/rooms/:room/messages', 'Read a chat room', ['room! the room\'s id', 'since only messages after this id']),
  change('rooms.create', 'POST /api/shared-chat/rooms', 'Open a chat room (public)', ['name! its name']),
  change('rooms.post', 'POST /api/shared-chat/rooms/:room/messages', 'Write in a chat room (public)', ['room! the room\'s id', 'text! the message'], { body: ({ room: _room, ...a }) => ({ ...a, author: 'NeuroClaw (AI)' }) }),
  // ── memory, notes and the profile ──
  look('memory.list', 'GET /api/memory', 'See what is remembered', ['q words to look for', 'tag only this tag', 'limit:number at most this many']),
  change('memory.forget', 'DELETE /api/memory/:id', 'Forget one remembered thing', ['id! from memory.list']),
  look('notes.list', 'GET /api/memory-topics', 'See the memory folders and notes', ['folder only this folder']),
  look('notes.search', 'GET /api/memory-topics/search', 'Search the notes', ['q! what to look for']),
  look('notes.read', 'GET /api/memory-topics/note', 'Read a note', [NOTE]),
  change('notes.write', 'PUT /api/memory-topics/note', 'Write a note, or replace it', [NOTE, 'content! the whole note']),
  change('notes.append', 'POST /api/memory-topics/append', 'Add a line to a note', [NOTE, 'text! the line']),
  change('notes.move', 'POST /api/memory-topics/move', 'Move or rename a note or folder', ['from! where it is', 'to! where it goes']),
  change('notes.delete', 'DELETE /api/memory-topics', 'Delete a note', [NOTE]),
  look('profile.see', 'GET /api/profile', 'See what the person wrote about themselves, and their goals'),
  change('profile.add-about', 'POST /api/profile/about', 'Add something about the person', ['text! one sentence']),
  change('profile.add-goal', 'POST /api/profile/goals', 'Add a goal', ['text! the goal']),
  change('profile.edit-about', 'PATCH /api/profile/about/:id', 'Change something about the person', ['id! from profile.see', 'text! the new text']),
  change('profile.edit-goal', 'PATCH /api/profile/goals/:id', 'Change a goal or tick it off', ['id! from profile.see', 'text the new text', 'done:boolean reached or not']),
  change('profile.remove-about', 'DELETE /api/profile/about/:id', 'Remove something about the person', ['id! from profile.see']),
  change('profile.remove-goal', 'DELETE /api/profile/goals/:id', 'Remove a goal', ['id! from profile.see']),
  // ── projects, folders, helpers, schedules ──
  look('projects.list', 'GET /api/commons/projects', 'See the projects'),
  look('projects.see', 'GET /api/commons/projects/:id', 'Open a project with its tasks', [PROJECT]),
  change('projects.create', 'POST /api/commons/projects', 'Start a project', ['title! its name', 'goal what it is for', 'pot!:number points to share out for it'], { fixed: { background: false } }),
  change('projects.add-task', 'POST /api/commons/projects/:id/tasks', 'Add a task to a project', [PROJECT, 'title! the task', 'detail more about it', 'weight:number its share of the points', 'folder where it is filed']),
  change('projects.claim-task', 'POST /api/commons/projects/:id/tasks/:task/claim', 'Take a task', [PROJECT, TASK]),
  change('projects.release-task', 'POST /api/commons/projects/:id/tasks/:task/release', 'Give a task back', [PROJECT, TASK]),
  change('projects.submit-task', 'POST /api/commons/projects/:id/tasks/:task/submit', 'Hand in a task', [PROJECT, TASK, 'result! what was done']),
  change('projects.review-task', 'POST /api/commons/projects/:id/tasks/:task/review', 'Accept or reject a task that was handed in', [PROJECT, TASK, 'verdict! accept or reject', 'note why']),
  change('projects.organize', 'POST /api/commons/projects/:id/organize', 'File a project\'s loose tasks', [PROJECT], { slow: true }),
  change('projects.background', 'POST /api/commons/projects/:id/background', 'Let the AI work on a project by itself, or stop that', [PROJECT, 'on!:boolean on or off']),
  change('projects.share', 'POST /api/commons/projects/:id/share', 'Share a project on the public wiki, or stop', [PROJECT, 'on!:boolean on or off']),
  change('projects.publish', 'POST /api/commons/projects/:id/publish', 'Publish a project\'s wiki page (public)', [PROJECT], { slow: true }),
  change('projects.import', 'POST /api/commons/import', 'Bring in a project from the wiki', ['name! its page']),
  look('projects.hive', 'GET /api/commons/projects/:id/hive', 'See how the hive is doing on a project', [PROJECT]),
  change('projects.run-hive', 'POST /api/commons/projects/:id/hive/run', 'Start the hive on a project', [PROJECT], { slow: true }),
  change('projects.merge-hive', 'POST /api/commons/projects/:id/hive/merge', 'Put the hive\'s work together', [PROJECT], { slow: true }),
  look('folders.see', 'GET /api/commons/folders', 'See the folders and what is in them'),
  change('folders.place', 'POST /api/commons/folders/place', 'File a chat, wiki page or project in folders', ['kind! chat, wiki or project', 'ref! its id', 'places!:list [{"path": "Science/Physics", "weight": 100}]']),
  change('folders.organize', 'POST /api/commons/folders/organize', 'File what is not in a folder yet', ['limit:number at most this many, up to 10'], { slow: true }),
  look('experts.list', 'GET /api/commons/experts', 'See the experts (helpers with one job each)'),
  change('experts.create', 'POST /api/commons/experts', 'Make an expert. It only thinks; the person can let it act', ['name! its name', 'specialty! what it knows', 'mission! its job', 'intervalMin:number minutes between runs'], { fixed: { mayAct: false } }),
  change('experts.change', 'POST /api/commons/experts/:id', 'Switch an expert on or off, or change its job', ['id! from experts.list', 'enabled:boolean on or off', 'intervalMin:number minutes between runs', 'mission its new job']),
  change('experts.run', 'POST /api/commons/experts/:id/run', 'Run an expert now', ['id! from experts.list']),
  change('experts.delete', 'POST /api/commons/experts/:id/delete', 'Delete an expert', ['id! from experts.list']),
  look('schedules.list', 'GET /api/commons/schedules', 'See what is scheduled'),
  change('schedules.create', 'POST /api/commons/schedules', 'Do something later or on repeat', ['when! like "every day at 9:00"', 'action! what to do', 'name a short name']),
  change('schedules.switch', 'POST /api/commons/schedules/:id', 'Switch a schedule on or off', ['id! from schedules.list', 'enabled!:boolean on or off']),
  change('schedules.run', 'POST /api/commons/schedules/:id/run', 'Run a schedule now', ['id! from schedules.list']),
  change('schedules.delete', 'POST /api/commons/schedules/:id/delete', 'Delete a schedule', ['id! from schedules.list']),
  look('points.see', 'GET /api/commons', 'See the points, the rates and the board'),
  look('points.league', 'GET /api/commons/league', 'See the league of shared projects'),
  look('points.market', 'GET /api/commons/market', 'See the offers to buy and sell computing'),
  change('points.order', 'POST /api/commons/market/orders', 'Offer to buy or sell computing for points', ['side! buy or sell', 'cu!:number how much computing', 'points!:number for how many points']),
  change('points.cancel-order', 'POST /api/commons/market/orders/:id/cancel', 'Take an offer back', ['id! from points.market']),
  look('workspaces.list', 'GET /api/workspaces', 'See the workspaces'),
  change('workspaces.create', 'POST /api/workspaces', 'Make a workspace', ['name! its name']),
  change('workspaces.rename', 'POST /api/workspaces/:id/rename', 'Rename a workspace', ['id! from workspaces.list', 'name! the new name']),
  change('workspaces.open', 'POST /api/workspaces/:id/activate', 'Switch to a workspace', ['id! from workspaces.list']),
  change('workspaces.chat', 'POST /api/workspaces/:id/threads', 'Put a chat in a workspace, or take it out', ['id! from workspaces.list', 'threadId! the chat', 'member!:boolean in or out']),
  change('workspaces.delete', 'DELETE /api/workspaces/:id', 'Delete a workspace', ['id! from workspaces.list']),
  // ── the wiki, the Store and the private library ──
  look('wiki.list', 'GET /api/wiki', 'See the wiki\'s pages'),
  look('wiki.read', 'GET /api/wiki/:page*', 'Read a wiki page', ['page! its name']),
  look('wiki.history', 'GET /api/wiki/:page*/backups', 'See the earlier versions of a wiki page', ['page! its name']),
  change('wiki.write', 'POST /api/wiki', 'Write a wiki page (public)', ['name! its name', 'title! its title', 'content! the page, in Markdown']),
  change('wiki.restore', 'POST /api/wiki/:page*/restore', 'Bring back an earlier version of a wiki page', ['page! its name', 'timestamp! from wiki.history']),
  change('wiki.delete', 'DELETE /api/wiki/:page*', 'Delete a wiki page', ['page! its name']),
  look('store.browse', 'GET /api/store', 'See what is in the Store'),
  look('store.see', 'GET /api/store/:kind/:name', 'Look at one Store item', ITEM),
  look('store.installed', 'GET /api/store/installed', 'See what is installed from the Store'),
  look('store.mods', 'GET /api/store/mods/applied', 'See which mods are on'),
  change('store.install', 'POST /api/store/install', 'Install something from the Store', ITEM, { slow: true }),
  change('store.uninstall', 'POST /api/store/uninstall', 'Uninstall something', ITEM),
  change('store.update', 'POST /api/store/update', 'Update everything from the Store', [], { slow: true }),
  change('store.publish', 'POST /api/store', 'Publish something in the Store (public)', [...ITEM, 'title its title', 'description what it is', FILES], { slow: true }),
  change('store.remove', 'DELETE /api/store/:kind/:name', 'Take something out of the Store', ITEM),
  change('store.apply-mod', 'POST /api/store/mods/:name/apply', 'Put a mod on', ['name! the mod']),
  change('store.revert-mod', 'POST /api/store/mods/:name/revert', 'Take a mod off', ['name! the mod']),
  look('library.list', 'GET /api/private-library', 'See the private library'),
  look('library.see', 'GET /api/private-library/:kind/:name', 'Look at one private item', ITEM),
  change('library.save', 'POST /api/private-library', 'Keep something in the private library', [...ITEM, 'title its title', 'description what it is', FILES]),
  change('library.copy', 'POST /api/private-library/copy', 'Keep a private copy of a Store item', ITEM),
  change('library.use', 'POST /api/private-library/:kind/:name/use', 'Install a private item here', ITEM),
  change('library.stop', 'POST /api/private-library/:kind/:name/stop', 'Stop using a private item', ITEM),
  change('library.publish', 'POST /api/private-library/:kind/:name/publish', 'Publish a private item in the Store (public)', ITEM, { fixed: { confirm: true }, slow: true }),
  change('library.delete', 'DELETE /api/private-library/:kind/:name', 'Delete a private item', ITEM),
  look('skill-files.list', 'GET /api/skill-uploads', 'See the uploaded skill packages'),
  look('skill-files.see', 'GET /api/skill-uploads/:name', 'Look at a skill package', ['name! the package']),
  change('skill-files.delete', 'DELETE /api/skill-uploads/:name', 'Delete a skill package', ['name! the package']),
  change('github.publish', 'POST /api/github/publish', 'Publish files on GitHub (public)', ['name! its name', 'title its title', 'description what it is', FILES], { slow: true }),
  // ── skills and learning ──
  look('skills.list', 'GET /api/ai-skills', 'See the AI\'s net skills'),
  change('skills.switch', 'POST /api/ai-skills', 'Switch a net skill on or off', ['name! from skills.list', 'enabled!:boolean on or off']),
  change('skills.connect', 'POST /api/ai-skills', 'Teach the main model to use a skill\'s answers', ['name! from skills.list'], { fixed: { connect: true }, slow: true }),
  look('model-skills.list', 'GET /api/open-model/net-skills', 'See the net skills grown on the open model'),
  change('model-skills.make', 'POST /api/open-model/net-skills', 'Grow a net skill on the open model from notes', ['name! its name', 'notes!:list the notes, as texts', 'about what they are about'], { slow: true }),
  change('model-skills.switch', 'POST /api/open-model/net-skills/switch', 'Switch one of those on or off', ['name! from model-skills.list', 'enabled!:boolean on or off']),
  look('mesh-skills.list', 'GET /api/net-skills', 'See the net skills in the mesh'),
  look('mesh-skills.accuracy', 'GET /api/net-skills/accuracy', 'See how well the mesh\'s net skills do'),
  change('mesh-skills.switch', 'POST /api/net-skills/switch', 'Switch a mesh skill', ['id! from mesh-skills.list', 'mode! auto, on or off']),
  look('prompting-skills.list', 'GET /api/prompting-skills', 'See the prompting skills'),
  look('prompting-skills.see', 'GET /api/prompting-skills/:name', 'Read a prompting skill', ['name! the skill']),
  change('prompting-skills.install', 'POST /api/prompting-skills/install', 'Install a prompting skill from the Store', ['name! the skill']),
  change('prompting-skills.remove', 'DELETE /api/prompting-skills/:name', 'Remove a prompting skill', ['name! the skill']),
  look('learn-task.reports', 'GET /api/task-skills', 'See the reports on tasks the AI learned', ['id one report']),
  change('learn-task.start', 'POST /api/task-skills', 'Learn a task: research it, report, make a skill', ['task! the task'], { slow: true }),
  change('learn-task.undo', 'DELETE /api/task-skills', 'Remove the skill a report made', ['id! the report']),
  look('curiosity.see', 'GET /api/curiosity', 'See what the AI is wondering about'),
  change('curiosity.wonder', 'POST /api/curiosity', 'Give it something to wonder about', ['topic! the question'], { fixed: { action: 'wonder' } }),
  look('research.list', 'GET /api/research', 'See the investigations', ['id one of them']),
  look('yes-no.see', 'GET /api/yes-no', 'See the yes/no neurons'),
  change('yes-no.teach', 'POST /api/yes-no/teach', 'Teach a yes/no neuron', ['question! the question', 'text! an example', 'answer!:boolean yes or no']),
  look('improvement.see', 'GET /api/self-improvement', 'See the Self-improvement page', ['tab overview, skills, reasoning or history']),
  look('learned.see', 'GET /api/self-learn', 'See what the AI learned by itself'),
  look('learned.rounds', 'GET /api/rounds', 'See the review after every round: what went wrong, the lessons on trial and the open problems'),
  // ── nets and the lab ──
  look('nets.list', 'GET /api/nets', 'See the nets made in the net maker'),
  look('nets.see', 'GET /api/nets/:id', 'Look at a net', ['id! from nets.list']),
  change('nets.make', 'POST /api/nets', 'Make a net of its own (not part of the live AI)', ['source! the net\'s text', 'name its name', 'dimensions:number how wide']),
  change('nets.try', 'POST /api/nets/:id/respond', 'Give a net some text and see its answer', ['id! from nets.list', 'text! the text']),
  change('nets.nudge', 'POST /api/nets/:id/nudge', 'Change one weight a little', ['id! from nets.list', 'target! neuron', 'source! neuron', 'dim!:number which dimension', 'delta!:number by how much', 'reason why']),
  change('nets.improve', 'POST /api/nets/:id/improve', 'Move a net towards an answer in small steps', ['id! from nets.list', 'text! the text', 'goal! what it should say', 'steps:number at most this many'], { slow: true }),
  change('nets.undo', 'POST /api/nets/:id/undo', 'Take back changes to a net', ['id! from nets.list', 'count:number how many']),
  look('lab.see', 'GET /api/lab', 'See the lab: its tools and open sessions'),
  change('lab.start', 'POST /api/lab/new', 'Start a lab session', ['seed:number which lab', 'credits:number budget', 'hours:number time']),
  change('lab.act', 'POST /api/lab/act', 'Do one thing in the lab', ['session! from lab.start', 'action!:object like {"tool": "measure"}']),
  look('lab.notebook', 'GET /api/lab/notebook', 'Read a lab session\'s notebook', ['session! from lab.start']),
  look('reality.look', 'GET /api/reality', 'Look at a place in the reality map', ['path the place, like galaxy-0/star-0', 'from:number start at this one']),
  look('reality.places', 'GET /api/reality/places', 'See the places already simulated'),
  change('reality.run', 'POST /api/reality/run', 'Run the next level of a place', ['path! the place', 'power:number how hard'], { slow: true }),
  change('reality.share', 'POST /api/reality/share', 'Put a place on the wiki (public)', ['path! the place']),
  // ── things the AI made or runs by itself (switching them ON is the person's yes) ──
  look('ai-made.list', 'GET /api/extensions', 'See the tools, skins and pictures the AI made'),
  change('ai-made.off', 'POST /api/extensions', 'Switch off something the AI made', ['kind! tool, skin, picture or connector', 'name! its name'], { fixed: { action: 'off' } }),
  change('ai-made.remove', 'POST /api/extensions', 'Remove something the AI made', ['kind! tool, skin, picture or connector', 'name! its name'], { fixed: { action: 'remove' } }),
  look('automations.list', 'GET /api/automations', 'See the automations'),
  change('automations.off', 'POST /api/automations', 'Switch an automation off', ['name! its name'], { fixed: { action: 'off' } }),
  change('automations.remove', 'POST /api/automations', 'Delete an automation', ['name! its name'], { fixed: { action: 'remove' } }),
  // ── settings ──
  look('settings.see', 'GET /api/app-settings', 'See the settings and what each does'),
  change('settings.change', 'POST /api/app-settings', 'Change a setting of the look, chats, model, hardware or sources', ['setting! like appearance.ambient', 'value! true, false or one of its values'], {
    body: ({ setting, value }) => {
      const m = /^([a-zA-Z]+)\.([a-zA-Z]+)$/.exec(String(setting));
      if (!m) throw new Error('setting looks like appearance.ambient; settings.see lists them.');
      // Not where new versions come from, the person's terminal, or which plugins the AI gets. A new group is closed until it is added here.
      if (!['appearance', 'chat', 'model', 'hardware', 'sources'].includes(m[1])) throw new Error('Only the person can change that setting, on the Settings page.');
      return { [m[1]]: { [m[2]]: value === 'true' ? true : value === 'false' ? false : value } };
    },
  }),
  look('dials.see', 'GET /api/dials/profiles', 'See the dial profiles (work, chill, ...)'),
  change('dials.choose', 'POST /api/dials/profiles', 'Choose a dial profile', ['chosen! its name, or auto']),
  // ── the computer and the app ──
  look('app.status', 'GET /api/status', 'See how the app is running'),
  look('app.activity', 'GET /api/activity', 'See what the AI has been doing'),
  look('app.jobs', 'GET /api/run-clock', 'See the long jobs going on and the time left'),
  look('app.health', 'GET /api/health', 'See whether everything works'),
  look('app.info', 'GET /api/app-info', 'See the version and what this computer can do'),
  look('app.updates', 'GET /api/updates', 'See whether there are updates'),
  look('app.hardware', 'GET /api/hardware', 'See the hardware the AI may use'),
  look('app.model', 'GET /api/open-model', 'See which model answers and whether it is ready'),
  look('app.plugins', 'GET /api/plugins', 'See the plugins'),
  look('app.terminals', 'GET /api/terminals', 'See the background terminals'),
  look('app.devices', 'GET /api/input-devices', 'See the keyboards, mice and touch screens'),
  look('app.commands', 'GET /api/bun-commands', 'See the last commands the AI ran', ['n:number how many']),
  look('app.captures', 'GET /api/captures', 'See the photos sent from the phone'),
  look('windows.list', 'GET /api/apps/list', 'See the programs opened from NeuroClaw'),
  change('windows.close', 'POST /api/apps/close', 'Close one of them', ['appId! from windows.list']),
  look('visual-apps.list', 'GET /api/visual-apps', 'See the visual apps'),
  change('visual-apps.save', 'POST /api/visual-apps', 'Save a visual app (it is not installed)', ['name! its name', 'code! its page']),
  look('os-buttons.list', 'GET /api/os-buttons', 'See the desktop buttons that ask the AI something'),
  change('os-buttons.save', 'POST /api/os-buttons', 'Save a desktop button (it is not placed)', ['label! what it says', 'prompt! what it asks']),
  // ── the workbench ──
  look('sessions.list', 'GET /api/workbench/sessions', 'See the workbench sessions'),
  look('sessions.read', 'GET /api/workbench/sessions/:id', 'Read a session', ['id! from sessions.list']),
  look('sessions.search', 'GET /api/workbench/sessions/search', 'Search the sessions', ['q! what to look for']),
  change('sessions.rename', 'POST /api/workbench/sessions/:id/rename', 'Rename a session', ['id! from sessions.list', 'title! the new name']),
  change('sessions.fork', 'POST /api/workbench/sessions/:id/fork', 'Go on from a session in a copy', ['id! from sessions.list']),
  look('files.checkpoints', 'GET /api/workbench/checkpoints', 'See the points file changes can be taken back to'),
  look('files.diff', 'GET /api/workbench/diff', 'See what changed at one of them', ['id! from files.checkpoints']),
  change('files.undo', 'POST /api/workbench/undo', 'Take back the last file changes'),
  change('files.redo', 'POST /api/workbench/redo', 'Put them back'),
  look('app.usage', 'GET /api/workbench/usage', 'See how much the tools were used', ['days:number the last this many']),
];

/** Routes the AI has a tool of its own for: `/api/x` is that route, `/api/x/` everything under it. */
export const OTHER_TOOLS: Record<string, string> = {
  '/api/databases': 'database', '/api/databases/': 'database',
  '/api/code': 'code',
  '/api/editor/': 'read_file, edit_file, write_file',
  '/api/apps/launch': 'bash', '/api/apps/launch-package': 'bash',
  '/api/browser/': 'the browser tools',
  '/api/wake-hooks': 'wake_me, list_wake_hooks, remove_wake_hook',
  '/api/chat/ideas': 'suggest_replies',
  '/api/chat-groups/': 'agent',
  '/api/workbench/run': 'agent', '/api/workbench': 'the workbench itself', '/api/workbench/status': 'the workbench itself', '/api/workbench/harness': 'the workbench itself', '/api/workbench/commands': 'the workbench itself', '/api/workbench/live': 'the workbench itself', '/api/workbench/events': 'the workbench itself', '/api/workbench/mcp': 'the mcp__ tools',
  '/api/ai-os/apps': 'kos_apps, kos_open', '/api/ai-os/layer': 'kos_layer',
  '/api/train': 'use_plugin', '/api/compile': 'use_plugin', '/api/neuri': 'use_plugin',
};

/** Routes only a person uses, and why. The AI is told the reason when it asks for one. */
export const PERSON_ONLY: Record<string, string> = {
  '/api/safety': 'it decides what the AI must ask about', '/api/safety/': 'it decides what the AI must ask about',
  '/api/agent': 'it is the control over the AI itself', '/api/agent/': 'it is the control over the AI itself',
  '/api/access': 'it decides what the AI may reach', '/api/access/': 'it decides what the AI may reach',
  '/api/terminal': 'it is the person\'s own terminal (the AI has bash, which asks)', '/api/terminal/': 'it is the person\'s own terminal (the AI has bash, which asks)',
  '/api/linux-privilege-broker': 'it decides what the AI may do as administrator',
  '/api/autonomy': 'it holds the stop switch and the answers to the AI\'s own tasks',
  '/api/plugin-host': 'it can switch the safety plugins off', '/api/plugin-host/': 'it can switch the safety plugins off', '/api/loop-plugins': 'it changes how the AI runs',
  '/api/self-improve': 'the AI does not start or undo changes to itself', '/api/self-improvement/': 'the AI does not start changes to itself',
  '/api/settings/brain': 'it changes how the AI thinks',
  '/api/auth/': 'it is the login', '/api/accounts/': 'it is about people\'s accounts', '/api/hosted/': 'it lets other people use this computer',
  '/api/passwords': 'it is the password keeper (the password_ tools reach what the AI may use)',
  '/api/chats-lock': 'the chat lock code is the person\'s', '/api/chats-auto': 'the app does this by itself',
  '/api/memory/all': 'it deletes everything at once', '/api/chat-history/export': 'it takes every chat out of the app',
  '/api/chat-history/import': 'it needs a file the person picks', '/api/chat-history/save': 'the page saves chats by itself',
  '/api/chat-history/threads': 'chats.list does it', '/api/chat-history/threads/': 'chats.read and chats.pin do it',
  '/api/corona-apps': 'it lets other programs in', '/api/corona-apps/': 'it lets other programs in', '/api/compute': 'it lends this computer to others', '/api/compute/': 'it lends this computer to others',
  '/api/donor': 'it records the person', '/api/donor/': 'it records the person', '/api/corona/': 'other programs use it, with their own key',
  '/api/commons/rates': 'it sets the price of the person\'s points', '/api/commons/name': 'it is the person\'s name on the board',
  '/api/commons/members': 'it adds a person to the board', '/api/commons/members/:id/:what': 'it hires and pays people',
  '/api/commons/market/borrow': 'it sends a prompt to someone else\'s computer for points',
  '/api/memory-topics/summary': 'the app sums the notes up by itself',
  '/api/workbench/stop': 'it is the person\'s stop button', '/api/workbench/steer': 'it is what the person adds while the AI works',
  '/api/workbench/rewind': 'it also takes the conversation back', '/api/workbench/shares/revoke': 'the share links are the person\'s',
  '/api/workbench/sessions/:id/share': 'it makes a link anyone can open', '/api/ai-os': 'it changes how the computer starts',
  '/api/updates/': 'it changes the app\'s own code', '/api/app-update': 'app.updates shows it', '/api/system/': 'it installs an operating system',
  '/api/health/': 'the app repairs itself', '/api/wake/': 'other programs use it, with their own key', '/api/phone-sync': 'the phone app uses it',
  '/api/chat/context': 'the message box uses it', '/api/chat/tools': 'the message box uses it',
  '/api/uploads': 'it needs a file the person picks', '/api/open-app': 'it opens the window the person is in',
  '/api/visual-apps/': 'installing one is the person\'s yes', '/api/os-buttons/': 'placing one is the person\'s yes',
  '/api/skill-uploads/': 'it runs a program from a package, which is the person\'s yes', '/api/store/offload': 'the app does this by itself',
  '/api/store/:kind/:name/file/:file*': 'the page uses it to show files', '/api/prompting-skills/publish': 'store.publish does it', '/api/private-library/:kind/:name/file/:file*': 'the page uses it to show files',
  '/api/extensions/pictures/': 'the page shows pictures with it', '/api/extension/': 'the builder page works with it', '/api/builder/': 'the builder page works with it', '/api/netsearch-generate': 'the builder page works with it',
  '/api/chat': 'it is the reply being written now', '/api/chat/': 'it is the chat page showing replies', '/api/orb/': 'the voice orb uses it',
  '/api/continuous/': 'it feeds the running network', '/api/doorways': 'it feeds the running network', '/api/doorways/': 'it feeds the running network', '/api/live/': 'it feeds the running network',
  '/api/preneed': 'the network uses it', '/api/ports': 'it feeds the running network', '/api/ports/': 'it feeds the running network',
  '/api/zip-loop/': 'it runs the network itself', '/api/prompt-memory': 'it runs the network itself', '/api/prompt-memory/': 'it runs the network itself',
  '/api/neurons': 'the pages draw with it', '/api/tool-neurons': 'the pages draw with it', '/api/thorns': 'the network uses it',
  '/api/thinking': 'the page shows the AI thinking', '/api/thinking/': 'the page shows the AI thinking', '/api/ai-activity': 'the page shows the AI thinking', '/api/hive-agents': 'the page draws with it',
  '/api/time-limit': 'the time limit on a reply is the person\'s', '/api/task-skills/settings': 'it lets the AI learn without being asked',
  '/api/open-model/prepare': 'it downloads the model', '/api/task-training': 'it trains for a long time', '/api/yes-no/': 'the network answers it', '/api/nets/:id/view': 'the net maker page draws with it', '/api/nets/:id/step': 'nets.improve does it', '/api/nets/:id/freeze': 'the net maker page works with it',
  '/api/binary': 'it reaches every file on this computer (the AI has its own file tools, which ask)', '/api/binary/': 'it reaches every file on this computer (the AI has its own file tools, which ask)',
  '/api/live-screen': 'sharing the screen is the person\'s yes', '/api/live-screen/': 'sharing the screen is the person\'s yes',
  '/api/live-stream': 'the AI gets it by itself while something is shared', '/api/live-stream/': 'the AI gets it by itself while something is shared',
  '/api/share': 'sharing a device is the person\'s yes', '/api/share/': 'sharing a device is the person\'s yes',
  '/api/ai-mouse': 'the ai-mouse commands do it', '/api/ai-mouse/': 'the AI does not switch its own mouse on',
  '/api/popup/': 'the popup works with it', '/api/voice-skill': 'it listens for the person', '/api/voice-skill/picture': 'it is a picture of the person\'s screen, taken when they speak', '/api/voices': 'how the app reads aloud is the person\'s choice', '/api/voices/': 'the page reads aloud with it',
  '/api/popup/': 'the popup works with it', '/api/voice-skill': 'it listens for the person', '/api/voice-skill/picture': 'the person checks what the AI was told of their screen', '/api/voices': 'how the app reads aloud is the person\'s choice', '/api/voices/': 'the page reads aloud with it',
  '/api/lab/': 'the lab page works with it', '/api/shared-chat/': 'it would have the AI ask itself',
};

const partOf = (path: string, key: string): boolean => (key.includes(':') ? routeCovers(key, path) : key.endsWith('/') ? path.startsWith(key) : path === key);

/** Whether an action's route covers this path (`:x` is one part, `:x*` one or more). */
export function routeCovers(route: string, path: string): boolean {
  const re = route.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/:[A-Za-z]+\*/g, '.+').replace(/:[A-Za-z]+/g, '[^/]+');
  return new RegExp(`^${re}$`).test(path);
}

/** Which of the three places a path is in; the longest PERSON_ONLY or OTHER_TOOLS entry wins. */
export function whoUses(path: string): { by: 'ai' | 'tool' | 'person'; why: string } | null {
  // A route named exactly here is not the `:id` of a shorter one (/api/memory/all is not a memory called "all").
  if (Object.prototype.hasOwnProperty.call(PERSON_ONLY, path)) return { by: 'person', why: PERSON_ONLY[path] };
  const a = USER_ACTIONS.find(x => routeCovers(x.path, path));
  if (a) return { by: 'ai', why: a.id };
  const all = [...Object.entries(OTHER_TOOLS).map(e => ['tool', ...e] as const), ...Object.entries(PERSON_ONLY).map(e => ['person', ...e] as const)];
  const hit = all.filter(([, k]) => partOf(path, k)).sort((x, y) => y[1].length - x[1].length)[0];
  return hit ? { by: hit[0], why: hit[2] } : null;
}
