/**
 * rsi-history.mjs -- every try the AI makes at improving itself, one JSON line each, in rsi-history.jsonl beside the
 * scoreboard. The scoreboard keeps only the last 20 tries of a target and the drill history the last 50 of a skill;
 * the graph of how much better the AI is getting at improving itself (interface/rsi-progress.ts) needs them all.
 * Local and gitignored. Writing it never stops a cycle. Node built-ins only.
 */
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const MAX_BYTES = 4 * 1024 * 1024
const KEEP_LINES = 10000

/** @param ledgerPath the scoreboard or drill history this try was written to
 *  @param entry { at, kind: 'experiment' | 'drill', name, kept, exam? } */
export function recordRsiTry(ledgerPath, entry, { maxBytes = MAX_BYTES, keepLines = KEEP_LINES } = {}) {
  const file = path.join(path.dirname(ledgerPath), 'rsi-history.jsonl')
  try {
    mkdirSync(path.dirname(file), { recursive: true })
    appendFileSync(file, JSON.stringify(entry) + '\n', 'utf8')
    if (statSync(file).size > maxBytes) {
      writeFileSync(file, readFileSync(file, 'utf8').trimEnd().split('\n').slice(-keepLines).join('\n') + '\n', 'utf8')
    }
  } catch (err) {
    console.log(`[rsi] could not write ${file}: ${err?.message ?? err}`)
  }
}
