# Sight

Kimi, the AI that writes the replies, reads words only. With sight on, it is told what an attached picture shows.

    picture -> the eyes -> the words net -> the message Kimi reads

- **The eyes** (`models && skills/core/open-model/sight-eyes.ts`) are the picture part of Kimi K3.1 Pro, one of the
  models the owner chose. Only that part is fetched (`sight-convert.ts`, two of the 96 files) and it runs on this
  project's own code: about 0.4 billion weights, 700 MB on the disk, 500 MB in memory while in use.
- **The words net** (`sight-words.ts`) is this project's own. It turns what the eyes see into words, such as "cat, couch,
  sleeping", with a score each. It was taught by `sight-learn.ts` on photos and what people wrote about them (the
  validation photos and captions of COCO 2017, cocodataset.org, captions CC BY 4.0). No photo or caption is in this repo, only the
  numbers learned from them (`sight-words-data.ts`).
- **The message** (`sight.ts`) gets one line a picture with those words.

It knows the words it was taught and nothing else. It does not read writing in a picture, does not count, does not know
who somebody is, and does not say where things are. Some of its words are wrong, and the line says so to Kimi.

## The shared screen and camera

While you share your screen or camera ([SCREENS.md](SCREENS.md)) with sight on, the eyes look at the newest picture of each
when you send a message, about 8 seconds a picture, and the words go in with it. They do not look for an instant answer, nor
when the AI answers by itself. The picture stays in memory, and when you stop sharing while they look, nothing is told.

The net learned on photos. On a screen it names a photo that is showing, and says little or nothing about plain windows of
text, so only words with a score of 0.3 or more are told there. The words written on the screen come from the accessibility
service, not from the eyes.

Tried in the app with Moonlight on 2026-12-31, a giraffe photo open on the screen and a surfing photo in place of the
camera, asking what is on the screen and what the camera sees. Two answers came back: both had the camera right ("a man,
a wave, and a surfboard"), and both listed the open windows but left the giraffe out, though the eyes had found it and
Kimi had been told. Given the same text outside the app, Kimi named the giraffe, both for that question and for "What
animal is on my screen?". So ask about the picture itself. Not tried with a real camera or on a Wayland desktop.

## Using it

    node scripts/open-model.mjs eyes            fetch the eyes (about 900 MB)
    node scripts/open-model.mjs see photo.jpg   what they see, without the chat
    NEUROCLAW_SIGHT=on                         attached pictures are looked at in the chat

It is off by default. The page `/net-skills` has a switch for it too ("Sight"). JPEG, PNG and BMP are read, up to four
pictures a message.

To teach the words net on your own photos: `node scripts/open-model.mjs sight-learn <folder> <captions.json>`. The result
goes beside the eyes and is used instead of the one that comes with the app.

## Measured

Moonlight 16B (the small Kimi, q4 islands), 4 cloud cores, 2026-12-27. The words net learned on 906 photos and knows 622
words. None of the 160 test photos were among them.

| 160 new photos | words net | always the commonest words |
| --- | --- | --- |
| of the words at least three people wrote, found among its 12 surest | 82% | 25% |
| of its 5 surest words, written by somebody about the photo | 53% | 17% |
| of the words it calls sure (1.6 a photo), written by somebody | 81% | |

Whole answers, asked "Describe what is in the picture in one short sentence", 20 of those photos, judged by hand against
what five people wrote: 11 right, 6 partly right (something missing or added, such as a bus that was not there), 3 wrong
(a bicycle called a motorcycle, noodles called pizza, volleyball called tennis). Without sight Kimi made a picture up: the
first two photos, a bus and a man with a pizza, both got "a group of friends enjoying a picnic in a park".

Looking takes about 8 seconds a picture, plus 3 to load the eyes. Not measured on the owner's PC.

Tried and dropped: giving Kimi the eyes' own numbers through a straight map between the two models' word tables. The map
carries 99% of words it never saw to the right word, but on three photos Kimi's sentences had nothing to do with them.
