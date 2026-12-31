# Sharing with the AI, and the AI's own mouse

Works on Linux. Nothing is shared until you press its button, and there is no virtual desktop anywhere in this.

## Share your screen

Press **Share screen** beside the message box. From then on the AI gets the words on your screen, as they are at that
moment, with every message you send. Press **Stop sharing** to end it. `/screen` shows the live picture and the exact text
the AI gets.

- **The AI does not see the picture.** The model that answers (Kimi) reads only text. The live picture is for you. With
  sight switched on ([SIGHT.md](SIGHT.md), off by default), the AI's eyes look at the screen and the camera when you send a
  message, and it gets words for what they see.
- The words come from the system's accessibility service. A program that does not support it gives only its window title.
- Text in password boxes is not read. Other private text on the screen is, so close what you do not want read.

## Share your devices

Press **Devices** beside the message box. Each has its own switch, and **Share everything** turns on the screen and all of
them.

| Device | What the AI is told |
|---|---|
| Microphone | When there was sound, how loud and how high. Not the words: this project takes no speech-to-text. |
| Camera | Light, colours, and when and where something moved. Not the picture. With sight on, also words for what it shows. |
| Computer sound | The same as the microphone, for what your speakers play. Needs `ffmpeg`. |
| What is plugged in | Screens, mice, keyboards, controllers, cameras, sound cards, USB, drives, battery, network. By name, with no serial numbers or addresses, and what was plugged in or out. |
| What you are doing | The app in use and its window title, the time in each app since your last message, when you were away, and which commands run in your terminals. |

- NeuroClaw captures with `arecord` or `ffmpeg` where the system has them, so sharing goes on when you change pages.
  Otherwise the page itself captures the microphone and camera, and that stops when you leave the page.
- **What you are doing** leaves out private things. Commands are told by name (`git push`, `python3 train.py`), never with
  their other arguments, which can hold passwords. A private browser window and a password manager are told without their
  title. Other titles are told, and those can name a page or a file.
- A command that ends within 2 seconds can be missed. On Wayland, the window comes from the accessibility service, and the
  time away is known on GNOME only.
- Not shared: what you type (that would be a keylogger), the clipboard, and your location.

## Live stream

Every change in what you share is one line in a live stream the moment it happens: a window opened, new words on the
screen, a sound that started or ended, something that moved, a device plugged in. `/screen` shows it. The AI gets it with
your next message.

To let it hear at once, switch on **Answer by itself** under **Devices** in the chat. Then a change goes to Kimi without a
message, and it may say something about it in the chat. When it has nothing to say, nothing appears.

- Off until you switch it on, and off again when the chat page is closed.
- Each answer takes as long as a reply does, and your computer is busy with it. There are at least 15 seconds between two,
  and at most 30 in an hour. Send a message, and the answer it is writing ends: you go first.
- It can only talk. It has no tools, plugins or memory in reach then, because the words come from a screen or a room.
- It needs Kimi, chosen in Settings, General, AI model: your own network cannot do this. Chats with several people and incognito chats do not have it.
- If the AI reads its answers aloud while you share the microphone or computer sound, it hears itself.

## For both

- It all stays in memory on this computer and is gone when you stop. No sound is kept. What the AI answers is kept with the
  chat as usual, and can repeat what was on the screen.
- Only the owner, on this computer, can start it or look at it.
- It ends by itself about three minutes after the last page that shows it is closed.
- `NEUROCLAW_SHARE=0` takes the buttons away.

## The AI's own mouse and keyboard

Off until you switch it on on `/screen` (or start with `NEUROCLAW_AI_SECOND_MOUSE=1`; `0` keeps it off whatever the switch
says). The AI works on your real desktop, beside you:

- **On an X11 desktop** it gets a second mouse, with its own cursor, and a second keyboard. Yours are not moved or read.
- **On a Wayland desktop** (GNOME's and KDE's default) a second mouse is not possible. The AI asks the program itself to
  press a button or take text. No cursor moves. It cannot click at a place, drag, scroll or press single keys there.

It may only click and type in windows of programs it opened itself. If one of your windows is in front at that spot,
nothing is sent. A program that was already open opens the AI's request in your copy of it; that window is yours, so the AI
leaves it alone. The programs it opens run as you, with your files: this is not a sandbox.

```
ai-mouse status | look | close
ai-mouse launch COMMAND [ARGS...]
ai-mouse click X Y [BUTTON]         ai-mouse click WORDS ON IT
ai-mouse double-click ...           ai-mouse move X Y
ai-mouse drag X Y X Y               ai-mouse scroll up|down [CLICKS]
ai-mouse type TEXT                  ai-mouse press KEYS
ai-mouse desktops                   ai-mouse desktop new [NAME] | go N | send N
```

Each one waits for your yes in Settings > Safety, except `status`, `look`, `close` and `desktops`. You can stop it asking
there, for this tool. Settings > Computer access also has to allow starting programs, the mouse, the keyboard, windows and seeing the
screen. A command can have at most 600 characters.

Desktops are the real ones your system has (GNOME, KDE Plasma, sway, i3, Hyprland and X11 window managers). Where there are
none, NeuroClaw says so and does not make a pretend one. `send` moves the AI's own windows and works on X11.

Your typing stays yours: a window manager gives a clicked window the focus of every keyboard, so NeuroClaw notes where
yours was and puts it back within a moment. A key you press in that moment can still land in the AI's window.

## What was tested

- The mouse and keyboard with Xfce's window manager (xfwm4) and a real GTK program (Mousepad), on a test display: open,
  read the menus, click, type, save with ctrl+s, move to another desktop, and be refused on the person's window, while the
  person types in their own.
- Not yet: GNOME, KDE, sway or Hyprland; Wayland, and its question about sharing the screen; Qt programs; a real
  microphone, camera or speakers, and capture inside the app's own window (the tests use made-up sound and pictures);
  a real Kimi reply that uses the mouse.
