/**
 * The terminals the person works in on the Terminal page (/terminal): real shells on a real pseudo-terminal, so
 * colours, vim, top, sudo and Ctrl+C work as in any terminal program. They are the person's, not the AI's: the AI has
 * its own (plugins/terminal.ts) and has no way to read or type into these.
 *
 * Node has no pseudo-terminal, and this project takes no packages, so a small program in Python's standard library
 * holds it. It is told what to do in frames on its input (one letter, a length, the bytes), writes what the terminal
 * shows to its output, and ends the shell when this side goes away, so a crash leaves no shell behind.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { homedir, userInfo } from 'node:os';

const PTY = String.raw`
import fcntl, os, pty, select, signal, struct, sys, termios, time

def size(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', rows, cols, 0, 0))

cols, rows, cmd = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3:]
pid, fd = pty.fork()
if pid == 0:
    size(0, cols, rows)
    try:
        os.execvp(cmd[0], cmd)
    except OSError as e:
        os.write(2, ('%s: %s\r\n' % (cmd[0], e.strerror)).encode())
    os._exit(127)

wake_r, wake_w = os.pipe()
os.set_blocking(wake_r, False)
os.set_blocking(wake_w, False)
os.set_blocking(fd, False)
signal.signal(signal.SIGCHLD, lambda *a: None)
signal.set_wakeup_fd(wake_w)

inbox, typed, code, open_in = b'', b'', None, True

def ended():
    done, status = os.waitpid(pid, os.WNOHANG)
    return os.waitstatus_to_exitcode(status) if done else None

def show():
    """Pass on what the terminal has to say. False when it has nothing more."""
    try:
        data = os.read(fd, 65536)
    except BlockingIOError:
        return False
    except OSError:
        return False
    if data:
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()
    return bool(data)

while True:
    code = ended()
    if code is not None:
        while show():
            pass
        break
    if not open_in:
        break
    reads = [fd, wake_r] + ([0] if len(typed) < 1 << 20 else [])
    r, w, _ = select.select(reads, [fd] if typed else [], [])
    if wake_r in r:
        os.read(wake_r, 4096)
    if fd in r and not show():
        time.sleep(0.02)
    if w:
        try:
            typed = typed[os.write(fd, typed[:4096]):]
        except BlockingIOError:
            pass
        except OSError:
            typed = b''
    if 0 in r:
        data = os.read(0, 65536)
        open_in = bool(data)
        inbox += data
        while len(inbox) >= 5:
            n = struct.unpack('>I', inbox[1:5])[0]
            if len(inbox) < 5 + n:
                break
            kind, body, inbox = inbox[:1], inbox[5:5 + n], inbox[5 + n:]
            if kind == b'd':
                typed += body
            elif kind == b'r':
                size(fd, *map(int, body.split()))

if code is None:
    os.close(fd)
    for s in (signal.SIGHUP, signal.SIGCONT):
        try:
            os.killpg(pid, s)
        except OSError:
            pass
    until = time.time() + 2
    while code is None and time.time() < until:
        time.sleep(0.02)
        code = ended()
    if code is None:
        os.kill(pid, signal.SIGKILL)
        code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
os._exit(code if code >= 0 else 128 - code)
`;

/** What each terminal keeps to show again when the page is opened again. */
const KEEP_BYTES = 1024 * 1024;
export const MAX_TERMINALS = 8;

export class TerminalError extends Error {}

export interface TerminalInfo { id: string; name: string; cols: number; rows: number; startedAt: number; ended: boolean; exitCode: number | null; /** How many bytes it has said. */ said: number }
export interface TerminalOutput extends TerminalInfo { data: Buffer; from: number; next: number }

interface Live {
  info: TerminalInfo;
  proc: ChildProcess;
  /** Output kept: `chunks` holds bytes `start` to `info.said` of everything it ever said. */
  chunks: Buffer[]; start: number;
  waiting: Set<() => void>;
}

/** The person's own environment, without NeuroClaw's settings and passwords, and without what npm adds to programs it starts. */
export function shellEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) if (!/^(NEUROCLAW_|CORONA_|npm_|INIT_CWD$|NODE_ENV$|NODE$|COLUMNS$|LINES$)/i.test(k)) out[k] = v;
  return { ...out, TERM: 'xterm-256color', COLORTERM: 'truecolor' };
}

function loginShell(): string {
  let fromSystem: string | null = null;
  try { fromSystem = userInfo().shell; } catch { /* no entry for this user */ }
  return process.env.SHELL || fromSystem || '/bin/sh';
}

const side = (v: unknown, most: number, otherwise: number): number => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.max(2, Math.min(most, n)) : otherwise;
};

export class TerminalSessions {
  private readonly all = new Map<string, Live>();
  private count = 0;

  constructor(private readonly command: string[] = [loginShell()], private readonly python = 'python3') {}

  list(): TerminalInfo[] { return [...this.all.values()].map((t) => ({ ...t.info })); }

  open(cols?: unknown, rows?: unknown): TerminalInfo {
    if (process.platform === 'win32') throw new TerminalError('The terminal needs Linux.');
    if (this.all.size >= MAX_TERMINALS) throw new TerminalError(`${MAX_TERMINALS} terminals are open. Close one first.`);
    const info: TerminalInfo = {
      id: randomBytes(12).toString('hex'), name: `Terminal ${++this.count}`, cols: side(cols, 500, 80), rows: side(rows, 300, 24),
      startedAt: Date.now(), ended: false, exitCode: null, said: 0,
    };
    // Its own process group, so Ctrl+C where NeuroClaw was started does not reach it.
    const proc = spawn(this.python, ['-I', '-c', PTY, String(info.cols), String(info.rows), ...this.command], {
      cwd: homedir(), env: shellEnv(), stdio: ['pipe', 'pipe', 'pipe'], detached: true,
    });
    const t: Live = { info, proc, chunks: [], start: 0, waiting: new Set() };
    this.all.set(info.id, t);
    proc.stdout!.on('data', (b: Buffer) => this.said(t, b));
    proc.stderr!.on('data', (b: Buffer) => this.said(t, b));
    proc.stdin!.on('error', () => undefined);
    proc.on('error', (e: NodeJS.ErrnoException) => {
      this.said(t, Buffer.from(e.code === 'ENOENT' ? 'The terminal needs Python 3, which is not installed (sudo apt install python3).\r\n' : `${e.message}\r\n`));
      this.finish(t, null);
    });
    proc.on('close', (code) => this.finish(t, code));
    return { ...info };
  }

  private said(t: Live, b: Buffer): void {
    t.chunks.push(b);
    t.info.said += b.length;
    while (t.info.said - t.start - t.chunks[0].length >= KEEP_BYTES) t.start += t.chunks.shift()!.length;
    this.wake(t);
  }

  private finish(t: Live, code: number | null): void {
    if (!t.info.ended) { t.info.ended = true; t.info.exitCode = code; }
    this.wake(t);
  }

  private wake(t: Live): void { for (const go of [...t.waiting]) go(); }

  private get(id: unknown): Live {
    const t = this.all.get(String(id));
    if (!t) throw new TerminalError('That terminal is closed.');
    return t;
  }

  /** What it said from byte `from` on. Waits up to `waitMs` for something new; `signal` stops the wait. */
  async read(id: unknown, from: number, waitMs = 0, signal?: AbortSignal): Promise<TerminalOutput> {
    const t = this.get(id);
    let at = Number.isFinite(from) ? Math.max(0, Math.min(Math.floor(from), t.info.said)) : 0;
    if (at === t.info.said && !t.info.ended && waitMs > 0 && !signal?.aborted) {
      await new Promise<void>((resolve) => {
        // A moment more once it speaks, so one screen drawn in many small writes is one answer.
        const go = (): void => { t.waiting.delete(go); clearTimeout(timer); setTimeout(resolve, 4); };
        const timer = setTimeout(go, waitMs);
        t.waiting.add(go);
        signal?.addEventListener('abort', go, { once: true });
      });
    }
    let skip = Math.max(0, at - t.start);
    let data = Buffer.concat(t.chunks);
    // The oldest output is gone: start on a whole line, not in the middle of a control sequence.
    if (at < t.start) skip = data.subarray(0, 8192).indexOf(10) + 1;
    data = data.subarray(skip);
    at = t.info.said - data.length;
    return { ...t.info, data, from: at, next: t.info.said };
  }

  write(id: unknown, data: Buffer): void { this.frame(this.get(id), 'd', data); }

  resize(id: unknown, cols: unknown, rows: unknown): void {
    const t = this.get(id);
    const c = side(cols, 500, t.info.cols); const r = side(rows, 300, t.info.rows);
    if (c === t.info.cols && r === t.info.rows) return;
    t.info.cols = c; t.info.rows = r;
    this.frame(t, 'r', Buffer.from(`${c} ${r}`));
  }

  private frame(t: Live, kind: 'd' | 'r', body: Buffer): void {
    if (t.info.ended || !t.proc.stdin?.writable) return;
    const head = Buffer.alloc(5);
    head.write(kind, 0, 'latin1');
    head.writeUInt32BE(body.length, 1);
    t.proc.stdin.write(Buffer.concat([head, body]));
  }

  /** Ends the shell and what runs in it, as closing a terminal window does. */
  close(id: unknown): void {
    const t = this.get(id);
    this.all.delete(t.info.id);
    t.proc.stdin?.end();
    this.finish(t, null);
  }

  closeAll(): void { for (const id of [...this.all.keys()]) this.close(id); }
}
