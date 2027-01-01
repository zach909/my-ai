# The Bun command loop

## The design, and what is missing

The owner's design (project brief, 2026-12-30):

1. It takes an input and makes it a zip or Bun.
2. It breaks that down into commands. The commands correspond to neurons, handled one command at a time.
3. Output works the same way.
4. Everything must go through it. The network's only exits are Bun commands and yes/no neurons, and there is no tokenizer.

**This design is the authority. Where the code differs, the code is wrong**, not the design. The differences today:

| The design | The code today |
| --- | --- |
| an input is broken down into commands | NeuroClaw's own network: a ``hear(`..`)`` for each paragraph of the message (`speakParts`, `core/mesh-code.ts`). Kimi gets a whole message as one command. On the real Moonlight 16B (2026-12-30, 32 messages of several paragraphs) that gave 26 right answers, and a command for each paragraph 24: twice it answered only the first half. So Kimi keeps the one command |
| a neuron for each command, one at a time | on for jobs in a text file, on NeuroClaw's own network. The same on Kimi and in the mesh is off by default: `NEUROCLAW_COMMAND_LOOPS=on` (`COMMAND_LOOPS.md`) |
| a neuron for each thing to write, not only a 0 and a 1 | off by default: `NEUROCLAW_WRITING_NEURONS=on` ("A neuron for everything there is to write" below). Not taught yet |
| everything goes through it | true for NeuroClaw's own network, except the vector of numbers it gets next to a message. Kimi, when chosen, still has a few ways around it: "What is still outside" below |
| no tokenizer | true for NeuroClaw's own network, which is the default. Kimi, when chosen, reads and writes single bytes in chat replies where its byte ear and mouth are taught on that computer (on by default, `KIMI_BYTE_NETS.md`), and its replies are then garbled. **Without those nets Kimi still uses its word table, and this rule is not met** |
| Kimi runs in the network, not beside it | when chosen, it is a part of the mesh with neurons of its own ("Kimi is a part of the network" below). The mesh does not learn yet when to call it |

Two more goals (owner, 2026-12-31: "Add live stream. And no block for sending messages. Add to goals"):

- **A reply is always live.** Its words are shown while they are written. Not yet: replies written with the agent's tools on,
  which is the default when Kimi answers (since 2027-01-01).
- **Sending is never blocked.** The box takes a message at any time, and it is read as soon as the work allows. Not yet:
  a tool, a job in a file or a team is finished first ("Live, and heard at once" below).

Bun here is a kind of zip: a message packed as commands (owner, 2026-12-31: "bun is a tip of zip not a replacement for npm").
"Bun commands" are those commands. It says nothing about the program that installs or builds the app.

The rest of this page is how the code works now.

## The loop's folders

The Zip Loop packs a turn into an archive with a folder for each kind of thing. The Bun command loop (the default,
`models && skills/core/runtime.ts`) has the same folders now, as plain text files in memory
(`models && skills/core/bun-loop.ts`). Nothing is packed and nothing goes to disk.

## What happens for one message

1. **`prompting-skills/`** The skills the page sent with the message, and up to 3 the person installed that fit it.
2. **`net-skills/`** The net skills on Kimi that were awake while it wrote the reply.
3. **`neurons/`, `effort/`, `questions/`, `memory/`** The dials, and remembered notes that may help.
4. **`plugins/in/`, `plugins/out/`, `plugins/error/`** Every command the AI ran: what went in, and what came back.
   `plugins/last/` holds the commands of the message before this one, so the AI knows what it did.
5. **`prompt/prompt.txt`** What was asked.
6. **`response/reply.md`** The reply. With command code on, `response/commands.txt` is the code it was written in.
7. **`prediction/next-message.md`** Kimi's guess at what the person says next. When the next message comes,
   `prediction/outcome.json` holds how close the guess was.

The folders are what the model reads, not a copy made for show. `systemText()` and `askText()` build the instructions
and the prompt from the files, so a plugin that changes a file changes what the model is told. With no installed skill
and no commands last time, the model reads exactly what it read before the folders existed.

## The guess

After a reply to a person, the step `brain.predict` lets the model read on from the conversation it still holds, for at
most 24 pieces and 60 seconds. This does not read the chat again. It goes ahead of the AI's own background thinking,
which waits up to 1.5 seconds after a reply for it, and it stops the moment a message comes in. The conversation is put
back exactly as it was, so the next reply is the same with or without it. A guess that was cut off is thrown away.
`NEUROCLAW_PREDICT_NEXT=off` turns it off.

## Command code: the only way in and out

Owner, 2026-12-25: "bun command code is the only out or in put from ai", and the day after: "Use bun comamds". The open
model reads and writes nothing but command code (`models && skills/core/open-model/command-io.ts`). This is the default.
The switches that go around it do nothing any more (owner, 2026-12-31: only in Bun loops, "stop everything else"): plain text
(`NEUROCLAW_COMMAND_IO=off`) and the Zip Loop (`NEUROCLAW_ZIP_LOOP=on`) work only
together with `NEUROCLAW_ONLY_BUN_LOOP=off`. That is there to compare the old ways with this one.

What it reads:

    rules(`You are NeuroClaw ...`)
    hear(`what is in plan.txt?`)
    read_file({"path":"plan.txt"})
    result(`buy milk`)

What it writes:

    say(`Your plan says: buy milk.`)

- **Out.** A gate follows the reply byte by byte. A piece that would not leave a valid program of the commands on offer
  is not picked, so plain text cannot come out. Plain text is never wrapped in `say()` afterwards. When the model wants
  to stop in the middle of a `say`, the gate has it write the closing marks first.
- **In.** What a person, a file or a web page said is a backtick string in the code. It can hold lines, quotes and code
  with backticks of its own; where it would not be clear which backtick ends it, its own get a backslash. So nothing
  they said can pass for a command.
- **Running.** `say` speaks to the person. Every other command runs through the agent tool loop, with its approvals, so
  Kimi has others unless `NEUROCLAW_AGENT_TOOLS=0`. The code is read by our own parser and never given to an interpreter.
- **Seeing it.** `response/commands.txt` in the turn's folders holds the code as the model wrote it, and `say` is in the
  command log with the rest.
- With it on, the loop skill and the zip translator's own path are not used for chat replies.

**No tokenizer.** `NEUROCLAW_KIMI_BYTES=on` (with the switch above) lets the model read and write only single bytes. Its
word table has a row for each of the 256 bytes, and only those rows are used. Nothing cuts text into words. The turn
markers are the only pieces that are not bytes. `=in` or `=out` does this only for what it reads, or what it writes.

Measured on the real Moonlight 16B (2026-12-26, temperature 0, at most 160 pieces an answer, checked by reading them):

| Questions | Plain, as today | Command code |
| --- | --- | --- |
| 12 ordinary ones | 12 right | 12 right |
| 12 sums, "reply with only the number" | 11 right | 11 right |
| 8 small jobs of the app (naming chats, RUN or DENY, filing, JSON) | 7 right | 8 right |
| 5 jobs with file tools | 3 right | 5 right |
| 22 ordinary ones, with an earlier note to the model and gate | 20 right | 20 right |

| Single bytes (easy questions) | Right |
| --- | --- |
| in and out | 0 of 5, noise |
| in only | 3 of 6, whole sentences, but it read Australia as Austria |
| out only | 0 of 6, noise |

So command code answers as well as plain text on these questions, at about the same speed. Four things had to be right for
that: text in backticks (in JSON quotes the model stopped before its code), one `say` for the whole answer, closing the
`say` when the model wants to stop, and the note that explains the commands (`COMMAND_RULES`): with another wording 12 of 16
sums were right instead of 13, and 14 in plain text. A few dozen questions cannot show a small difference. In both ways the
model sometimes wrote to a file nobody asked it to change; in the app a write goes through the approvals. Single bytes make the answers
much worse, because the model learned to read and write longer pieces.

Command code is on by default. Single bytes are off.

Kimi's small jobs, plain against command code, on the same model (2026-12-30):

| Job | Plain | Command code |
| --- | --- | --- |
| Which tools a request needs, 84 requests it was not taught on | 57 exactly right | 61 exactly right |
| Memory: the right note first, 20 questions about 10 notes | 9 | 12 |
| Memory: opened for nothing, 12 ordinary messages | 2 | 2 |
| Memory: usable questions Kimi wrote for the notes, of 30 | 9 | 20 |

So both are in command code now. The samples are small: this shows that it is not worse, not how much better it is. A memory or
feature skills taught before keep their own way of reading, which is in their file (`reads`).

## A neuron for everything there is to write

Owner, 2026-12-31: "I what more Nerons one for every peace of thing to write not just zero and one make a icon for each neron
and tool". NeuroClaw's own network hears and writes command code through one neuron for 0 and one for 1, so a letter is eight
steps. With `NEUROCLAW_WRITING_NEURONS=on` (`models && skills/core/writing-neurons.ts`) it has:

- **a neuron for each byte**, 256: every letter and sign, space, new line. A letter such as é is two of them, an emoji four.
- **a neuron for each command**, 6: ``say(` ``, ``hear(` ``, ``rules(` ``, ``result(` ``, `file(` and the end of a command, `` `) ``. One step
  each. They took the six places of the 0, the 1 and the clock, in and out (owner, the same day: "Replace 3 neron with zip
  comand neurons"; a zip command is a Bun command, as Bun here is a kind of zip).
- **the neurons the tools have already.** When `terminal.run`'s neuron fires, that is ``terminal.run(`` being written.
  What a tool gave back starts with the same neuron and goes on in letters and commands, so a tool has one neuron here and not
  three (its own, a 0 and a 1). The same goes for Kimi, when it is chosen.

There is no tokenizer in it: the pieces are single bytes and the commands of the code itself. The same letters in what a person
said stay letters, so nobody can drive a command's neuron by typing its name.

Without a clock, a step with nothing between two of the same letter makes "ll" two letters. A piece counts as written when its neuron becomes the
strongest and is three times as strong as the next. The untaught network is never quite still, so a neuron that is only a bit
ahead says nothing. In 12 messages in the running app and 36 to fresh networks, it wrote nothing a person would see.

Every one has an icon, and every tool with a neuron too (`interface/command-icons.ts`). **`/neurons`** shows them all, and
which ones a text goes through. It works with the switch off as well.

Measured on the network as the app builds it (64 neurons, 320 with these; 2026-12-31, 4 cloud cores, one run):

| | 0 and 1 | a neuron for each piece |
| --- | --- | --- |
| which letter came last, read from the other neurons (26 letters, guessing is 4%) | 31% | 100% |
| the letter before that | 5% | 99% |
| two letters before | 5% | 4% |
| hearing one letter | 12 ms | 18 ms |
| memory of the program | 95 MB | 173 MB |
| a whole chat message, answered with "nothing trained to say" | 4 to 5 s | 13 to 15 s |

The first rows are a simple sum taught on 700 random letters and asked about 200 new ones. They say that the network can tell
letters apart this way, which it hardly could before. Hearing takes fewer steps, but the network is
bigger, so waiting for an answer that does not come is slower (measured without the Rust kernels). They do not say that it can talk: **the neurons are wired, not
taught**, and it answers as little as without them. It still forgets after two letters. That is why this is off by default.

Not changed: the lanes and the voice and picture doorways keep their own 0 and 1, and so does the old Zip Loop (`NEUROCLAW_ZIP_LOOP=on`),
which sends archives. The list of ports still names the places the 0 and 1 have with the switch off.
A conversation the app froze with the switch the other way starts fresh in the network, because the network has another size.

## Live, and heard at once

Owner, 2026-12-31: "Add live stream. And no block for sending messages".

- **Live.** The words of a `say` are shown while they are written, in the chat and in the popup (`GET /api/chat/live`). When
  the agent's tools are on (the default), the words come when the last step is done. `NEUROCLAW_AGENT_TOOLS=0` shows them live.
- **Heard at once.** With the agent's tools off, what you send while Kimi writes ends that reply after its first 60 characters or so, and Kimi goes on with your new message, the
  half reply and your earlier message in front of it (`POST /api/chat/hear`). While the AI does something that must not be cut
  off (a tool, a job in a file, several agents), or your own network answers, the message is read right after. The same goes for every Kimi reply while the agent's tools are on.

## The mesh talks in command code too

Owner, 2026-12-30: "All communications must come in or out from the bun code loop. No other ways. No tokenizer." The mesh
writes the reply while Kimi is not chosen, which is the default (`OWN_NETWORK.md`). Its bit neurons used to get a gzip
archive and had to write one back. Now they get the same code as Kimi, as plain bytes, one bit at a time
(`models && skills/core/mesh-code.ts`):

| | before | now |
| --- | --- | --- |
| a message | an archive with `prompt/prompt.txt` | ``hear(`hi`)``, with ``rules(`..`)`` in front for skills and dials |
| a reply | an archive with `output/` | ``say(`..`)`` |
| a tool's input | `plugins/terminal/run.json` in the archive | `terminal.run({"command":"ls"})` |
| what a tool gave back | an archive | the call, then ``result(`..`)`` |
| the never-stopping loop | `User: hi`, `AI: hello` | ``hear(`hi`)``, ``say(`hello`)`` |
| a file | in the archive | `file({"path":"notes/a.txt","text":".."})`, or `"bytes"` in base64 when it is not text |
| sound and pictures (`/api/doorways`, `/api/ports`) | bare bits | `mic.hear({"bytes":".."})` in, `speaker.say({"bytes":".."})` out |
| what the hive's agents learned | an archive | ``hear(`..`)`` |
| a lane in `NEUROCLAW_COMMAND_LOOPS=on` | a small zip | the job and the document as commands, one command back |
| what Prompt Memory measures | an archive | the same commands |

Base64 writes the same bytes with 64 letters, so that they fit in a line of code. It is not a tokenizer: every three bytes
become the same four letters, always. It does make sound and pictures a third longer to send.

What comes out has to be a command too. An extension's voice or face used to play or draw whatever the network's neurons did,
also when it was never taught anything, which is noise. Now nothing comes out until it writes its `say` command. A file the
network writes with `file(..)` is never taken as the input of a tool, whatever its path says: only the tool's own command is.

Tools the mesh runs through its tool neurons are in the Bun command log now, like every other command. The first byte
that cannot be command code ends the reply, and noise is never shown. An untaught mesh still says that it has nothing
trained to say: this changes the door, not what it knows.

## Kimi is a part of the network

Owner, 2026-12-31: "I want it to run in my network". When Kimi is chosen, the mesh has three neurons for it, the way every
tool has (`models && skills/core/kimi-part.ts`):

1. The mesh hears the message, as ``hear(`..`)``.
2. Kimi is called. That call is the neuron `kimi.hear` firing.
3. What Kimi said goes back into the mesh on a pair of neurons of its own, as command code: at most 160 characters of it,
   because every byte is 16 steps of the whole mesh. This took 4 seconds in the background on 4 cloud cores and the reply does
   not wait for it.
4. What the person reads leaves as ``say(`..`)``, in the same step of the brain as the mesh's own words.

When the network fires `kimi.hear` by itself and writes a text for it, Kimi is asked that. One call at a time, so this cannot
go round for ever. The neurons are wired, not taught: Kimi is called for every message, and nothing Kimi says is better or
worse for it. Kimi's sums run in a thread of their own in the same program, because the app would freeze otherwise.

## What is still outside

`node scripts/check-bun-loop.mjs --list` prints every place in the code that touches an AI directly, and why. It is part of
`node --run lint` and of the tests, and fails when a new one is added. Outside the loop today:

| what | why it is still there |
| --- | --- |
| Kimi's research neuron, and memories and feature skills written before December 31, 2026 | taught on plain turns; they write no words |
| questions Kimi writes itself while a net skill is taught | plain text, never shown to anyone |
| numbers from the repo's other AIs that are connected to Kimi | numbers, not words |
| the vector the mesh gets next to the bytes | numbers made from the letters; without them its learning has nothing to compare |
| Prompt Memory's comparison | what goes in is command code; what comes out is compared bit by bit, also when it is no command, and never shown |
| Kimi's word table, where its byte ear and mouth are not taught or are switched off | the nets are not shipped with the app (`KIMI_BYTE_NETS.md`) |

**`NEUROCLAW_ONLY_BUN_LOOP=on`** closes them too: the vector is all zeros, Prompt Memory counts only commands, the neurons and the
questions go through command code, connected AIs are not asked, and Kimi reads and writes single bytes, so there is no
tokenizer anywhere. Files, sound, pictures and lanes work with it too: they are commands now. It is off by
default because it makes Kimi worse: with single bytes its answers were noise, and nobody measured its yes/no neurons on
command code. Without Kimi it changes no answers.

## Where to see them

- The three dots on a reply list the folders of that turn.
- **Zip** on a reply opens them in the chat, next to the reply, the guess at your next message and the prompts to send
  next. **Download zip** inside saves it all, with the spoken copy and the reply in every format
  (`POST /api/chat/bundle`, with `view: true` for the list).
- **Zip** under your own message opens it in the chat: what you wrote, what was sent if that differs, the folders the AI
  was given with it, and the AI's guess at it. **Download zip** inside saves it (`POST /api/chat/bundle/message`,
  `interface/message-bundle.ts`).
- **Bun commands**, next to every Zip button (your messages and the replies), lists the commands the AI ran for that
  message as code, with what came back (`POST /api/chat/commands`).
- `POST /api/chat/folders` with `{ "message", "response" }` gives `{ "files": [{ "path", "text" }] }`.

A turn is found only by its exact message and reply, never as "the last one", so one chat's commands cannot show up in
another. The last 16 turns are kept until the app closes. A reply keeps its own copy in the chat, without the guess once
the turn is gone. The AI's own background thinking is not kept.

## What it does not do

- Kimi runs commands by itself unless `NEUROCLAW_AGENT_TOOLS=0`. With them off, `plugins/in` and `plugins/out` hold what
  the app's own plugins ran for the message.
- The built-in prompting skills are not put in: they describe steps of the agent's own loop, not something to tell a model.
- With `NEUROCLAW_ZIP_LOOP=on` and `NEUROCLAW_ONLY_BUN_LOOP=off` the Zip Loop packs its own archive and makes its own prediction, as before.
