# Plugins the AI makes itself

When something is missing, broken or keeps going wrong, the AI writes a plugin for it and installs it, without a restart.

1. It calls `make_plugin` with a name, a kind, a small JavaScript function and at least two test cases.
2. The cases run in the sandbox. If one fails, the AI is shown what went wrong and fixes the code. Nothing is installed
   until every case passes.
3. The plugin works at once, on trial. A use that fails is kept as a new case and the AI tries to improve the plugin. One
   that fails too often is switched off.

## The kinds

| kind | it is called | with | its answer |
| --- | --- | --- | --- |
| `tool` | by the AI, as `plugin_<name>` | whatever the AI passes | the result. `{"use": [{"tool", "args"}]}` has the AI's own tools run for it, then calls it again with `{input, results}` |
| `step` | before the AI answers a message with one of its `when` words | `{message}` | text is the reply, `null` passes |
| `after` | after the AI answered such a message | `{message, answer}` | text replaces the reply, `null` keeps it |
| `page` | at `/x/<name>` | `{method, path, query}` | the page's HTML |
| `api` | at `/api/x/<name>` | `{method, path, query, body}` | sent as JSON |
| `timer` | every `every` minutes | `{now, last}` | text is a notification, `null` is silent |

## What a plugin cannot do

It always runs in the sandbox (`interface/workbench/sandbox.ts`): no files, no network, no other programs, a few seconds at
most. On a computer where the sandbox does not work, it does not run. The tools it asks for go through the same
permissions as when the AI calls them itself. A page is served with an origin of its own, so its scripts cannot read the
app or use your login. A plugin that fails is skipped, so it cannot take the app down, and the stop switch stops them all.

## Seeing and switching them

- `GET /api/self-learn` lists them. `POST /api/self-learn` with `{"action": "on" | "off" | "remove", "kind": "plugin",
  "name": ...}` changes one, and `{"action": "make", "name", "kind", "description", "code", "tests"}` installs yours (owner
  or admin).
- The AI can do the same with `switch_plugin` and `improve_plugin`.
- `NEUROCLAW_AI_PLUGINS=0` turns all of it off.

The AI calls these tools through its agent tools, which are off unless `NEUROCLAW_AGENT_TOOLS=on` (`docs/AGENT_TOOLS.md`).
Plugins that are already installed work either way.
