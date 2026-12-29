# The Binary editor

Any file on this computer as bytes: Settings, **More**, **Binary editor** (`/binary`, or `/binary?path=/bin/ls`).

- **Opens read-only.** Press **Edit** to type, in the hex on the left or the text on the right. The file on the disk
  changes only after **Look over and save** has shown each change and you press **Save**.
- **Overwrite or Insert.** Overwrite keeps the size. Insert puts bytes in between, and lets Delete and Backspace take them out.
- **Undo.** Ctrl+Z while editing. **Undo last save** takes back up to 10 saves of a file, until something else changes it.
  The replaced bytes are kept in `~/.neuroclaw/binary-undo/`.
- **Find** text or hex, both ways, also in what is not saved yet. **Go to** a byte (`496` or `0x1F0`). Under the bytes:
  the numbers they stand for, in little or big endian.
- **Any size.** Only the part on the screen is loaded.
- **Who.** The owner or an admin, on the computer NeuroClaw runs on, with that user's own rights. The AI has no tool for it.
  Without a password, whoever can open NeuroClaw on this computer is the owner.

Keys: arrows, Page Up and Down, Home, End (with Shift to select), Tab from hex to text, Insert, Ctrl+C, V, Z, Y, A, F, G, S.

## Limits

- One save changes at most 16 MB. A bigger file can still be saved as a copy.
- A save that changes the size writes a new file and puts it in the old one's place. The rights and owner stay; extended
  attributes (such as a program's capabilities) do not. A file with a second name (a hard link) is refused.
- Only ordinary files, not disks or other devices.

## How it is made

| File | What it does |
|---|---|
| `interface/workbench/binary-files.ts` | Reading, finding, saving and undo on the disk. |
| `interface/binary-page.ts` | The page. What you type is kept as a list of pieces, and sent as changes. |
| `interface/route-plugins/binary.ts` | The addresses, and who may use them. |

Tests: `test/platform/binary-editor.test.mjs`.
