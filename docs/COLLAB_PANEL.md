# The Collaborate panel

Press **Collaborate** at the top of the chat page. A panel opens on the right with what working together takes. It stays
beside the chat on a wide window and covers it on a phone. Closed until you open it; a wide window remembers it open.

- **People**: everybody in the chat. Add, edit or remove a person, write as somebody, let one AI write, let every AI
  write, or stop. Saving a person in an ordinary chat makes it a chat with several people, where an AI writes only when
  you let it ([PEOPLE_CHAT.md](PEOPLE_CHAT.md)).
- **AIs on each message**: one AI, or a team mode with what it does and how long to expect
  ([TEAM_MODES.md](TEAM_MODES.md)), and the Split and Hive boxes. Not used in a chat with several people.
- **Tools**: the buttons from behind **+** (files, folders, screen and the rest), Add context, and a list of the tools
  that are switched on, with a search. Up to 4 picked tools go with your next message
  ([CHAT_CONTEXT.md](CHAT_CONTEXT.md)). Picking one runs nothing.

The panel keeps no settings of its own. It works the same controls as the People button, the **+** panel and the row
above the message box, so they always agree. What is typed in the message box stays there.

It takes the place of the command code panel; opening one closes the other. While Collaborate is open, the code panel does
not open by itself.

Everybody is in the chat on this computer. People on other computers cannot join it. Not in the popup or terminal chat.

Code: `interface/collab-panel.ts`. Tests: `test/platform/collab-panel.test.mjs`.
