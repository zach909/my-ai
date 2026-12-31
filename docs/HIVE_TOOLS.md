# Hive mind tools

Three tools on the chat page. **Suggest a message** is behind the **+** button; the rest is in a row above the message box
that shows once the hive has something to say. All of them can be typed:

| button | typed | what it does |
|---|---|---|
| **Suggest a message** | `/suggest` | Four minds (Asker, Doer, Doubter, Explorer) each suggest one message you could send next. |
| **Vote** | `/vote` | The minds vote on the messages shown. The winner is picked for you. |
| | `/vote Which is best: tea \| coffee` | The minds vote on your own choices, 2 to 6 of them. |
| **Submit** | `/submit` or `/submit 2` | Sends the picked message, or number 2, as your next message. |

Nothing runs until you press or type one, and only Submit sends anything. Tap a message to pick it yourself. `/stop` or the
Stop button ends a round. When you send something else, the messages shown go away, because they were about the chat before it.

The minds are one model (Kimi) with a different way of looking each, so they take turns, and Kimi has to be the one that
answers (Settings > General > AI model). While your own network answers, the row says so and does nothing.
The row is not shown in a chat with several people.

## How a vote is counted

The small Kimi tends to vote for whatever it reads last: 14 of 15 votes on Dec 23. So each mind reads the choices in another
order, and over the whole vote every choice is read in every place equally often. If the minds only vote for a place in the
list, every choice gets the same count. That is a tie, and a tie has no winner. The winner needs more votes than every other choice.

Checked on the real small Kimi (Moonlight 16B, Dec 29) with 8 votes that have one right choice, a small sample. 5 gave the
right winner, 3 gave no winner, and none gave a wrong one. In one of the three, all four minds wrote the right choice in words
("9.9") instead of its number. Words count as a vote since then, which would make it 6 of 8; that was worked out from the
same replies, not run again. In the other two Kimi did not know (15% of 260) or was split (which one is a mammal).
A vote took between half a minute and three minutes, and four suggestions a minute and a half, on 4 cloud cores.
A vote about taste has no right choice, and nothing here shows that the minds pick well there.

| setting | what it does |
|---|---|
| `NEUROCLAW_HIVE_TOOLS` | `off` takes the row and the typed commands away |

Code: `models && skills/core/hive-tools.ts` (the minds and the count), `interface/hive-tools-bar.ts` (the row),
`interface/route-plugins/hive-tools.ts` (the address). Test: `test/platform/hive-tools.test.mjs`.
