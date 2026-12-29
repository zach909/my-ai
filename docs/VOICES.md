# Text to voice net skill

Turns text into speech in a lot of voices, on this computer, with our own code only: no speech library, no downloaded
model, no recordings of anyone. It sounds like a machine and speaks English only.

Open `/voices` (or type "voice" in the Ctrl+Alt+Space popup):

- type something, click a voice, hear it. The voice you clicked last speaks from then on.
- 46 built-in voices, any number from 1 to 999,999,999 as a voice of its own, and your own voices made with sliders.
- two switches read every reply aloud, in the chat and in the popup. Both are off until you turn them on.

In the popup, `say good morning` offers to say the words out loud. The chosen voice also makes `response/reply.wav` in a
reply's zip, which is what the voice orb plays.

## How it works

1. `core/voice-box.ts` cuts the text into phrases and writes out numbers, money, times and short forms.
2. `core/reading-net.ts` finds how each word sounds: looked up in `core/reading-words.ts` (written by hand, about 1,500
   words, with common endings), otherwise read letter by letter by a small neural net.
3. `core/voice-box.ts` works out length, pitch and mouth position for each sound and makes the sound. A voice is eleven
   numbers: pitch, mouth size, speed, melody, breath, roughness, brightness, wobble, whisper, robot and echo.

`node scripts/train-reading-net.mjs` retrains the net after changing the word list and prints how it does on words it never
saw, beside plain spelling rules (`--check` only measures). Last run: net 85.2% of sounds and 54.0% of whole words right,
rules 80.6% and 46.8%. Expect names and rare words to be said wrong now and then; add them to the list to fix them.

The net is listed as "Reading aloud" (`reader`) with the other AIs. Switched off, unknown words are read by the rules.

## Addresses

| | |
|---|---|
| `GET /api/voices` | every voice, the chosen one, the two switches |
| `POST /api/voices` | `{voice}` picks, `{save:{name,dials}}` keeps your own, `{forget}` deletes it, `{chat}` / `{popup}` switch reading aloud |
| `POST /api/voices/say` | `{text, voice?, dials?}` gives a WAV |

Your choice and your voices are kept in `voices.json` in the data folder.
