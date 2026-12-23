# One chat, several agents

The AI can split a message between 2 to 8 agents. Each does a different part, they share notes, and you get one reply.

## Using it

- **Ask for it.** "Send two agents: one to find a cheap laptop, and another to write an email to my boss." "Use three
  agents for this." "Split this chat." `/split ...` also works. No switch needed.
- **The Split box** under the message field. With it on, a message that asks for several things may be split without
  asking. The AI decides, and can say one AI is better. Off by default, not used with Instant.
- **The AI does it itself**, in the middle of a job, with the `split_chat` tool (agent tool harness on).

A short or single question is never split and costs nothing extra: whether to split is first read from the words alone.

The three dots under a reply list the agents, what each wrote, how long it took, and what they told each other. While
they work they show in the thinking bubble and as spheres in the background.

## How it works

1. **Parts.** Spelled out by you ("one agent to ..., another to ...", or a list): used as they are. Otherwise the AI
   writes the plan. Roles: researcher, coder, writer, checker, helper. A part can wait for earlier ones.
2. **Agents.** Each is the same model with its own part and the whole conversation. An agent leaves a note for the
   others (`NOTE:`) or asks one a question (`ASK Coder: ...`, at most 2), and finishes with the answer. A failed agent is
   tried once more.
3. **One reply.** Separate jobs: one under the other, word for word. Jobs that build on each other: the last part is the
   answer, or the AI writes one from all of them when the last part was a check. Anything not done is listed.

If no agent finishes, or the open model is not loaded, the message is answered the ordinary way.

## Tools

Without the agent tool harness (`NEUROCLAW_AGENT_TOOLS=1`) agents only think and write: they cannot search, open files or
run commands. With it, researcher, writer and checker can look things up; coder and helper can also change files and run
commands. Permissions, approvals and undo are the ordinary ones. Agents cannot start more agents.

## Speed

There is one model, so without `NEUROCLAW_PARALLEL_AI=on` agents take turns writing. Splitting separates the work; it
does not make it faster. Agents reuse what the model already read of the chat, so each only reads its own part.
Measured on the small Kimi in the cloud (4 cores, 3 GB for the model): two short jobs took 4 min 23 s. Letting the AI write
the plan first (when you did not spell the parts out) adds 2 to 5 minutes there. When the time limit
cuts an agent off, the reply says which part is unfinished. With the tool harness up to 3 go at once, so one can wait on a page while another writes.

| setting | what it does |
|---|---|
| `NEUROCLAW_SPLIT_CHAT` | `ask` (default), `auto` (as if the Split box is always on), `off` |
| `NEUROCLAW_SPLIT_MAX_MS` | the most a split may take, shared between the agents. Default 10 minutes, 0 = no limit |
| `NEUROCLAW_LOOP_OFF=brain.split` | the same as off, as a loop plugin switch |

Code: `models && skills/core/split-chat.ts` (the splitting), `interface/workbench/split-turn.ts` (model and tools). It is
kept in memory only; nothing about a split is written to disk apart from the chat itself and the ordinary command log.
