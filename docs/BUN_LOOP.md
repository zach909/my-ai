# The Bun command loop's folders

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
`NEUROCLAW_COMMAND_IO=off` goes back to plain text. The Zip Loop (`NEUROCLAW_ZIP_LOOP=on`) and always-think
(`NEUROCLAW_KIMI_THINK=on`) write in ways of their own, so whoever switches one on gets it, unless this is set to `on`.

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
  Kimi has others only with `NEUROCLAW_AGENT_TOOLS=1`. The code is read by our own parser and never given to an interpreter.
- **Seeing it.** `response/commands.txt` in the turn's folders holds the code as the model wrote it, and `say` is in the
  command log with the rest.
- With it on, the thinking skill that chooses for itself, the loop skill and the zip translator's own path are not used for chat replies.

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

What does not go through it: the mesh (it reads raw bits through the Zip Loop, and answers only while no open model is
loaded), and the learned yes/no neurons, which read the model's state and write no words.

## Where to see them

- The three dots on a reply list the folders of that turn.
- **Zip** on a reply downloads them, next to the reply, its formats and the prompts to send next.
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

- Kimi runs commands by itself only with `NEUROCLAW_AGENT_TOOLS=1`. Without it, `plugins/in` and `plugins/out` hold what
  the app's own plugins ran for the message.
- The built-in prompting skills are not put in: they describe steps of the agent's own loop, not something to tell a model.
- With `NEUROCLAW_ZIP_LOOP=on` the Zip Loop packs its own archive and makes its own prediction, as before.
