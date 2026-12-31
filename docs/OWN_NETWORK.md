# Only your own network answers

Owner, December 27, 2026, asked what replaces the tokens inside Kimi: "Use only your own network".

So with nothing set, NeuroClaw does not load, download or ask Kimi. What answers reads raw bytes, and there are no tokens
anywhere. Kimi's code and any Kimi already on the computer stay where they are.

## What that means now

- **Conversation does not work yet.** Asked "hi", "What is the capital of France?", "What is 2 plus 3?" and for a short story,
  the app says "one brain has nothing trained to say here yet."
- **Jobs in a text file do work** without Kimi: `COMMAND_LOOPS.md`.
- Everything that runs on Kimi waits until Kimi is chosen: the agent tools, thinking, memory notes in replies, several agents
  in one chat, research, sight.
- `install.sh` and `node --run setup` no longer download Kimi by themselves.

## Kimi's place

Kimi is just a model (owner, 2026-12-30). The network is the architecture, and Kimi is a part that fits into it, with net
skills around it (`AI_SKILLS.md`). When it is chosen, the mesh has neurons for it, calls it, and hears back what it said
(`BUN_LOOP.md`, "Kimi is a part of the network"). It runs on this computer; nothing is sent to another company's servers.

| Model | State |
| --- | --- |
| **Kimi K3.1 Pro** | The one the owner wants. Its weights are in this repository's releases, in parts under 2 GB (`ai-kimi-k3.1-pro-mx4`, `-2`, `-3`). **It cannot answer yet:** its own kinds of layer are not written (`KIMI_RUNS` is `false` in `open-brain.ts`). It takes about 1.2 to 2 TB of disk. |
| **Kimi Linear 48B** | Runs. `node scripts/open-model.mjs get` picks it when about 42 GB of disk is free. |
| **Moonlight 16B** | Runs. The small fallback, about 14 GB, shrunk further while it downloads when the disk is short. |

With Kimi chosen it reads and writes Bun command code. It still has its own word table inside, so "no tokenizer" is true only
without Kimi, or with `NEUROCLAW_ONLY_BUN_LOOP=on`, where its answers were noise. Kimi runs commands by
itself only with `NEUROCLAW_AGENT_TOOLS=1`.

## Speed target

**A plain "hi" is answered in under 5 minutes on Zach's PC.** It once took 12 hours.

- Measured with Kimi Linear 48B on 4 cloud cores, after the fixes in PR #1143: the very first "hi" took 176 seconds, later
  ones 36 to 46. **Not measured on Zach's PC yet**, so the target is not shown to be met there.
- A reply has a limit of 5 minutes, counted from when the person asked (`NEUROCLAW_REPLY_TIMEOUT_MS`). At the limit Kimi
  stops and keeps what it wrote, so the limit alone does not mean the target is met.
- Downloads go to the SSD, not to memory, and when memory is full the SSD is used. Settings > General > AI model, or
  `NEUROCLAW_MODEL_STORE`: `auto` (the default) uses the SSD, and memory only when the SSD is full; `ssd` never uses memory.

## Kimi back

Settings > General > AI model > Who answers: Kimi. It takes effect the next time the app starts, and Kimi is downloaded if it
is not there. `NEUROCLAW_OPEN_MODEL=kimi-best` does the same for one start and wins over the setting; `off` means your own
network. The commands of `scripts/open-model.mjs` and the daily improvement job still use Kimi, because running them asks
for it.
