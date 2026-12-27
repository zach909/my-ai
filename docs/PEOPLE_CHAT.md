# Several people in one chat

Press **People** at the top of the chat. A row with everybody in the chat appears above the message box: first you and
Neuroclaw.

- **You are always on somebody's side.** What you send is that person's message. On the AI's side you are the AI.
- **Change sides** by swiping the chat sideways (a finger, or two fingers on a touchpad), tapping a name, or pressing
  Alt+Left and Alt+Right. The side you are on has its messages on the right.
- **Add a person**: give a name and pick **No AI** (a person), **AI** (an AI of its own) or **Someone else's AI**, and
  then who it is linked to. **Edit** changes or removes whoever's side you are on.
- **Sending only adds to the chat.** No AI reads it until you type `/go`.

| You type | Who writes |
| --- | --- |
| `/go` on an AI's side | that AI |
| `/go` on a person's side | the AI linked to them; if they have none, the first AI in the chat |
| `/go Robo` | Robo (a person's name picks their AI) |
| `/go all` | every AI, one after the other, each having read the ones before |

An AI answers as itself, knows who everybody is and whose AI it is, and reads the whole chat, attached text files
included. "Answer in" still limits its time. The other dials only shape ordinary replies, so they are hidden.

You can keep writing, and change sides, while an AI writes. Its answer goes above what you added meanwhile, the next AI
reads it all, and a `/go` sent meanwhile runs after it.

Press **People** again for an ordinary chat, where the AI answers what you send. The people are kept.

## What is different about such a chat

Its lines may be made up, by you as Sam or as the AI. So it is saved like any chat (locked, hidden and incognito work
too), but it is left out of the AI's groups, search, memory and tasks, and is listed under "Several people". `/go` uses
the open model alone, with no tools, plugins or memory, and learns nothing. Without the open model `/go` says so.

Everybody is in this chat on this computer. Linking to the AI on another person's own computer does not exist.

## Code

`models && skills/core/people-chat.ts` (who is in it, what the AI hears), `interface/people-chat.ts` (the page),
`interface/route-plugins/chat-people.ts` (`POST /api/chat/go`), `people` in `chat-history-store.ts`. Test:
`test/platform/people-chat.test.mjs`.
