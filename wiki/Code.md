# Code

Write code, keep it and run it. You and the AI use the same files.

Open the page at `/code` (Settings, More, Code), or write these in chat:

| Write | What it does |
|---|---|
| `code list` | Every file |
| `code save hello.py: print("hi")` | Keep a file. The code can go on over more lines |
| `code show hello.py` | See it |
| `code run hello.py` | Run it (`code run hello.py: Zach` gives it something to read as input) |
| `code run python: print(1 + 1)` | Run code without keeping it |
| `code delete hello.py`, `code undo hello.py` | Delete it, or take its last change back |

When a reply in chat has code in it, a **Run code** button under the reply runs it there or opens it on the page.

With the agent tool harness on, the AI has a `code` tool that does the same.

## Turning running on

Running code is off until you turn it on with the switch on the Code page. Neither chat commands nor the AI's `code` tool can turn it on.
`NEUROCLAW_CODE_RUN=on` or `off` decides it from outside instead.

## Good to know

- It runs JavaScript (`.js`), TypeScript (`.ts`), Python (`.py`) and shell (`.sh`) with the Node or Bun, Python and shell the computer has. A web page (`.html`) is shown on the page, without internet.
- A run happens in the sandbox: no internet, none of your other files, and it is stopped after 30 seconds.
- Your files are copied in, so they can import each other. What a run makes is shown to you, and kept only if you press **Keep it**.
- Running needs Linux. Writing and keeping files works everywhere.
- The files are in `~/.neuroclaw/code/`. The last 20 changes to each can be undone, deleting included.
- To change NeuroClaw's own source, use the editor at `/editor` instead.
