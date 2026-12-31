# Ports and port skills

Every neuron that carries something in or out of the mesh is a **port**, and a port has a number that never changes. Install a **port skill** and the AI gets six more.

| Ports | What |
|---|---|
| 1-6 | The main Zip Loop: bit 0 in, bit 1 in, send in, bit 0 out, bit 1 out, send out |
| 7, 8, 9 | The three dials that ride the Zip Loop beside the prompt: questioning, effort, questions |
| 10-15 | The first installed port skill (a lane), in the same order as 1-6 |
| 16-21 | The second, and so on, six to a lane in install order |

Code: `models && skills/core/ports.ts` (numbers), `port-lanes.ts` (the lanes and the pump), `port-skill.ts` (the install).

## A port skill is a net skill

Installing one grafts six neurons into the live mesh like any [[Skills|net skill]] (named `port-<name>`, all-to-all with everything already there, listed with the other net skills), then puts a **lane** on them: a Zip Loop of its own. Installing the same name again adds nothing. A bad name is refused before anything joins the mesh. Growing the mesh is not free (see the cap notes in [[Skills]]), and there are at most 32 lanes.

## Each lane has its own place in the zip

A lane works on the folder `ports/<name>/` of the zip archive (`ZIP_FOLDERS.ports`). `sendPlaces(tree)` takes each lane's files out of one archive, and sends them as Bun commands, a `file({..})` for each; a lane with nothing in its place does nothing. Bytes sent to a lane go in as `mic.hear({"bytes":".."})` and come out as `mic.say({"bytes":".."})`, and what is no command does not come out. All of it goes through bit by bit: no tokenizer, no outside embedding, no speech-to-text. With `NEUROCLAW_ZIP_LOOP=on` and `NEUROCLAW_ONLY_BUN_LOOP=off` a lane gets a zip (`packZip`) or the bare bits, as before.

## They work at the same time

The mesh is one engine, so two loops cannot tick on two CPU cores. What changed is that they no longer wait for each other's whole message. One pump takes a turn for each lane in rotation: a bit for each lane that is sending, a byte for each lane that is reading, then lets the event loop run. A 2-byte message on one lane finishes while a 24-byte message on another is still going, even though the long one was sent first (tested, `test/platform/port-lanes.test.mjs`). The pump holds the same lock as the main Zip Loop and the learner, so nothing else settles the engine in the middle of a round.

**What this does not give you.** Lanes have private ports, not private wires: the mesh is all-to-all, so a bit going in on one lane is felt a little by the others. Measured on an untrained 12-neuron mesh, a busy lane next door moved another lane's neuron energies by less than 0.0001. That says nothing yet about a trained mesh. And lanes that do not yet have anything trained behind them say nothing: what the mesh does there by itself is no command, so it is stopped at the door, exactly as with the extra doorways.

## Routes

All behind the server's normal gate. Bytes are base64.

| Route | |
|---|---|
| `GET /api/ports` | Ports 1-9, the lanes with their numbered ports and counts, the pump's stats |
| `POST /api/ports/install` | `{name, confirm: true}`: adds six neurons to the live AI, so it needs the yes |
| `POST /api/ports/send` | `{lane, data}` |
| `POST /api/ports/receive` | `{lane, bytes}` |
| `POST /api/ports/run` | `{work: [{lane, data?, receive?}]}`: several lanes at once; each result carries its own error |

## Not done yet

- Lane numbers follow install order. After a restart that keeps the grafted neurons, `restorePortSkills` puts lanes back in the mesh's own order; it is not wired into startup yet.
- Nothing reads a lane's output into the chat or a page yet. The routes and the functions are there for the AI and the extensions to use.

Tests: `test/platform/port-lanes.test.mjs` (real engine), `test/platform/port-routes.test.mjs` (real server).
