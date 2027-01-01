# TypeScript automations

Small programs that run by themselves when something happens. A wake hook (`docs/WAKE_HOOKS.md`) wakes the AI to do a
job; an automation runs your own code instead, at once and the same way every time, and asks the AI only where you say.
Code: `interface/workbench/automations.ts`. Tests: `test/platform/automations.test.mjs`.

## Making one

On the chat page: the quiet dot, then **Automations**. Pick a start, change it, **Save and turn on**.

One automation is one file:

```ts
import type { Event, NeuroClaw } from './neuroclaw';

export const description = 'Every morning the AI writes one line to start the day';
export const when = { kind: 'daily', time: '08:00' };

export default async function (event: Event, nc: NeuroClaw) {
  const line = await nc.ask('Write one short, friendly line to start my day.');
  await nc.notify('Good morning', line);
}
```

- `when`: any of the 19 kinds of wake hook, with the same settings: a time, a file landing in a folder, a line in a log,
  a program starting, a USB device, the battery, a web address being called, a phrase you say in chat. It may also have
  `cooldown_s` and `per_day`.
- `event`: `kind`, `why`, `detail` (what came with it, from outside: do not run it), `path` for files, `at`.
- `nc.ask(prompt)` waits for the AI's answer. `nc.task(text)` gives the AI a job and does not wait. `nc.notify(title,
  text)`, `nc.sh(command)`, and `nc.state`, an object kept between runs.
- `export const minutes = 30` for a longer time limit (5 minutes otherwise; waiting for `nc.ask` does not count).
- Node's built-in modules work. Packages are not fetched, and one automation is one file.

The files are in `workbench/automations` in NeuroClaw's data folder, so any editor works too. `neuroclaw.d.ts` beside
them tells the editor what `event` and `nc` can do.

## In the Store

Automations are a kind of Store item, and of private library item. **Keep in library** beside one on the Automations tab puts
a copy in your private library; **Publish** there shares it. The item's name is the automation's name and it holds one file,
`automation.ts`. A webhook's address and token are not in the file, but anything you typed into the code is: read it first.

**Add** on the Store page puts one in your automations, switched off. The page shows the code, and **Turn on** there asks first.
Updating replaces the text, so it stops until you turn it on again. A Store item never replaces code you wrote or changed
yourself: rename or remove yours first. Removing it on either page takes it off both, and the file goes to `removed`.

## Safety

- A file does nothing until you turn it on. If its text changes after that, it stops until you turn it on again.
- The AI can write one (`make_automation`, a tool that needs `NEUROCLAW_AGENT_TOOLS`, on by default) and cannot turn one on. Its names
  start with `ai-`.
- Once on, it is your program with your rights: it can change files, run commands and use the network. It is not in the
  sandbox. It does not get NeuroClaw's own environment, so no keys or settings leak into it.
- Each runs one at a time, with a time limit, at most 1440 times a day. One that starts over 100 times in a minute is
  turned off.
- The kill switch stops the running ones and keeps the rest from starting.
- `NEUROCLAW_AUTOMATIONS=0` turns them all off. So does `NEUROCLAW_WAKE_HOOKS=0`, because the hooks are what starts them.

## The API (owner or admin)

`GET /api/automations`, and `POST /api/automations` with `{"action": "save", "name", "code"}` or
`{"action": "read" | "on" | "off" | "run" | "remove", "name"}`. Remove keeps the file in the `removed` folder.
