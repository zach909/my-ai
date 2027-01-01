# Use NeuroClaw's API from your own program

NeuroClaw answers over HTTP on your own computer, so a program in any language can use it. Nothing to install: the examples
use only what comes with the language.

## Make an AI in Python

1. Start NeuroClaw: `node --run dev`. It listens on `http://127.0.0.1:7861`. (The app window, `node --run app`, opens no port.)
2. Talk to the example AI: `python3 docs/examples/my_ai.py`
3. Make it yours: change `NAME` and `JOB` at the top of [`examples/my_ai.py`](examples/my_ai.py).

In your own program, with `my_ai.py` in the same folder:

```python
from my_ai import MyAI

teacher = MyAI("Ada", "You are Ada, a patient maths teacher. Explain in simple words.")
print(teacher.ask("What is a prime number?"))
print(teacher.ask("Give me three of them."))   # it remembers the question before
```

**It needs Kimi to hold a conversation.** With nothing set, only your own network answers, and it says "one brain has nothing
trained to say here yet" (`OWN_NETWORK.md`). Start with `NEUROCLAW_OPEN_MODEL=moonlight node --run dev` (about 14 GB, downloaded
the first time), or choose Kimi in Settings > General > AI model.

## The same in JavaScript

Save as `ask.mjs`, run with `node ask.mjs`:

```js
const answer = await fetch('http://127.0.0.1:7861/api/chat', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    message: 'What is a quick dinner?',
    history: [
      { role: 'user', content: 'You are Chef, a friendly cook. Answer in one sentence.' },
      { role: 'assistant', content: 'Understood. I will do that.' },
    ],
  }),
});
console.log((await answer.json()).response);
```

## The addresses

Every POST sends JSON with `Content-Type: application/json`. A mistake comes back as `{"error": "..."}`.

| Address | Send | Get back |
| --- | --- | --- |
| `POST /api/chat` | `message`; and if you like `history`, `turn` | `response`, the reply |
| `GET /api/chat/live?turn=ID` | the `turn` you gave `/api/chat` | the reply while it is written: `data: {"text": ...}` lines, then `data: {"over": true}` |
| `POST /api/chat/stop` | `turn` | stops that reply |
| `GET /api/open-model` | | who answers and whether it is ready: `state` is `off`, `loading`, `ready` ... |
| `POST /api/self-learn` | `action: "make"` and a small JavaScript function with test cases (`AI_PLUGINS.md`) | a new address of your own, `/api/x/<name>` |

- `history` is a list of `{"role", "content"}`. `user` and `assistant` are the conversation so far. Put the AI's job
  first, as above: a `system` line reaches it only as a note, which it follows less well. The server does not keep the conversation for you: send it each time. Kimi reads
  the newest 12 lines, so `my_ai.py` sends the job and the last 5 questions with their answers.
- `turn` is an id you make up, 8 to 64 letters, digits, `-` or `_`, a new one for each message.
- `response` can end with lines the app adds (`Confidence: 40%`). `my_ai.py` takes them off.

## What it cannot do yet

- **Not trained by it.** `MyAI` gives the AI a job and a memory of the conversation. It does not make new weights.
- **Every AI shares one brain.** What you send goes through the same network, and the same memory, as the app's own chat.
- **This computer only**, unless you open the server to others and set a password (`HOSTED.md`, `INSTALL.md`). `my_ai.py` does not
  log in.
- **No other AI's format.** Programs written for another company's API do not work with it as they are.
