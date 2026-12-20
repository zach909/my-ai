#!/usr/bin/env node
/**
 * rsi-harness.mjs -- the RSI harness: one entry point that runs the self-improvement loop end to end, stage by stage,
 * where you can watch it (owner, 2026-12-20: "I want it to be able to do RSI", "I want a full harness").
 *
 *   select -> mutate (or ask Kimi) -> sandbox (git worktree) -> train -> gate:runner (test/smoke.mjs)
 *          -> gate:exam (capability exam) -> judge -> scoreboard -> publish (push to beta, or skipped in a dry run)
 *
 * The cycle itself is self-improve.mjs's runOneCycle (the same three gates, the same scoreboard, the same sandbox);
 * this adds:
 *   - one clear log line per stage, and the same stage as an "rsi-stage" event in the thinking stream
 *     (core/thinking-stream.ts), written to <data folder>/thinking/rsi.jsonl which the server follows, so
 *     GET /thinking and the chat's rolling Thinking panel show the harness live;
 *   - every stage that runs something is a Bun command (core/bun-commands.ts): rsi/train, rsi/runner_gate,
 *     rsi/exam_gate, rsi/kimi_propose -- the default runtime's command log;
 *   - --agent kimi: Kimi proposes the hyperparameters, with bytes in and out through the zip-loop translator
 *     (scripts/rsi-kimi.mjs); its bytes show in the thinking view as kimi-in / kimi-out;
 *   - a dry run (the default here): everything runs and is recorded, nothing is pushed or broadcast.
 *
 * Usage:
 *   node scripts/rsi-harness.mjs --once                 one cycle, dry run, ES mutation
 *   node scripts/rsi-harness.mjs --once --agent kimi    one cycle, Kimi proposes (stub Kimi if Moonlight is absent)
 *   node scripts/rsi-harness.mjs                        loop forever (NEUROCLAW_SELF_IMPROVE_INTERVAL_MS apart)
 *   node scripts/rsi-harness.mjs --push                 allow the reward push to NEUROCLAW_SELF_IMPROVE_TARGET_BRANCH
 *                                                       (beta by default; main/master are always refused)
 *   --cycles N  --interval MS  --scoreboard FILE  --target SCRIPT  --json
 *   bun scripts/rsi-harness.mjs ...                     the same on Bun (core modules from the TS source)
 *
 * Kill switch: NEUROCLAW_SELF_IMPROVE=0 -- the harness exits before doing anything, and a running loop stops before
 * its next cycle. `npm run RSI` runs this harness (scripts/server.mjs) with pushing on, as before.
 *
 * Node built-ins and this repository's own modules only.
 */
import { existsSync, realpathSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isBun = typeof globalThis.Bun !== 'undefined'
const CORE = isBun ? path.join(ROOT, 'models && skills', 'core') : path.join(ROOT, 'dist', 'models && skills', 'core')
export const loadCore = (name) => import(new URL(`file://${path.join(CORE, name + (isBun ? '.ts' : '.js'))}`).href)

export function parseArgs(argv) {
  const o = { once: false, cycles: Infinity, dryRun: true, agent: process.env.NEUROCLAW_RSI_AGENT || 'es', interval: null, scoreboard: null, target: null, json: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i]
    if (a === '--once') { o.once = true; o.cycles = 1 }
    else if (a === '--cycles') o.cycles = Math.max(1, Number(next()) || 1)
    else if (a === '--dry-run') o.dryRun = true
    else if (a === '--push') o.dryRun = false
    else if (a === '--agent') o.agent = next()
    else if (a.startsWith('--agent=')) o.agent = a.slice(8)
    else if (a === '--interval') o.interval = Number(next())
    else if (a === '--scoreboard') o.scoreboard = path.resolve(next())
    else if (a === '--target') o.target = next()
    else if (a === '--json') o.json = true
  }
  if (!['es', 'kimi'].includes(o.agent)) throw new Error(`unknown --agent ${o.agent} (es or kimi)`)
  return o
}

const dataRoot = () => (process.env.CORONA_DATA_DIR ? path.resolve(process.env.CORONA_DATA_DIR) : path.join(homedir(), '.neuroclaw'))

/** Short, readable one-liners per stage for the terminal. */
function describe(stage, info) {
  const j = (x) => JSON.stringify(x)
  switch (stage) {
    case 'select': return info.error ? `no target can train here: ${j(info.missing)}` : `target ${info.target} (best score ${Number(info.bestScore).toFixed(4)}; pool ${info.pool.length})`
    case 'mutate': return info.note ? info.note : `candidate ${j(info.candidate)} by ${info.by}`
    case 'sandbox': return info.note
    case 'train': return info.done ? `trained: ${info.ok ? 'ok' : `failed: ${String(info.error).slice(-300)}`} (${info.ms} ms)` : `training ${info.target} in ${info.worktree}`
    case 'gate:runner': return info.done ? (info.ok ? `runner gate passed (${info.passed} smoke tests, ${info.ms} ms)` : `runner gate FAILED: ${info.reason} (${info.ms} ms)`) : info.note
    case 'gate:exam': return info.done ? `exam score ${Number(info.examScore).toFixed(4)} vs threshold ${info.threshold}${info.error ? ` (${String(info.error).slice(-200)})` : ''} (${info.ms} ms)` : info.note
    case 'judge': return info.rewarded ? `REWARDED: ${Number(info.score).toFixed(4)} > ${Number(info.baseline).toFixed(4)}, runner ok, exam passed` : `punished: ${info.reason}`
    case 'scoreboard': return `recorded in ${info.path}${info.newBest ? ' (new best)' : ''}`
    case 'publish': return info.skipped ? info.note : info.ok ? `pushed to ${info.branch}` : `push to ${info.branch} failed: ${String(info.error ?? '').slice(-200)}`
    default: return j(info)
  }
}

export async function runHarness(opts, { deps, rand } = {}) {
  if (process.env.NEUROCLAW_SELF_IMPROVE === '0') {
    console.log('[rsi] disabled via NEUROCLAW_SELF_IMPROVE=0 -- exiting.')
    return []
  }
  if (!isBun && !existsSync(path.join(CORE, 'thinking-stream.js'))) {
    console.log('[rsi] building the backend first (dist/ is missing)...')
    const b = spawnSync('node', ['scripts/build-backend.mjs'], { cwd: ROOT, stdio: 'inherit' })
    if (b.status !== 0) throw new Error('backend build failed')
  }
  if (opts.dryRun) process.env.NEUROCLAW_SELF_IMPROVE_PUSH = '0'
  // The thinking stream mirrors to the file the server follows. Set before any core module is loaded.
  const { defaultThinkingFile } = await loadCore('thinking-stream')
  process.env.NEUROCLAW_THINKING_OUT ||= defaultThinkingFile(dataRoot())
  const { sharedThinking } = await loadCore('thinking-stream')
  const thinking = sharedThinking()
  const { sharedBunCommands } = await loadCore('bun-commands')
  const si = await import('./self-improve.mjs')
  const { TARGETS, availableTargets, unavailableTargets } = await import('./self-improve-targets.mjs')

  const say = (stage, text) => console.log(`[rsi] ${stage.padEnd(11)} ${text}`)
  const unavailable = unavailableTargets(si.ROOT, existsSync)
  for (const u of unavailable) say('targets', `left out (cannot train here, missing ${u.missing.join(', ')}): ${u.script}`)
  let targets = availableTargets(si.ROOT, existsSync)
  if (opts.target) targets = TARGETS.filter((t) => t.script === opts.target || t.script.endsWith(`/${opts.target}`))
  if (!targets.length) say('targets', 'no target left to run')

  // The stages that run something are Bun commands too (the default runtime's command log).
  const cmds = sharedBunCommands()
  const wrapped = {
    sandbox: deps?.sandbox,
    train: (wt, script, hp) => { const id = cmds.begin({ plugin: 'rsi', command: 'train', input: { script, ...hp } }); const t = Date.now(); const r = (deps?.train ?? si.__internals.runTargetInSandbox)(wt, script, hp); cmds.record({ id, plugin: 'rsi', command: 'train', input: { script }, output: r.ok ? r.summary : r.error, ok: r.ok, ms: Date.now() - t }); return r },
    runnerGate: (wt) => { const id = cmds.begin({ plugin: 'rsi', command: 'runner_gate', input: 'node test/smoke.mjs' }); const t = Date.now(); const r = (deps?.runnerGate ?? si.__internals.runnerPassesSmoke)(wt); cmds.record({ id, plugin: 'rsi', command: 'runner_gate', input: 'node test/smoke.mjs', output: r, ok: r.ok, ms: Date.now() - t }); return r },
    examGate: (wt) => { const id = cmds.begin({ plugin: 'rsi', command: 'exam_gate', input: 'node extension-builder/build-capability-exam-network.mjs' }); const t = Date.now(); const r = (deps?.examGate ?? si.__internals.runCapabilityExamGate)(wt); cmds.record({ id, plugin: 'rsi', command: 'exam_gate', input: 'capability exam', output: r, ok: r.ok, ms: Date.now() - t }); return r },
  }
  if (!wrapped.sandbox) delete wrapped.sandbox

  let agent = null
  if (opts.agent === 'kimi') {
    const { openKimiAgent } = await import('./rsi-kimi.mjs')
    agent = await openKimiAgent({ load: loadCore, dataRoot: dataRoot(), log: (t) => say('agent', t) })
    thinking.emit({ kind: 'rsi-stage', source: 'rsi-harness', title: `agent: Kimi (${agent.kind}) proposes hyperparameters through the zip loop`, data: { stage: 'agent', kind: agent.kind, dir: agent.dir } })
  }

  const intervalMs = opts.interval ?? (Number(process.env.NEUROCLAW_SELF_IMPROVE_INTERVAL_MS) || 30 * 60 * 1000)
  say('start', `${opts.dryRun ? 'DRY RUN (nothing pushed)' : `push on (to ${si.TARGET_BRANCH}; main/master refused)`}, agent ${opts.agent}${agent ? ` (${agent.kind})` : ''}, ${Number.isFinite(opts.cycles) ? `${opts.cycles} cycle(s)` : `every ${Math.round(intervalMs / 1000)} s`}`)
  const results = []
  try {
    for (let n = 1; n <= opts.cycles; n++) {
      if (process.env.NEUROCLAW_SELF_IMPROVE === '0') { say('stop', 'NEUROCLAW_SELF_IMPROVE=0 -- stopping'); break }
      const t0 = Date.now()
      thinking.emit({ kind: 'rsi-stage', source: 'rsi-harness', title: `cycle ${n} starts`, data: { stage: 'cycle', n } })
      let result
      try {
        result = await si.runOneCycle({
          ...(opts.scoreboard ? { scoreboardPath: opts.scoreboard } : {}),
          ...(rand ? { rand } : {}),
          push: !opts.dryRun,
          targets,
          deps: wrapped,
          propose: agent ? (ctx) => agent.propose(ctx) : null,
          onStage: (stage, info) => {
            const text = describe(stage, info)
            say(stage, text)
            thinking.emit({ kind: 'rsi-stage', source: 'rsi-harness', title: `${stage}: ${text}`, detail: info.summary ? JSON.stringify(info.summary, null, 2) : undefined, data: { stage, cycle: n, ...(info.done !== undefined ? { done: info.done } : {}), ...(info.ok === false ? { ok: false, state: 'failed' } : {}) } })
          },
        })
      } catch (err) {
        result = { rewarded: false, reason: `cycle threw: ${err?.message ?? err}` }
        say('error', result.reason)
      }
      result.cycle = n
      result.ms = Date.now() - t0
      results.push(result)
      const done = result.target ? `${result.rewarded ? 'rewarded' : 'punished'} (${result.reason ?? 'improved'})` : result.reason
      say('cycle', `${n} finished in ${Math.round(result.ms / 1000)} s: ${done}`)
      thinking.emit({ kind: 'rsi-stage', source: 'rsi-harness', title: `cycle ${n} finished: ${done}`, data: { stage: 'cycle-done', n, rewarded: !!result.rewarded } })
      if (n < opts.cycles) await new Promise((r) => setTimeout(r, intervalMs))
    }
  } finally {
    agent?.close()
  }
  if (opts.json) console.log(JSON.stringify(results, null, 2))
  return results
}

function isEntryPoint() {
  try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)) } catch { return false }
}

if (isEntryPoint()) {
  const opts = parseArgs(process.argv.slice(2))
  runHarness(opts).then(() => process.exit(0), (err) => { console.error('[rsi] failed:', err); process.exit(1) })
}
