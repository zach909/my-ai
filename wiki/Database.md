# Database

Tables of your own data, kept on your computer, that you and the AI can both read and change.

Open the page at `/database` (Settings, More, Databases), or write these in chat:

| Write | What it does |
|---|---|
| `database list` | Every database |
| `database create garden.plants: name text, height number, planted date` | A new table, and the database too if it is new |
| `database add garden.plants: name=Tomato, height=40` | A row (or several, as JSON) |
| `database show garden` or `database show garden.plants` | The tables, or the rows |
| `database find garden.plants: tomato` | Rows with those words in them |
| `database query garden: select name from plants where height > 30` | Look up with SQL |
| `database change garden: update plants set height = 45` | Change with SQL |
| `database delete garden.plants` | Delete a table (or a whole database) |
| `database undo garden`, `database redo garden` | Take the last change back, or put it back |

With the agent tool harness on, the AI has a `database` tool that does the same.

## The mapper's database

`mapper` is built in once the mapper has run. It is read live from the mapper's own files and can only be read:

- `timeline`: what happened on this computer, newest first
- `files`: every file and folder the mapper knows, with its size and when it changed
- `now`: what is running, connected, mounted or plugged in
- `marks`: the mapper's map

`database query mapper: select time, happened, name from timeline where kind = 'usb' limit 10`

## Good to know

- Each database is one SQLite file in `~/.neuroclaw/databases/`. The engine is the one built into Bun and Node.
- The page imports and exports CSV, and can open a copy of a SQLite file you already have.
- Every change can be undone, 20 steps back, a deleted database included. That is why the AI does not ask first.
- SQL can only reach the database it is run on. It is stopped after 20 seconds, and a database can grow to 2 GB.
- Databases need the app on a computer. A phone connected to that computer can use them too, but the phone app on its own has no database engine.
