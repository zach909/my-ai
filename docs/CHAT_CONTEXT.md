# @ for context, + for tools, / for commands

In the message box of the chat page, type `@` or `+` at the start of a word, or `/` at the start of the message. Or press
**+** and then **Context** or **Tools** (handy on a phone). A list opens and narrows as you type. Pick with a tap, with the arrow keys and Enter, or with Tab. Escape closes it.
What you picked with @ or + waits above the box, can be taken off again, and goes with that one message. A command you
picked is only written in the box, for you to finish and send.

| Type | Offers |
| --- | --- |
| `@` | files of the workspace folder, files you attached before, wiki pages, pieces from the Studio ([STUDIO.md](STUDIO.md)), earlier chats, and single messages (from three letters on) |
| `+` | every switched-on plugin that answers a request, and the AI's own tools while it has them (`NEUROCLAW_AGENT_TOOLS`, on by default, with the open model ready) |
| `/` | `/stop`, `/go`, `/split`, the team modes (`/subagents`, `/boost`, `/workflows`, `/swarm`, `/teamwork`) and the hive's `/suggest`, `/vote`, `/submit`; only those that work in the chat on screen |

"me@home", "C++", "2 + 2", "+1", "and/or" and "/home/me" are ordinary text. A command typed in full runs on the first Enter.

## What happens with it

- **@** things are read when the message is answered and put after your words. Each is cut to 32,000 characters and all of
  them together to 96,000: a chat keeps its newest part, anything else its first part, and the AI is told it was cut. At
  most 12 things. They go with that message only: a later message that needs them has to add them again.
- **+** tools run on the message, in the order picked, and their answers are the reply (at most 4). The permission gate
  decides as for any other call, so a risky tool waits for your yes in Settings; such a request can be at most 600 characters, @ things included. With the agent tools on, the AI is told to use the
  picked tools and writes the reply itself.
- In a chat with several people @ works (the AIs read it at `/go`) and + does not. In an incognito chat @ works and + does
  not, because a tool keeps a record of what it did.

Never listed, and not read when asked for by name: hidden and locked chats, chats with several people, files outside the
workspace folder (also through a link), and key files (`.env`, `*.pem`, `id_rsa` and the like). The workspace is only for the
owner and admins; others get their own attached files and chats, and the wiki.

Code: `interface/chat-context.ts`, `interface/route-plugins/chat-context.ts`, the loop plugin `runner.picked-tools` in
`interface/runner-plugins.ts`. Tests: `test/platform/chat-context.test.mjs`.


## The plus button

The **+** button left of the message box opens a panel with everything else that adds to a message or shapes the reply:
Context, Tools, File, Folder, Visual, Skills, Ideas, Suggest a message, Share screen and Devices, then the Neurons, Questions and Persistence dials, the time limit and the profile,
then Auto, Instant, Optimize prompt, Split, the team mode and Ideas after every reply. **+ Show more** at the bottom opens the pulsing neuron and the Autonomous switch ([AGENT_TOOLS.md](AGENT_TOOLS.md#autonomy-off-by-default-the-autonomous-switch-or-neuroclaw_autonomy1)). Emoji and Send stay in the row, and so does a sharing button for as long as something is shared. A dot on **+**
means a time limit, Instant, Optimize prompt, Split or a team mode is on. Escape or a tap beside the panel closes it.
Ideas and the hive's messages show above the box once there are some.

Code: `interface/chat-plus.ts`. Tests: `test/platform/chat-plus.test.mjs`.
