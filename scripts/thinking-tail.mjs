#!/usr/bin/env node
/**
 * thinking-tail.mjs -- the rolling thinking view in a terminal (core/thinking-stream.ts): command neurons firing and
 * the commands they issue, Bun commands, zip content before compression, Kimi's bytes through the zip translator,
 * and RSI harness stages, one dimmed line each as they happen.
 *
 *   node --run thinking                      follow the RSI harness's file (<data folder>/thinking/rsi.jsonl)
 *   node --run thinking -- --server [URL]    follow a running server's stream (GET /api/thinking/stream; default
 *                                         http://127.0.0.1:7861; NEUROCLAW_WEB_PASSWORD is sent as Basic auth)
 *   --full                                print each event's whole content, not just its first line
 *
 * `node --run chat` shows the same view inline above each reply (/thinking on|off there).
 * Node built-ins only.
 */
import { existsSync, statSync, openSync, readSync, closeSync, watchFile } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'

process.stdout.on('error', () => process.exit(0)) // the reader went away (| head)
const args = process.argv.slice(2)
const full = args.includes('--full')
const si = args.indexOf('--server')
const server = si >= 0 ? (args[si + 1] && !args[si + 1].startsWith('--') ? args[si + 1] : 'http://127.0.0.1:7861') : null
const DIM = process.stdout.isTTY ? '\x1b[2m' : '', RESET = process.stdout.isTTY ? '\x1b[0m' : ''
const ICON = { 'neuron-fire': '⚡', 'neuron-call': '🧠', command: '❯', 'zip-raw': '🗃', 'kimi-in': '→', 'kimi-out': '←', 'rsi-stage': '◆', note: '·' }

function show(e) {
  const d = new Date(e.at), two = (n) => String(n).padStart(2, '0')
  const head = `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())} ${ICON[e.kind] ?? '·'} ${String(e.kind).padEnd(11)} ${e.title}`
  const body = e.detail ? (full ? `\n${e.detail.split('\n').map((l) => `      ${l}`).join('\n')}` : `  ${(e.detail.split('\n').find((l) => l.trim()) ?? '').slice(0, 120)}`) : ''
  process.stdout.write(`${DIM}${head}${body}${RESET}\n`)
}

if (server) {
  const headers = { Accept: 'text/event-stream' }
  if (process.env.NEUROCLAW_WEB_PASSWORD) headers.Authorization = `Basic ${Buffer.from(`neuroclaw:${process.env.NEUROCLAW_WEB_PASSWORD}`).toString('base64')}`
  const res = await fetch(new URL('/api/thinking/stream', server), { headers })
  if (!res.ok || !res.body) { console.error(`the server answered ${res.status}`); process.exit(1) }
  let buf = ''
  for await (const chunk of res.body) {
    buf += Buffer.from(chunk).toString('utf8')
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2)
      for (const line of block.split('\n')) if (line.startsWith('data: ')) { try { show(JSON.parse(line.slice(6))) } catch { /* torn */ } }
    }
  }
} else {
  const root = process.env.CORONA_DATA_DIR ? path.resolve(process.env.CORONA_DATA_DIR) : path.join(homedir(), '.neuroclaw')
  const file = process.env.NEUROCLAW_THINKING_OUT || path.join(root, 'thinking', 'rsi.jsonl')
  console.log(`${DIM}following ${file} (Ctrl+C to stop)${RESET}`)
  let offset = existsSync(file) ? Math.max(0, statSync(file).size - 20_000) : 0, rest = '', skip = offset > 0
  const read = () => {
    if (!existsSync(file)) return
    const size = statSync(file).size
    if (size < offset) { offset = 0; rest = '' }
    if (size === offset) return
    const fd = openSync(file, 'r'), buf = Buffer.alloc(size - offset)
    readSync(fd, buf, 0, buf.length, offset); closeSync(fd); offset = size
    const lines = (rest + buf.toString('utf8')).split('\n'); rest = lines.pop() ?? ''
    if (skip) { lines.shift(); skip = false }
    for (const l of lines) if (l.trim()) { try { show(JSON.parse(l)) } catch { /* torn */ } }
  }
  read()
  watchFile(file, { interval: 400 }, read)
}
