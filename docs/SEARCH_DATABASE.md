# The search database

Zach (Dec 25): "Add search database for speed on low Neurons".

With the Neurons dial **under 50**, a chat message is searched for first. If the answer is already on this computer the
reply is there in milliseconds and the AI does not run. If it is not, or the search is not sure, the AI answers as always.
At 50 or more, or with a dial nobody touched, nothing changes. Incognito chats never use it.

**What it searches**

| from | what |
|---|---|
| the wiki | the pages that come with the app and the published ones, cut at their headings |
| your notes | your topic notes (Memory Topics). "my ..." questions look only here |
| earlier chats | the reply you got when you opened a chat with the same question |

It fills itself. To change an answer, change the page, note or chat: the next search sees it. Hidden and locked chats are
never read, and a deleted chat is gone at once. The index is kept in memory only, one per person.

**When it stays quiet**, because a wrong instant answer is worse than a slow right one:

- the message is not a question to look up, or needs what was said before ("what is that");
- a word that matters is missing from the passage, or the title and heading are about something else;
- the earlier reply came from a tool, got a 👎, was asked again right away, or is about something that changes
  ("today", "latest", "my ...").

Every reply ends with where it came from. **Ask the same thing again in that chat and the AI answers.**

**How good it is.** 48 questions written before it was run on them (`test/platform/search-database.test.mjs`): the right
page for 15 of the 18 the wiki answers, and it wrongly answered 1 of the 30 it should have left ("what is an island").
It matches words, not meaning, so a question in other words than the page's goes to the AI.

**Speed.** About 0.1 s for the first search, 1 ms or less after that; about 10 ms with 3,000 saved chats.

Turn it off: `POST /api/loop-plugins {"id": "runner.search-database", "on": false}` or
`NEUROCLAW_LOOP_OFF=runner.search-database`. Code: `models && skills/core/search-database.ts`.
