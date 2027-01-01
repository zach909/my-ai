# The popup: search actions, database, voice

Zach (Dec 23): "hey assistant, AI or agent wakes up popup, add voice net skill, search actions, database is only for
popup and low Neurons, and database is editable".

**What you see** (Zach, Dec 31: "an outside rim around the screen of orange and green ... hit your keyboard and a chat pops
up without any of the other stuff around it"). Ctrl+Alt+Space puts a rim around the screen and nothing else.

- **Green is the AI.** While it talks the rim swells in green with the loudness and rings ripple inward. An answer that is
  written and not read aloud ripples too.
- **Orange is you.** The same in orange while you talk, with voice on. A typed question gives one short ripple.
- **Hit a key** and a chat box comes up with that letter in it. No frame, no buttons around it: your words, the answer and
  the box. Clicks beside it go to what is behind it. Escape closes it.
- While the rim is up your keys go to NeuroClaw, not to the program behind it. A click on that program gives them back.
- When the desktop does not give the window the keyboard (some do that on Wayland), the box shows at once, to be clicked.
- With the desktop's animations off the rim changes colour and does not move. With the rim switched off, the box is there
  from the start.

`native/host/screen_line.rs` draws the rim, `interface/pill-page.ts` is the chat.

**Search actions.** Press the + in the box (or the down arrow) for a list of what fits: your own answers, NeuroClaw's pages,
installed apps, searches of your chats, the wiki and the web (your SearXNG), the main window, and emoji. Arrow keys or a click
pick one. Enter with nothing picked asks the AI. `interface/popup-actions.ts`.

**Size.** The popup and the main window take their size from the screen they open on, and follow it when the screen
changes or the window goes to another one (`native/host/screen_fit.rs`). The chat takes up to 440x420 on an ordinary screen and
larger, contents too, on a big one. The main window opens on most of the screen, and fills one smaller than about
1200x700. A maximised or full-screen window is left alone.

**Database.** Questions and answers you write, on `/popup-database` (type "database" in the popup). An entry answers at
once, without the AI, when the message says the same as one of its questions. It is used only in the popup, and in chat
when the Neurons dial is under 50 (the number can be changed on the page). A dial nobody touched does not count as low.
File: `<data dir>/popup-database.json`. `models && skills/core/popup-database.ts`, loop plugin `runner.database`.

**Voice net skill.** Off until you press "Start listening" on `/popup-database`.

- Record "hey assistant", "AI", "agent" or your own phrase at least 3 times. A small network learns them (about a second).
- **No popup** (Zach, Dec 31: "make pop up gone and just a line around the screen"). A wake phrase puts the
  rim around the screen and shows no window. It stays while it listens, thinks and speaks, and goes after 25 quiet seconds.
  The answer is always spoken; where no sound can be played it comes as a desktop notification. Hit a key to type instead.
  Ctrl+Alt+Space takes over from it. The switch that turns the rim off does not count here.
- **Start voice** (Zach, Dec 31: "Add voice start"). Starts it with no wake phrase: in the menu bar icon's menu, behind the +
  in the chat box the popup shows, and behind the + on the chat page. Listening stays on afterwards. With no words taught yet
  it opens the page that teaches them.
- **It types.** Teach words or whole sentences under "Words it types for you". After a wake phrase, say them with a short
  pause after each and they become your question; "send" asks, "undo" takes the last one out. Up to 60 phrases in all.
- Other taught phrases run an action or an answer after a wake phrase, or while the popup is open.
- It writes only what you taught it, in your voice: a word it was never taught is not typed. No outside recogniser. Say a phrase by itself, with a short
  quiet before and after.
- Woken by mistake? "I did not say that" on `/popup-database` teaches it that sound is not a phrase. Short words like "AI" are the
  easiest to mistake.
- The sound is not recorded, sent or logged. It keeps a print of each phrase (loudness per pitch band over time) and the
  network in `<data dir>/voice-skill.json`.
- **Look around** (Zach, Dec 31: "make it have a screenshot and a lot of other similar info"). A spoken question carries one
  look at the computer: a screenshot, the open windows and what the one in use says, commands running in terminals, time
  away, what is plugged in, how busy the computer is, and the date and time. It is on when voice is on, with its own switch
  and the last look on `/popup-database`; `NEUROCLAW_SHARE=0` or the "observe" grants in Settings > Computer access turn it
  off too. It goes to Kimi only: answers from your own network do not use it. Kimi reads text, so the screenshot reaches it only
  as words, with sight on (docs/SIGHT.md). The look
  is kept in memory for 10 minutes. No screenshot is taken when it finds a private browser window or a password manager open, and those
  windows are left out; a program that hides from the accessibility service on Wayland cannot be found that way.
  Typing, the clipboard and password boxes are never read. On Wayland the desktop may ask before the first screenshot.
  `models && skills/core/voice-look.ts`.
- The microphone is read with `parec`, `arecord` or `pw-record`. `NEUROCLAW_MIC_COMMAND='["cmd","arg"]'` names another; it
  must write 16 kHz mono signed 16-bit samples.
- With the app window open, the rim is opened by the top bar icon's launcher, so voice needs that icon.

It is a standalone network beside the mesh, like the yes/no neurons, so it is not in the list of skills grafted into the
mesh. `models && skills/core/voice-net.ts`, `interface/voice-skill.ts`.

Tested with a synthetic voice only (`test/platform/fake-voice.mjs`), not on a person. The look and the spoken answer
were tried on a real X11 desktop (xfwm4), not on GNOME, KDE or Wayland.
