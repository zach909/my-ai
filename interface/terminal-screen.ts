/**
 * What a terminal shows: a grid of characters that programs draw on with control sequences (the ones xterm knows, which
 * is what TERM=xterm-256color promises them). Written here, like everything else: no terminal library.
 *
 * The Terminal page gets this class as text (`TerminalScreen.toString()`), so it must not use anything outside itself (no
 * static fields either: the compiler puts those after the class).
 */

/** How a character looks. Colours: -1 is the normal one, 0-255 the palette, from 0x1000000 an exact one. */
export interface CellStyle { fg: number; bg: number; bold: boolean; dim: boolean; italic: boolean; under: boolean; flip: boolean; hide: boolean; strike: boolean }
/** One line. A wide character fills its cell and leaves '' in the next. */
export interface ScreenRow { ch: string[]; st: CellStyle[]; dirty: boolean }

export class TerminalScreen {
  private readonly plain: CellStyle = Object.freeze({ fg: -1, bg: -1, bold: false, dim: false, italic: false, under: false, flip: false, hide: false, strike: false });
  /** VT100 line drawing, from ` to ~. */
  private readonly lines = '◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·';

  rows: ScreenRow[] = [];
  x = 0; y = 0;
  title = '';
  /** Lines that went off the top, oldest first; `dropped` counts the ones no longer kept, `cut` the lowest length since the page last drew. */
  back: ScreenRow[] = [];
  dropped = 0;
  cut = 0;
  cursorShown = true;
  /** Modes that change what keys and pasting send. */
  appKeys = false;
  bracketed = false;
  alt = false;

  /** How many lines are kept above the screen. */
  private readonly most = 3000;
  private style: CellStyle = this.plain;
  private top = 0;
  private bottom: number;
  private wrapNext = false;
  private autowrap = true;
  private insert = false;
  private origin = false;
  private sets = ['B', 'B'];
  private set = 0;
  private tabs = new Set<number>();
  private last = '';
  private saved: { x: number; y: number; style: CellStyle; sets: string[]; set: number; origin: boolean } | null = null;
  private main: { rows: ScreenRow[]; saved: TerminalScreen['saved'] } | null = null;
  private state: 'text' | 'esc' | 'csi' | 'string' | 'charset' = 'text';
  private seq = '';

  /** `reply` gets what the screen answers when a program asks it something. */
  constructor(public cols: number, public height: number, private readonly reply: (text: string) => void = () => undefined) {
    this.bottom = height - 1;
    this.reset();
  }

  private blank(): ScreenRow {
    // Erased cells take the background colour that is set, nothing else.
    const st = this.style.bg === -1 ? this.plain : { ...this.plain, bg: this.style.bg };
    return { ch: new Array<string>(this.cols).fill(' '), st: new Array<CellStyle>(this.cols).fill(st), dirty: true };
  }

  reset(): void {
    this.style = this.plain;
    this.main = null; this.alt = false; this.saved = null;
    this.rows = Array.from({ length: this.height }, () => this.blank());
    this.x = this.y = this.top = 0; this.bottom = this.height - 1;
    this.wrapNext = this.insert = this.origin = this.appKeys = this.bracketed = false;
    this.autowrap = this.cursorShown = true;
    this.sets = ['B', 'B']; this.set = 0;
    this.tabs = new Set(Array.from({ length: 64 }, (_, i) => i * 8));
  }

  resize(cols: number, height: number): void {
    if (cols === this.cols && height === this.height) return;
    const { plain } = this;
    const fit = (r: ScreenRow): void => {
      while (r.ch.length < cols) { r.ch.push(' '); r.st.push(plain); }
      // A wide character cut in half goes.
      if (r.ch.length > cols && r.ch[cols] === '') r.ch[cols - 1] = ' ';
      r.ch.length = r.st.length = cols; r.dirty = true;
    };
    const tall = (rows: ScreenRow[], y: number, history: boolean): number => {
      while (rows.length > height) {
        if (rows.length - 1 > y) rows.pop();
        else { const gone = rows.shift()!; if (history) this.keep(gone); y--; }
      }
      while (rows.length < height) {
        const r = history ? this.back.pop() : undefined;
        if (r) { rows.unshift(r); y++; this.cut = Math.min(this.cut, this.dropped + this.back.length); } else rows.push({ ch: [], st: [], dirty: true });
      }
      rows.forEach(fit);
      return Math.max(0, y);
    };
    this.y = tall(this.rows, this.y, !this.alt);
    if (this.main) {
      const saved = this.main.saved;
      const y = tall(this.main.rows, saved?.y ?? 0, true);
      if (saved) { saved.y = y; saved.x = Math.min(saved.x, cols - 1); }
    }
    this.cols = cols; this.height = height;
    this.x = Math.min(this.x, cols - 1);
    this.top = 0; this.bottom = height - 1; this.wrapNext = false;
  }

  private keep(row: ScreenRow): void {
    this.back.push(row);
    if (this.back.length > this.most) { this.back.shift(); this.dropped++; }
  }

  /** How many cells a character takes: 0 joins the one before it. */
  static width(c: number): number {
    if (c < 0x300) return 1;
    if (c <= 0x36f || (c >= 0x200b && c <= 0x200f) || (c >= 0x20d0 && c <= 0x20ff) || (c >= 0xfe00 && c <= 0xfe0f) || (c >= 0x1ab0 && c <= 0x1aff) || (c >= 0x1f3fb && c <= 0x1f3ff) || (c >= 0xe0100 && c <= 0xe01ef)) return 0;
    if ((c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0x303e) || (c >= 0x3041 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff)
      || (c >= 0xfe30 && c <= 0xfe6f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1f64f) || (c >= 0x1f680 && c <= 0x1f6ff)
      || (c >= 0x1f900 && c <= 0x1faff) || (c >= 0x20000 && c <= 0x3fffd)) return 2;
    if ([0x231a, 0x231b, 0x23e9, 0x23ea, 0x23eb, 0x23ec, 0x23f0, 0x23f3, 0x25fd, 0x25fe, 0x2614, 0x2615, 0x267f, 0x2693, 0x26a1, 0x26aa, 0x26ab, 0x26bd, 0x26be, 0x26c4, 0x26c5, 0x26ce, 0x26d4, 0x26ea, 0x26f2, 0x26f3, 0x26f5, 0x26fa, 0x26fd, 0x2705, 0x270a, 0x270b, 0x2728, 0x274c, 0x274e, 0x2753, 0x2754, 0x2755, 0x2757, 0x2795, 0x2796, 0x2797, 0x27b0, 0x27bf, 0x2b1b, 0x2b1c, 0x2b50, 0x2b55].includes(c)) return 2;
    return 1;
  }

  write(text: string): void {
    for (const ch of text) {
      const c = ch.codePointAt(0)!;
      if (this.state === 'string') {
        // A title or another message for the terminal: until BEL or ESC \.
        if (c === 7) { this.message(); this.state = 'text'; } else if (c === 27) { this.message(); this.state = 'esc'; this.seq = ''; } else if (c === 24 || c === 26) this.state = 'text'; else if (this.seq.length < 4096) this.seq += ch;
        continue;
      }
      if (c === 27) { this.state = 'esc'; this.seq = ''; continue; }
      if (c < 32) {
        if (c === 24 || c === 26) this.state = 'text'; else this.control(c);
        continue;
      }
      if (c === 127) continue;
      if (this.state === 'text') this.put(ch, c);
      else if (this.state === 'esc') this.escape(ch);
      else if (this.state === 'charset') {
        if (this.seq === '(') this.sets[0] = ch; else if (this.seq === ')') this.sets[1] = ch;
        this.state = 'text';
      }
      else if (c >= 0x40 && c <= 0x7e) { this.state = 'text'; this.command(ch); }
      else if (this.seq.length < 256) this.seq += ch;
    }
  }

  private control(c: number): void {
    if (c === 13) { this.x = 0; this.wrapNext = false; }
    else if (c === 10 || c === 11 || c === 12) this.down();
    else if (c === 8) { this.x = Math.max(0, this.x - 1); this.wrapNext = false; }
    else if (c === 9) this.tab(1);
    else if (c === 14) this.set = 1;
    else if (c === 15) this.set = 0;
  }

  private tab(n: number): void {
    const by = n < 0 ? -1 : 1;
    for (let i = Math.min(Math.abs(n), this.cols); i > 0; i--) do this.x += by; while (this.x > 0 && this.x < this.cols - 1 && !this.tabs.has(this.x));
    this.x = Math.max(0, Math.min(this.cols - 1, this.x));
    this.wrapNext = false;
  }

  private put(ch: string, c: number): void {
    if (this.sets[this.set] === '0' && c >= 0x60 && c <= 0x7e) ch = [...this.lines][c - 0x60];
    const w = Math.min(TerminalScreen.width(c), this.cols);
    let row = this.rows[this.y];
    if (w === 0) {
      let at = this.wrapNext ? this.x : this.x - 1;
      if (at > 0 && row.ch[at] === '') at--;
      if (at >= 0 && row.ch[at].length < 24) { row.ch[at] += ch; row.dirty = true; }
      return;
    }
    if (this.wrapNext || (w === 2 && this.x === this.cols - 1)) {
      if (this.autowrap) { this.x = 0; this.down(); row = this.rows[this.y]; } else if (w === 2) this.x--;
      this.wrapNext = false;
    }
    if (this.insert) this.shift(row, this.x, w);
    this.split(row, this.x); this.split(row, this.x + w);
    row.ch[this.x] = ch; row.st[this.x] = this.style;
    if (w === 2) { row.ch[this.x + 1] = ''; row.st[this.x + 1] = this.style; }
    row.dirty = true;
    this.last = ch;
    this.x += w;
    if (this.x >= this.cols) { this.x = this.cols - 1; this.wrapNext = this.autowrap; }
  }

  /** Before writing at `x`: a wide character that would be cut there becomes spaces. */
  private split(row: ScreenRow, x: number): void { if (x > 0 && x < this.cols && row.ch[x] === '') row.ch[x - 1] = row.ch[x] = ' '; }

  /** Opens (n > 0) or closes (n < 0) a gap at `x`. */
  private shift(row: ScreenRow, x: number, n: number): void {
    const gap = Math.min(Math.abs(n), this.cols - x);
    const empty = this.blank();
    this.split(row, x);
    if (n > 0) { row.ch.splice(x, 0, ...empty.ch.slice(0, gap)); row.st.splice(x, 0, ...empty.st.slice(0, gap)); } else {
      this.split(row, x + gap);
      row.ch.splice(x, gap); row.st.splice(x, gap); row.ch.push(...empty.ch.slice(0, gap)); row.st.push(...empty.st.slice(0, gap));
    }
    if (row.ch[this.cols] === '') row.ch[this.cols - 1] = ' ';
    row.ch.length = row.st.length = this.cols; row.dirty = true;
  }

  private erase(row: ScreenRow, from: number, to: number): void {
    const empty = this.blank();
    from = Math.max(0, from); to = Math.min(this.cols, to);
    this.split(row, from); this.split(row, to);
    for (let i = from; i < to; i++) { row.ch[i] = ' '; row.st[i] = empty.st[i]; }
    row.dirty = true;
  }

  private down(): void {
    this.wrapNext = false;
    if (this.y === this.bottom) this.scroll(1, this.top); else if (this.y < this.height - 1) this.y++;
  }

  /** Moves the lines from `top` to the bottom margin up (n > 0) or down. */
  private scroll(n: number, top: number): void {
    const history = n > 0 && top === 0 && this.top === 0 && !this.alt;
    for (let i = Math.min(Math.abs(n), this.bottom - top + 1); i > 0; i--) {
      if (n > 0) {
        const [gone] = this.rows.splice(top, 1);
        if (history) this.keep(gone);
        this.rows.splice(this.bottom, 0, this.blank());
      } else { this.rows.splice(this.bottom, 1); this.rows.splice(top, 0, this.blank()); }
    }
    for (let i = top; i <= this.bottom; i++) this.rows[i].dirty = true;
  }

  private go(x: number, y: number): void {
    const [a, b] = this.origin ? [this.top, this.bottom] : [0, this.height - 1];
    this.x = Math.max(0, Math.min(this.cols - 1, x));
    this.y = Math.max(a, Math.min(b, y + a));
    this.wrapNext = false;
  }

  private remember(): void { this.saved = { x: this.x, y: this.y, style: this.style, sets: [...this.sets], set: this.set, origin: this.origin }; }
  private recall(): void {
    const s = this.saved;
    if (!s) { this.go(0, 0); return; }
    this.style = s.style; this.sets = [...s.sets]; this.set = s.set; this.origin = s.origin;
    this.x = Math.min(s.x, this.cols - 1); this.y = Math.min(s.y, this.height - 1); this.wrapNext = false;
  }

  private escape(ch: string): void {
    this.state = 'text';
    if (ch === '[') { this.state = 'csi'; this.seq = ''; }
    else if (ch === ']' || ch === 'P' || ch === '_' || ch === '^' || ch === 'X') { this.state = 'string'; this.seq = ch; }
    // One more letter follows these; only the first two choose a character set that is used here.
    else if ('()*+#% '.includes(ch)) { this.state = 'charset'; this.seq = ch; }
    else if (ch === '7') this.remember();
    else if (ch === '8') this.recall();
    else if (ch === 'D') this.down();
    else if (ch === 'E') { this.x = 0; this.down(); }
    else if (ch === 'M') { this.wrapNext = false; if (this.y === this.top) this.scroll(-1, this.top); else if (this.y > 0) this.y--; }
    else if (ch === 'H') this.tabs.add(this.x);
    else if (ch === 'c') this.reset();
  }

  private message(): void {
    const m = /^\]([02]);([\s\S]*)$/.exec(this.seq);
    if (m) this.title = m[2].slice(0, 200);
  }

  private command(ch: string): void {
    const seq = this.seq;
    const mark = /^[<=>?]/.test(seq) ? seq[0] : '';
    const middle = /[ !"$'*]/.exec(seq)?.[0] ?? '';
    const p = seq.replace(/^[<=>?]/, '').replace(/[^0-9;:]/g, '').split(';');
    const num = (i: number, otherwise = 1): number => { const v = parseInt(p[i] ?? '', 10); return v > 0 ? Math.min(v, 9999) : otherwise; };
    if (middle === '!' && ch === 'p') {
      // A soft reset: the modes go back to normal, what is on the screen stays.
      this.style = this.plain; this.sets = ['B', 'B']; this.set = 0;
      this.top = 0; this.bottom = this.height - 1;
      this.insert = this.origin = this.appKeys = this.wrapNext = false; this.autowrap = this.cursorShown = true;
    }
    if (middle) return;
    if (mark === '?') {
      if (ch === 'h' || ch === 'l') for (const v of p) this.mode(Number(v), ch === 'h');
      else if (ch === 'J' || ch === 'K') this.act(ch, num, p);
      return;
    }
    if (mark === '>') { if (ch === 'c') this.reply('\u001b[>0;0;0c'); return; }
    if (mark) return;
    this.act(ch, num, p);
  }

  private act(ch: string, num: (i: number, otherwise?: number) => number, p: string[]): void {
    const n = num(0); const row = this.rows[this.y];
    const inside = this.y >= this.top && this.y <= this.bottom;
    switch (ch) {
      case 'A': this.y = Math.max(this.y >= this.top ? this.top : 0, this.y - n); this.wrapNext = false; break;
      case 'B': case 'e': this.y = Math.min(this.y <= this.bottom ? this.bottom : this.height - 1, this.y + n); this.wrapNext = false; break;
      case 'C': case 'a': this.x = Math.min(this.cols - 1, this.x + n); this.wrapNext = false; break;
      case 'D': this.x = Math.max(0, this.x - n); this.wrapNext = false; break;
      case 'E': this.act('B', num, p); this.x = 0; break;
      case 'F': this.act('A', num, p); this.x = 0; break;
      case 'G': case '`': this.x = Math.min(this.cols, n) - 1; this.wrapNext = false; break;
      case 'd': this.go(this.x, n - 1); break;
      case 'H': case 'f': this.go(num(1) - 1, n - 1); break;
      case 'I': this.tab(n); break;
      case 'Z': this.tab(-n); break;
      case 'J': {
        const how = num(0, 0);
        if (how === 0) { this.erase(row, this.x, this.cols); for (let i = this.y + 1; i < this.height; i++) this.erase(this.rows[i], 0, this.cols); }
        else if (how === 1) { this.erase(row, 0, this.x + 1); for (let i = 0; i < this.y; i++) this.erase(this.rows[i], 0, this.cols); }
        else if (how === 2) for (const r of this.rows) this.erase(r, 0, this.cols);
        else if (how === 3) { this.dropped += this.back.length; this.back = []; }
        break;
      }
      case 'K': { const how = num(0, 0); this.erase(row, how === 0 ? this.x : 0, how === 1 ? this.x + 1 : this.cols); break; }
      case 'X': this.erase(row, this.x, this.x + n); break;
      case '@': this.shift(row, this.x, n); break;
      case 'P': this.shift(row, this.x, -n); break;
      case 'L': if (inside) { this.scroll(-n, this.y); this.x = 0; } break;
      case 'M': if (inside) { this.scrollOut(n); this.x = 0; } break;
      case 'S': this.scroll(n, this.top); break;
      case 'T': this.scroll(-n, this.top); break;
      case 'b': if (this.last) for (let i = Math.min(n, this.cols * this.height); i > 0; i--) this.put(this.last, this.last.codePointAt(0)!); break;
      case 'm': this.look(p); break;
      case 'r': {
        const a = n - 1; const b = Math.min(num(1, this.height), this.height) - 1;
        if (a < b) { this.top = a; this.bottom = b; this.go(0, 0); }
        break;
      }
      case 's': this.remember(); break;
      case 'u': this.recall(); break;
      case 'g': if (num(0, 0) === 3) this.tabs.clear(); else this.tabs.delete(this.x); break;
      case 'h': case 'l': if (p.includes('4')) this.insert = ch === 'h'; break;
      case 'c': this.reply('\u001b[?62;22c'); break;
      case 'n':
        if (n === 5) this.reply('\u001b[0n');
        else if (n === 6) this.reply(`\u001b[${this.y - (this.origin ? this.top : 0) + 1};${this.x + 1}R`);
        break;
      default: break;
    }
  }

  /** Deleting lines at the cursor: they are gone, not history. */
  private scrollOut(n: number): void {
    const alt = this.alt; this.alt = true; this.scroll(n, this.y); this.alt = alt;
  }

  private mode(v: number, on: boolean): void {
    if (v === 1) this.appKeys = on;
    else if (v === 6) { this.origin = on; this.go(0, 0); }
    else if (v === 7) { this.autowrap = on; if (!on) this.wrapNext = false; }
    else if (v === 25) this.cursorShown = on;
    else if (v === 2004) this.bracketed = on;
    else if (v === 1048) { if (on) this.remember(); else this.recall(); }
    else if (v === 47 || v === 1047 || v === 1049) {
      // The second screen full-screen programs draw on; the first comes back as it was when they end.
      if (on === this.alt) return;
      if (on) {
        this.remember();
        this.main = { rows: this.rows, saved: this.saved };
        this.saved = null; this.alt = true;
        this.rows = Array.from({ length: this.height }, () => this.blank());
      } else {
        const main = this.main!;
        this.rows = main.rows; this.main = null; this.alt = false;
        this.saved = main.saved;
        const { x, y } = this;
        this.recall();
        if (v !== 1049) { this.x = x; this.y = y; }
        for (const r of this.rows) r.dirty = true;
      }
      this.top = 0; this.bottom = this.height - 1;
    }
  }

  private look(p: string[]): void {
    let s = { ...this.style };
    // "38:2::r:g:b" and "38;2;r;g;b" both mean an exact colour.
    const colour = (i: number): [number, number] => {
      const sub = p[i].split(':');
      const own = sub.length > 1;
      const at = (k: number): number => { const v = parseInt((own ? sub[k] : p[i + k]) ?? '', 10); return v >= 0 ? Math.min(255, v) : 0; };
      const used = (k: number): number => (own ? 0 : k);
      if (at(1) === 5) return [at(2), used(2)];
      if (at(1) === 2) { const o = own && sub.length > 5 ? 3 : 2; return [0x1000000 + (at(o) << 16) + (at(o + 1) << 8) + at(o + 2), used(4)]; }
      return [-1, 0];
    };
    for (let i = 0; i < p.length; i++) {
      const v = parseInt(p[i], 10) || 0;
      if (v === 0) s = { ...this.plain };
      else if (v === 1) s.bold = true; else if (v === 2) s.dim = true; else if (v === 3) s.italic = true;
      else if (v === 4) s.under = p[i] !== '4:0'; else if (v === 7) s.flip = true; else if (v === 8) s.hide = true; else if (v === 9) s.strike = true;
      else if (v === 21) s.under = true; else if (v === 22) s.bold = s.dim = false; else if (v === 23) s.italic = false; else if (v === 24) s.under = false;
      else if (v === 27) s.flip = false; else if (v === 28) s.hide = false; else if (v === 29) s.strike = false;
      else if (v >= 30 && v <= 37) s.fg = v - 30; else if (v === 39) s.fg = -1; else if (v >= 40 && v <= 47) s.bg = v - 40; else if (v === 49) s.bg = -1;
      else if (v >= 90 && v <= 97) s.fg = v - 82; else if (v >= 100 && v <= 107) s.bg = v - 92;
      else if (v === 38 || v === 48) { const [c, used] = colour(i); if (v === 38) s.fg = c; else s.bg = c; i += used; }
      else if (v === 58) i += colour(i)[1];
    }
    this.style = s;
  }

  /** The lines as text, for tests and for reading aloud. */
  text(): string { return this.rows.map((r) => r.ch.join('').trimEnd()).join('\n').trimEnd(); }

  /** What a key sends to the program, or null when it is ordinary text (or not for the terminal). */
  static key(e: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }, appKeys: boolean): string | null {
    if (e.metaKey) return null;
    const esc = '\u001b';
    const mod = 1 + (e.shiftKey ? 1 : 0) + (e.altKey ? 2 : 0) + (e.ctrlKey ? 4 : 0);
    const meta = e.altKey ? esc : '';
    const letters: Record<string, string> = { ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D', Home: 'H', End: 'F' };
    if (letters[e.key]) return mod > 1 ? `${esc}[1;${mod}${letters[e.key]}` : esc + (appKeys ? 'O' : '[') + letters[e.key];
    const fn: Record<string, string> = { F1: 'P', F2: 'Q', F3: 'R', F4: 'S' };
    if (fn[e.key]) return mod > 1 ? `${esc}[1;${mod}${fn[e.key]}` : `${esc}O${fn[e.key]}`;
    const tilde: Record<string, number> = { Insert: 2, Delete: 3, PageUp: 5, PageDown: 6, F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21, F11: 23, F12: 24 };
    if (tilde[e.key]) return `${esc}[${tilde[e.key]}${mod > 1 ? `;${mod}` : ''}~`;
    if (e.key === 'Enter') return `${meta}\r`;
    if (e.key === 'Escape') return `${meta}${esc}`;
    if (e.key === 'Backspace') return meta + (e.ctrlKey ? '\b' : '\u007f');
    if (e.key === 'Tab') return e.shiftKey ? `${esc}[Z` : `${meta}\t`;
    if ([...e.key].length !== 1) return null;
    if (e.ctrlKey) {
      const c = e.key.toUpperCase().charCodeAt(0);
      if (c >= 64 && c <= 95) return meta + String.fromCharCode(c - 64);
      if (e.key === ' ') return `${meta}\u0000`;
      if (e.key === '/') return `${meta}\u001f`;
      if (e.key === '?') return `${meta}\u007f`;
      return null;
    }
    return e.altKey ? meta + e.key : null;
  }
}
