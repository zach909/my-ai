# Password detector

Passwords, PINs, one-time codes and keys are replaced with `[password hidden]`, `[PIN hidden]`, `[code hidden]` or
`[key hidden]` before the AI reads them or remembers them. It works by rules on this computer and writes no list of what it found.

On the chat page a line appears above the message box as soon as what you type looks like a password. If you send it, the
password is taken out first: it is not shown in the chat, not saved and not sent. **Send it anyway** lets that one message
through as you typed it. The AI then reads it once, and it stays in the saved chat; later turns see it hidden.

## Where it looks

| place | how strict |
|---|---|
| what you type in the chat, the popup, the terminal chat, the workbench, a chat with several people, the hive row | everything below |
| the words on a shared screen, and a look around after a voice wake | everything below |
| saved chats, when the AI reads them again (search, names, groups, tasks) | your lines: everything below; the AI's lines: the sure ones |
| long-term memory, and notes the AI is reminded of | everything below |
| attached files, things picked with @, tool results, web pages in the browser AI | the sure ones, so code stays readable |

**Sure ones:** known key shapes (GitHub, AWS, Google, Slack, Hugging Face and others), private key blocks, `Bearer` tokens,
`name:password@` in an address, and a labelled value (`DB_PASSWORD=...`, `"password": "..."`) with letters and digits or signs.

**In what you type, also:** "my password is banana", "the pin is 4821", "482913 is your verification code", "hunter2 is my
password", "wifi password hunter22", recovery phrases, and a word with every kind of character in it (`Zk7!pQ2xLm`).

A tool cannot write `[password hidden]` into a file with write_file or edit_file: that would erase the real password.

## What it does not do

- It misses a password with nothing around it that says so ("banana" alone), and it knows English words only.
- It can hide a word that is not a password. That is what **Send it anyway** is for.
- Pictures are not read, so a password in a picture or a screenshot is not found.
- Files and chats already on disk are not changed. A chat saved earlier keeps its passwords; the AI just does not see them.
- A command the AI runs in a terminal can still write to a file. Only the file tools are held back.
- Card numbers and addresses are not looked for.

The password keeper (`interface/workbench/passwords.ts`) is another thing: it stores your logins, and hides those exact ones.

| setting | what it does |
|---|---|
| `NEUROCLAW_PASSWORD_DETECTOR` | `off` turns all of it off (the password keeper still hides the logins it holds) |

Code: `models && skills/core/password-detector.ts` (the rules), `interface/password-notice.ts` (the line on the page).
Tests: `test/core/password-detector.test.ts`, `test/platform/password-detector.test.mjs`.
