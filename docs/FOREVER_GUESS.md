# Forever guesser

Before the AI runs a shell command, NeuroClaw guesses whether it ends by itself or runs forever (a dev server, a
watcher, `tail -f`, `while true`, an editor waiting for a person). A command guessed to run forever is started in
the background and the AI is told:

```
[runs forever] This command runs forever (a dev server or watcher script), so it was not waited on: it is still
running in the background as job 1. Keep going with your next step. Read what it prints with job_output {"job": 1};
stop it with job_stop {"job": 1}.
```

Off by default. Switch it on with `NEUROCLAW_FOREVER_GUESS=on`.

## How it guesses

1. **Rules** (`models && skills/core/forever-guess.ts`): servers, watch flags, follows, endless loops, `ping` without
   a count; and what bounds a command (`timeout 10`, `| head`, `-c 3`, `--help`, `build`, `--quiet`/`--stop` on
   NeuroClaw's own run commands, `cmd > log &`). Commands are split on `;`, `&&`, `||` and `|`, quotes kept whole.
2. **History**: the real runs on this machine (`~/.neuroclaw/forever-guess/runs.jsonl`). A command that ran forever
   (or ended) twice before is guessed the same way again, whatever the rules say.
3. **The net**: byte trigrams of the command (no tokenizer), one hidden layer of 16, trained on the seed list
   (`forever-guess-data.ts`) plus every real run (real runs count three times). It answers what the rules do not
   know, like `node bot.js` or `python3 worker.py`.

## What happens when it is wrong

- Guessed forever but it ends within the first look (`NEUROCLAW_FOREVER_PEEK_MS`, 3 s): the AI just gets the output.
- Guessed to end but it prints something like `listening on`, `ready in`, `watching for file changes` while still
  running (after `NEUROCLAW_FOREVER_READY_MS`, 2 s): it is left running as a job instead of waited on to the limit.
- Guessed to end and it says nothing: it is still stopped at the time limit, as before.

Every outcome is written to `runs.jsonl`, so the history and the net learn from the mistake.

## How accurate it is

It is a guess, not a proof: whether a program ends cannot be decided in general (the halting problem).

| Commands checked | Rules alone | Net alone | Together |
|---|---|---|---|
| List A, 150 hand-labelled (used to find rule bugs) | 88.0% | 80.0% | 96.0% |
| List B, 94 hand-labelled, never tuned on | 67.0% | 75.5% | 80.9% |
| 24 real runs in a test folder (npm scripts, node/python scripts, servers, loops) | | | 22/24 guessed right, 23/24 handled right |

Most misses on list B are tools the seed has never seen (`mvn spring-boot:run`, `dotnet run`, `tcpdump`,
`terraform plan`). The output watch catches the servers among them that print that they are ready; a silent one
still waits for the time limit the first time, and is remembered after that.

## Where it applies

- The agent harness's `bash` tool (`interface/workbench/forever-jobs.ts`), with `job_output` and `job_stop`.
- The terminal plugin's `run` (`plugins/terminal.ts`): a forever command becomes a background terminal
  (`read_terminal`).

Tests: `test/platform/forever-guess.test.mjs`.
