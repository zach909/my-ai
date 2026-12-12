# Agent tool harness

NeuroClaw's agent can use tools the way big coding agents do: the model picks a tool, sees what it gave back, and keeps
going until it can answer. Everything is this repository's own code (node built-ins only).

## Turning it on

It is **off by default** (AGENTS.md: anything that might make the AI worse waits behind an off switch until it is shown
to help). Turn it on with:

```
NEUROCLAW_AGENT_TOOLS=1 npm run app
```

With it on, and once the open model is loaded:

- **Chat** (`POST /api/chat`): the open model's reply comes from the tool loop. The mesh still runs around it as before.
  Plugins no longer take ordinary messages before the model sees them; the model reaches them through `use_plugin`.
- **Workbench** (`neuroclaw run`, `neuroclaw tui`, `POST /api/workbench/run`) and its sub-agents run the tool loop.

Until the model is ready, or with the switch off, everything answers exactly as it did before.

## The tools

| Tool | Permission | What it does |
|---|---|---|
| `read_file` | read | Numbered lines of a text file (offset, limit) |
| `write_file` | write | Create or replace a file |
| `edit_file` | edit | Replace exact text (must be unique, or `replace_all`) |
| `list_dir` | read | What is in a folder |
| `glob` | search | Files by name pattern (`src/**/*.ts`) |
| `grep` | search | Regular-expression search in file contents |
| `bash` | bash | One shell command in the workspace, with a time limit |
| `web_search` | websearch | Search through the owner's SearXNG (`NEUROCLAW_SEARXNG_URL`) |
| `web_fetch` | fetch | A public page as text (this computer and the local network are refused) |
| `todo_write` | todo | The agent's task list for the job |
| `remember`, `recall` | memory | The workbench's per-project memory |
| `agent` | agent | A sub-agent (explore, plan, general, build) with a fresh context |
| `use_plugin` | plugin | Any switched-on NeuroClaw plugin (desktop, email, notifications, ...) |
| `mcp__<server>__<tool>` | `mcp:<server>:<tool>` | Tools from tool servers added with `neuroclaw wb mcp add` |

Read-only agents (plan, explore) are only offered the read, search and fetch tools, plus their task list and recall.

## Safety

Every call goes through `Workbench.runTool`: the permission rules (`.neuroclaw/settings.json` and the user and managed
layers, e.g. `allow: ["bash(git status*)"]`), PreToolUse/PostToolUse hooks, and checkpoints, so `neuroclaw wb undo`
puts back what the agent changed.

Built-in rules: reading and searching inside the workspace, the task list, memory, sub-agents, web search and plugins
are allowed; `bash`, `write`, `edit`, `delete`, `fetch`, reading outside the workspace and tool servers **ask first**.
In the server, asking means an approval in the agent's own tool gate (Settings > Safety, the same list as every other
risky tool, with the danger protocol, security model and judge in front of it). In the terminal interface it is a
question on screen. Nobody answering within `NEUROCLAW_AGENT_APPROVAL_WAIT_MS` (default 5 minutes) is a no, and the model
is told so. Complete access, or switching asking off for a tool in Settings, lets it run without asking.

Plugins keep their own gate: a risky plugin called through `use_plugin` is held in Settings > Safety as before.

## Settings

| Variable | Default | Meaning |
|---|---|---|
| `NEUROCLAW_AGENT_TOOLS` | off | `1` turns the harness on |
| `NEUROCLAW_AGENT_MAX_STEPS` | 12 | Rounds of tool calls before it must answer |
| `NEUROCLAW_AGENT_RESULT_CHARS` | 6000 | Most characters of one tool result the model sees |
| `NEUROCLAW_AGENT_APPROVAL_WAIT_MS` | 300000 | How long a held call waits for an answer |
| `NEUROCLAW_WORKSPACE` | project folder or `~/.neuroclaw/workspace` | The folder the tools work in |

## How the model is asked

The tool list and calls use the format the open model was trained on (Qwen3 function calling): JSON signatures between
`<tools></tools>` in the system turn, calls as `<tool_call>{"name": ..., "arguments": {...}}</tool_call>`, and results as
`<tool_response>` blocks in a user turn, inserted by marker id (`chat-format.ts`). Kimi models get the same as plain text.
Reading the reply is forgiving (missing closing marker, trailing commas, a bare JSON call). The loop stops when the model
answers without a call, after the step limit (then it is asked once more for an answer with no tools), or when the same
call repeats three times.

Code: `interface/workbench/agent-tools.ts`, `tool-loop.ts`, `tool-protocol.ts`, `agent-executor.ts`.
Tests: `test/platform/agent-tools.test.mjs`.
