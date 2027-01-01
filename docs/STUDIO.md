# The Studio

Press **Studio** at the top of the chat page. Work tools open beside the chat. On a phone they cover it. The same Studio
is a page of its own at `/studio` (Settings > More).

| | What it does | Saves as |
|---|---|---|
| **Writing** | Headings, lists, to dos, quotes, bold, italic | Word, text |
| **Sheet** | 1000 rows by 52 columns, formulas, sorting, a bar or line chart | Excel, CSV |
| **Slides** | Title, words and one picture or table a slide, full-screen show, slides made from a piece of writing | PowerPoint, text |
| **Board** | Pen, boxes, ovals, arrows, notes | Picture, text |
| **3D model** | Six solid shapes, joined or cut out of each other, sizes in millimetres | `.stl` for a 3D printer, text |
| **Calendar** | A month and its days. Tasks with a date show in it by themselves | `.ics`, text |
| **Tasks** | To do, doing, done, who and when | Text |
| **Form** | Questions, answers filled in on this computer, results | CSV, text |

**Open a file** takes `.docx`, `.xlsx`, `.pptx`, `.csv`, `.ics`, `.md` and `.txt`.

## What makes it different

- **Everything can use everything.** `Budget!B4` is a value of another piece. It works in a sheet (`=Budget!B4*2`), in
  any text between `{{ }}`, and as the size of a 3D part. Change the number and the letter, the slide and the 3D model
  change with it. Tasks, calendars, models and forms give values too: `{{Plan!percent}}`, `{{Trip!days}}`, `{{Mug!volume}}`.
  The **Link** button writes these for you. A piece that gets a new name, or a sheet that gets a new row, keeps its links.
- **Everything is also text.** More > *See and change it as text* shows a sheet, a plan or a 3D model as a few lines, and
  reads them back. That is how the AI makes them.

## With the chat

- **Ask the AI about it** puts the piece with your next message. Typing `@` lists pieces too.
- **Put the last reply in** adds what the AI last wrote to the open piece.
- `studio help` lists the chat commands. They need no AI: `studio add Plan: [ ] Call the bank due 2027-02-01`.
- With the AI's tools on (`NEUROCLAW_AGENT_TOOLS`, on by default) and Kimi ready, the AI has a `studio` tool: it reads, makes and changes
  pieces, and you see it happen. Without Kimi the AI cannot write for you, but every editor works.

## Keeping

Everything saves by itself, in `studio/` in the data folder, for each person apart. Nothing leaves the computer. Each
change, yours or the AI's, can be taken back (the last 60). A deleted piece can be brought back. When two change one piece
at the same moment, yours is kept beside it as a copy.

## What it does not do

- Mail, video calls, and working on one piece with people on other computers: these need a service outside this computer.
- From a file made elsewhere it takes the words, lists, tables, numbers and formulas. Fonts, colours, pictures, comments
  and macros are left out, and only the first sheet of an Excel file is read. Speaker notes are not written to PowerPoint.
- The 3D modeller has solid shapes only: no bending, sculpting or rounding of edges.

## Code

`models && skills/core/studio-core.ts` is what a piece is: text in and out, formulas, solids. The server, the AI's tool and
the page run the same function. `studio.ts` keeps the pieces, `studio-files.ts` writes and reads the files of other
programs. `interface/studio-client.ts` and `studio-editors.ts` are the page, `studio-panel.ts` the place beside the chat.
Nothing in it is from elsewhere. Tests: `test/platform/studio.test.mjs`.
