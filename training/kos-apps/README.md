# Apps into AIs

An app goes in, a small network comes out that *is* the app: it is shown a screen and a key, and draws the next screen.
None of the app's code runs any more. It works the way a world model does (the owner's example is Google Labs' Genie):
every screen is made by the network, one key at a time, from the one it made before. So everything goes in and out through
the AI: the converted app opens no file, device or connection of its own.

These are the operating system's own apps for AI-OS (owner, 2026-12-27: "Apps in to ais for the os", "3 pardy apps can be
ais"). Any other app can be converted too, as long as somebody records it in the same form.

```bash
node training/kos-apps/convert.mjs convert calculator --kos ../kernal-os   # record, teach, examine, keep if it is good
node training/kos-apps/convert.mjs convert --all --kos ../kernal-os        # every app; goes on where it stopped
node training/kos-apps/convert.mjs learn my-app sessions.jsonl             # any other app, from a recording
bun training/kos-apps/convert.mjs play chess                               # use it in a terminal (Ctrl-Q leaves)
bun training/kos-apps/convert.mjs press calculator 7 + 5                   # keys in, last screen out
bun training/kos-apps/convert.mjs list
```

The networks are written to `.neuroclaw/kos-apps/` (0.2 to 2 MB each) and are not committed: make them again with the command.

## How it is made

1. **Record.** `suite/record.py` in kernal-os plays the real app with a made-up player and an empty store, and writes down
   every key and screen. The clock stands still and the dice are seeded, so the same keys give the same screens.
   One line a session: `{"start": [rows], "steps": [["key", [rows] or 0], ...]}`; `0` means the key left the app.
2. **Teach** (`world.mjs`). The bits of all 1840 cells, the key and the key before go through two layers of neurons. For each
   cell the network then says where its next character comes from: it stays, it moves in from a neighbour, it is the typed
   letter, or the network writes it, bit by bit. No tokenizer and nothing third-party.
3. **Examine.** 20% of the sessions are kept apart and used once, on the network as it was saved. It is kept only when it
   draws more screens exactly right (all 1840 cells) than "nothing changes", and at least as many as a list of every
   (screen, key) pair in the lessons.

## What it cannot do

- **It learned what the recordings show.** Sums are not worked out: `7 + 5` Enter in the calculator draws `3+5 = 50`.
- **Mistakes stay.** It only sees its own last screen, so one wrong cell is still there at the next key. The middle KOS app
  draws 91% of unseen screens exactly right when it is given the real screen before, and 71% on its own. In 97 of the 321
  that passed, the score on its own is below that of a screen that never changes: those are not usable yet.
  Every app: [RESULTS.md](RESULTS.md).
- **Nothing is remembered that is not on the screen**, apart from the last key. Leaving a page and coming back can lose what
  was on it, and nothing is saved.
- **Text screens only.** Apps that draw pictures are recorded in their text form.
- It runs on its own. It is not connected to Kimi, and no page of NeuroClaw opens it yet.
