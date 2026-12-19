# Run clock: how long it has run, and how much longer

Zach (Dec 19): "add time that goes into minutes and hours, days, weeks, months; add prediction of how much longer".

Every long job shows a timer that rolls up: `45s`, `3m 05s`, `2h 05m`, `3d 4h`, `2w 3d`, `4mo 2w`, `1y 3mo`,
followed by a guess of the time left: `2h 03m · ~47m left`. Hover it for the guess's range and what it is based on.

Where it shows:

- the chat page's thinking bubble, and the agent commands under it (a command running for hours rolls up too)
- the Ctrl+Alt+Space quick-ask popup
- the terminal chat (`npm run app -- --terminal`)
- the autonomy panel (the dot): the task the AI is working on by itself

How the guess works (`models && skills/core/run-clock.ts`):

1. **History.** Past runs of the same kind that already ran longer than this one has so far, weighted by how much they
   look like it (length of the ask, effort dial, how recent). The guess is the median of how much longer they went on.
2. **Pace.** When the run has done some commands, its time per command times the commands such runs usually do moves
   the guess.
3. **The rule**, with too little history: about as long again as it has run so far (between a third and three times).

On simulated run times, the history guess was off by about 1.7x to 2x on average, against 3.2x for the rule. That
was simulated data, not real runs: the guess learns from the runs on this computer, so it starts with the rule and
improves as runs are written down.

History: `<data dir>/run-clock/runs.jsonl` (the last 2000 runs). `NEUROCLAW_RUN_CLOCK=0` stops writing it.
API: `GET /api/run-clock[?kind=chat|task][&since=<ms>]`.

The popup has no browser in it: clicking the pill asks the engine (`POST /api/open-app`) to bring up the main window,
the popup window loads no page but `/pill`, opens no links, and has no right-click menu (`page_window_allows` in
`native/host/common.rs`).
