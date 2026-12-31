/**
 * Which runtime carries the AI's work: Bun commands (the default) or the Zip Loop (behind a flag).
 *
 * Owner, 2026-12-12: moving from the zip loop to Bun (text and commands). Owner, 2026-12-18: "Bun commands replace
 * zip loop, zip go to flag".
 *
 * Bun commands (default). Everything the AI reads and does is plain text in the Bun process: the prompt, the
 * prompting skills, the dials (neurons, effort, questions) and the notes go to the open model as text (llm.js
 * openModelReply), and what it does is a command Bun runs: an agent-harness tool call, a Kimi document command
 * (@goto/@write/...), a plugin. Each command it ran is written down as text in the Bun command log
 * (bun-commands.ts). Nothing is packed into a gzip archive and nothing is streamed into the mesh bit by bit, so no
 * message waits on (or competes with) the mesh's one-settle-per-bit doorway, which measured about 1.2 s per input
 * byte. Kimi gets its own pieces directly instead of through its zip translator (the same answers). The mesh still
 * runs on every message (UnifiedBrain's pass in llm.generate), freezing and thawing a conversation's neurons still
 * works, and every explicit Zip Loop tool (POST /api/zip-loop/run and /file, Prompt Memory, scripts/zip-kimi.mjs,
 * zip-live) still works when called. While the open model is not ready (or is turned off) the mesh writes the reply,
 * and it reads and writes the same command code (mesh-code.ts; owner, 2026-12-30: "All communications must come in or
 * out from the bun code loop").
 *
 * Zip Loop (NEUROCLAW_ZIP_LOOP=on together with NEUROCLAW_ONLY_BUN_LOOP=off). Everything as it was before: every message, skill instruction, correction and
 * tool result is packed into an archive and fed through the mesh's two bit neurons in the background; continuous
 * learning predicts the next message through the doorway; old conversations are primed with a replay through it;
 * tool calls go into the archive's plugins/ folder (tool-zip.ts), and Kimi hears and answers bytes through its
 * zip translator (zip-translator.ts).
 *
 * Node built-ins only.
 */

export type Runtime = "bun" | "zip";

const ON = /^(1|on|true|yes|zip)$/i;

/**
 * May the switches that go around Bun command code work: the Zip Loop, plain text, Kimi's always-think? Only with
 * NEUROCLAW_ONLY_BUN_LOOP=off. Owner, 2026-12-31: only in Bun loops, "stop everything else". So by default they do nothing.
 */
export const otherWaysOpen = (env: NodeJS.ProcessEnv = process.env): boolean => /^(0|off|false|no)$/i.test((env.NEUROCLAW_ONLY_BUN_LOOP ?? "").trim());

/**
 * NEUROCLAW_ONLY_BUN_LOOP=on also closes every way into and out of the AI that is not Bun command code, also the ones that
 * make it worse (docs/BUN_LOOP.md lists them), such as Kimi's word table. Not the default.
 */
export const onlyBunLoop = (env: NodeJS.ProcessEnv = process.env): boolean => /^(1|on|true|yes)$/i.test((env.NEUROCLAW_ONLY_BUN_LOOP ?? "").trim());

/** True only with NEUROCLAW_ONLY_BUN_LOOP=off and NEUROCLAW_ZIP_LOOP=on (or 1/true/yes/zip) or NEUROCLAW_RUNTIME=zip. */
export function zipLoopOn(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!otherWaysOpen(env)) return false;
  if (ON.test((env.NEUROCLAW_ZIP_LOOP ?? "").trim())) return true;
  return /^zip(-loop)?$/i.test((env.NEUROCLAW_RUNTIME ?? "").trim());
}

/** The runtime this process uses: "bun" unless the Zip Loop flag is on. */
export function runtime(env: NodeJS.ProcessEnv = process.env): Runtime {
  return zipLoopOn(env) ? "zip" : "bun";
}

/** One line for status displays. */
export function runtimeLabel(env: NodeJS.ProcessEnv = process.env): string {
  return zipLoopOn(env) ? "Zip Loop" : "Bun commands";
}
