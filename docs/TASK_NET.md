# Tasks from what you say (the task net)

The prompt optimizer as a small network that runs by itself in the background, the way the always-on mapper does (its
sibling that reads how the AI's own work ended is in `docs/AGENT_PROMPTER.md`). You
chat as usual. Once your chats are quiet for two minutes it reads the new sentences you wrote, finds the jobs you left
open, writes each one as a clear prompt, and puts it on the AI's task list:

```
you said    ugh I still need to figure out which bike to get
the list    Do this? Research: which bike to get            [Accept] [Not now]
the AI gets Research this for me: which bike to get. Look it up, compare what you find, and give me a short answer
            that says where each fact came from. What I said: "ugh I still need to figure out which bike to get".
            Ask me before changing or sending anything.
```

Five kinds of job: research, draft, check, build, plan. If the sentence points back ("I have to fix it later"), what
you said just before is quoted too.

## What starts, and what waits

A task follows the level you chose for everything the AI starts by itself (the quiet dot's panel, Ctrl+Alt+L): **Ask me**
(the default) runs nothing before Accept; **Auto check** lets the security model decide; **Full control** starts it.

| Limit | Value |
|---|---|
| Tasks a day | 6 |
| Waiting for your answer at once | 3 (the rest come when there is room, within a day) |
| The same sentence | makes a task once |
| Said before it was switched on, or over a day ago | never read |

It never reads incognito chats (they are not saved), hidden or locked chats, or a message that looks like it holds a
password or key. Nothing leaves the computer.

## Switching it off

"Make tasks from what I say" in the quiet dot's panel, or `NEUROCLAW_TASK_NET=0`. "Stop everything" stops it too.

## How it works

- `models && skills/core/task-net.ts`: the raw bytes of a sentence, hashed in runs of three, five and seven (no
  tokenizer), 8192 inputs, one hidden layer of 24, and six yes/no neurons: is a job left open, and one for each kind. It
  suggests only when the first is at least 80% sure. A question never makes a task.
- `models && skills/core/task-net-data.ts`: the lessons, written by hand.
- `interface/workbench/task-maker.ts` and `net-rounds.ts`: the background rounds, once a minute. When no chat changed, a round only looks at
  the files' times and writes nothing. The net trains itself the first time there is something to read (about 4 s of one
  core, in small slices); after that a sentence takes well under a millisecond. The big model is not used until a task runs.
- **It learns.** Accept and thumbs up teach it the sentence was a job; Not now and thumbs down that it was not. The
  retrained net replaces the old one only if it does at least as well on a fixed set of 28 sentences.

## How good it is

On 55 sentences it never learned from (`test/platform/task-net.test.mjs`):

| | |
|---|---|
| Jobs found | 19 of 25 |
| Of those, the right kind | 15 of 19 |
| Made up from a sentence with no job in it | 1 of 30 |

Claude wrote both the lessons and the test sentences, so real chats may come out worse. English only.
