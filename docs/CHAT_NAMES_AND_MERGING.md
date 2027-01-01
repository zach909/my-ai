# Chats that name themselves and merge themselves

Part of the one chat, both with a switch in Settings > General > Chat, and both **off by default**.

| | By hand, always there | By itself, when switched on |
| --- | --- | --- |
| **Name** | a chat's menu (⋯) > **Rename** | the AI names a chat once it has been quiet for a minute, and again when it has grown to three times its length |
| **Merge** | menu > **Merge with…**, then pick the other chat | the AI merges chats about the same thing once both have been quiet for an hour |
| **Undo** | rename it again | **Take apart**, at the top of the merged chat or in its menu |

## What is never touched

- A name you typed is never replaced by the AI's.
- By itself, the AI never merges a chat you named or pinned, or one you took apart before.
- Locked, hidden and several-people chats are never shown to the AI, so it neither names nor merges them. You can still
  rename them yourself; a locked chat's name is encrypted with the rest of it.
- An incognito chat's name is kept only in the page's memory, like the chat. The server is asked for a name and saves
  nothing. Both are deleted 24 hours after the chat was made, or sooner when the page is closed or reloaded.

## What a merge does

The two chats become one, the older one first. The originals are kept whole inside it, so **Take apart** brings them back
exactly as they were. Anything written after the merge stays in a chat of its own. Edits made to the old messages inside
the merged chat are not carried back. Locking a merged chat encrypts the originals too, and deleting it deletes them.

## How it decides

Only the open model is asked: no mesh, plugins, tools or memory. When it is not loaded,
nothing happens: so both need Settings > General > AI model > Who answers set to **Kimi** (your own network cannot name things
yet, see `OWN_NETWORK.md`). For merging,
the chats' own words pick the likeliest pairs first (rare words count more), then the model is asked whether they are
about the same thing. Only a clear "same" merges them. A "different" is remembered until the two are twice as long.

## What the real model does

Moonlight 16B (4-bit) on 4 cloud cores, 2026-12-27, `node scripts/chat-tidy-check.mjs`:

- **Names:** 11 of 11 usable, such as "Painting the kitchen", "Poem about the sea" and "Hamlet's plot". A few are vague
  ("Printer issues", "Australia"). They come from what the person wrote: with the AI's answers included, a dripping tap
  became "Valve Seat".
- **Merging:** on 22 pairs written after the question was settled, it merged 8 of the 10 that belong together and none of
  the 12 that do not. One was missed by the model, one because the two chats share too few words. A small sample.
- **Time:** 5 to 9 seconds a question once the model is warm, about a minute for the first.

## Code

`models && skills/core/chat-tidy.ts` (what may be touched, the questions, reading the answers), `chat-history-store.ts`
(`renameChat`, `setAiName`, `mergeChats`, `unmergeChat`), `tidyChatsInBackground` in `interface/web-server.ts`,
`interface/chat-list.ts` (the page), `interface/route-plugins/chat-history.ts` (`/api/chats/:id`, `/api/chats-auto`).
Tests: `test/platform/chat-tidy.test.mjs`. Real model check: `node scripts/chat-tidy-check.mjs`.
