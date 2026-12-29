# The Terminal page

A terminal inside NeuroClaw, for you: Settings, **More**, **Terminal** (`/terminal`). Real shells on a real
pseudo-terminal, so colours, `vim`, `top`, `sudo` and Ctrl+C work, with one button per terminal.

- **Off until you turn it on**, on the page itself (the setting `terminal.on`). Turning it off ends every shell.
- **This computer only**, and only for the owner or an admin. Commands run as you, and nothing asks first.
- **Not the AI's.** The AI's own terminal tool is `plugins/terminal.ts`, with its own rules. It has no tool that reads or
  types into this one. On a computer other people also use, set a password first: without one, whoever can open
  NeuroClaw there is the owner.
- A shell keeps running when you leave the page and shows its last output when you come back. It ends when you close it
  or when NeuroClaw stops. At most 8 at once.
- Keys: select text and Ctrl+C (or Ctrl+Shift+C) copies, Ctrl+V or Ctrl+Shift+V pastes, Shift+PageUp and the wheel
  scroll back, Ctrl+Shift+Up leaves the terminal for the buttons.

## How it is made

| File | What it does |
|---|---|
| `interface/terminal-sessions.ts` | The shells. Node has no pseudo-terminal, so a small program in Python's standard library holds one (needs `python3`). The shell does not get NeuroClaw's own settings or passwords. |
| `interface/terminal-screen.ts` | The screen: what the control sequences of `xterm-256color` draw. |
| `interface/terminal-page.ts` | The page. The app window cannot stream, so it asks for new output and the answer waits until there is some. |
| `interface/route-plugins/terminal-page.ts` | The addresses, and who may use them. |

Not there: the mouse in full-screen programs (the wheel sends arrow keys), pictures, and re-wrapping old lines when the
window changes size.

Tests: `test/platform/terminal-page.test.mjs`.
