# Only your own network answers

Owner, December 27, 2026, asked what replaces the tokens inside Kimi: "Use only your own network".

So with nothing set, NeuroClaw does not load, download or ask Kimi. What answers reads raw bytes, and there are no tokens
anywhere. Kimi's code and any Kimi already on the computer stay where they are.

## What that means now

- **Conversation does not work yet.** Asked "hi", "What is the capital of France?", "What is 2 plus 3?" and for a short story,
  the app says "one brain has nothing trained to say here yet."
- **Jobs in a text file do work** without Kimi, with `NEUROCLAW_COMMAND_LOOPS=on`: `COMMAND_LOOPS.md`.
- Everything that runs on Kimi waits until Kimi is chosen: the agent tools, thinking, memory notes in replies, several agents
  in one chat, research, sight.
- `install.sh` and `bun run setup` no longer download Kimi by themselves.

## Kimi back

Settings > General > AI model > Who answers: Kimi. It takes effect the next time the app starts, and Kimi is downloaded if it
is not there. `NEUROCLAW_OPEN_MODEL=kimi-best` does the same for one start and wins over the setting; `off` means your own
network. The commands of `scripts/open-model.mjs` and the daily improvement job still use Kimi, because running them asks
for it.
