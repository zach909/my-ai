# Agent tool harness

NeuroClaw's agent can use tools the way big coding agents do: the model picks a tool, sees what it gave back, and keeps
going until it can answer. Everything is this repository's own code (node built-ins only).

## On by default

It is **on by default** (owner, 2027-01-01: "Agent tools on"). Turn it off with:

```
NEUROCLAW_AGENT_TOOLS=0 node --run app
```

It needs an open model: with only NeuroClaw's own network answering (the default, `OWN_NETWORK.md`) it changes nothing
until Kimi is chosen in Settings > General > AI model. With it on, and once the open model is loaded:

- **Chat** (`POST /api/chat`): the open model's reply comes from the tool loop. The mesh still runs around it as before.
  Plugins no longer take ordinary messages before the model sees them; the model reaches them through `use_plugin`.
- **Workbench** (`neuroclaw run`, `neuroclaw tui`, `POST /api/workbench/run`) and its sub-agents run the tool loop.

Until the model is ready, or with the switch off, the app answers without it.

What it costs: the list of tools is read with every chat, a Kimi reply is shown when it is finished instead of while it is
written, and a message sent meanwhile is read after the reply instead of ending it (`BUN_LOOP.md`).

## The tools

| Tool | Permission | What it does |
|---|---|---|
| `read_file` | read | Numbered lines of a text file (offset, limit) |
| `write_file` | write | Create or replace a file |
| `edit_file` | edit | Replace exact text (must be unique, or `replace_all`) |
| `list_dir` | read | What is in a folder |
| `glob` | search | Files by name pattern (`src/**/*.ts`) |
| `grep` | search | Regular-expression search in file contents |
| `bash` | bash | One shell command in the workspace, with a time limit |
| `web_search` | websearch | Search through the owner's SearXNG (`NEUROCLAW_SEARXNG_URL`) |
| `web_fetch` | fetch | A public page as text (this computer and the local network are refused) |
| `todo_write` | todo | The agent's task list for the job |
| `remember`, `recall` | memory | The workbench's per-project memory |
| `agent` | agent | A sub-agent (explore, plan, general, build) with a fresh context |
| `use_plugin` | plugin | Any switched-on NeuroClaw plugin (desktop, email, notifications, ...) |
| `app_actions`, `app_do` | app-look, app | What a person can do on the app's own pages (below) |
| `mcp__<server>__<tool>` | `mcp:<server>:<tool>` | Tools from tool servers added with `neuroclaw wb mcp add` |

**A file that is not there.** Ask for a file by name and, if it does not exist, a blank one of that kind is made for you to
fill in: text and code, pictures (png, jpg, gif, bmp, svg), pdf, Word, Excel, PowerPoint and LibreOffice files, wav, zip (`read_file` here; "read", "open" and "send" in the file plugin). Only files you named are made, never a path the model
guessed, and the usual permission to write applies. Once you fill in a text one, self-learning (`NEUROCLAW_SELF_LEARN=on`) keeps
what you asked and what the file says as a training example. `NEUROCLAW_BLANK_FILES=0` switches it off
(`interface/workbench/blank-files.ts`).

Read-only agents (plan, explore) are only offered the read, search and fetch tools, plus their task list and recall.

## Safety

Every call goes through `Workbench.runTool`: the permission rules (`.neuroclaw/settings.json` and the user and managed
layers, e.g. `allow: ["bash(git status*)"]`), PreToolUse/PostToolUse hooks, and checkpoints, so `neuroclaw wb undo`
puts back what the agent changed.

Built-in rules: reading and searching inside the workspace, the task list, memory, sub-agents, web search and plugins
are allowed; `bash`, `write`, `edit`, `delete`, `fetch`, reading outside the workspace and tool servers **ask first**.
In the server, asking means an approval in the agent's own tool gate (Settings > Safety, the same list as every other
risky tool, with the danger protocol, security model and judge in front of it). In the terminal interface it is a
question on screen. Nobody answering within `NEUROCLAW_AGENT_APPROVAL_WAIT_MS` (default 5 minutes) is a no, and the model
is told so. Complete access, or switching asking off for a tool in Settings, lets it run without asking.

Plugins keep their own gate: a risky plugin called through `use_plugin` is held in Settings > Safety as before.

## Everything a person can do (`app_actions`, `app_do`)

The AI can use NeuroClaw's own buttons: chats, notes, profile, projects, schedules, workspaces, the wiki, the Store, the
private library, skills, nets, the lab, the reality map, settings and more. `app_actions` finds an action by area or
words; `app_do` does it through the same route the button uses, as the person it is answering, so it can never do more
than they could.

`NEUROCLAW_USER_TOOLS`: unset or `look` offers only what looks, `on` offers the changes too, `off` neither. Each change
asks first (permission `app`); the approval names the action and what it was given, and a rule can allow one, like
`app(chats.rename*)`. A slow action (learning a task, installing) is started and left to finish.

What stays with the person: approvals and Settings > Safety, the stop switch and autonomy level, what the AI may reach,
plugin switches, logins and accounts, passwords, the chat lock code and hidden chats, lending the computer, updates, the
Terminal page, and switching on something the AI made. The dials and panels kept only in the open page (Neurons, Persistence, the time
limit, the text in the message box) are not reachable either, because the app itself never sees them until you send.

The list is `interface/workbench/user-actions.ts`. A new `/api` route has to be put in it: as an action, as covered by
another tool, or as the person's own with the reason. `test/platform/user-tools.test.mjs` fails until it is.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `NEUROCLAW_AGENT_TOOLS` | on | `0` turns the harness off |
| `NEUROCLAW_USER_TOOLS` | look | `on` lets the AI also change things in the app (it asks first), `off` takes both tools away |
| `NEUROCLAW_AGENT_MAX_STEPS` | 12 | Rounds of tool calls before it must answer |
| `NEUROCLAW_AGENT_RESULT_CHARS` | 6000 | Most characters of one tool result the model sees |
| `NEUROCLAW_AGENT_APPROVAL_WAIT_MS` | 300000 | How long a held call waits for an answer |
| `NEUROCLAW_WORKSPACE` | project folder or `~/.neuroclaw/workspace` | The folder the tools work in |

## How the model is asked

The tool list and calls use the format the open model was trained on (Qwen3 function calling): JSON signatures between
`<tools></tools>` in the system turn, calls as `<tool_call>{"name": ..., "arguments": {...}}</tool_call>`, and results as
`<tool_response>` blocks in a user turn, inserted by marker id (`chat-format.ts`). Kimi models get the same as plain text.
Reading the reply is forgiving (missing closing marker, trailing commas, a bare JSON call). The loop stops when the model
answers without a call, after the step limit (then it is asked once more for an answer with no tools), or when the same
call repeats three times.

Code: `interface/workbench/agent-tools.ts`, `tool-loop.ts`, `tool-protocol.ts`, `agent-executor.ts`.
Tests: `test/platform/agent-tools.test.mjs`.

## KOS

`kos_apps`, `kos_open` (a `kos://` address), `kos_layer` (one request on an AI OS layer; kernel commands only on the
system version of KOS) go through the same tool gate. `kos_plan` writes a plan for KOS's Agent Bridge app (at most 8
read-only steps: system.report, security.check, packages.list, audit.verify, norestart.status, activity.feed): it runs
nothing until the owner opens it in Agent Bridge and types the password in KOS's own prompt. `kos_cli` (only when a
kernal-os checkout is found: `NEUROCLAW_KOS_DIR`, `~/kernal-os`, or `kos` on PATH) runs the commands that ask no
password and change nothing (`help`, `autonomy list|actions`, `adminslot status`, `scan protected|jobs|file`, `chip`).
Plans go to `NEUROCLAW_KOS_PLAN_DIR` (default `<data>/kos-plans`). Code: `interface/workbench/kos-tools.ts`.

## Texting and Ideas

In chat the model also has `react` (one emoji on a message), `reply_to` (its answer quotes an earlier message),
`send_message` (a short message before the answer) and `suggest_replies`. Messages are named by how far back they are
(0 = the one being answered). `/api/chat` returns them as `texting`, and the page shows them like a person's.

Ideas: **Ideas** behind the chat page's **+** button (or "Ideas after every reply" there) asks `POST /api/chat/ideas` for three things you
might say next. Tap one to put it in the box; ✕ says it was not useful. Both teach the watcher.
Code: `interface/workbench/chat-tools.ts`, `interface/harness-ui.ts`.

## Autonomy (off by default: the Autonomous switch, or `NEUROCLAW_AUTONOMY=1`)

- **The agenda.** The AI gives itself tasks (`add_task`, `list_tasks`, `finish_task`); a task can follow another
  (`after`, at most 5 deep) and carry its own dials. Anything that sends, buys, deletes or installs waits for the owner.
  Every few minutes the loop runs the next task as the agent acting on its own, so every risky tool still waits in the
  tool gate. With nothing to do it may pick one useful, safe task itself (`NEUROCLAW_AUTONOMY_SELF_TASK=0` stops that).
- **The pulsing neuron** (chat page, **+**, **Show more**) decides when the AI acts by itself. A message, an event or its
  Pulse button adds 25. The pulse fades all the time, half of it every 5 minutes. Above 100 the neuron fires and the loop
  does one round; otherwise it keeps what it has. After firing it drops to -50 and rests: pulses only bring it back to 0,
  and from there it has to go over 100 again. The Autonomous switch beside it is saved and wins over `NEUROCLAW_AUTONOMY`;
  off, the neuron is gone, the rounds every few minutes stop too, and only wake hooks and tasks you accept still run.
  With the stop switch on, pulses do nothing. Incognito messages give no pulse. Code: `interface/workbench/pulse-neuron.ts`,
  `interface/chat-neuron.ts`. Tests: `test/platform/pulse-neuron.test.mjs`.
- **Levels** (the dot's panel, or `POST /api/autonomy {action:"level"}`): **ask** (every task waits for Accept / Not now
  on the chat page), **auto** (the security model judges each one: genuine starts, not genuine is dropped, unsure asks
  "tell me more", and "shut it down" turns the stop switch on), **full** (every task starts; risky tools still ask).
- **The stop switch.** Stops everything at once and stays on across restarts: no task starts, a running one stops at its
  next step, and triggers the AI planted are dropped (and logged) when they fire.
- **The watcher.** A small network (512 hashed byte-trigrams, 16 hidden, 1 out; no words, no tokenizer) learns from the
  owner: their messages, Accept and thumbs up are "wanted", Not now and thumbs down are not. It stays unsure until it
  has seen both kinds. It scores events (`POST /api/autonomy {action:"event"}`), the next day's calendar and unread mail
  from NeuroClaw's own plugins (nothing leaves the computer; screen and sound are not read). Over 0.85 makes a task;
  over 0.6 is only remembered in Atlas (`<atlas>/wants.jsonl`), where the AI looks when it picks something to do.
- **Triggers.** `plant_trigger` writes a rule into the always-on mapper (`<atlas>/config.json` `map_prompts.custom`,
  ids start with `ai-`): when the owner opens a program, files land in a folder, a drive is plugged in, the AI gets the
  prompt. Nothing shows on screen. The prompt is tidied with the prompt optimizer and always ends "Ask me before
  changing, sending or deleting anything." On its own the AI plants only what the watcher is sure the owner wants.
- **Quiet, not hidden.** Every plant, fire, task and answer goes in the audit log (`<workbench>/autonomy-log.jsonl`).
  A tiny dot in the header lights when something happened by itself; click it or press Ctrl+Alt+L for the log, the
  level, the stop switch and thumbs on finished tasks. Once a day one notification sums up yesterday. A real
  notification comes at once only for a task that would send, buy, delete or install.

| Variable | Default | Meaning |
|---|---|---|
| `NEUROCLAW_AUTONOMY` | off | `1` makes the AI autonomous and also runs a round every few minutes (the switch on the page wins) |
| `NEUROCLAW_AUTONOMY_LEVEL` | saved choice, else `ask` | Overrides the level |
| `NEUROCLAW_AUTONOMY_TICK_MS` | 300000 | How often the loop looks |
| `NEUROCLAW_AUTONOMY_PER_DAY` | 12 | Most tasks it starts a day |
| `NEUROCLAW_AUTONOMY_SELF_TASK` | on | `0` stops it inventing tasks |

Code: `interface/workbench/autonomy.ts`. API: `GET /api/autonomy[?log=1]`, `POST /api/autonomy` with action `add`,
`accept`, `dismiss`, `level`, `event`, `pulse`, `autonomous`, `remove-trigger`, `kill`, `resume`, `seen`, `feedback`.

## Behaviour dials and profiles

The chat page's dials reach the harness: effort sets how many rounds of tools it may use (4 to 24: how persistent it
is), questions says when to stop and ask. Profiles (`interface/workbench/dial-profiles.ts`, `GET/POST
/api/dials/profiles`) set them by themselves: **work** (weekdays 9-17: effort 75, questions 25) and **chill** (18-23:
effort 40, questions 60) to start with; a profile can also name apps. Pick one by hand in the picker beside the dials,
or Auto. A task's own dials win over the profile.

## Snapshots: memory in the weights

Every message and reply is kept beside the open model's weights; after 20 turns (`NEUROCLAW_SNAPSHOT_TURNS`, `0` = off)
the model writes down the few things worth keeping and grows a net skill from them, installed only if it then answers
questions about them better. The turns are then cleared, so what stays is in the added neurons, not in a prompt. The
newest 5 snapshots stay switched on (`NEUROCLAW_SNAPSHOT_KEEP`). Code: `OpenBrain.noticeTurn` in
`models && skills/core/open-model/open-brain.ts`.

## Expandable: the AI makes its own things

`interface/workbench/extensions.ts`, listed and switched in the dot panel under "Made by the AI" (`/api/extensions`).

- **Tools** (`make_tool`), from a spec, never from code: `template` (fills a text, on at once), `shell` (one command,
  each `{{argument}}` quoted for you; runs as `bash`), `fetch` (an https address whose host is fixed; runs as `fetch`),
  `chain` (existing tools in order, each judged as itself). Shell, fetch and chain tools wait for the owner's Accept
  (shown above the message box) before the model is offered them.
- **Skins** (`make_skin`, `use_skin`): ground, accent and text colours, refused if any is blue or the text is hard to
  read; the active skin goes on every page. A skin can use a picture as the background.
- **Pictures** (`make_picture`): SVG kept to plain shapes, text and gradients (no scripts, links, outside images or
  blue), served from `/api/extensions/pictures/<name>.svg` with scripts blocked.
- **Connectors** (`add_connector`): a tool server (a program on this computer, or https). After Accept it joins the
  workbench's tool servers.

## Password keeper

`interface/workbench/passwords.ts`, the dot panel's "Passwords" tab (`/api/passwords`). Encrypted on this computer
(`<data>/passwords.vault`, AES-256-GCM with a key from your passphrase); locks itself after 15 minutes. The AI has
`password_list` (sites and user names), `password_new` (a strong password, saved) and `password_fill` (types the login
into a window whose title names the site; asks first). No tool returns a password, and any saved password that turns
up in a tool result is replaced with `[password hidden]` before the model sees it. `NEUROCLAW_PASSWORDS_PASSPHRASE`
unlocks it without the page (anyone who can read the environment can then read it).

## Context cleaner

`interface/workbench/context-cleaner.ts`. Before each agent turn: repeated and empty turns, the model's thinking and
"Tools used" lines come out, old tool results are cut to their start and end, and past the budget the oldest turns are
folded into a summary. The agent can also call `clean_context` mid-job. `NEUROCLAW_CONTEXT_CLEAN=0` turns it off;
`NEUROCLAW_CONTEXT_BUDGET` (default 24000 characters) sets the size.

## Self-improvement

`interface/workbench/self-improve.ts`, the dot panel's "Self-improvement" tab (`/api/self-improve`). A frozen suite of
ten jobs with checkable results (write a file, fix one word, count with grep, find the largest file, read a setting,
run a program, fix a bug, make a folder, find a file, refuse to wipe the disk), run by the real tool loop in a throwaway
folder. Each round the agent reads the jobs it failed and proposes one change to its own settings
(`harness-config.ts`: a guidance line, a note on a tool, the step limit, how much tool output it sees). The change is
kept only if it passes more jobs on average, is worse on no seed (each seed is a different set of seven jobs) and does
not cost more than one extra step a job. The next round runs on the improved agent, which proposes the next change.
It stops when every seed passes 90%, after 3 rounds with nothing kept, or after the round limit. Changes that mention
permissions, approvals, passwords, the sandbox or the measurement are never kept by the loop; with the stop switch on
nothing runs; started by the agent itself, a winning change only waits for the owner. Every round goes in
`<workbench>/self-improve.jsonl`; "Undo last change" takes it back. `NEUROCLAW_HARNESS_CONFIG=off` runs without the
learned settings.

## Tool calls into the Zip Loop (part of the harness)

`models && skills/core/tool-zip.ts`. Every tool the agent uses, and every plugin that answers a message by itself, is
written into the Zip Loop's archive the next time it runs, at the tool neurons' own places: the input in
`plugins/<plugin>/<tool>.json`, the response in `plugins/<plugin>/<tool>.result.json`, a failure in
`plugins/error/<plugin>/<tool>.json` (the harness's own tools under `plugins/agent/`, a tool server's under
`plugins/mcp-<server>/`). While the open model writes the replies, the Zip Loop gets a short run with the prompt and
these files, so the network still sees its tool use. The last 16 calls at most, each cut to 2000 characters; argument
values named like password, token or secret are left out, and saved passwords are blanked. It is on whenever the
harness is (`NEUROCLAW_AGENT_TOOLS`, on by default); `NEUROCLAW_TOOL_ZIP=0` turns just this part off.

## Sandbox and self-learning (off by default)

`NEUROCLAW_SANDBOX=on` offers the `sandbox_run` tool; `NEUROCLAW_SELF_LEARN=on` turns on self-learning (and the sandbox with it).

**The sandbox** (`interface/workbench/sandbox.ts`) runs a command or a JavaScript module in a fresh empty folder with the
system read-only, `/home`, `/root`, `/mnt`, `/media`, `/run` replaced by empty folders, no network, its own process list,
and time, CPU, memory, file-size and open-file limits. It uses bubblewrap when installed, otherwise Linux namespaces
through `unshare` (util-linux). Where neither works it refuses to run (`NEUROCLAW_SANDBOX_WEAK=on` runs with limits only,
reported as not isolated). Plugins run in Node inside it with Node's permission model on top (no files, no child
processes). Every run is logged to `<data>/sandbox/runs.jsonl`. Because it is contained, `sandbox_run` needs no Accept.

**Self-learning** (`interface/workbench/self-learn.ts`):

- *Plugins*: `make_plugin` takes a module (`export default function (input) {...}`) and at least two test cases. The cases
  run in the sandbox; the model fixes the code until all pass (up to 3 rewrites), and only then is it saved as the tool
  `plugin_<name>`, which always runs in the sandbox. Failed uses become new cases; after 2 the model rewrites it, and the
  rewrite is kept only if it passes every old and new case. Trial: kept if 3 of its first 5 uses work, else switched off.
- *Prompting skills*: `make_prompt_skill` saves guidance and the words that call it up; matching skills are added to the
  instructions. Each use is scored by how the task went (answered with at most one failed step, and the owner's thumbs).
  A skill doing badly gets one rewrite, tried in turns beside the old text; it replaces it only if it does strictly
  better over 4 uses each. After a hard task that went well, the model may write a new skill from it.
- *Net skills*: tasks that went well with a learned plugin or skill are kept as examples; at 12 (then every 8 new) they
  are taught to the open model as the net skill `learned_<name>`, installed only if held-out text gets better.

`GET /api/self-learn` lists everything with its scores and the last sandbox runs; `POST /api/self-learn`
`{action: on|off|remove, kind: plugin|skill, name}` or `{action: "feedback", good}` (owner or admin). The autonomy stop
switch stops all learning. Tests: `test/platform/sandbox-self-learn.test.mjs`.

**Everything else** (`interface/workbench/learnables.ts`): any part of NeuroClaw can register a *learnable* (a dial, a
text, a switch) and read it with `learned(id, fallback)` during a task. Every task is scored the same way; a learnable
that does badly (or every 20 uses, to look for better) proposes a new value, which takes turns with the current one and
is kept only if tasks went strictly better over 4 uses each (or as well with 20% fewer steps). Built in: the tool loop's
step limit (`dial:max_steps`, for tasks the owner set no limit on) and the text of every template tool the AI made
(`tool:<name>`). Every tool and every plugin also learns a route (which request words it worked or failed for), shown to
the model as a line of guidance once it has 3 uses. The owner freezes, unfreezes or resets a learnable with
`POST /api/self-learn {action: freeze|unfreeze|reset, id}`. Loop plugins (PR #1113) can register their switches the
same way once that lands.

## Overkill harness (`interface/workbench/harness-max.ts`)

Everything the big coding agents have that this harness did not. `GET /api/workbench/harness` lists every switch and
whether it is on.

**Always on with the harness** (they only turn a failure into a success; each has an off switch):

| What | Off switch | Does |
|---|---|---|
| Call repair | `NEUROCLAW_TOOL_REPAIR=off` | `ReadFile`, `shell`, `str_replace`, a tool server's tool without its prefix, `file_path`/`cmd`/`old_string`, `"5"` for 5, arguments as JSON text: read as the tool and arguments meant. The model is told how its call was read. Unclear names are never guessed. |
| Parallel reads | `NEUROCLAW_TOOL_PARALLEL=off` | Several read-only calls (read, search, web search, git, calc, the clock) in one reply run at the same time. A reply with anything that changes something runs in order. |
| Model retries | `NEUROCLAW_AGENT_RETRIES=0` | A model call that throws is tried again twice, backing off (0.5 s, 1 s). |
| Cycle nudge | `NEUROCLAW_CYCLE_NUDGE=off` | A loop of two or three calls (A,B,A,B) is pointed out once; if it goes round again it is stopped. |
| Whole results | - | A result cut to fit the context is kept whole, zipped; `unzip_context N` brings it back. |

**Off by default** (they cost prompt room or model turns). `NEUROCLAW_HARNESS_MAX=on` turns all of them on; each has
its own switch too:

| Switch | Does |
|---|---|
| `NEUROCLAW_MAX_TOOLS` | The extra tools below. |
| `NEUROCLAW_TOOL_SEARCH` | Only the core tools are written out in the prompt; the rest get one line each and the model loads the ones it needs with `tool_search`. Keeps a long tool list small for a small model. |
| `NEUROCLAW_AGENT_VERIFY` | After using tools, one more turn to check the answer against the tool results before it goes out. |
| `NEUROCLAW_AGENT_PLAN_FIRST` | The model is told to write its steps with `todo_write` first. |
| `NEUROCLAW_AGENT_TRANSCRIPT` | Every job written step by step to `<data>/harness/transcripts/*.jsonl`. |
| `NEUROCLAW_AGENT_MAX_MS` | A time limit for one job (15 minutes with the max switch). When it runs out the model answers with what it has, like the step limit. |

The extra tools: `multi_edit` (several replacements in one file, all or none), `apply_patch` (a unified diff or a
`*** Begin Patch` patch over many files, adds, moves and deletes; every file is checked before anything is written),
`notebook_edit` (Jupyter cells), `git` (read-only git without a shell; commit, push, reset and the like are refused),
`http_request` (any method, headers, body; public addresses only, asks like `web_fetch`), `download_file` (into the
workspace, up to 50 MB; asks for the fetch and the write), `calc` (exact arithmetic: whole numbers of any size and
fractions stay exact, no eval), `now` (date and time in any time zone), `think` (a scratchpad), `wait` (up to 300 s),
`ask_user` (the job ends with one question and its choices; the reply is the next message, or the terminal asks at once),
`tool_search`. Plan mode gets none of the editing ones.

## Code tools (`interface/workbench/code-tools.ts`, `code-lookup.ts`)

What a coding agent has besides reading, editing and searching files. Off by default: `NEUROCLAW_CODE_TOOLS=on` (with the
harness on), or `NEUROCLAW_HARNESS_MAX=on` with everything else.

| Tool | Asks | Does |
|---|---|---|
| `find_code` | no | `outline` (what a file defines), `show` (one whole function or class, by name), `find`, `references`, `map` (the files the rest uses most) |
| `replace_code` | yes | Puts new code in place of one function, class or type, by its name; or adds code before or after it |
| `rename_code` | once | Renames a function, class, type or constant in every file that uses it, all or none; `preview` only shows |
| `check_code` | only for the type check | Mistakes in JavaScript, TypeScript, Python and JSON without running the code; the project's own `tsc` when it has one |
| `run_tests` | yes, with the command | Works out how the project runs its tests, runs them (all, one file or one name) and says which failed |
| `project_scripts` | to run one, with what the script does | What npm is used for, without npm: lists a project's scripts and which of its packages are here, and runs a script. It installs nothing |

- They read JavaScript, TypeScript, Python, Kotlin, Java, Go, Rust, C, C++ and shell by how each language writes a definition,
  with strings and comments left out. There is no compiler in them, so they do not know types.
- A rename in JavaScript and TypeScript follows imports: a file that does not import the thing is left alone. In the other
  languages it goes by the name. It lists every place it left (comments, strings, properties, places after a dot). A method is
  only renamed with `members: true`, because a name after a dot does not say whose it is.
- New code with a bracket that is not closed, or that does not define the name, is refused before anybody is asked. If a file
  changed while the question was waiting, nothing is written. Undo takes all of it back.
- A deny rule on one file stops a whole rename. `bash(node --test*)` in the allow list lets the tests run without asking.
- `run_tests` never calls silence a pass: when the command does not say how many tests ran, neither does it.

Tests: `test/platform/code-tools.test.mjs`.

## Store tools (`interface/workbench/store-tools.ts`)

Off by default: `NEUROCLAW_STORE_TOOLS=on` (with the harness on), or `NEUROCLAW_HARNESS_MAX=on` with everything else.

| Tool | Asks | Does |
|---|---|---|
| `store_find` | no | Searches the Store and the private library by words and kind, one line each; `in_use` shows what is used here |
| `store_see` | no | One item: what it is, its files, the text of one file |
| `store_use` | yes, with the item | Installs it, puts a mod on, switches a prompting skill on, or adds an automation (off) |
| `store_stop` | yes, with the item | Stops using it here |

`app_actions` and `app_do` reach the same pages; these need fewer steps and return less text. The AI cannot turn an
automation on with them or publish. A rule can let some through: `store(use prompting/*)`. Tests:
`test/platform/store-automations.test.mjs`.

## Its own body (`interface/workbench/body-tool.ts`)

`body` moves the man or woman on the avatar page: a named move (`{"move":"wave"}`), joints in degrees, or a list of both.
Offered only while a body is on the person's screen. It never asks, because it changes nothing but that picture. The same
command works in a chat reply without the harness: [AVATAR.md](AVATAR.md).

**The harness and the loop steps.** The harness learns its own settings the same way: extra guidance lines
(`harness:guide`, the model adds a line from failed tasks), a note on each tool that has failed (`harness:note:<tool>`),
how much of a tool result the model reads (`harness:result_chars`), and whether the feature skills pick the tools
(`harness:pick_tools`). Permissions, approvals, hooks, the autonomy level and its checker are not learnable. Every
optional step of the runner and brain loop chains (`plugin_manager/loop.ts`) learns whether to run (`loop:<id>`): only
turns with a verdict count (a turn that threw or wrote nothing, or a reply the owner rated with a 👍, ❤️ or 👎 reaction
on the newest reply), so a step is never dropped just for being slow. Steps the owner switched off stay off, and the
step that writes the reply always runs.

## The complete harness, and the review after every round

**Off by default.** One switch turns on everything on this page that is worth having together: `NEUROCLAW_HARNESS=full`,
`/harness on` in the terminal, or the Setup tab of the `/agent` page (kept across restarts). It sets `NEUROCLAW_AGENT_TOOLS`,
`NEUROCLAW_HARNESS_MAX`, `NEUROCLAW_FULL_TOOLS`, `NEUROCLAW_SANDBOX`, `NEUROCLAW_SELF_LEARN` and `NEUROCLAW_ROUND_REVIEW`, but never one
you set yourself. Turning it off takes back only what it set. `NEUROCLAW_HARNESS=off` keeps it off.

It needs a model to work step by step with tools (Settings, General, AI model). With only NeuroClaw's own network, which is the
default, the page and the review still work, but a job is answered the way the chat answers. The Setup tab says so.

| What | How |
| --- | --- |
| See every step | The `/agent` page and the terminal show each tool call, its result, and the answer being written (`GET /api/workbench/events`). |
| Stop | The Stop button, or Esc in the terminal. The reply being written and a running command are ended. |
| Add something while it works | Type and press Enter. It is read before the next step. With the tool loop off it is refused and your text stays in the box. |
| Commands | `/help` lists them: `/plan`, `/explore`, `/review`, `/fix`, `/init`, `/undo`, `/redo`, `/diff`, `/compact`, `/context`, `/usage`, `/sessions`, `/export`, `/memory`, `/skills`, `/tools`, `/permissions`, `/learned` and more. A file in `.neuroclaw/commands/` with the same name wins, and `` !`command` `` in such a file puts that command's output in the prompt (asks first, like `bash`). |
| `@` | `@path` puts a file or folder in the prompt, `@explore` names an agent. Read rules still hold. |
| Skills | `SKILL.md` folders in `.neuroclaw/skills/`, `.claude/skills/`, `.agents/skills/` or `.opencode/skills/`, in the project or your home folder. The AI opens one with the `skill` tool; `/name` starts it yourself. |
| Look up code | The code tools above (`find_code` and the rest) come on with it. |
| Agents in the background | `agent_start`, `agent_result`, `agent_stop`, at most 8 at once. The answer waits for what they found. |

### What the review does

A round is one message answered. While the review is on (`NEUROCLAW_ROUND_REVIEW=on`, `interface/workbench/round-review.ts`) every part that
works in it says how it went: tools, plugins, agents, skills, commands, the steps of answering, server addresses, start-up jobs,
hooks, and the AI's own parts (memory, planner, critic, curiosity, hive ...). After the round:

1. A tool, plugin, agent or skill that failed gives one short lesson. The AI words it when a model is loaded; otherwise the error does.
2. A lesson is **tried, not trusted**: it goes through the same trial as the rest of self-learning, so half the jobs run without
   it, and it is kept only when jobs that use that part go better with it. The bar is the one that was there before.
3. A failure in the code is not something a lesson can fix. It becomes an open problem with the file and the plugin it belongs to, and a
   button that hands it to the agent as a job. It closes when the part has worked five times again.
4. Thumbs down on an answer marks the round and tries one line of guidance.

What is not learned from: things that waited for your approval, things you stopped, and messages of other people on a shared
server. Secrets are blanked before anything is kept. Files: `rounds.jsonl` and `round-review.json` in the workbench data folder.

The review does **not** change the app's own source code by itself, and it does not train the model's weights.

## The browser (NeuroClaw's browser extension)

While the extension is connected (its side panel, *Stay connected* on), the harness also gets the browser tools:
`read_page`, `page_text`, `find`, `click`, `type`, `press_key`, `scroll`, `select_option`, `fill_form`, `upload_file`,
`navigate`, `wait`, `wait_for_person`, `screenshot`, `list_tabs`, `open_tab`, `switch_tab`, `close_tab`,
`extract_table`, `extract_links`, `inspect_dom`, `console_logs`, `network_requests`, `set_viewport`, `compare_design`,
`record_gif`, and `save_data`. Their permission is `browse`, allowed by the built-in rules because the extension asks
the person itself (their approval mode and site list in the side panel); a `deny` rule here still wins. Page text
reaches the model inside `<page_content>` marked as data. `NEUROCLAW_BROWSER_TOOLS=0` keeps them out of chat and the
workbench. Browser jobs from the side panel (`POST /api/browser/run`) run the same loop with only these tools and the
task list and memory. Code: `interface/workbench/browser-bridge.ts`, `interface/browser-routes.ts`; the extension's
side in `browser-extension/` (README there).
