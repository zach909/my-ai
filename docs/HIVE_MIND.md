# The hive mind in a chat

Several minds answer the same message, each on its own, and you get the answer most of them reached. (To give agents *different*
jobs, see [SPLIT_CHAT.md](SPLIT_CHAT.md).)

## Using it

- **Say it.** "Ask the hive mind which laptop to buy", "hive mind: is this contract fair?", "/hive what is 17 x 23".
  "Ask a hive mind of 5 ..." uses five. No switch needed. Works in the terminal chat too.
- **Questions go to it by themselves.** The Hive box (+ beside the message field) is on by default: a question with an answer
  ("how many legs do 3 spiders have?", with or without the question mark) goes to 3 minds. Greetings, small talk, writing,
  jobs ("can you open ...") and anything under four words stay with one AI. Untick the box and only asking for it in words
  works. The popup follows the same box; the terminal chat always does this for questions unless `NEUROCLAW_HIVE_MIND=off`.
- It needs Kimi (Settings > General > AI model > Who answers). While your own network answers, nothing changes.
- Not used with Instant, with a team mode picked, or when "Answer in" is shorter than the hive is likely to take here.

The first mind's answer shows while it is written, about when one AI's would. The other two then check it, and the reply is
swapped if they agree on another. Write again meanwhile and it is read at once, as with an ordinary reply; what the first mind
said stays. `/stop` does the same.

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

If no mind answers, or the open model is not loaded, the message is answered the ordinary way.

With the agent tool harness (`NEUROCLAW_AGENT_TOOLS`, on by default) the minds can look things up, but not change files or run commands.

## Cost

There is one model, so the minds take turns: three answers, sometimes a fourth, so several times as long as an ordinary
reply. The minds share a model and so share its blind spots: agreeing does not make them right.

Measured on the real small Kimi (Moonlight 16B, Dec 27, 4 cloud cores) with 24 short questions that have a known answer, each
asked once and marked by hand:

| | right | all 24 | the middle question |
|---|---|---|---|
| hive mind (3 minds) | 22 | 80 min | 149 s |
| one AI | 16 | 16 min | 13 s |

The hive put 6 wrong answers right and spoiled none. That is why it is on for questions. It is one small test: writing, chat
and long questions were not measured, which is why they stay with one AI. Each mind by itself got about 19 of the 24, so a part
of the gain comes from how the minds are asked, not from the vote.

| setting | what it does |
|---|---|
| `NEUROCLAW_HIVE_MIND` | `off` turns it off everywhere, also when asked for in words |
| `NEUROCLAW_SPLIT_MAX_MS` | the most a hive reply may take, the same setting as for a split. Default 10 minutes, 0 = no limit |

Code: `models && skills/core/hive-chat.ts`, joined to the model and tools in `interface/workbench/split-turn.ts`. Nothing is
written to disk apart from the chat itself and the ordinary command log.
