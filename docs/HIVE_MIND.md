# The hive mind in a chat

Several minds answer the same message, each on its own, and you get the answer most of them reached. (To give agents *different*
jobs, see [SPLIT_CHAT.md](SPLIT_CHAT.md).)

## Using it

- **Say it.** "Ask the hive mind which laptop to buy", "hive mind: is this contract fair?", "/hive what is 17 x 23".
  "Ask a hive mind of 5 ..." uses five. No switch needed. Works in the terminal chat too.
- **The Hive box** under the message field sends every message of four words or more to the hive. Off by default, not used
  with Instant, nor while a team mode ([TEAM_MODES.md](TEAM_MODES.md)) is picked.

The three dots under a reply show each mind's answer and how the reply was chosen.

`hive ask`, `hive summon`, `hive team` and `hive draft` are older commands and work as before, and so does a project's own
hive (Commons).

## How it works

1. **Alone.** 3 minds (up to 8) each answer without seeing the others. They are one model, so each is told to look at the
   question differently: step by step, looking for the trick, as plainly as possible, and so on.
2. **Majority.** Each mind's answer is its vote. When more than half land on the same one, the reply is one of those minds'
   own, word for word.
3. **No majority**, or nothing to count (a poem, a plan): one more reply is written from all the answers.

The minds do not vote on each other's answers. That was tried on the real small Kimi, and it almost always picked whichever
answer it was shown last.

It needs Kimi as the one who answers (Settings > General > AI model). If your own network answers (the default), Kimi is
not loaded, or no mind answers, the message is answered the ordinary way and the page says so.

With the agent tool harness (`NEUROCLAW_AGENT_TOOLS=1`) the minds can look things up, but not change files or run commands.

## Cost

There is one model, so the minds take turns: three answers, sometimes a fourth, so several times as long as an ordinary
reply. The minds share a model and so share its blind spots: agreeing does not make them right.

Measured on the real small Kimi (Dec 27, 4 cloud cores, 24 questions with a known right answer, graded by hand): the hive
got 22 right and one AI 16. It won 6 questions and lost none. It took 80 minutes in total against 16, typically 149 s a
question against 13 s. Writing and ordinary chat were not measured, and there it has no majority to count.

| setting | what it does |
|---|---|
| `NEUROCLAW_HIVE_MIND` | `off` turns it off |
| `NEUROCLAW_SPLIT_MAX_MS` | the most a hive reply may take, the same setting as for a split. Default 10 minutes, 0 = no limit |

Code: `models && skills/core/hive-chat.ts`, joined to the model and tools in `interface/workbench/split-turn.ts`. Nothing is
written to disk apart from the chat itself and the ordinary command log.
