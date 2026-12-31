# Drawing the old part of a chat back out, instead of compacting it

Owner, 2026-12-22: "run the prompt into the model and reverse it so it comes back out", and what comes out replaces the
context. 2026-12-27: "when inputs go to the network, I want them to be drawn back out when it's more efficient to do
that, and then send that what comes out into the network again later instead of doing that as a compaction."

**Off by default.** `NEUROCLAW_DRAW_OUT=on` switches it on. Code: `models && skills/core/open-model/draw-out.ts`.
It is about Kimi, so it does something only when Kimi is the one who answers (Settings > General > AI model, see
`docs/OWN_NETWORK.md`). NeuroClaw's own network, the default, does not hold a chat this way.

## What happened before (and still does with it off)

| Where | What happens to old turns |
| --- | --- |
| Plain chat (`turnsFromHistory`) | Everything past the newest 12 turns is forgotten. From then on the front of the chat moves with every message, so Kimi reads all 12 turns again each time. |
| Agent tool loop (`context-cleaner.ts`, `compaction.ts`) | Past 24,000 characters the old turns are folded: words are counted and the best scoring lines are kept. The network is never asked. |
| The mesh (`context-replay.ts`) | Already works the way the owner describes, in bits: a short prompt that moves the neurons as the long history did. |
| Snapshots | Kimi's exact state is kept after the instructions (`<model>/openings/`) and after its memory notes (`kimi-memory.ts`). Neither holds a chat. |

## What it does

1. **In.** The chat goes into Kimi as always. All of it, not 12 turns, as long as it can be read in time.
2. **Is it worth it?** After a reply `worthDrawing()` adds up milliseconds of work over the next 8 messages, with the
   speeds this computer just showed. Keeping a chat costs nothing while Kimi still holds it. It costs when the old turns
   have to be read again (another chat came in between), or when the chat is about to stop fitting in the 4096 pieces.
3. **Out.** If so, Kimi writes out what it holds, reading on from there, so the chat is not read again. This is
   background work that stops the moment a person writes. The held chat is put back exactly as it was.
4. **Check.** The person's own old messages are compared with what came out. One whose number, name or most of its words
   is missing goes back in beside it, word for word (`leftOut()`).
5. **In again.** From the next message on that goes in where the old turns were. The newest 4 turns stay word for word.

In the agent tool loop, old turns are then not folded into a summary. If nothing could be drawn out in time and the chat
no longer fits, its oldest exchanges are left out (`fitTurns()`), as today, but only as many as needed. The same happens
when a long chat is opened again and could not be read in half of the time a reply has.

Nothing is lost for good: the chat itself keeps every word, and an edited message makes its drawing void. What came out
is kept in memory only, never on disk and never for an incognito chat. After a restart it is drawn again.

## What Kimi still knows

Real Moonlight 16B, 2026-12-27, temperature 0, command code in and out. Three made-up chats of 24 turns it had not been
tried on (`scripts/draw-out-chats.mjs`; two others were used to settle the wording), 38 questions, each asked on its own.
26 are about what the person said, 9 about what the AI said, 3 about something nobody said.

| The old part of the chat goes in as | Right of 38 | The person's facts, of 26 | The AI's own words, of 9 | Pieces read |
| --- | --- | --- | --- | --- |
| the whole chat, word for word | 31 | 22 | 9 | 1081 |
| **drawn out, and what is missing put back (this)** | **26** | **24** | **2** | 568 |
| drawn out, only what Kimi wrote | 17 | 14 | 2 | 461 |
| the newest 12 turns (plain chat today) | 18 | 10 | 8 | 605 |
| the compaction, given as much room as the drawing | 6 | 5 | 1 | 559 |
| the person's old messages word for word, no replies | 29 | 25 | 3 | 515 |

- **Kimi does not write out everything it holds.** By itself what comes out is no better than today's 12 turns: it left
  out the time of the backups, a one-eyed cat, how many guests are vegetarian, and when asked it then made something up. The check in step 4 is what makes it work.
- **Simply keeping the person's old messages did at least as well**, costs no writing, and is there at once. In these
  chats the person's messages are short; with long pasted texts it would not stay small.
- **What the AI itself said is mostly lost**, more than today (2 of 9 against 8 of 9), because most of what was asked
  about was still among the newest 12 turns.
- 38 questions are few: a difference of two or three says nothing.
- The question about something nobody said was nearly always answered with something made up, also with the whole chat.
- The check missed `confirm_sale` in the first run of the first of these chats and was corrected; that chat was then
  asked again. The other two were run once, after that.

## What it costs and saves

On 4 cloud cores Kimi reads a piece in about 0.24 s and writes one in about 1.2 s. Drawing out a 24-turn chat took 3 to 4
minutes in the background, 115 to 162 pieces. Reading that whole chat takes about 4.5 minutes.

Counted (not timed) from the exact pieces of one chat of 120 turns, after the 20th message, at 0.24 s a piece:

| | Today | With it on | The whole chat, never shortened |
| --- | --- | --- | --- |
| One chat, no breaks | 117 s of reading before each reply | 12 s | 352 s |
| Another chat comes in between every 4 messages | 117 s | 99 s | 439 s |

Most of the saving comes from the front of the chat standing still between two drawings, so that only the new message is
read. Drawing out is what lets it stand still.

Run through the app's own path (`OpenBrain`, three messages on a chat of 48 turns, 4 cloud cores):

| Message | What went in | Read | Waited for reading |
| --- | --- | --- | --- |
| 1, chat just opened | the newest turns that can be read in time (580 pieces of 1985) | 445 | 89 s |
| in the background | 46 old turns, 1764 pieces, became 490 | | 107 s, nobody waits |
| 2, reads what came out | 789 pieces | 651 | 146 s |
| 3 | 818 pieces | 18 | 7 s |

Both facts asked for came from the old part and were right. The first try read the whole chat on message 1, which took the
full 5 minutes a reply has and gave no answer; that is why step 1 now looks at the time. In another run message 3 found
the chat no longer held and ran out of time. The app's check for shared net skills works on the same model just after it
starts and is the likely cause, but that was not proven.

## The trade-offs, and what comes next

1. **Now:** off by default, because the AI's own old words are lost and "just keep the person's messages" is as good.
2. **Next:** always keep the person's old messages word for word and have Kimi draw out only what it said itself. That
   goes after the one thing this loses, and what comes out is needed less. Measure it the same way.
3. **Then:** drawing out the state and not words: keep Kimi's exact rows of a chat (about 62 KB a piece, 68 MB for 24
   turns) and put them back when that chat is opened again. Nothing is lost and nothing is read again, but it does not
   get shorter, so it goes beside this, for the "another chat came in between" row above.
4. **On by default** only when it answers at least as many as today in both columns, the person's and the AI's.

Not tested: a second drawing made from a first one, other languages, and Zach's own computer.

    CORONA_DATA_DIR=... node scripts/draw-out-bench.mjs --chats 2,3,4 --out results.jsonl
