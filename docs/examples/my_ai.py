#!/usr/bin/env python3
"""my_ai.py -- make your own AI with NeuroClaw's API, in plain Python. Nothing to install.

1. Start NeuroClaw in one terminal:    node --run dev
2. Run this in another:                python3 docs/examples/my_ai.py
   One question and out:               python3 docs/examples/my_ai.py "What should I cook tonight?"

To make a different AI, change NAME and JOB. To use it in your own program:  from my_ai import MyAI
The other addresses, and other languages: docs/API.md
"""
import http.client
import json
import os
import re
import sys
import threading
import urllib.error
import urllib.request
import uuid

NAME = "Chef"
JOB = "You are Chef, a friendly cook. Answer in one or two short sentences. Only talk about food."

NEUROCLAW = os.environ.get("NEUROCLAW_URL", "http://127.0.0.1:7861").rstrip("/")
# NeuroClaw runs on this computer, so a proxy set for the internet must not get in between.
OPEN = urllib.request.build_opener(urllib.request.ProxyHandler({})).open


class NeuroClawError(Exception):
    """NeuroClaw could not be reached, or said no."""


def call(path, body=None):
    """One call to the API: GET, or POST when there is a body. Gives back the JSON answer."""
    data = None if body is None else json.dumps(body).encode()
    try:
        with OPEN(urllib.request.Request(NEUROCLAW + path, data, {"Content-Type": "application/json"})) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as err:
        try:
            why = json.load(err).get("error")
        except (ValueError, AttributeError):
            why = None
        raise NeuroClawError(why or f"NeuroClaw answered {err.code}") from None
    except (OSError, http.client.HTTPException) as err:
        raise NeuroClawError(f"No answer from NeuroClaw at {NEUROCLAW} ({err}). Start it with: node --run dev") from None


class MyAI:
    """An AI with a name, a job, and a memory of this conversation."""

    def __init__(self, name, job):
        self.name = name
        self.job = job
        self.history = []

    def ask(self, message, live=None):
        """Send a message, get the reply. live(text) is called with the reply so far while it is written."""
        turn = str(uuid.uuid4())
        watcher = threading.Thread(target=self._watch, args=(turn, live), daemon=True)
        if live:
            watcher.start()
        # The job goes first, as the start of the conversation: the AI holds on to it better than to a "system" line.
        history = [{"role": "user", "content": self.job}, {"role": "assistant", "content": "Understood. I will do that."}]
        # NeuroClaw reads the newest 12 lines: the 2 above, and the last 5 questions with their answers.
        history += self.history[-10:]
        reply = call("/api/chat", {"message": message, "history": history, "turn": turn})["response"]
        # The app adds lines of its own under a reply ("Confidence: 40%", what it remembered). They are not the AI's words.
        reply = re.sub(r"\n*\[Grounded in \d+ related memor[\s\S]*$", "", reply)
        reply = re.sub(r"\n*Confidence: \d+%\s*$", "", reply).strip()
        if live:
            watcher.join(2)
        self.history += [{"role": "user", "content": message}, {"role": "assistant", "content": reply}]
        return reply

    @staticmethod
    def _watch(turn, live):
        try:
            with OPEN(f"{NEUROCLAW}/api/chat/live?turn={turn}") as events:
                for line in events:
                    if line.startswith(b"data: "):
                        event = json.loads(line[6:])
                        if event.get("over"):
                            return
                        live(event["text"])
        except (OSError, ValueError, KeyError, http.client.HTTPException):
            pass  # only the live view is lost: ask() still returns the whole reply


def say(ai, message):
    """Ask, and print the reply while it is written."""
    shown = ""

    def live(text):
        nonlocal shown
        if text.startswith(shown):
            print(text[len(shown):], end="", flush=True)
            shown = text

    reply = ai.ask(message, live)
    # The finished reply can differ from the live one: then it is printed again, whole.
    print(reply[len(shown):] if reply.startswith(shown) else "\n" + reply)


def main():
    ai = MyAI(NAME, JOB)
    try:
        model = call("/api/open-model")
        if model["state"] == "off":
            print("Only your own network is on, and it cannot hold a conversation yet. For real answers, start\n"
                  "NeuroClaw with Kimi (about 14 GB to download): NEUROCLAW_OPEN_MODEL=moonlight node --run dev\n", file=sys.stderr)
        elif model["state"] != "ready":
            sys.exit(f"The AI is not ready yet ({model['state']}: {model['detail']}). Try again in a while.")
        if sys.argv[1:]:
            say(ai, " ".join(sys.argv[1:]))
            return
        print(f"{ai.name} is ready. Press Enter on an empty line to stop.")
        while message := input("\nYou: ").strip():
            print(f"{ai.name}: ", end="", flush=True)
            say(ai, message)
    except NeuroClawError as err:
        sys.exit(str(err))
    except (EOFError, KeyboardInterrupt):
        print()


if __name__ == "__main__":
    main()
