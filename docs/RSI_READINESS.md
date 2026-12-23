# RSI readiness

How to run the self-improvement loop (RSI), what it checks, how to watch it think, and where it stands today.
The design is in [wiki/Self-Improvement.md](../wiki/Self-Improvement.md) and
[docs/SELF_IMPROVEMENT_IMPLEMENTATION_PLAN.md](SELF_IMPROVEMENT_IMPLEMENTATION_PLAN.md); this page is the checklist.

## Run it

| What | Command |
|---|---|
| One cycle, dry run (nothing pushed), the ES mutation proposes | `bun run rsi:once` (`node scripts/rsi-harness.mjs --once`) |
| One cycle, Kimi proposes through the zip loop | `node scripts/rsi-harness.mjs --once --agent kimi` |
| The same on Bun (core modules from the TypeScript source) | `bun scripts/rsi-harness.mjs --once --agent kimi` |
| The loop forever, dry run | `bun run rsi:harness` |
| Everything (backend, RSI harness with pushing to `beta`, the other agents) | `bun run RSI` |
| `bun run RSI` without pushing anything | `NEUROCLAW_SELF_IMPROVE_PUSH=0 bun run RSI` |
| Short interval while testing | `NEUROCLAW_SELF_IMPROVE_INTERVAL_MS=60000` |
| Kill switch | `NEUROCLAW_SELF_IMPROVE=0` (the harness exits; a running loop stops before its next cycle) |

Other switches: `--cycles N`, `--interval MS`, `--scoreboard FILE` (default
`extension-builder/self-improvement-scoreboard.json`), `--target SCRIPT`, `--json`, `--push`.
`NEUROCLAW_SMOKE_TIMEOUT_MS` (default 60 min) is how long the runner gate may take;
`NEUROCLAW_EXAM_PASS_THRESHOLD` (default 0.15) is the exam bar. `NEUROCLAW_RSI_AGENT=kimi` makes `bun run RSI` use Kimi.
`NEUROCLAW_HIVE_THINK_MS` (default 6 s) and `NEUROCLAW_COLLABORATE_TIMEOUT_MS` (default 3 min) bound `collaborate()`:
each hive member's thought, and the whole discussion plus vote (see "Smoke gate" below).

## One cycle, stage by stage

Each stage prints one `[rsi] <stage>` line and is also an `rsi-stage` event in the thinking stream.

1. **select** a target from the whitelist (`scripts/self-improve-targets.mjs`) that can actually train here.
2. **mutate**: the ES mutation of the best hyperparameters so far, or with `--agent kimi` Kimi's proposal (clamped to
   the same bounds). If Kimi's answer has no readable `epochs=`/`learningRate=`/`tolerance=`, the harness says so and
   uses the mutation. Nothing is guessed for it.
3. **sandbox**: a throwaway `git worktree` of `HEAD` with its own backend build. The live checkout is never touched.
   Commit (or stash) your changes first: the sandbox only sees committed code.
4. **train** the target in the sandbox (a Bun command: `rsi/train`).
5. **gate:runner**: `test/smoke.mjs` in the sandbox must report `N passed, 0 failed` (`rsi/runner_gate`).
6. **gate:exam**: a fresh, randomly generated capability exam at or above the threshold (`rsi/exam_gate`).
7. **judge**: rewarded only if the score strictly beats the best AND both gates pass.
8. **scoreboard**: every attempt, rewarded or not, is written to the scoreboard history.
9. **publish**: a reward is pushed to `beta` (`NEUROCLAW_SELF_IMPROVE_TARGET_BRANCH`) and broadcast to configured
   peers. Dry run: skipped. `main` and `master` are always refused.
   Every pull request that merges into `main` is merged into `beta` too (`.github/workflows/beta-from-main.yml`), so
   `beta` is always `main` plus what RSI added. A merge conflict fails that run and leaves `beta` as it was.

## Watch it think

The thinking stream (`models && skills/core/thinking-stream.ts`) is fed by the code that does the work, at the moment
it does it:

- `neuron-fire`: a command (tool) neuron crossed its firing line (`tool-neurons.ts`), with its energy and the line;
- `neuron-call`: the command that neuron's tool ran, with its arguments and result;
- `command`: a Bun command started or finished (`bun-commands.ts`), the harness's stages included;
- `zip-raw`: a zip archive's files (`zip-halt.ts` packZip) or a Zip I/O chunk (`zip-io.ts`, `zip-io-loop.ts`) as it is
  **before** it is gzipped;
- `kimi-in` / `kimi-out`: the bytes going into Kimi through the zip-loop translator and the bytes it writes back
  (`zip-translator.ts`);
- `rsi-stage`: the harness's stages.

Sources that fire many times a second (the Zip I/O ring, a neuron hovering at its line) are shown at most once per
2 s each, with the real count of the ones not shown. Secrets are redacted. `NEUROCLAW_THINKING=off` turns it off.

Where to see it:

- **In a chat turn**: the Thinking panel under the thinking bubble on the home chat (`/`) rolls in as the AI works.
  Click its header to fold it; it remembers.
- **Full page**: `http://127.0.0.1:7861/thinking` (owner or admin). The RSI harness writes its events to
  `<data folder>/thinking/rsi.jsonl` and the server follows that file, so harness cycles show there live.
- **Terminal chat**: `bun run chat` prints the steps dimmed above each reply (`/thinking on|off`, or
  `NEUROCLAW_THINKING_VIEW=off`).
- **Terminal, anything**: `bun run thinking` follows the harness's file; `bun run thinking --server` follows a
  running server's stream; `--full` prints whole contents.
- **API**: `GET /api/thinking/events?since=<seq>` (JSON) and `GET /api/thinking/stream` (Server-Sent Events).
  (`GET /api/thinking` is unchanged: the top bar's "is it thinking" check.)

## Kimi in the harness

`scripts/rsi-kimi.mjs`. The prompt is written as a Kimi chat and goes in as bytes through the zip-loop translator
(`openZipKimi`: the memory translator, or the small translator networks with `NEUROCLAW_ZIP_TRANSLATOR_NET=on`);
the answer comes back as bytes. The proposal is the Bun command `rsi/kimi_propose`.

- It uses Moonlight 16B-A3B when it is already on this machine (`<data folder>/open-models/moonlight-16b` with
  `CONVERTED.txt`, or `NEUROCLAW_RSI_KIMI_MODEL=<folder>`). The harness never downloads it (local only): get it with
  `bun scripts/open-model.mjs get`.
- Without it, a **tiny stub Kimi** is built locally (`<data folder>/rsi/kimi-stub`): the same random-weight
  DeepSeek-V3-shaped model `test/platform/small-kimi.test.mjs` uses, converted by this repo's converter. It proves the
  wiring (bytes in and out, the command, the thinking view); its words are noise, so its proposals are unreadable and
  the cycle falls back to the mutation, and says so.

## Safety checklist

- [x] Training and both gates run only in a throwaway git worktree; the live checkout is never written by a cycle
      (except the scoreboard file, which is the record).
- [x] `NEUROCLAW_SELF_IMPROVE=0` kill switch: harness exits at start and stops a loop before the next cycle.
- [x] Never pushes to `main`/`master` (`PROTECTED_BRANCHES` in `scripts/self-improve.mjs`); rewards go to `beta`.
- [x] Dry run by default for `rsi-harness.mjs`; `NEUROCLAW_SELF_IMPROVE_PUSH=0` for `bun run RSI`.
- [x] All three gates unchanged in strength: strict improvement, every smoke test passes, exam >= 0.15.
- [x] Kimi is local only: no download, no network, no API. Its proposals are clamped and still face every gate.
- [x] No third-party code added (`bun run check:third-party`: no new findings; `bun run check:no-browser` passes).
- [x] `skill-agent.mjs` and `skill-drill-agent.mjs` (also started by `bun run RSI`) refuse `main`/`master` the same way
      (`isProtectedBranch` in `scripts/git-worktree-utils.mjs`, tested in `test/platform/rsi-push-guard.test.mjs`):
      `NEUROCLAW_SELF_IMPROVE_BRANCH` defaults to `beta`, a protected branch turns the cycle into a dry run, the skill
      agent's store publish gets the same check, and both honour `NEUROCLAW_SELF_IMPROVE_PUSH=0`.

## Status (2026-12-20)

See the pull request that added this page for the measured run. In short:

- `npm install`, the backend build and `bun run RSI` start cleanly.
- A full cycle completes end to end (select, mutate/Kimi, sandbox, train, both gates, judge, scoreboard, publish
  skipped in a dry run).
- **Blocker: the capability exam.** `build-capability-exam-network.mjs` (v2) still scores 0 on the held-out exam, so
  every candidate is punished by the exam gate. The gate is left as it is; the loop's job is to search for a setting
  that converges.
- **Blocker: four of five targets cannot train.** `build-physics-chemistry-network.mjs`, `train-coding-skills.mjs`,
  `build-main-network.mjs` and `build-self-knowledge-network.mjs` train through `extension-builder/pytorch_trainer.py`
  (python3 + torch), which is no longer in the repo and is not allowed back (no torch). The loop leaves them out
  instead of scoring them a fake 0 (and `train-coding-skills.mjs` would hang for its full 10-minute timeout). They
  come back on their own once a trainer in this repo's own code exists at that path or the scripts move to the JS
  trainer.
- **Slow runner gate.** The smoke suite takes far longer than the 5 minutes the gate used to allow (most of an hour on
  a loaded 2-core machine), so the gate always read "runner broken". The limit is now 60 minutes and configurable; the
  gate still requires every test to pass.
