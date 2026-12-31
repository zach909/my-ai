#!/usr/bin/env node
/**
 * server.mjs — `node --run RSI` (recursive self-improvement; `node --run rsi`
 * and the old name `node --run server` run the same thing): builds and starts the production
 * backend, prints a read-only startup resource diagnostic and an
 * automatic update check, and launches six autonomous agents alongside
 * it: the self-improvement loop (scripts/self-improve.mjs, tunes
 * existing skills' hyperparameters), the skill-creation agent
 * (scripts/skill-agent.mjs -- "a separate AI... working on skills":
 * researches new topics, writes them up, and trains genuinely new
 * skills from scratch, publishing five things per skill -- see that
 * file's own doc comment), the conversation-learning agent
 * (scripts/conversation-learning-agent.mjs -- "it learns by talking to
 * you": trains on real local usage, strictly local, never published),
 * the autonomous-learning agent (scripts/autonomous-learning-agent.mjs --
 * extracts domain-specific patterns from conversations and creates
 * published net-skills for reasoning, chip-design, physics, ai-coding),
 * the skill-drill agent (scripts/skill-drill-agent.mjs -- constantly
 * re-drills published skills with fresh problems, judges whether they
 * genuinely improve, and pushes real improvements), and the peer-sync
 * listener (scripts/peer-sync.mjs). All child processes get the
 * CPU/memory-aware tuning from process-tuning.mjs so these cycles run as
 * fast as this machine's real resources allow.
 *
 * Mirrors scripts/dev.mjs's structure (build once, spawn, tear down
 * together on exit) but for the production entry point instead of the
 * Vite dev server, plus the autonomous pieces dev.mjs doesn't need.
 */

import { runQuietlyIfAsked } from './quiet.mjs';
import { takeHardwareFlag } from './hardware-flag.mjs';
import { spawn } from 'node:child_process'
import { printDiagnostics } from './system-diagnostics.mjs'
import { tunedEnv } from './process-tuning.mjs'
import { DEFAULT_PEER_PORT } from './peer-sync.mjs'
import { spawnAwait } from './spawn-utils.mjs'
// --quiet: run in the background with no terminal (scripts/quiet.mjs); --stop stops it.
takeHardwareFlag(); // --hardware=cpu=6,gpu=off: what of this computer the AI may use
await runQuietlyIfAsked({ name: 'RSI', self: import.meta.url });

const ROOT = process.cwd()
const PORT = Number(process.env.PORT) || 7861

console.log('[RSI] read-only startup diagnostics...')
printDiagnostics()

// Startup-time optimization: the update check (a network call, up to a
// 15s git-fetch timeout -- real motivation: this session watched a bad
// merge from another automated agent break `node --run server` on `main`,
// and the user's own checkout stayed broken until they pulled the fix,
// so knowing "you're behind origin" the moment the server starts beats
// finding out from a crash) and the backend build (a pure CPU-bound tsc
// compile) don't depend on each other at all -- running them
// concurrently removes that dead time from every single `npm run
// server`, not just a slow-network edge case. The update check itself
// stays read-only-by-default and never blocks startup on failure
// (offline/no-upstream degrades to a one-line notice) -- see its own
// doc comment in update-check.mjs.
console.log('[RSI] checking for updates and building backend...')
const [, buildCode] = await Promise.all([
  spawnAwait('node', ['scripts/update-check.mjs'], { cwd: ROOT }),
  spawnAwait('node', ['scripts/build-backend.mjs'], { cwd: ROOT }),
])
if (buildCode !== 0) {
  console.error(`[RSI] backend build failed (exit ${buildCode})`)
  process.exit(buildCode)
}

const childEnv = tunedEnv()

console.log(`[RSI] starting backend on port ${PORT}...`)
const backend = spawn('node', ['dist/interface/main.js', 'web', String(PORT)], {
  cwd: ROOT,
  stdio: 'inherit',
  env: childEnv,
})

const children = [backend]

if (process.env.NEUROCLAW_SELF_IMPROVE !== '0') {
  // The RSI harness (scripts/rsi-harness.mjs) runs self-improve.mjs's cycle stage by stage and streams each stage to
  // the thinking view (GET /thinking). Pushing stays on here, as before (to beta; main/master are always refused);
  // NEUROCLAW_SELF_IMPROVE_PUSH=0 makes it a dry run. NEUROCLAW_RSI_AGENT=kimi lets Kimi propose the hyperparameters
  // through the zip loop (scripts/rsi-kimi.mjs).
  const dry = /^(0|off|false|no)$/i.test((process.env.NEUROCLAW_SELF_IMPROVE_PUSH ?? '').trim())
  console.log(`[RSI] starting the RSI harness (self-improvement loop${dry ? ', dry run: nothing is pushed' : ''})... watch it at http://127.0.0.1:${PORT}/thinking`)
  const improver = spawn('node', ['scripts/rsi-harness.mjs', ...(dry ? ['--dry-run'] : ['--push'])], { cwd: ROOT, stdio: 'inherit', env: childEnv })
  children.push(improver)
} else {
  console.log('[RSI] self-improvement loop disabled (NEUROCLAW_SELF_IMPROVE=0)')
}

if (process.env.NEUROCLAW_SKILL_AGENT !== '0') {
  console.log('[RSI] starting autonomous skill-creation agent (research -> wiki -> skill)...')
  const skillAgent = spawn('node', ['scripts/skill-agent.mjs'], { cwd: ROOT, stdio: 'inherit', env: childEnv })
  children.push(skillAgent)
} else {
  console.log('[RSI] skill-creation agent disabled (NEUROCLAW_SKILL_AGENT=0)')
}

if (process.env.NEUROCLAW_CONVERSATION_LEARNING !== '0') {
  console.log('[RSI] starting conversation-learning agent (local only, never published)...')
  const conversationLearner = spawn('node', ['scripts/conversation-learning-agent.mjs'], { cwd: ROOT, stdio: 'inherit', env: childEnv })
  children.push(conversationLearner)
} else {
  console.log('[RSI] conversation-learning agent disabled (NEUROCLAW_CONVERSATION_LEARNING=0)')
}

if (process.env.NEUROCLAW_AUTONOMOUS_LEARNING !== '0') {
  console.log('[RSI] starting autonomous-learning agent (extracts domain learnings -> publishes net-skills)...')
  const autonomousLearner = spawn('node', ['scripts/autonomous-learning-agent.mjs'], { cwd: ROOT, stdio: 'inherit', env: childEnv })
  children.push(autonomousLearner)
} else {
  console.log('[RSI] autonomous-learning agent disabled (NEUROCLAW_AUTONOMOUS_LEARNING=0)')
}

if (process.env.NEUROCLAW_SKILL_DRILLS !== '0') {
  console.log('[RSI] starting skill-drill agent (constantly re-drills published skills, judges + graphs the result)...')
  const drillAgent = spawn('node', ['scripts/skill-drill-agent.mjs'], { cwd: ROOT, stdio: 'inherit', env: childEnv })
  children.push(drillAgent)
} else {
  console.log('[RSI] skill-drill agent disabled (NEUROCLAW_SKILL_DRILLS=0)')
}

// The sixth agent, and the only one whose job is to stop things getting worse
// rather than to make the system do more. It checks for the specific kinds of
// rot this codebase reliably produces -- code with no call path, test files
// accumulating where the running system loads them, the repository containing
// itself, a memory store that can no longer accept anything new -- against a
// baseline that only ever moves in the improving direction, so a regression
// stays visible until it is fixed instead of quietly becoming the new normal.
//
// It deletes known test leftovers and nothing else. It does not edit code or
// revert commits: an autonomous process that rewrites the program while nobody
// is watching is a far worse failure than one that files an accurate complaint.
if (process.env.CORONA_OPTIMIZE_AGENT !== '0') {
  console.log('[RSI] starting optimization agent (watches for regressions, cleans test leftovers)...')
  const optimizer = spawn('node', ['scripts/optimize-agent.mjs'], { cwd: ROOT, stdio: 'inherit', env: childEnv })
  children.push(optimizer)
} else {
  console.log('[RSI] optimization agent disabled (CORONA_OPTIMIZE_AGENT=0)')
}

if (process.env.NEUROCLAW_PEER_SYNC !== '0') {
  const peerPort = Number(process.env.NEUROCLAW_PEER_PORT) || DEFAULT_PEER_PORT
  console.log(`[RSI] starting peer-sync listener on port ${peerPort}...`)
  const peers = spawn('node', ['scripts/peer-sync-server.mjs'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...childEnv, NEUROCLAW_PEER_PORT: String(peerPort) },
  })
  children.push(peers)
} else {
  console.log('[RSI] peer-sync listener disabled (NEUROCLAW_PEER_SYNC=0)')
}

function shutdown() {
  console.log('[RSI] shutting down...')
  for (const child of children) child.kill()
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
backend.on('exit', (code) => {
  console.error(`[RSI] backend exited with code ${code}`)
  for (const child of children) if (child !== backend) child.kill()
  process.exit(code ?? 0)
})
