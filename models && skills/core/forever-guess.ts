/**
 * The forever guesser: before the AI runs a shell command, guess whether it will end by itself or keep running until
 * something stops it (a server, a watcher, `tail -f`, an endless loop, an editor waiting for a person). A command
 * guessed to run forever is started in the background and the AI is told so, and keeps going with its work instead
 * of waiting on something that never ends (interface/workbench/forever-jobs.ts, plugins/terminal.ts).
 *
 * Whether any program ends is not decidable in general (the halting problem), so this is a guess, not a proof. It has
 * three parts, used in this order:
 *
 *   1. Rules     what is plainly known: dev servers, watch flags, follows, `while true`, `ping` without `-c`, and what
 *                bounds a command (`timeout 10`, `| head`, `-c 3`, `--help`, `build`, `--quiet` on NeuroClaw's own run
 *                commands). A sure rule decides.
 *   2. History   the real runs on this machine (runs.jsonl under the data folder): a command that ran forever twice
 *                before is guessed to again, whatever the rules say.
 *   3. The net   a small network (byte trigrams of the command, one hidden layer of 16) trained on FOREVER_SEED plus
 *                every real run. It decides what the rules do not know (`node bot.js`, `./run.sh`, `python worker.py`).
 *
 * And it learns: every run's real outcome (ended by itself, still running when handed to the background, or stopped
 * at the time limit) is written to runs.jsonl and the net is retrained from it on the next guess.
 *
 * Off by default: NEUROCLAW_FOREVER_GUESS=on switches it on (the owner's rule: only validated wins become default).
 *
 * Node built-ins and this repository's own modules only.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { dataRoot } from "../../interface/platform/app-paths.js";
import { aiSkillOn } from "./ai-skill-switch.js";
import { FOREVER_SEED } from "./forever-guess-data.js";

export function foreverGuessOn(): boolean {
  return /^(1|on|true|yes)$/i.test(process.env.NEUROCLAW_FOREVER_GUESS ?? "");
}

export type GuessSource = "rule" | "history" | "net";
export interface ForeverGuess {
  forever: boolean;
  /** How likely it runs forever, 0 to 1. */
  p: number;
  source: GuessSource;
  /** In plain words, for the AI. */
  why: string;
}

export type RunOutcome = "finished" | "forever";
export interface RunRecord { cmd: string; key: string; outcome: RunOutcome; ms: number; guessed?: boolean; source?: GuessSource; how?: string; at: number }

// ── 1. rules ──

interface Rule { re: RegExp; forever: boolean; why: string }

/** Rules on one simple command (no `;`, `&&`, `|`). Checked in order; the first that matches decides. Finishing rules come first. */
const RULES: Rule[] = [
  // what bounds or ends a command
  { re: /^(timeout|gtimeout)\s+(-\S+\s+)*\d/, forever: false, why: "timeout limits how long it runs" },
  { re: /(^|\s)(--version|--help|-h|-v|-V)(\s|$)/, forever: false, why: "it only prints its version or help" },
  { re: /^(npm|pnpm|yarn|bun)\s+(run\s+)?[\w:.-]+.*\s--(quiet|stop)(\s|$)/, forever: false, why: "--quiet/--stop hands NeuroClaw's run command to the background and returns" },
  { re: /^ping6?\b.*\s-[a-z]*[cw]\s*\d/, forever: false, why: "ping with a count stops" },
  { re: /^(top|htop)\b.*\s-[a-z]*n\s*\d/, forever: false, why: "a set number of rounds" },
  { re: /^(vmstat|iostat|mpstat|sar)\s+\d+\s+\d+/, forever: false, why: "a set number of rounds" },
  { re: /^sleep\s+(\d+(\.\d+)?)(s)?$/, forever: false, why: "a short sleep" },
  { re: /^(npx\s+)?(vite|next|nuxt|ng|astro|hugo|mkdocs|gatsby|parcel|webpack)\s+(build|export|generate)\b/, forever: false, why: "a build ends" },
  { re: /^(npx\s+)?vitest\s+(run\b|.*--run\b)/, forever: false, why: "vitest run runs once" },
  { re: /^docker(-compose|\s+compose)\s+up\b.*(\s-d\b|\s--detach\b)/, forever: false, why: "detached, it returns" },
  { re: /^docker\s+run\b.*(\s-d\b|\s--detach\b)/, forever: false, why: "detached, it returns" },
  { re: /^docker\s+run\b.*\s--rm\b/, forever: false, why: "a throwaway container usually runs one job" },
  { re: /^karma\s+start\b.*--single-run/, forever: false, why: "a single run" },

  // servers
  { re: /^(npm|pnpm|yarn|bun)\s+(run\s+)?(dev|start|serve|server|preview|watch|storybook|app|launch|develop)(:[\w-]+)?(\s|$)/, forever: true, why: "a dev server or watcher script" },
  { re: /^(npx\s+)?(vite)(\s+(dev|serve|preview))?(\s+--?[\w-]+(=\S+)?|\s+\d+)*$/, forever: true, why: "vite serves until stopped" },
  { re: /^(npx\s+)?(next|nuxt|astro|remix)\s+(dev|start)\b/, forever: true, why: "a dev server" },
  { re: /^(npx\s+)?(ng\s+serve|react-scripts\s+start|webpack\s+serve|webpack-dev-server|gatsby\s+develop|docusaurus\s+start|eleventy\s+--serve|live-server|http-server|serve\b)/, forever: true, why: "a web server" },
  { re: /^(npx\s+)?parcel(\s+(serve|watch))?\s+[\w./-]+\.html\b/, forever: true, why: "parcel serves until stopped" },
  { re: /^(hugo\s+serve(r)?|(bundle\s+exec\s+)?jekyll\s+serve|mkdocs\s+serve)\b/, forever: true, why: "a site server" },
  { re: /^python[\d.]*\s+-m\s+(http\.server|SimpleHTTPServer|celery\b.*\sworker)/, forever: true, why: "a server" },
  { re: /^python[\d.]*\s+manage\.py\s+runserver\b/, forever: true, why: "Django's server" },
  { re: /^(flask\s+run|uvicorn|gunicorn|hypercorn|daphne|streamlit\s+run|jupyter(-|\s+)(lab|notebook)|tensorboard|sidekiq)\b/, forever: true, why: "a server" },
  { re: /^((bin\/)?rails\s+(s|server)|php\s+-S\s|php\s+artisan\s+serve)\b/, forever: true, why: "a server" },
  { re: /^(redis-server|mongod|postgres|mysqld|caddy\s+run|ollama\s+serve|llama-server|code-server|ngrok|cloudflared\s+tunnel|sshd\s+-D)\b/, forever: true, why: "a service that runs until stopped" },
  { re: /^nginx\b.*daemon off/, forever: true, why: "nginx kept in front" },
  { re: /^docker(-compose|\s+compose)\s+up\b/, forever: true, why: "compose up stays attached" },
  { re: /^kubectl\s+port-forward\b/, forever: true, why: "port-forward runs until stopped" },
  { re: /^ssh\s+.*-N\b/, forever: true, why: "a tunnel" },
  { re: /^(nc|ncat|netcat)\s+.*-l/, forever: true, why: "it listens" },
  { re: /^socat\s+.*LISTEN/i, forever: true, why: "it listens" },

  // watchers
  { re: /(^|\s)(--watch|--watchAll|--hot)(\s|=|$)/, forever: true, why: "watch mode" },
  { re: /^(npx\s+)?(tsc|rollup|webpack|esbuild|tailwindcss|sass|babel)\b.*\s-w(\s|$)/, forever: true, why: "watch mode" },
  { re: /^(npx\s+)?(nodemon|ts-node-dev|tsx\s+watch|cargo\s+watch|air|entr|fswatch|watchman-make)\b/, forever: true, why: "it watches files" },
  { re: /^inotifywait\b.*\s-m\b/, forever: true, why: "it watches files" },
  { re: /^(npx\s+)?vitest(\s+(watch|dev))?(\s+--?[\w-]+(=\S+)?)*$/, forever: true, why: "bare vitest watches" },
  { re: /^(npx\s+)?(karma\s+start|gulp\s+watch|grunt\s+watch)\b/, forever: true, why: "it watches" },

  // follows and endless output
  { re: /^tail\b.*\s(-[a-z]*f\b|-F\b|--follow)/i, forever: true, why: "it follows the file" },
  { re: /^journalctl\b.*\s(-[a-z]*f[a-z]*\b|--follow)/, forever: true, why: "it follows the log" },
  { re: /^(kubectl|docker|podman)\s+logs\b.*\s(-[a-z]*f\b|--follow)/, forever: true, why: "it follows the log" },
  { re: /^dmesg\b.*\s(-[a-z]*w\b|--follow)/, forever: true, why: "it follows the kernel log" },
  { re: /^adb\s+logcat(?!.*\s-d\b)/, forever: true, why: "logcat follows" },
  { re: /^ping6?\s/, forever: true, why: "ping without a count never stops" },
  { re: /^watch\s/, forever: true, why: "watch repeats until stopped" },
  { re: /^(vmstat|iostat|mpstat|sar)\s+\d+$/, forever: true, why: "it repeats until stopped" },
  { re: /^yes(\s|$)/, forever: true, why: "yes never stops" },
  { re: /^cat\s+\/dev\/(u?random|zero)\b/, forever: true, why: "an endless file" },
  { re: /^sleep\s+(inf|infinity)\b/, forever: true, why: "sleep infinity" },
  { re: /^(top|htop|btop|atop|nload|iftop)(\s|$)/, forever: true, why: "a live screen" },

  // waiting for a person
  { re: /^(vim?|nvim|nano|emacs(?!.*--batch)|pico|joe|mcedit)(\s|$)/, forever: true, why: "an editor waits for a person" },
];

/** Plainly ended: the most common commands, so the net is not asked about `ls`. */
const PLAIN_FINISH = /^(ls|ll|pwd|cd|cat|head|tail|grep|rg|egrep|find|fd|wc|echo|printf|mkdir|rmdir|cp|mv|rm|ln|touch|chmod|chown|du|df|date|whoami|id|uname|env|printenv|which|type|file|stat|sort|uniq|cut|tr|sed|awk|jq|diff|cmp|tar|zip|unzip|gzip|gunzip|xz|sha\w*sum|md5sum|basename|dirname|realpath|readlink|ps|kill|pkill|killall|free|lsof|uptime|hostname|true|false|test|\[|git|npm\s+(install|i|ci|test|t|ls|view|pack|publish|audit|outdated|update|uninstall)|pip\d?\s|make|cmake|gcc|g\+\+|clang|rustc|cargo\s+(build|test|check|fmt|clippy)|go\s+(build|test|vet|fmt|mod|get)|man|curl|wget|scp|rsync|ssh\s+\S+\s+\S|systemctl|journalctl\s+(-n|--lines)|kubectl\s+(get|apply|describe|delete)|docker\s+(build|ps|images|pull|push|stop|rm|compose\s+(down|build|ps|pull))|openssl|nvidia-smi|sudo\s+apt|apt(-get)?\s)(\s|$)/;

/** Splits a command line into its sequential steps (on `;`, `&&`, `||`, newlines), each a pipeline (split on `|`). Quotes are kept whole. */
export function splitCommand(cmd: string): Array<{ stages: string[]; background: boolean }> {
  const steps: Array<{ stages: string[]; background: boolean }> = [];
  let stages: string[] = [], cur = "", q: string | null = null;
  const endStage = () => { if (cur.trim()) stages.push(cur.trim()); cur = ""; };
  const endStep = (background: boolean) => { endStage(); if (stages.length) steps.push({ stages, background }); stages = []; };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i], n = cmd[i + 1];
    if (q) { cur += c; if (c === q) q = null; else if (c === "\\" && q === '"' && n) { cur += n; i++; } continue; }
    if (c === "'" || c === '"') { q = c; cur += c; continue; }
    if (c === "\\" && n) { cur += c + n; i++; continue; }
    if ((c === "&" && n === "&") || (c === "|" && n === "|")) { endStep(false); i++; continue; }
    if (c === ";" || c === "\n") { endStep(false); continue; }
    if (c === "|") { endStage(); continue; }
    if (c === "&" && cmd[i - 1] !== ">" && n !== ">") { endStep(true); continue; }
    cur += c;
  }
  endStep(false);
  return steps;
}

/** One simple command with the noise taken off the front (env assignments, sudo, nice, nohup, exec, time). */
function bare(stage: string): string {
  let s = stage.trim().replace(/^\(+\s*/, "").replace(/\s*\)+$/, "");
  for (;;) {
    const t = s.replace(/^([A-Za-z_][A-Za-z0-9_]*=("[^"]*"|'[^']*'|\S*)\s+)/, "").replace(/^(sudo(\s+-\S+)*|nice(\s+-n\s*-?\d+)?|ionice(\s+-\S+)*|exec|time|command|stdbuf(\s+-\S+)*)\s+/, "");
    if (t === s) return s;
    s = t;
  }
}

/** What stops a forever producer in a pipe: a consumer that quits after some lines. */
const STOPS_PIPE = /^(head\b|grep\b.*(\s-m\s*\d|\s-q\b|--max-count)|sed\s+(-n\s+)?['"]?\d*q|awk\b.*\bexit\b|read\b)/;
const LOOP_FOREVER = /\b(while\s+(true|:|\[\s*1\s*\]|\[\[\s*1\s*\]\]|\(\(\s*1\s*\)\))\s*;?\s*do\b|until\s+false\s*;?\s*do\b|for\s*\(\(\s*;\s*;\s*\)\))/;
const CODE_FOREVER = /(setInterval\s*\(|while\s*\(\s*(true|1)\s*\)|while\s+True\s*:|for\s*\(\s*;\s*;\s*\)|\.listen\s*\(|serve_forever\s*\()/;

/** What the rules alone say: a sure answer, or null when they do not know. */
export function ruleGuess(cmd: string): { forever: boolean; why: string } | null {
  const text = cmd.trim();
  if (!text) return { forever: false, why: "nothing to run" };
  // an endless shell loop, unless something in it breaks out
  if (LOOP_FOREVER.test(text)) {
    if (/\b(break|exit|return)\b/.test(text)) return null;
    return { forever: true, why: "an endless loop" };
  }
  const steps = splitCommand(text);
  let sawFinish: string | null = null, allKnown = true;
  for (const step of steps) {
    // `cmd &` with its output still going to us keeps the pipe open: it holds the call until it ends
    if (step.background) {
      const last = step.stages[step.stages.length - 1] ?? "";
      if (/>\s*\S/.test(last)) { sawFinish = sawFinish ?? "started in the background with its output sent elsewhere"; continue; }
      return { forever: true, why: "it is started with & but still writes to this call, so the call would wait for it" };
    }
    let foreverStage: string | null = null;
    for (const raw of step.stages) {
      const s = bare(raw);
      if (foreverStage && STOPS_PIPE.test(s)) { foreverStage = null; sawFinish = `${s.split(/\s+/)[0]} stops the pipe`; continue; }
      const hit = stageGuess(s);
      if (!hit) allKnown = false;
      else if (hit.forever) foreverStage = foreverStage ?? hit.why;
      else sawFinish = sawFinish ?? hit.why;
    }
    if (foreverStage) return { forever: true, why: foreverStage };
  }
  // only when every step is known to end does the whole line end; an unknown step leaves it to history and the net
  return allKnown ? { forever: false, why: sawFinish ?? "it ends" } : null;
}

function stageGuess(s: string): { forever: boolean; why: string } | null {
  const low = s.toLowerCase();
  for (const r of RULES) if (r.re.test(low) || r.re.test(s)) return { forever: r.forever, why: r.why };
  if (/^(node|bun|deno|python[\d.]*)\s+(-e|-c|--eval)\s/.test(low) || /^deno\s+eval\s/.test(low)) {
    return CODE_FOREVER.test(s) ? { forever: true, why: "the inline code loops or listens" } : { forever: false, why: "inline code" };
  }
  if (PLAIN_FINISH.test(low)) return { forever: false, why: "it ends" };
  return null;
}

// ── 2 and 3: history and the net ──

/** The command reduced to what tells runs apart: its first words, numbers and long paths made general. */
export function commandKey(cmd: string): string {
  const steps = splitCommand(cmd);
  const first = steps[0]?.stages[0] ?? cmd;
  return bare(first).toLowerCase()
    .replace(/(\S*\/)([^/\s]+)/g, "$2")
    .replace(/\b\d+(\.\d+)*\b/g, "N")
    .split(/\s+/).slice(0, 4).join(" ");
}

/** The command as the net reads it: lower case, numbers as 0, paths cut to their last part, padded with spaces. */
function netText(cmd: string): string {
  return ` ${cmd.toLowerCase().replace(/(\S*\/)([^/\s]+)/g, "$2").replace(/\d+/g, "0").replace(/\s+/g, " ").trim().slice(0, 300)} `;
}

export const NET_DIM = 1024;
export const NET_HIDDEN = 16;

/** Byte trigrams of the command hashed into NET_DIM buckets, plus the first word on its own. No tokenizer: raw bytes. */
export function netFeatures(cmd: string): Map<number, number> {
  const b = Buffer.from(netText(cmd), "utf8");
  const f = new Map<number, number>();
  for (let i = 0; i + 2 < b.length; i++) {
    const h = ((b[i] * 961 + b[i + 1] * 31 + b[i + 2]) * 2654435761) >>> 0;
    const k = h % NET_DIM;
    f.set(k, (f.get(k) ?? 0) + 1);
  }
  const norm = Math.sqrt([...f.values()].reduce((s, v) => s + v * v, 0)) || 1;
  for (const [k, v] of f) f.set(k, v / norm);
  return f;
}

interface NetWeights { w1: Float64Array[]; b1: Float64Array; w2: Float64Array; b2: number }

/** A small network: NET_DIM byte-trigram inputs, NET_HIDDEN tanh units, one sigmoid out ("runs forever"). */
export class ForeverNet {
  private m: NetWeights;
  constructor(seed = 0x5eed) {
    let s = seed >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 0x100000000 - 0.5) * 0.2; };
    this.m = { w1: Array.from({ length: NET_HIDDEN }, () => Float64Array.from({ length: NET_DIM }, rnd)), b1: new Float64Array(NET_HIDDEN), w2: Float64Array.from({ length: NET_HIDDEN }, rnd), b2: 0 };
  }
  private forward(f: Map<number, number>): { h: number[]; y: number } {
    const h: number[] = [];
    for (let j = 0; j < NET_HIDDEN; j++) { let z = this.m.b1[j]; const row = this.m.w1[j]; for (const [k, v] of f) z += row[k] * v; h.push(Math.tanh(z)); }
    let z = this.m.b2;
    for (let j = 0; j < NET_HIDDEN; j++) z += this.m.w2[j] * h[j];
    return { h, y: 1 / (1 + Math.exp(-z)) };
  }
  score(cmd: string): number { return this.forward(netFeatures(cmd)).y; }
  learn(cmd: string, forever: boolean, rate = 0.25): void {
    const f = netFeatures(cmd);
    const { h, y } = this.forward(f);
    const g = y - (forever ? 1 : 0);
    for (let j = 0; j < NET_HIDDEN; j++) {
      const gh = g * this.m.w2[j] * (1 - h[j] * h[j]);
      this.m.w2[j] -= rate * g * h[j];
      this.m.b1[j] -= rate * gh;
      const row = this.m.w1[j];
      for (const [k, v] of f) row[k] -= rate * gh * v;
    }
    this.m.b2 -= rate * g;
  }
  /** Trains on these examples for some rounds, in a fixed shuffled order (same result everywhere). */
  train(examples: Array<[string, boolean, number?]>, epochs = 40): void {
    let s = 0x2545f491;
    const order = examples.map((_, i) => i);
    for (let e = 0; e < epochs; e++) {
      for (let i = order.length - 1; i > 0; i--) { s = (s * 1664525 + 1013904223) >>> 0; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      const rate = 0.3 * (1 - e / (epochs + 5));
      for (const i of order) { const [c, y, w] = examples[i]; for (let r = 0; r < (w ?? 1); r++) this.learn(c, y, rate); }
    }
  }
}

export const MAX_RUNS = 2000;

/** The guesser with its memory of real runs. One per data folder; `sharedForeverGuesser()` is the app's. */
export class ForeverGuesser {
  private net: ForeverNet | null = null;
  private trainedOn = -1;
  private runs: RunRecord[] | null = null;
  constructor(readonly file: string | null, private readonly seed: Array<[string, 0 | 1]> = FOREVER_SEED) {}

  private loadRuns(): RunRecord[] {
    if (this.runs) return this.runs;
    this.runs = [];
    if (this.file && existsSync(this.file)) {
      try {
        for (const line of readFileSync(this.file, "utf8").split("\n")) {
          if (!line.trim()) continue;
          try { const r = JSON.parse(line) as RunRecord; if (r && typeof r.cmd === "string" && (r.outcome === "finished" || r.outcome === "forever")) this.runs.push(r); } catch { /* a torn line is skipped */ }
        }
      } catch { /* unreadable: start empty */ }
    }
    this.runs = this.runs.slice(-MAX_RUNS);
    return this.runs;
  }

  /** The network, trained on the seed and every real run (real runs count three times). Retrained when runs were added. */
  private model(): ForeverNet {
    const runs = this.loadRuns();
    if (this.net && this.trainedOn === runs.length) return this.net;
    const net = new ForeverNet();
    net.train([...this.seed.map(([c, y]) => [c, y === 1] as [string, boolean]), ...runs.slice(-500).map(r => [r.cmd, r.outcome === "forever", 3] as [string, boolean, number])]);
    this.net = net; this.trainedOn = runs.length;
    return net;
  }

  /** What the real runs of commands like this one did: how many ran forever out of how many. */
  history(cmd: string): { forever: number; total: number } {
    const key = commandKey(cmd);
    let forever = 0, total = 0;
    for (const r of this.loadRuns()) if (r.key === key) { total++; if (r.outcome === "forever") forever++; }
    return { forever, total };
  }

  guess(cmd: string, use: { rules?: boolean; history?: boolean; net?: boolean } = {}): ForeverGuess {
    const useRules = use.rules !== false, useHistory = use.history !== false, useNet = use.net !== false;
    // History first when it is clear: what really happened here beats what the rules expect.
    if (useHistory) {
      const h = this.history(cmd);
      if (h.total >= 2) {
        const p = (h.forever + 0.5) / (h.total + 1);
        if (p >= 0.75 || p <= 0.25) return { forever: p >= 0.5, p, source: "history", why: `it ${p >= 0.5 ? "kept running" : "ended by itself"} ${p >= 0.5 ? h.forever : h.total - h.forever} of the ${h.total} times it ran here` };
      }
    }
    if (useRules) {
      const r = ruleGuess(cmd);
      if (r) return { forever: r.forever, p: r.forever ? 0.97 : 0.03, source: "rule", why: r.why };
    }
    if (!useNet || !aiSkillOn("forever")) return { forever: false, p: 0.5, source: "rule", why: "no rule knows it" };
    const p = this.model().score(cmd);
    return { forever: p >= 0.5, p, source: "net", why: `the forever net is ${Math.round((p >= 0.5 ? p : 1 - p) * 100)}% sure it ${p >= 0.5 ? "keeps running (like the servers and watchers it has seen)" : "ends by itself"}` };
  }

  /** Writes down how a run really went, so the history and the net learn from it. */
  record(cmd: string, outcome: RunOutcome, ms: number, guess?: ForeverGuess, how?: string): void {
    const r: RunRecord = { cmd: cmd.slice(0, 500), key: commandKey(cmd), outcome, ms: Math.round(ms), at: Date.now(), ...(guess ? { guessed: guess.forever, source: guess.source } : {}), ...(how ? { how } : {}) };
    const runs = this.loadRuns();
    runs.push(r);
    if (runs.length > MAX_RUNS) runs.splice(0, runs.length - MAX_RUNS);
    if (!this.file) return;
    try {
      mkdirSync(path.dirname(this.file), { recursive: true });
      appendFileSync(this.file, JSON.stringify(r) + "\n");
      // keep the file bounded: rewrite it with the last MAX_RUNS when it has grown well past that
      if (statSync(this.file).size > MAX_RUNS * 700) writeFileSync(this.file, runs.map(x => JSON.stringify(x)).join("\n") + "\n");
    } catch { /* the log is best effort; the guess still works from the seed */ }
  }

  /** How the guesses did on the real runs so far: right / total, by where the guess came from. */
  stats(): { total: number; right: number; bySource: Record<string, { total: number; right: number }> } {
    const bySource: Record<string, { total: number; right: number }> = {};
    let total = 0, right = 0;
    for (const r of this.loadRuns()) {
      if (r.guessed === undefined) continue;
      const ok = r.guessed === (r.outcome === "forever");
      total++; if (ok) right++;
      const s = (bySource[r.source ?? "?"] ??= { total: 0, right: 0 });
      s.total++; if (ok) s.right++;
    }
    return { total, right, bySource };
  }
}

let shared: ForeverGuesser | null = null;
let sharedRoot = "";
export function sharedForeverGuesser(): ForeverGuesser {
  const root = dataRoot();
  if (!shared || sharedRoot !== root) { shared = new ForeverGuesser(path.join(root, "forever-guess", "runs.jsonl")); sharedRoot = root; }
  return shared;
}

/** Output that says a program is up and waiting (a server ready, a watcher waiting): seen while it is still running, it means "this runs forever". */
export const READY_OUTPUT = /(listening (on|at)\b|server (is )?(now )?(running|started|listening)|ready in \d|ready on\b|local:\s+https?:\/\/|running (on|at) https?:\/\/|watching for (file )?changes|waiting for (file )?changes|started (server|development server) on|compiled successfully|press ctrl\+c|serving (http )?(on|at)\b|application startup complete|development server at|now listening|ready - started|watching files|found 0 errors\. watching)/i;

/** The note the AI is given when a command is left running in the background. `tools` names how to read and stop it where the job tools are not the way (the terminal plugin). */
export function foreverNote(job: number, why: string, how: "guessed" | "output", tools?: { name: string; read: string; stop: string }): string {
  const said = how === "guessed" ? `This command runs forever (${why}), so it was not waited on` : `This command looks like it runs forever (${why}), so it was not waited on any longer`;
  const t = tools ?? { name: `job ${job}`, read: `job_output {"job": ${job}}`, stop: `job_stop {"job": ${job}}` };
  return `[runs forever] ${said}: it is still running in the background as ${t.name}. Keep going with your next step. Read what it prints with ${t.read}; stop it with ${t.stop}.`;
}
