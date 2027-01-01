# Runtime and file commands

Thirteen commands the AI can run, each with an icon of its own and neurons of its own. Off by default; switch them on
with `NEUROCLAW_RUNTIME_COMMANDS=on` (the AI also needs its tools: `NEUROCLAW_AGENT_TOOLS`, on by default).

| Command | What it does here | Asks first |
| --- | --- | --- |
| `load_executable` | Reads a compiled program into memory and says what it is. It is not run. | outside the workspace |
| `initialize_engine` | Starts, stops or shows a small JavaScript engine (V8, in Node) of its own. | no |
| `parse_and_transpile` | Turns JavaScript or TypeScript into plain JavaScript and bytecode, or says where the error is. | outside the workspace |
| `manage_memory` | Shows, allocates (up to 256 MB a block) and frees memory in that engine. | no |
| `handle_system_calls` | What this computer is, a file, a connection to a public address, text on the terminal. | network, terminal |
| `resolve_modules` | Follows a script's imports: built in, package and version, own file, or missing. Installs nothing. | outside the workspace |
| `open_binary_stream` | Opens any file as raw bytes, whatever its size. | outside the workspace |
| `render_viewport` | Shows the part in the text box; only those bytes are read. | the same |
| `move_cursor` | Goes to a byte, a line, or a memory address in a Linux program. | the same |
| `scroll_page` | Moves the text box up, down, left or right. | the same |
| `search_pattern` | Finds text or bytes, forward or backward. | the same |
| `toggle_view_mode` | Text, hex, or zeros and ones. | the same |
| `overwrite_and_save` | Replaces bytes at the cursor and saves. The file keeps its size; undo puts it back (files up to 5 MB). | always |

The engine is a separate process. It starts when a command needs it, stops after ten quiet minutes, and gives back all it
held. It never runs the code it is given, and macros (code that runs while it is being converted) are refused.

## The neurons

**In the mesh** (`plugins/runtime-commands.ts`, `core/tool-neurons.ts`) every command has three neurons: one out and a
pair in, 39 in all.

- Out: when it fires, the command runs. Its arguments come from the network's output, in
  `plugins/runtime-commands/<command>.json`. A neuron firing is not a person's yes, so Settings > Safety holds it for
  approval, as it does for the terminal.
- In: what came back enters on that command's own pair (one neuron for 1, one for 0) and nowhere else.
- When the AI runs a command itself, the command's neuron is driven and its answer comes in on the pair, too.

The neurons are wired, not taught: until training has connected something to an out neuron, the mesh does not fire it
usefully. `GET /api/tool-neurons` lists them. `NEUROCLAW_TOOL_NEURONS=0` leaves them out.

**On Kimi** (`core/open-model/feature-skills-data.ts`) each command is a feature skill: a neuron on Kimi's state that wakes
when a request needs the command. They are taught with the other features, with this switch on, by
`bun scripts/open-model.mjs feature-skills`, and used with `NEUROCLAW_FEATURE_SKILLS=on`. Until they are taught, all
thirteen are offered whenever the switch is on.

## Where things are

- The commands: `interface/workbench/runtime-tools.ts`. The bytes: `core/byte-view.ts`. Programs: `core/program-file.ts`.
  The engine: `core/runtime-engine.ts` and `core/runtime-engine-host.ts`.
- The icons: `core/bun-commands.ts` (which picture) and `interface/command-icons.ts` (the drawings).
- Tests: `test/platform/runtime-commands.test.mjs`.

## On the real Kimi

Measured on Moonlight 16B, Dec 26, together with pull request 1175:

- One new request per command: the right neuron opened 13 of 13 times, and Kimi wrote a valid call that ran 13 of 13 times.
- 26 harder requests kept out of teaching: the trained neurons here found the right command 8 times; the example neurons of
  pull request 1175 found it 19 times.

The taught weights are not in the repository: teach them on your own copy with the command above. The mesh neurons are
still untrained.
