# Team modes

Five ways to put more work on one message. Pick one in the box beside Split on the chat page. Off until you pick one, and
"Turn off" in the line above the message box puts it back to one AI.

| mode | what happens | replies the AI writes |
|---|---|---|
| **Subagents** | The main AI hands jobs to 2 or 3 helpers. Each starts fresh, without the chat, and only its result comes back. The main AI writes the answer. | 4 to 5 |
| **Boost** | One AI answers, answers again from nothing without seeing the first try, then works out which is right and writes the finished answer. | 2 to 3 |
| **Workflows** | Steps in a fixed order, each building on the ones before. | 3 to 4 |
| **Swarm** | Up to 8 small quick agents: one for each item of your list, or one for each side of the question. | 3 to 10 |
| **Teamwork** | 2 or 3 agents do a part each, read each other's work, improve their own, and hand in one answer. | 6 to 8 |

Any message box takes them by name too, the popup and the terminal chat included: `/subagents ...`, `/boost ...`,
`/workflows ...`, `/swarm ...`, `/teamwork ...`, or "use swarm mode to ...". That works for one message, whatever is picked.

- **Your own workflow:** `/workflows find facts about bees -> write a poem from them -> give it a title`, or a list. Every
  step's result is shown. Without steps of your own it uses a ready-made set for code, a choice, writing, learning, or any job.
- **A swarm on a list:** put the items on lines that start with `-`. More than 8 items are shared out between the 8.
- A message of under four words is answered the ordinary way, so "hi" does not cost eight replies. Not used with Instant.

Split (its own box) is different: each agent sees the whole chat, does one part, and the parts are put together.

## How long, and what it needs

The agents need Kimi (Settings > General > AI model > Who answers). While your own network answers, picking a mode changes
nothing and the page says so.

There is one model, so the agents take turns, and a mode takes at least as long as the replies it writes. The line above the message
box shows the time to expect on this computer: from the last runs of that mode when there are three, otherwise the least it can be, from how long
an ordinary answer takes. The run clock keeps the modes' times apart from ordinary answers, so neither spoils the other's guess.

A mode stops after 30 minutes with what it has, and says what is unfinished. "Answer in" on the page sets another limit, and
/stop ends it at once.

## What you see

The spheres in the background and the thinking bubble show who is working. The three dots under the reply list every agent,
what it wrote and how long it took. If an agent fails it is tried once more, then named in the reply. If the open model is
not ready, or nobody finishes, one AI answers and the page says the mode was not used.

With the agent tool harness (`NEUROCLAW_AGENT_TOOLS=1`) agents can also use tools, under the ordinary permissions: coder and
helper roles may change files, the others and the whole swarm only look things up.

## What is known about quality

Boost does not ask the AI to check its own answer, because that does not work on the small Kimi: shown 6 of its own wrong
answers, it wrote "OK" under 4 of them (Dec 27). Whether the five modes give better answers than one AI is not measured yet.
More replies is more work, not a promise of a better answer.

| setting | what it does |
|---|---|
| `NEUROCLAW_TEAM_MODES` | `off` turns all five off |
| `NEUROCLAW_TEAM_MODES_MAX_MS` | the most a mode may take. Default 30 minutes, 0 = no limit |
| `NEUROCLAW_LOOP_OFF=brain.split` | also turns them off, together with Split |

Code: `models && skills/core/team-modes.ts` (the modes), `interface/workbench/split-turn.ts` (model and tools),
`interface/team-mode-picker.ts` (the picker). Kept in memory only, apart from the chat itself and the ordinary command log.
