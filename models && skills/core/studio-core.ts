/**
 * What every Studio tool is made of (owner, 2027-01-01: tools beside the chat, "like text editor or 3d modeling", "make it
 * unique"; docs/STUDIO.md). Three ideas, all in here:
 *
 *   1. Everything is also plain text. toText() writes any piece out, fromText() reads it back, so a person, the AI or a
 *      file can make a sheet, a plan or a 3D model by writing a few lines.
 *   2. Everything can use everything. "Budget!B4" is a value of another piece: in a sheet's formula, between {{ }} in any
 *      text, or after "=" in the size of a 3D part.
 *   3. One copy of the rules. The server, the AI's tool and the page all run this one function. Its source is copied into
 *      the page (studioCore.toString()), so it uses nothing from outside itself and never says a closing script tag.
 */
export type StudioKind = 'doc' | 'sheet' | 'slides' | 'board' | 'model' | 'calendar' | 'tasks' | 'form';
export interface StudioPiece { id: string; kind: StudioKind; name: string; data: any; rev: number; at: number; by: string }

export function studioCore() {
  const KINDS: Record<string, { name: string; what: string; format: string }> = {
    doc: { name: 'Writing', what: 'Letters, notes and reports', format: '# Heading, - list, 1. numbers, [ ] to do, > quote, **bold**, *italic*. {{Budget!B4}} shows a value of another piece and a line [[Name]] shows its picture.' },
    sheet: { name: 'Sheet', what: 'Tables, sums and charts', format: 'One row a line, cells split by commas (quotes around a comma). =SUM(B2:B9) is a formula. A line "chart: bar A1:B5" draws a chart.' },
    slides: { name: 'Slides', what: 'Something to show', format: '# Title, then the words of the slide. --- starts the next slide. A line [[Name]] shows another piece. A line "Notes: ..." is for the speaker only.' },
    board: { name: 'Board', what: 'Draw, sketch and plan', format: 'One shape a line: box X Y WIDTH HEIGHT "words", oval X Y WIDTH HEIGHT "words", note X Y "words", text X Y "words", line X Y X2 Y2, arrow X Y X2 Y2, pen X Y X Y ... The board is 1600 wide and 1000 high.' },
    model: { name: '3D model', what: 'Solid shapes you can print', format: 'One part a line, in millimetres: box WIDTH DEPTH HEIGHT, cylinder ACROSS ACROSS HEIGHT, cone, ball, wedge or ring the same way. Then "at X Y Z" (the middle of its underside), "turn X Y Z" in degrees, a shade (white, silver, grey, dark, green, pink), and "hole" to cut it out. A size can be =Budget!B4.' },
    calendar: { name: 'Calendar', what: 'Days and times', format: 'One event a line: 2027-01-31 14:00 60m What it is. Leave the time out for the whole day.' },
    tasks: { name: 'Tasks', what: 'Who does what, and when', format: 'One task a line: [ ] to do, [~] being done, [x] done, then the task, @who, due 2027-01-31.' },
    form: { name: 'Form', what: 'Ask questions, collect answers', format: 'One question a line: ? Your name (text), ? How old (number), ? Coming (yes/no), ? Food (choice: pizza | soup). A line "= Sam, 31, yes, soup" is one answer.' },
  };
  const SHADES: Record<string, string> = { white: '#f0f0f0', silver: '#b9b9b9', grey: '#7d7d7d', dark: '#444444', green: '#8fe3a8', pink: '#ff9aa8' };
  const MAX = { rows: 1000, cols: 52, items: 3000, text: 1_000_000, parts: 60 };

  const str = (v: any, max = 2000): string => (v === null || v === undefined ? '' : String(v)).slice(0, max);
  const numOr = (v: any, d: number): number => { const n = Number(v); return Number.isFinite(n) ? n : d; };
  const list = (v: any, max = MAX.items): any[] => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === 'object') : []);
  const isDate = (s: any): boolean => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s)); if (!m) return false; const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; };
  const fit = (n: number): number => Number(n.toPrecision(12));

  // ── names of cells ──
  function colName(i: number): string { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; }
  function cellAt(ref: string): { c: number; r: number } | null {
    const m = /^([A-Z]{1,2})([1-9]\d{0,3})$/.exec(String(ref).toUpperCase());
    if (!m) return null;
    let c = 0;
    for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
    return c <= MAX.cols && +m[2] <= MAX.rows ? { c: c - 1, r: +m[2] - 1 } : null;
  }
  const refOf = (c: number, r: number): string => colName(c) + (r + 1);
  function used(cells: Record<string, string>): { cols: number; rows: number } {
    let cols = 0, rows = 0;
    for (const k of Object.keys(cells)) { const a = cellAt(k); if (a) { cols = Math.max(cols, a.c + 1); rows = Math.max(rows, a.r + 1); } }
    return { cols, rows };
  }

  // ── a piece, rebuilt from checked parts ──
  const PARTS = ['box', 'cylinder', 'cone', 'ball', 'wedge', 'ring'];
  const SHAPES = ['box', 'oval', 'note', 'text', 'line', 'arrow', 'pen'];
  const TYPES = ['text', 'number', 'yes/no', 'choice'];
  const shade = (v: any, d: string): string => (Object.prototype.hasOwnProperty.call(SHADES, v) ? v : d);
  /** A number, or a formula kept as it was written. */
  const size = (v: any, d: number): number | string => (typeof v === 'string' && v.trim()[0] === '=' ? v.trim().slice(0, 200) : numOr(v, d));
  function clean(kind: string, d: any): any {
    d = d && typeof d === 'object' ? d : {};
    if (kind === 'doc') return { text: str(d.text, MAX.text) };
    if (kind === 'sheet') {
      const cells: Record<string, string> = {};
      for (const [k, v] of Object.entries(d.cells || {})) { const s = str(v, 4000); if (cellAt(k) && s !== '') cells[k.toUpperCase()] = s; }
      const out: any = { cells };
      const c = d.chart;
      if (c && /^[A-Z]{1,2}\d{1,4}:[A-Z]{1,2}\d{1,4}$/i.test(c.range || '')) out.chart = { type: c.type === 'line' ? 'line' : 'bar', range: String(c.range).toUpperCase() };
      return out;
    }
    if (kind === 'slides') return { slides: list(d.slides, 300).map((s) => ({ title: str(s.title, 300), body: str(s.body, 8000), piece: str(s.piece, 80), notes: str(s.notes, 8000) })) };
    if (kind === 'board') {
      return { items: list(d.items).filter((i) => SHAPES.includes(i.k)).map((i) => {
        const o: any = { k: i.k, c: shade(i.c, 'silver') };
        if (i.k === 'pen') { o.p = (Array.isArray(i.p) ? i.p : []).slice(0, 4000).map((n: any) => Math.round(numOr(n, 0))); if (o.p.length % 2) o.p.pop(); return o; }
        o.x = Math.round(numOr(i.x, 0)); o.y = Math.round(numOr(i.y, 0));
        if (i.k === 'line' || i.k === 'arrow') { o.x2 = Math.round(numOr(i.x2, 100)); o.y2 = Math.round(numOr(i.y2, 100)); return o; }
        if (i.k === 'box' || i.k === 'oval') { o.w = Math.max(4, Math.round(numOr(i.w, 200))); o.h = Math.max(4, Math.round(numOr(i.h, 100))); }
        o.text = str(i.text, 2000);
        return o;
      }).filter((i) => i.k !== 'pen' || i.p.length >= 4) };
    }
    if (kind === 'model') {
      return { parts: list(d.parts, MAX.parts).filter((p) => PARTS.includes(p.k)).map((p) => ({
        k: p.k, w: size(p.w, 20), d: size(p.d, 20), h: size(p.h, 20), x: size(p.x, 0), y: size(p.y, 0), z: size(p.z, 0),
        rx: size(p.rx, 0), ry: size(p.ry, 0), rz: size(p.rz, 0), c: shade(p.c, 'silver'), hole: p.hole === true })) };
    }
    if (kind === 'calendar') {
      return { events: list(d.events).filter((e) => isDate(e.date)).map((e) => ({ date: e.date, time: /^([01]\d|2[0-3]):[0-5]\d$/.test(e.time || '') ? e.time : '', mins: Math.min(1440, Math.max(5, Math.round(numOr(e.mins, 60)))), title: str(e.title, 300) }))
        .sort((a, b) => (a.date + (a.time || '00:00') < b.date + (b.time || '00:00') ? -1 : a.date + (a.time || '00:00') > b.date + (b.time || '00:00') ? 1 : 0)) };
    }
    if (kind === 'tasks') return { tasks: list(d.tasks).map((t) => ({ title: str(t.title, 500).replace(/\s+/g, ' '), state: ['todo', 'doing', 'done'].includes(t.state) ? t.state : 'todo', who: str(t.who, 40).trim().replace(/[@\s]+/g, '-'), due: isDate(t.due) ? t.due : '' })) };
    if (kind === 'form') {
      const questions = list(d.questions, 100).map((q) => ({ q: str(q.q, 300).replace(/\s+/g, ' '), type: TYPES.includes(q.type) ? q.type : 'text', options: (Array.isArray(q.options) ? q.options : []).slice(0, 30).map((o: any) => str(o, 100).replace(/[|()\n]/g, ' ').trim()).filter(Boolean) }));
      return { questions, answers: (Array.isArray(d.answers) ? d.answers : []).filter(Array.isArray).slice(0, 5000).map((a: any[]) => questions.map((_, i) => str(a[i], 2000))) };
    }
    return {};
  }
  const blank = (kind: string): any => clean(kind, kind === 'slides' ? { slides: [{ title: '', body: '' }] } : kind === 'model' ? { parts: [{ k: 'box', w: 40, d: 40, h: 20 }] } : {});

  // ── as text, and back ──
  const quote = (s: string): string => (/[",\n]/.test(s) || s !== s.trim() ? '"' + s.replace(/"/g, '""') + '"' : s);
  function csvRows(text: string, sep?: string): string[][] {
    const first = text.split('\n')[0];
    const by = sep || (first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',');
    const rows: string[][] = [[]];
    let cell = '', inside = false, quoted = false;
    const push = () => { rows[rows.length - 1].push(quoted ? cell : cell.trim()); cell = ''; quoted = false; };
    // A comma between the brackets of a formula does not end the cell: =IF(A1>2, 1, 0) needs no quotes.
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inside) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else inside = false; } else cell += ch; continue; }
      const formula = cell.trimStart()[0] === '=';
      if (ch === '"' && !cell.trim() && !formula) { inside = quoted = true; cell = ''; }
      else if (ch === '"' && formula) { const end = text.indexOf('"', i + 1); const stop = end < 0 || text.slice(i, end).includes('\n') ? i : end; cell += text.slice(i, stop + 1); i = stop; }
      else if (ch === by && !(formula && depth > 0)) { push(); depth = 0; }
      else if (ch === '\n') { push(); depth = 0; rows.push([]); }
      else if (ch !== '\r') { cell += ch; if (formula && ch === '(') depth++; if (formula && ch === ')') depth--; }
    }
    push();
    return rows;
  }
  function toText(kind: string, d: any): string {
    if (kind === 'doc') return d.text;
    if (kind === 'sheet') {
      const u = used(d.cells), lines: string[] = [];
      for (let r = 0; r < u.rows; r++) { const row: string[] = []; for (let c = 0; c < u.cols; c++) { const v = d.cells[refOf(c, r)] ?? ''; row.push(v[0] === '=' && !v.includes('\n') ? v : quote(v)); } lines.push(row.join(', ').replace(/(, )+$/, '')); }
      if (d.chart) lines.push('chart: ' + d.chart.type + ' ' + d.chart.range);
      return lines.join('\n');
    }
    if (kind === 'slides') return d.slides.map((s: any) => ['# ' + s.title, s.body, s.piece ? '[[' + s.piece + ']]' : '', s.notes ? 'Notes: ' + s.notes.replace(/\n/g, ' ') : ''].filter(Boolean).join('\n')).join('\n---\n');
    const words = (s: string) => (s ? ' "' + s.replace(/"/g, "'").replace(/\n/g, '\\n') + '"' : '');
    const tint = (c: string) => (c === 'silver' ? '' : ' ' + c);
    if (kind === 'board') return d.items.map((i: any) => i.k + ' ' + (i.k === 'pen' ? i.p.join(' ') : i.k === 'line' || i.k === 'arrow' ? [i.x, i.y, i.x2, i.y2].join(' ') : [i.x, i.y, ...(i.w ? [i.w, i.h] : [])].join(' ') + words(i.text)) + tint(i.c)).join('\n');
    if (kind === 'model') {
      const n = (v: any) => (typeof v === 'string' ? v.replace(/('[^']*'!|"[^"]*")|\s+/g, (_, q) => q || '') : String(v));
      return d.parts.map((p: any) => [p.k, n(p.w), n(p.d), n(p.h), ...(p.x || p.y || p.z ? ['at', n(p.x), n(p.y), n(p.z)] : []), ...(p.rx || p.ry || p.rz ? ['turn', n(p.rx), n(p.ry), n(p.rz)] : []), ...(p.c === 'silver' ? [] : [p.c]), ...(p.hole ? ['hole'] : [])].join(' ')).join('\n');
    }
    if (kind === 'calendar') return d.events.map((e: any) => e.date + (e.time ? ' ' + e.time + ' ' + e.mins + 'm' : '') + ' ' + e.title).join('\n');
    if (kind === 'tasks') return d.tasks.map((t: any) => ({ todo: '[ ] ', doing: '[~] ', done: '[x] ' } as any)[t.state] + t.title + (t.who ? ' @' + t.who : '') + (t.due ? ' due ' + t.due : '')).join('\n');
    if (kind === 'form') return [...d.questions.map((q: any) => '? ' + q.q + ' (' + q.type + (q.type === 'choice' ? ': ' + q.options.join(' | ') : '') + ')'), ...d.answers.map((a: string[]) => '= ' + a.map(quote).join(', '))].join('\n');
    return '';
  }
  /** The lines that could not be read are in `skipped`, so nobody is told it all worked when it did not. */
  function fromText(kind: string, text: string): { data: any; skipped: string[] } {
    text = str(text, MAX.text).replace(/\r\n?/g, '\n');
    const skipped: string[] = [];
    if (kind === 'doc') return { data: clean('doc', { text }), skipped };
    if (kind === 'sheet') {
      let chart: any = null;
      const kept = text.replace(/^\n+|\s+$/g, '').split('\n').filter((l) => {
        const m = /^\s*chart:\s*(bar|line)\s+([A-Z]{1,2}\d+:[A-Z]{1,2}\d+)\s*$/i.exec(l);
        if (m) chart = { type: m[1].toLowerCase(), range: m[2] };
        return !m;
      });
      const table = kept.length > 1 && kept.filter((l) => l.trim()).every((l) => /^\s*\|.*\|\s*$/.test(l));
      const rows = table ? kept.filter((l) => l.trim() && !/^[\s|:-]+$/.test(l)).map((l) => l.trim().slice(1, -1).split('|').map((c) => c.trim().replace(/^\*\*(.*)\*\*$/, '$1'))) : csvRows(kept.join('\n'));
      const cells: any = {};
      rows.forEach((row, r) => row.forEach((v, c) => { if (v !== '') { if (r < MAX.rows && c < MAX.cols) cells[refOf(c, r)] = v; else if (c === 0) skipped.push(row.join(', ')); } }));
      return { data: clean('sheet', { cells, chart }), skipped };
    }
    if (kind === 'slides') {
      const slides = text.split(/^\s*-{3,}\s*$/m).flatMap((part) => part.split(/\n(?=# )/)).map((part) => {
        const s: any = { title: '', body: '', piece: '', notes: '' }, body: string[] = [];
        for (const l of part.trim().split('\n')) {
          const h = /^#{1,3}\s+(.*)$/.exec(l), e = /^\s*\[\[(.+)\]\]\s*$/.exec(l), n = /^Notes:\s*(.*)$/i.exec(l);
          if (h && !s.title) s.title = h[1]; else if (e && !s.piece) s.piece = e[1].trim(); else if (n) s.notes = n[1]; else if (!/^#\s*$/.test(l)) body.push(l);
        }
        s.body = body.join('\n').trim();
        return s;
      }).filter((s, i, all) => s.title || s.body || s.piece || all.length === 1);
      return { data: clean('slides', { slides }), skipped };
    }
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean), out: any[] = [], answers: string[][] = [];
    for (const l of lines) {
      let got: any = null;
      if (kind === 'board') {
        const m = /^(?:[-*]\s+)?(box|oval|note|text|line|arrow|pen)\s+([-\d.\s,]+?)\s*(?:"([^"]*)")?\s*(white|silver|grey|dark|green|pink)?$/i.exec(l);
        const n = m ? m[2].trim().split(/[\s,]+/).map(Number) : [];
        const k = m ? m[1].toLowerCase() : '', need = ({ box: 4, oval: 4, line: 4, arrow: 4, pen: 4, note: 2, text: 2 } as any)[k];
        if (m && n.length >= need && n.every(Number.isFinite)) {
          got = { k, c: (m[4] || 'silver').toLowerCase(), x: n[0], y: n[1], text: (m[3] || '').replace(/\\n/g, '\n') };
          if (k === 'pen') got.p = n; else if (k === 'line' || k === 'arrow') { got.x2 = n[2]; got.y2 = n[3]; } else if (need === 4) { got.w = n[2]; got.h = n[3]; }
        }
      } else if (kind === 'model') {
        const t = (l.replace(/^[-*]\s+/, '').match(/(?:'[^']*'!|"[^"]*"|\S)+/g) ?? ['']), k = ({ sphere: 'ball', cube: 'box', tube: 'ring' } as any)[t[0].toLowerCase()] || t[0].toLowerCase();
        if (PARTS.includes(k)) {
          const val = (s: string) => (s === undefined ? NaN : s[0] === '=' ? s : Number(s.replace(/,$|mm$/g, '')));
          const ok = (v: any) => typeof v === 'string' || Number.isFinite(v);
          const nums: any[] = [];
          let i = 1, good = true;
          while (i < t.length && ok(val(t[i])) && nums.length < 3) nums.push(val(t[i++]));
          got = { k, w: nums[0], d: nums[1] ?? nums[0], h: nums[2] ?? nums[1] ?? nums[0] };
          if (k === 'cylinder' && nums.length === 2) { got.d = nums[0]; got.h = nums[1]; }
          good = nums.length > 0;
          while (i < t.length && good) {
            const w = t[i].toLowerCase();
            if (w === 'at' || w === 'turn') { const v = [val(t[i + 1]), val(t[i + 2]), val(t[i + 3])]; good = v.every(ok); if (w === 'at') [got.x, got.y, got.z] = v; else [got.rx, got.ry, got.rz] = v; i += 4; }
            else if (w === 'hole') { got.hole = true; i++; }
            else if (Object.prototype.hasOwnProperty.call(SHADES, w)) { got.c = w; i++; }
            else good = false;
          }
          if (!good) got = null;
        }
      } else if (kind === 'calendar') {
        const m = /^(?:[-*]\s+)?(\d{4}-\d\d-\d\d)(?:[ T]+(\d{1,2}:\d\d))?(?:\s+(\d+)\s*(m|min|h)\b)?[\s:,-]*(.*)$/i.exec(l);
        if (m && isDate(m[1]) && m[5]) got = { date: m[1], time: m[2] ? m[2].padStart(5, '0') : '', mins: m[3] ? +m[3] * (/h/i.test(m[4]) ? 60 : 1) : 60, title: m[5] };
      } else if (kind === 'tasks') {
        const m = /^(?:(?:[-*]|\d+[.)])\s*)?(?:\[([ x~])\]\s*)?(.+)$/i.exec(l);
        if (m && !/^#/.test(l)) {
          let title = m[2], who = '', due = '';
          title = title.replace(/\s+due:?\s+(\d{4}-\d\d-\d\d)\b/i, (_, d) => { due = d; return ''; }).replace(/(?:^|\s)@([^\s@]+)/, (_, w) => { who = w; return ''; }).trim();
          if (title) got = { title, who, due, state: m[1] === '~' ? 'doing' : /x/i.test(m[1] || '') ? 'done' : 'todo' };
        }
      } else if (kind === 'form') {
        if (l[0] === '=') { answers.push(csvRows(l.slice(1).trim(), ',')[0]); continue; }
        const m = /^(?:\?|[-*]|\d+[.)])?\s*(.+?)\s*(?:\((text|number|yes\/no|choice)\s*(?::\s*(.*))?\))?$/i.exec(l);
        if (m) got = { q: m[1], type: (m[2] || 'text').toLowerCase(), options: (m[3] || '').split('|') };
      }
      if (got) out.push(got); else skipped.push(l);
    }
    const key = ({ board: 'items', model: 'parts', calendar: 'events', tasks: 'tasks', form: 'questions' } as any)[kind];
    return { data: clean(kind, { [key]: out, answers }), skipped };
  }
  /** What `text` says, added to what is there. */
  function add(kind: string, data: any, text: string): { data: any; skipped: string[]; added: number } {
    const { data: n, skipped } = fromText(kind, text);
    if (kind === 'doc') return { data: clean(kind, { text: (data.text.trimEnd() ? data.text.trimEnd() + '\n\n' : '') + n.text.trim() }), skipped, added: n.text.trim() ? 1 : 0 };
    if (kind === 'sheet') {
      // Under what is there, with the formulas' own rows moved along.
      const at = used(data.cells).rows, cells: any = { ...data.cells }, move = (f: string) => f.replace(/("[^"]*")|(?<![!\w'])(\$?[A-Z]{1,2}\$?)(\d{1,4})(?![\w(!])/gi, (m, q, c, r) => (q ? m : c + (Number(r) + at)));
      for (const [k, v] of Object.entries<string>(n.cells)) { const a = cellAt(k); if (a && a.r + at < MAX.rows) cells[refOf(a.c, a.r + at)] = v[0] === '=' && at ? move(v) : v; }
      const chart = n.chart ? { type: n.chart.type, range: n.chart.range.replace(/\d+/g, (r: string) => String(Number(r) + at)) } : data.chart;
      return { data: clean(kind, { cells, chart }), skipped, added: Object.keys(n.cells).length };
    }
    const key = ({ slides: 'slides', board: 'items', model: 'parts', calendar: 'events', tasks: 'tasks', form: 'questions' } as any)[kind];
    const empty = kind === 'slides' && data.slides.length === 1 && !data.slides[0].title && !data.slides[0].body && !data.slides[0].piece;
    const answers = kind === 'form' ? [...data.answers, ...n.answers] : undefined;
    return { data: clean(kind, { [key]: [...(empty ? [] : data[key]), ...n[key]], answers }), skipped, added: n[key].length + (kind === 'form' ? n.answers.length : 0) };
  }

  // ── values: formulas, and one piece used in another ──
  class Oops extends Error {}
  const fail = (code: string): never => { throw new Oops(code); };
  const dayNumber = (s: string): number => Math.round(Date.parse(s + 'T00:00:00Z') / 86400000);
  const today = (): string => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  /** `find(name)` gives a piece, or null. Each calc() answers for the pieces as they are now: make a new one after a change. */
  function calc(find: (name: string) => { name: string; kind: string; data: any } | null) {
    const known = new Map<string, any>(), busy = new Set<string>();
    function raw(piece: any, ref: string): any {
      const key = piece.name.toLowerCase() + '!' + ref;
      if (known.has(key)) { const v = known.get(key); if (v instanceof Oops) throw v; return v; }
      if (busy.has(key) || busy.size > 400) fail('#LOOP');
      busy.add(key);
      let v: any;
      try {
        const s = piece.data.cells[ref];
        v = s === undefined ? '' : s[0] === '=' ? run(s.slice(1), piece) : /^\s*-?\d[\d ]*(\.\d+)?\s*$/.test(s) ? Number(s.replace(/\s/g, '')) : /^-?\d+(\.\d+)?%$/.test(s) ? fit(parseFloat(s) / 100) : s;
        if (Array.isArray(v)) v = v.length === 1 ? v[0] : fail('#MANY');
      } catch (e) { v = e instanceof Oops ? e : new Oops('#ERROR'); } finally { busy.delete(key); }
      known.set(key, v);
      if (v instanceof Oops) throw v;
      return v;
    }
    /** What a piece that is not a sheet can be asked: Plan!done, Trip!next, Mug!volume, Survey!Q2. */
    function fact(p: any, name: string): any {
      const d = p.data, n = name.toLowerCase();
      if (p.kind === 'tasks') { const c = (s: string) => d.tasks.filter((t: any) => t.state === s).length, all = d.tasks.length; const f: any = { total: all, todo: c('todo'), doing: c('doing'), done: c('done'), open: all - c('done'), percent: all ? Math.round((100 * c('done')) / all) : 0 }; if (n in f) return f[n]; }
      if (p.kind === 'calendar') { const next = d.events.find((e: any) => e.date >= today()); const f: any = { total: d.events.length, next: next ? next.title : '', nextdate: next ? next.date : '', days: next ? dayNumber(next.date) - dayNumber(today()) : '' }; if (n in f) return f[n]; }
      if (p.kind === 'doc') { const w = d.text.replace(/[#*>_~`[\]{}-]+/g, ' ').trim(); const f: any = { words: w ? w.split(/\s+/).length : 0 }; if (n in f) return f[n]; }
      if (p.kind === 'slides' && n === 'total') return d.slides.length;
      if (p.kind === 'board' && n === 'total') return d.items.length;
      if (p.kind === 'model') {
        const key = p.name.toLowerCase() + '!*';
        if (busy.has(key)) fail('#LOOP');
        let f: any = known.get(key);
        if (!f) { busy.add(key); try { f = measure(mesh(p.data, num)); known.set(key, f); } finally { busy.delete(key); } }
        if (n in f) return f[n];
      }
      if (p.kind === 'form') {
        if (n === 'answers' || n === 'total') return d.answers.length;
        const m = /^q(\d+)$/.exec(n);
        if (m && d.questions[+m[1] - 1]) { // a number: the average. Anything else: the answer given most.
          const a = d.answers.map((r: string[]) => r[+m[1] - 1]).filter((v: string) => v !== '');
          if (!a.length) return '';
          if (d.questions[+m[1] - 1].type === 'number') { const v = a.map(Number).filter(Number.isFinite); return v.length ? fit(v.reduce((x: number, y: number) => x + y, 0) / v.length) : ''; }
          const c: any = Object.create(null); a.forEach((v: string) => { c[v] = (c[v] || 0) + 1; });
          return Object.keys(c).sort((x, y) => c[y] - c[x])[0];
        }
      }
      return fail('#NAME?');
    }
    function pieceNamed(name: string): any { return find(name) || fail('#NO PIECE'); }
    function range(p: any, a: string, b: string): any[] {
      if (p.kind !== 'sheet') fail('#NAME?');
      const s = cellAt(a), e = cellAt(b); if (!s || !e) return fail('#REF!');
      const out: any[] = [];
      for (let r = Math.min(s.r, e.r); r <= Math.max(s.r, e.r); r++) for (let c = Math.min(s.c, e.c); c <= Math.max(s.c, e.c); c++) out.push(raw(p, refOf(c, r)));
      (out as any).wide = Math.abs(s.c - e.c) + 1;
      return out;
    }
    const n1 = (v: any): number => { if (Array.isArray(v)) v = v.length === 1 ? v[0] : fail('#MANY'); if (v === '' || v === undefined) return 0; if (typeof v === 'boolean') return v ? 1 : 0; const x = Number(v); return Number.isFinite(x) ? x : fail('#VALUE!'); };
    const one = (v: any): any => (Array.isArray(v) ? (v.length === 1 ? v[0] : fail('#MANY')) : v);
    const nums = (args: any[]): number[] => args.flatMap((a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'number') : [n1(a)]));
    const day = (v: any): number => { v = one(v); return typeof v === 'number' ? v : isDate(v) ? dayNumber(v) : fail('#DATE?'); };
    const same = (a: any, b: any): boolean => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b || (a === '' && b === 0) || (a === 0 && b === ''));
    function test(v: any, want: any): boolean {
      const m = typeof want === 'string' ? /^(<=|>=|<>|<|>|=)(.*)$/.exec(want) : null;
      if (!m) return same(v, typeof want === 'string' && want !== '' && typeof v === 'number' ? Number(want) : want);
      const w: any = m[2].trim() !== '' && Number.isFinite(Number(m[2])) ? Number(m[2]) : m[2];
      if (m[1] === '=') return same(v, w); if (m[1] === '<>') return !same(v, w);
      if (typeof v !== typeof w) return false;
      return m[1] === '<' ? v < w : m[1] === '>' ? v > w : m[1] === '<=' ? v <= w : v >= w;
    }
    const F: Record<string, (a: any[]) => any> = {
      SUM: (a) => nums(a).reduce((x, y) => x + y, 0), AVERAGE: (a) => { const v = nums(a); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : fail('#DIV/0!'); },
      MIN: (a) => nums(a).reduce((x, y) => Math.min(x, y), Infinity), MAX: (a) => nums(a).reduce((x, y) => Math.max(x, y), -Infinity),
      MEDIAN: (a) => { const v = nums(a).sort((x, y) => x - y), h = v.length >> 1; return !v.length ? fail('#DIV/0!') : v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; },
      COUNT: (a) => nums(a).length, COUNTA: (a) => a.flat().filter((v) => v !== '').length,
      COUNTIF: (a) => [a[0]].flat().filter((v) => test(v, one(a[1]))).length,
      SUMIF: (a) => { const k = [a[0]].flat(), v = a[2] ? [a[2]].flat() : k; return k.reduce((s, x, i) => s + (test(x, one(a[1])) && typeof v[i] === 'number' ? v[i] : 0), 0); },
      VLOOKUP: (a) => { const t = a[1], w = t.wide || 1, c = n1(a[2]); if (c < 1 || c > w) fail('#REF!'); for (let i = 0; i < t.length; i += w) if (same(t[i], one(a[0]))) return t[i + c - 1]; return fail('#NOT FOUND'); },
      ROUND: (a) => { const k = 10 ** n1(a[1] ?? 0), x = n1(a[0]); return (Math.sign(x) * Math.round(Math.abs(fit(x * k)))) / k; }, INT: (a) => Math.floor(n1(a[0])), ABS: (a) => Math.abs(n1(a[0])),
      SQRT: (a) => (n1(a[0]) < 0 ? fail('#NUM!') : Math.sqrt(n1(a[0]))), POWER: (a) => n1(a[0]) ** n1(a[1]), MOD: (a) => { const d = n1(a[1]); return d ? n1(a[0]) - d * Math.floor(n1(a[0]) / d) : fail('#DIV/0!'); }, PI: () => Math.PI,
      SIN: (a) => Math.sin(n1(a[0])), COS: (a) => Math.cos(n1(a[0])), TAN: (a) => Math.tan(n1(a[0])),
      AND: (a) => a.flat().every(Boolean), OR: (a) => a.flat().some(Boolean), NOT: (a) => !one(a[0]),
      LEN: (a) => String(one(a[0])).length, UPPER: (a) => String(one(a[0])).toUpperCase(), LOWER: (a) => String(one(a[0])).toLowerCase(), TRIM: (a) => String(one(a[0])).trim(),
      CONCAT: (a) => a.flat().map(show).join(''), TODAY: () => today(), DAYS: (a) => day(a[0]) - day(a[1]),
    };
    /** One formula, without its "=". `home` is the sheet it stands in. */
    function run(src: string, home: any): any {
      const T = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|"((?:[^"]|"")*)"|'([^']+)'!|([\p{L}_][\p{L}\p{N}_-]*)!|(\$?[A-Za-z]{1,2}\$?[1-9]\d{0,3})(?![\p{L}\p{N}_(])|([\p{L}_][\p{L}\p{N}_]*)|(<=|>=|<>|[-+*/^&=<>(),:%;]))/uy;
      const toks: any[] = [];
      let at = 0;
      while (at < src.length) {
        T.lastIndex = at;
        const m = T.exec(src);
        if (!m) { if (!src.slice(at).trim()) break; fail('#ERROR'); }
        at = T.lastIndex;
        toks.push(m[1] !== undefined ? { n: Number(m[1]) } : m[2] !== undefined ? { s: m[2].replace(/""/g, '"') } : m[3] !== undefined || m[4] !== undefined ? { p: m[3] ?? m[4] } : m[5] ? { r: m[5].replace(/\$/g, '').toUpperCase() } : m[6] ? { w: m[6] } : { o: m[7] === ';' ? ',' : m[7] });
      }
      let i = 0, deep = 0;
      const op = (...o: string[]) => (toks[i] && o.includes(toks[i].o) ? toks[i++].o : null);
      function place(p: any): any {
        const t = toks[i++];
        if (t && t.r && p && p.kind === 'sheet') { if (op(':')) { const e = toks[i++]; return e && e.r ? range(p, t.r, e.r) : fail('#REF!'); } return cellAt(t.r) ? raw(p, t.r) : fail('#REF!'); }
        if (t && p && (t.w || t.r)) return fact(p, t.w || t.r);
        return fail('#REF!');
      }
      function atom(): any {
        if (++deep > 200) fail('#ERROR');
        try {
          const t = toks[i];
          if (!t) return fail('#ERROR');
          if (t.n !== undefined) { i++; return t.n; }
          if (t.s !== undefined) { i++; return t.s; }
          if (t.p) { i++; return place(pieceNamed(t.p)); }
          if (t.r) return home ? place(home) : fail('#REF!');
          if (t.w) {
            i++;
            const W = t.w.toUpperCase();
            if (!op('(')) return W === 'TRUE' ? true : W === 'FALSE' ? false : fail('#NAME?');
            if (W === 'IF' || W === 'IFERROR') return lazy(W);
            if (!Object.prototype.hasOwnProperty.call(F, W)) fail('#NAME?');
            const a: any[] = [];
            if (!op(')')) { do a.push(compare()); while (op(',')); if (!op(')')) fail('#ERROR'); }
            if (!a.length && W !== 'PI' && W !== 'TODAY') fail('#ERROR');
            return F[W](a);
          }
          if (op('-')) return -n1(atom());
          if (op('+')) return n1(atom());
          if (op('(')) { const v = compare(); if (!op(')')) fail('#ERROR'); return v; }
          return fail('#ERROR');
        } finally { deep--; }
      }
      /** IF and IFERROR only work out the side that is used. */
      function skip(): void { let d = 0; while (i < toks.length) { const o = toks[i].o; if (o === '(') d++; if (o === ')') { if (!d) return; d--; } if (o === ',' && !d) return; i++; } }
      function lazy(W: string): any {
        let v: any, bad = false;
        const from = i;
        if (W === 'IFERROR') { try { v = compare(); if (!(toks[i] && (toks[i].o === ',' || toks[i].o === ')'))) fail('#ERROR'); } catch (e) { bad = true; i = from; skip(); } if (!op(',')) fail('#ERROR'); if (bad) v = compare(); else skip(); }
        else { const yes = one(compare()); v = false; if (!op(',')) fail('#ERROR'); if (yes) v = compare(); else skip(); if (op(',')) { if (yes) skip(); else v = compare(); } }
        if (!op(')')) fail('#ERROR');
        return v;
      }
      function power(): any { let v = atom(); while (op('%')) v = n1(v) / 100; if (op('^')) { const neg = op('-'); const e = n1(power()); v = n1(v) ** (neg ? -e : e); } return v; }
      function times(): any { let v = power(), o; while ((o = op('*', '/'))) { const b = n1(power()); if (o === '/' && !b) fail('#DIV/0!'); v = o === '*' ? n1(v) * b : n1(v) / b; } return v; }
      function plus(): any { let v = times(), o; while ((o = op('+', '-'))) { const b = n1(times()); v = o === '+' ? n1(v) + b : n1(v) - b; } return v; }
      function join(): any { let v = plus(); while (op('&')) v = show(one(v)) + show(one(plus())); return v; }
      function compare(): any { let v = join(), o; while ((o = op('=', '<>', '<', '>', '<=', '>='))) { const a = one(v), b = one(join()); v = o === '=' ? same(a, b) : o === '<>' ? !same(a, b) : (() => { const [x, y] = typeof a === 'string' && typeof b === 'string' ? [a, b] : [n1(a), n1(b)]; return o === '<' ? x < y : o === '>' ? x > y : o === '<=' ? x <= y : x >= y; })(); } return v; }
      const v = compare();
      if (i < toks.length) fail('#ERROR');
      return typeof v === 'number' ? (Number.isFinite(v) ? fit(v) : fail('#NUM!')) : v;
    }
    const safe = (fn: () => any): any => { try { return fn(); } catch (e) { return e instanceof Oops ? e : new Oops('#ERROR'); } };
    function show(v: any): string { return v instanceof Oops ? v.message : v === true ? 'yes' : v === false ? 'no' : Array.isArray(v) ? v.map(show).join(', ') : typeof v === 'number' ? String(fit(v)) : String(v ?? ''); }
    /** A size: a number as it is, or "=..." worked out. What cannot be worked out is 0. */
    function num(v: any): number { if (typeof v !== 'string') return v; const r = safe(() => n1(run(v.slice(1), null))); return typeof r === 'number' ? r : 0; }
    /** One value asked for by name, the way it is written between {{ }}. */
    function look(ask: string): string {
      ask = ask.trim();
      const m = /^'?([^!']+)'?!([A-Za-z]+\d*)$/.exec(ask);
      return show(safe(() => { if (!m) return run(ask.replace(/^=/, ''), null); const p = pieceNamed(m[1].trim()); return p.kind === 'sheet' ? (cellAt(m[2]) ? raw(p, m[2].toUpperCase()) : fail('#REF!')) : fact(p, m[2]); }));
    }
    return {
      cell: (p: any, ref: string) => safe(() => raw(p, ref)), show, num, look,
      bad: (v: any) => v instanceof Oops,
      problem: (s: string) => { const r = safe(() => n1(run(s.slice(1), null))); return r instanceof Oops ? r.message : ''; },
      fill: (text: string) => text.replace(/\{\{([^{}\n]{1,300})\}\}/g, (_, a) => look(a)),
    };
  }

  // ── solids ──
  type V = [number, number, number];
  interface Poly { v: V[]; n: V; w: number; part: number }
  const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  function poly(v: V[], part: number): Poly | null {
    // The normal over the whole outline, so that three corners in a line do no harm.
    let n: V = [0, 0, 0];
    for (let i = 1; i < v.length - 1; i++) { const c = cross(sub(v[i], v[0]), sub(v[i + 1], v[0])); n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]]; }
    const l = Math.hypot(...n);
    if (l < 1e-9) return null;
    n = [n[0] / l, n[1] / l, n[2] / l];
    return { v, n, w: dot(n, v[0]), part };
  }
  /** One part as flat faces, standing on z = 0 around the middle, before it is turned and moved. */
  function faces(k: string, w: number, d: number, h: number): V[][] {
    const N = k === 'ball' ? 24 : 40, a = w / 2, b = d / 2, out: V[][] = [];
    const round = (i: number, r: number, z: number): V => { const t = (2 * Math.PI * (i % N)) / N; return [a * r * Math.cos(t), b * r * Math.sin(t), z]; };
    if (k === 'box') {
      const c: V[] = [[-a, -b, 0], [a, -b, 0], [a, b, 0], [-a, b, 0], [-a, -b, h], [a, -b, h], [a, b, h], [-a, b, h]];
      return [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]].map((f) => f.map((i) => c[i]));
    }
    if (k === 'wedge') { // a ramp, rising to the back
      const c: V[] = [[-a, -b, 0], [a, -b, 0], [a, b, 0], [-a, b, 0], [a, b, h], [-a, b, h]];
      return [[3, 2, 1, 0], [0, 1, 4, 5], [1, 2, 4], [2, 3, 5, 4], [3, 0, 5]].map((f) => f.map((i) => c[i]));
    }
    const ringAt = (r: number, z: number): V[] => Array.from({ length: N }, (_, i) => round(i, r, z));
    if (k === 'cylinder' || k === 'cone') {
      out.push(ringAt(1, 0).reverse());
      if (k === 'cylinder') out.push(ringAt(1, h));
      for (let i = 0; i < N; i++) out.push(k === 'cone' ? [round(i, 1, 0), round(i + 1, 1, 0), [0, 0, h]] : [round(i, 1, 0), round(i + 1, 1, 0), round(i + 1, 1, h), round(i, 1, h)]);
      return out;
    }
    if (k === 'ball') {
      const M = 12, at = (i: number, j: number): V => { const f = (Math.PI * j) / M; return round(i, Math.sin(f), (h / 2) * (1 - Math.cos(f))); };
      for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) out.push(j === 0 ? [at(i, 0), at(i + 1, 1), at(i, 1)] : j === M - 1 ? [at(i, j), at(i + 1, j), at(0, M)] : [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
      return out;
    }
    // ring: a pipe whose hole is 60% of it
    for (let i = 0; i < N; i++) {
      const q = 0.6;
      out.push([round(i, 1, 0), round(i + 1, 1, 0), round(i + 1, 1, h), round(i, 1, h)], [round(i + 1, q, 0), round(i, q, 0), round(i, q, h), round(i + 1, q, h)],
        [round(i, 1, h), round(i + 1, 1, h), round(i + 1, q, h), round(i, q, h)], [round(i + 1, 1, 0), round(i, 1, 0), round(i, q, 0), round(i + 1, q, 0)]);
    }
    return out;
  }
  function solid(p: any, part: number, num: (v: any) => number): Poly[] {
    const [w, d, h] = [p.w, p.d, p.h].map((v) => Math.min(100000, Math.abs(num(v))));
    if (w < 0.01 || d < 0.01 || h < 0.01) return [];
    const r = [p.rx, p.ry, p.rz].map((v) => (num(v) * Math.PI) / 180), at = [p.x, p.y, p.z].map(num);
    const turn = (v: V): V => {
      // Around its own middle, so that a turned part stays where it is.
      let [x, y, z] = [v[0], v[1], v[2] - h / 2];
      [y, z] = [y * Math.cos(r[0]) - z * Math.sin(r[0]), y * Math.sin(r[0]) + z * Math.cos(r[0])];
      [x, z] = [x * Math.cos(r[1]) + z * Math.sin(r[1]), -x * Math.sin(r[1]) + z * Math.cos(r[1])];
      [x, y] = [x * Math.cos(r[2]) - y * Math.sin(r[2]), x * Math.sin(r[2]) + y * Math.cos(r[2])];
      return [x + at[0], y + at[1], z + h / 2 + at[2]];
    };
    return faces(p.k, w, d, h).map((f) => poly(f.map(turn), part)).filter(Boolean) as Poly[];
  }
  /**
   * Cuts `ps` into what is inside and what is outside the solid `by`. The solid's planes are a tree: behind every plane on
   * the way down is inside. A face that lies in one of its planes goes with `flat`: true counts it as inside.
   */
  interface Node { n: V; w: number; front: Node | null; back: Node | null; }
  const EPS = 1e-5;
  function split(p: Poly, n: V, w: number, front: Poly[], back: Poly[], on: (p: Poly) => void): void {
    const d = p.v.map((v) => { const t = dot(n, v) - w; return Math.abs(t) < EPS ? 0 : t; });
    const pos = d.some((t) => t > 0), neg = d.some((t) => t < 0);
    if (!pos && !neg) { on(p); return; }
    if (!neg) { front.push(p); return; }
    if (!pos) { back.push(p); return; }
    const f: V[] = [], b: V[] = [];
    p.v.forEach((v, i) => {
      const j = (i + 1) % p.v.length, u = p.v[j];
      if (d[i] >= 0) f.push(v); if (d[i] <= 0) b.push(v);
      if (d[i] * d[j] < 0) { const t = d[i] / (d[i] - d[j]), m: V = [v[0] + t * (u[0] - v[0]), v[1] + t * (u[1] - v[1]), v[2] + t * (u[2] - v[2])]; f.push(m); b.push(m); }
    });
    if (f.length > 2) front.push({ ...p, v: f }); if (b.length > 2) back.push({ ...p, v: b });
  }
  function tree(ps: Poly[]): Node | null {
    if (!ps.length) return null;
    const mid = ps[ps.length >> 1], f: Poly[] = [], b: Poly[] = [];
    for (const p of ps) if (p !== mid) split(p, mid.n, mid.w, f, b, () => undefined);
    return { n: mid.n, w: mid.w, front: tree(f), back: tree(b) };
  }
  function sort(ps: Poly[], t: Node | null, flat: (same: boolean) => boolean, inside: Poly[], outside: Poly[]): void {
    if (!t || !ps.length) return;
    const f: Poly[] = [], b: Poly[] = [];
    for (const p of ps) split(p, t.n, t.w, f, b, (q) => { (flat(dot(q.n, t.n) > 0) ? b : f).push(q); });
    if (t.front) sort(f, t.front, flat, inside, outside); else outside.push(...f);
    if (t.back) sort(b, t.back, flat, inside, outside); else inside.push(...b);
  }
  const flip = (p: Poly): Poly => ({ v: p.v.slice().reverse(), n: [-p.n[0], -p.n[1], -p.n[2]], w: -p.w, part: p.part });
  const boundsOf = (ps: Poly[]) => { const lo: V = [Infinity, Infinity, Infinity], hi: V = [-Infinity, -Infinity, -Infinity]; for (const p of ps) for (const v of p.v) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); } return { lo, hi }; };
  const apart = (a: Poly[], b: Poly[]): boolean => { const p = boundsOf(a), q = boundsOf(b); return [0, 1, 2].some((k) => p.lo[k] > q.hi[k] + EPS || q.lo[k] > p.hi[k] + EPS); };
  function join2(a: Poly[], b: Poly[]): Poly[] {
    if (!a.length || !b.length || apart(a, b)) return [...a, ...b];
    const out: Poly[] = [], none: Poly[] = [];
    sort(a, tree(b), () => false, none, out); // a face they share is kept once, from a
    sort(b, tree(a), () => true, none, out);
    // Two faces back to back (one part standing on another) are inside the whole: both go.
    const out2: Poly[] = [], gone: Poly[] = [];
    const back = out.filter((p) => a.some((x) => x.part === p.part));
    sort(back, tree(b), (same) => !same, gone, out2);
    return [...out2, ...out.filter((p) => !back.includes(p))];
  }
  function cut(a: Poly[], b: Poly[]): Poly[] {
    if (!a.length || !b.length || apart(a, b)) return a;
    const out: Poly[] = [], wall: Poly[] = [], none: Poly[] = [];
    sort(a, tree(b), (same) => same, none, out);
    sort(b, tree(a), () => false, wall, none);
    return [...out, ...wall.map(flip)];
  }
  /** All parts as one solid, holes cut out. */
  function mesh(data: any, num: (v: any) => number): Poly[] {
    const all = data.parts.map((p: any, i: number) => ({ hole: p.hole, ps: solid(p, i, num) }));
    let out: Poly[] = [];
    for (const s of all) if (!s.hole) out = join2(out, s.ps);
    for (const s of all) if (s.hole) out = cut(out, s.ps);
    return out;
  }
  function measure(ps: Poly[]): { width: number; depth: number; height: number; volume: number; faces: number } {
    if (!ps.length) return { width: 0, depth: 0, height: 0, volume: 0, faces: 0 };
    const { lo, hi } = boundsOf(ps), two = (n: number) => Math.round(n * 100) / 100;
    let v = 0;
    for (const p of ps) for (let i = 1; i < p.v.length - 1; i++) v += dot(p.v[0], cross(p.v[i], p.v[i + 1])) / 6;
    return { width: two(hi[0] - lo[0]), depth: two(hi[1] - lo[1]), height: two(hi[2] - lo[2]), volume: two(v / 1000), faces: ps.length };
  }
  /** The file 3D printers read, as text. */
  function stl(ps: Poly[], name: string): string {
    const f = (n: number) => String(Math.round(n * 1e5) / 1e5), out = ['solid ' + name.replace(/\s+/g, '_')];
    for (const p of ps) for (let i = 1; i < p.v.length - 1; i++) out.push('facet normal ' + p.n.map(f).join(' '), 'outer loop', ...[p.v[0], p.v[i], p.v[i + 1]].map((v) => 'vertex ' + v.map(f).join(' ')), 'endloop', 'endfacet');
    return [...out, 'endsolid', ''].join('\n');
  }

  /** The values of a sheet's chart: the first column names them, the last column measures them. */
  function chartOf(piece: any, c: ReturnType<typeof calc>): { title: string; names: string[]; values: number[] } | null {
    const ch = piece.data.chart; if (!ch) return null;
    const [a, b] = ch.range.split(':').map(cellAt); if (!a || !b) return null;
    const c0 = Math.min(a.c, b.c), c1 = Math.max(a.c, b.c), names: string[] = [], values: number[] = [];
    let title = '';
    for (let r = Math.min(a.r, b.r); r <= Math.max(a.r, b.r); r++) {
      const v = c.cell(piece, refOf(c1, r)), name = c0 === c1 ? String(r + 1) : c.show(c.cell(piece, refOf(c0, r)));
      if (typeof v === 'number') { names.push(name); values.push(v); } else if (!values.length && !c.bad(v) && v !== '') title = c.show(v);
    }
    return { title, names, values };
  }

  /** What one line of writing is. */
  function lineOf(raw: string): { kind: 'h' | 'p' | 'ul' | 'ol' | 'todo' | 'quote' | 'piece'; level: number; text: string; done?: boolean } {
    let m: RegExpExecArray | null;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(raw))) return { kind: 'h', level: m[1].length, text: m[2] };
    if ((m = /^\s*\[\[(.+)\]\]\s*$/.exec(raw))) return { kind: 'piece', level: 0, text: m[1].trim() };
    if ((m = /^(\s*)(?:[-*]\s+)?\[([ xX])\]\s+(.*)$/.exec(raw))) return { kind: 'todo', level: m[1].length >> 1, text: m[3], done: m[2] !== ' ' };
    if ((m = /^(\s*)[-*]\s+(.*)$/.exec(raw))) return { kind: 'ul', level: m[1].length >> 1, text: m[2] };
    if ((m = /^(\s*)\d+[.)]\s+(.*)$/.exec(raw))) return { kind: 'ol', level: m[1].length >> 1, text: m[2] };
    if ((m = /^>\s?(.*)$/.exec(raw))) return { kind: 'quote', level: 0, text: m[1] };
    return { kind: 'p', level: 0, text: raw };
  }

  /** A name other pieces can say: none of the signs the links are made of. */
  const nameOk = (s: any): string => str(s, 200).replace(/[!'"[\]{}:|\\/<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
  /** `text` with every use of a piece called `from` now saying `to`. */
  function renamed(text: string, from: string, to: string): string {
    const q = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), n = /^[\p{L}_][\p{L}\p{N}_-]*$/u.test(to) ? to : "'" + to + "'";
    return text.replace(new RegExp("(?<![\\p{L}\\p{N}_'])(?:'" + q + "'|" + q + ')!(?=[A-Za-z])', 'giu'), () => n + '!').replace(new RegExp('\\[\\[\\s*' + q + '\\s*\\]\\]', 'giu'), () => '[[' + to + ']]');
  }
  /** Every link in a piece from `from` to `to`: in formulas, between {{ }}, and in [[ ]]. Plain words are left alone. */
  function relink(v: any, from: string, to: string): any {
    if (typeof v === 'string') return v[0] === '=' ? renamed(v, from, to) : v.replace(/\{\{[^{}\n]{1,300}\}\}|\[\[[^\]\n]{1,80}\]\]/g, (m) => renamed(m, from, to));
    if (Array.isArray(v)) return v.map((x) => relink(x, from, to));
    if (v && typeof v === 'object') { const o: any = {}; for (const k of Object.keys(v)) o[k] = k === 'piece' && typeof v[k] === 'string' && v[k].toLowerCase() === from.toLowerCase() ? to : relink(v[k], from, to); return o; }
    return v;
  }
  /** A formula after `n` rows (or columns) came in at `at` of the sheet `name`; a negative `n` takes them away. `home`: it stands in that sheet. */
  function shifted(f: string, name: string, home: boolean, axis: 'row' | 'col', at: number, n: number): string {
    return f.replace(/("(?:[^"]|"")*")|(?<![\p{L}\p{N}_$'])((?:'[^']+'|[\p{L}_][\p{L}\p{N}_-]*)!)?(\$?[A-Z]{1,2}\$?\d{1,4})(:\$?[A-Z]{1,2}\$?\d{1,4})?(?![\p{L}\p{N}_(!])/giu, (m, q, p, a, b) => {
      if (q || (p ? p.slice(0, -1).replace(/^'|'$/g, '').toLowerCase() !== name.toLowerCase() : !home)) return m;
      const go = (ref: string, end: number): string | null => { // end: 0 alone, 1 the first of a range, 2 the last
        const t = /^(\$?)([A-Z]{1,2})(\$?)(\d+)$/i.exec(ref)!, c = cellAt(t[2] + t[4]);
        if (!c) return ref;
        const k = axis === 'row' ? 'r' : 'c';
        if (c[k] >= at) { if (n < 0 && c[k] < at - n) { if (!end) return null; c[k] = end === 1 ? at : at - 1; } else c[k] += n; }
        return c.r < 0 || c.c < 0 ? null : t[1] + colName(c.c) + t[3] + (c.r + 1);
      };
      const x = go(a, b ? 1 : 0), y = b ? go(b.slice(1), 2) : '', gone = x === null || y === null;
      if (!gone && b) { const i = cellAt(x!.replace(/\$/g, '')), j = cellAt(y!.replace(/\$/g, '')); if (i && j && (i.r > j.r || i.c > j.c)) return '#REF!'; }
      return gone ? '#REF!' : (p || '') + x + (b ? ':' + y : '');
    });
  }
  /** The sheet itself with the rows or columns put in or taken out. */
  function shift(data: any, name: string, axis: 'row' | 'col', at: number, n: number): any {
    const cells: any = {}, k = axis === 'row' ? 'r' : 'c';
    for (const [ref, v] of Object.entries<string>(data.cells)) {
      const c = cellAt(ref)!;
      if (c[k] >= at) { if (n < 0 && c[k] < at - n) continue; c[k] += n; }
      cells[refOf(c.c, c.r)] = v[0] === '=' ? shifted(v, name, true, axis, at, n) : v;
    }
    return clean('sheet', { cells, chart: data.chart && { ...data.chart, range: shifted(data.chart.range, name, true, axis, at, n) } });
  }
  /** What a reader sees: links filled in, and a sheet's formulas with what they come to. */
  function readOut(piece: any, c: ReturnType<typeof calc>): string {
    const text = toText(piece.kind, piece.data);
    if (piece.kind === 'sheet') {
      const sums = Object.keys(piece.data.cells).filter((k) => piece.data.cells[k][0] === '=').slice(0, 300).map((k) => k + ' = ' + c.show(c.cell(piece, k)));
      return text + (sums.length ? '\n\nWhat the formulas come to:\n' + sums.join('\n') : '');
    }
    if (piece.kind === 'model') { const m = measure(mesh(piece.data, c.num)); return text + '\n\n' + m.width + ' x ' + m.depth + ' x ' + m.height + ' mm, ' + m.volume + ' cm3'; }
    return piece.kind === 'doc' || piece.kind === 'slides' ? c.fill(text) : text;
  }
  return { KINDS, SHADES, MAX, PARTS, clean, blank, toText, fromText, add, calc, mesh, measure, stl, chartOf, colName, cellAt, refOf, used, csvRows, nameOk, lineOf, renamed, relink, shift, shifted, readOut, isDate, today, boundsOf };
}
