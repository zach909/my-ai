# Wake hooks

Wake hooks wake the AI up by itself, right away, to do something: "when THIS happens, wake up and do THAT".
Code: `interface/workbench/wake-hooks.ts`. Tests: `test/platform/wake-hooks.test.mjs`.

When a hook fires, its prompt (plus what happened, quoted as data) goes on the AI's agenda and the autonomy loop runs
it at once (`AutonomyLoop.wake`). It goes through the same tool loop, tool gate and kill switch as everything else
the AI does on its own, and shows in the log behind the quiet dot.

On by default (with no hooks set, nothing happens). `NEUROCLAW_WAKE_HOOKS=0` turns them all off. They do not need
`NEUROCLAW_AUTONOMY=1`: with autonomy off the loop runs only what a hook wakes it for, and tasks you Accept.

To run your own code instead of waking the AI, on the same kinds: `docs/AUTOMATIONS.md`.

## Every kind

| Group | Kind | Fires when | Settings |
| --- | --- | --- | --- |
| Time | `at` | once, at a time; then it turns off | `at`: `in 20m`, `in 2h`, `08:00`, `tomorrow 08:00`, ISO time |
| | `every` | every N minutes | `minutes` |
| | `daily` | at a clock time | `time` (`HH:MM`), `days` (0-6, 0 = Sunday) |
| | `cron` | a cron line matches | `expr` (`m h dom mon dow`, with `*`, `,`, `-`, `/`) |
| | `startup` | the app starts | |
| Files | `file` | files in a folder are created, changed or deleted | `path`, `match` (`*.pdf`), `ops` |
| | `log` | a new line in a file matches | `path`, `pattern` (regex) |
| Outside | `webhook` | something POSTs to `/api/wake/<id>` with the hook's token | |
| | `command` | a check command's result changes, starts failing, starts passing, or prints a match | `command`, `minutes`, `when`, `pattern` |
| | `url` | a web page changes or shows a match | `url`, `minutes`, `when`, `pattern` |
| Computer | `app` | a program starts or stops | `name`, `op` (`started`, `stopped`) |
| | `usb` | a USB device is plugged in or out | `op` (`plugged`, `unplugged`, `any`), `match` |
| | `net` | the computer goes online or offline | `op` |
| | `power` | the charger is plugged or unplugged, or the battery is low | `op` (`plugged`, `unplugged`, `low`), `below` (%) |
| | `idle` | you come back after being away | `minutes` |
| The AI | `event` | something the watcher or the always-on mapper saw | `contains` |
| | `task` | one of its own tasks finishes or fails | `op` (`done`, `failed`, `any`), `contains` |
| | `lifecycle` | any harness hook event: `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, `SessionStart`, `SessionEnd`, `PreCompact`, `TaskStart`, `TaskDone`, `TaskFailed` | `event`, `matcher` (tool names, `shell\|write`), `contains` |
| | `message` | you say a phrase in chat | `contains` |

Every hook also takes `name`, `prompt` (what to do), `cooldown_s` and `per_day`.

Repeating time hooks that were missed while the computer slept fire once when it wakes, not once per miss. Poll hooks
(command, url, app, usb, net, power) learn how things are on their first look and fire on a change after that.

## Where to set them

- **The chat page:** the quiet dot, then the **Wake hooks** tab. Pick what wakes it, fill in the setting, write what
  it should do, Add. Each hook has Test, Turn off, Remove (and Address for a webhook; Approve for one the AI made).
- **The API** (owner or admin):
  - `GET /api/wake-hooks`
  - `POST /api/wake-hooks {"action":"add","kind":"daily","time":"08:00","prompt":"Read my calendar and plan the day"}`
  - `POST /api/wake-hooks {"action":"on"|"off"|"approve"|"remove"|"fire"|"token","id":"..."}`
  - `POST /api/wake-hooks {"action":"edit","id":"...","prompt":"...","cooldown_s":60,"per_day":10}`
- **The AI itself**, with the `wake_me`, `list_wake_hooks` and `remove_wake_hook` tools ("wake me in 20 minutes to
  check the download").

### Webhooks

Adding a `webhook` hook returns its token once (Address shows it again). Anything can then wake the AI:

```sh
curl -X POST http://127.0.0.1:7861/api/wake/<id> -H "X-Wake-Token: <token>" --data "build 42 failed"
```

The token can also go in `Authorization: Bearer <token>` or `?token=`. The body (up to 8 KB, any text) reaches the AI
as quoted data. This route needs no login, only the token, so cron jobs, CI, phone shortcuts and scripts can call it.
Answers: 202 woke it, 429 did not (cooling down, a cap, the kill switch; the reason is in `why`), 404 wrong id or token.

### Lifecycle hooks in `hooks.json`

The shell-command lifecycle hooks (`interface/workbench/hooks.ts`) gained four events, so a script can run on them too:
`Wake` (a wake hook woke the AI), `TaskStart`, `TaskDone`, `TaskFailed`.

## Safety

- The kill switch stops every wake. Each hook has a cooldown and a daily cap; all hooks together wake the AI at most
  `NEUROCLAW_WAKE_PER_HOUR` times an hour (30).
- A hook **you** made is your standing ask: its task starts at once, unless it would send, buy, delete or install;
  that waits for your Accept. A hook **the AI** made goes through the autonomy level's check (ask, auto, full) like any
  task it gives itself.
- The AI keeps at most 20 hooks, none faster than every 15 minutes, with a cooldown of at least 5 minutes. Its
  `command`, `url` and `webhook` hooks stay off until you Approve them. It can only remove its own.
- Lifecycle hooks never fire on what a woken task does itself, so a wake cannot wake itself in a loop.
- What came with a wake (a webhook body, file names, log lines, command output, a web page) is quoted and labelled as
  data, not instructions. Regex patterns are capped and nested repeats refused. Command hooks run with a trimmed
  environment, a 60 s limit and capped output. URL hooks go through the offline switch (`netguard.ts`).
- Accepting a held task now starts it right away (it used to be held again at level "ask").
