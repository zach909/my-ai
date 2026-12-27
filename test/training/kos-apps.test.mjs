// KOS apps into AIs (training/kos-apps): the gradients are checked against
// finite differences, and the network that learned the app runs it alone and is measured on sessions it never saw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { AppWorld, describe, measure, readSessions, split, toCells, toRows, CELLS } from '../../training/kos-apps/world.mjs';
import { convertApp, goodEnough, keysFrom, LiveApp, results, worldFile } from '../../training/kos-apps/convert.mjs';

const tmp = mkdtempSync(join(tmpdir(), 'kos-apps-'));
test.after(() => rmSync(tmp, { recursive: true, force: true }));

// A KOS checkout as far as the converter sees it: suite/record.py APP OUT --sessions N. This one plays a made-up shop: a menu,
// and a page with a note to type behind each line. (The real recorder is tested in kernal-os.)
const kos = join(tmp, 'kernal-os');
mkdirSync(join(kos, 'suite'), { recursive: true });
writeFileSync(join(kos, 'suite', 'record.py'), `
import json, random, sys
NAMES = ["Apples", "Bread", "Cheese"]
app, out, n = sys.argv[1], sys.argv[2], int(sys.argv[4])
if app != "menu": sys.exit(app + " does not run on its own: ValueError: no")
def frame(at, page, note):
    if page is None: rows = ["Shop"] + ["  > " + x if i == at else "    " + x for i, x in enumerate(NAMES)]
    else: rows = ["Shop > " + NAMES[page], "You picked " + NAMES[page].lower(), "Note: " + note + "_"]
    return rows + [""] * (22 - len(rows)) + ["Enter open" if page is None else "Esc back"]
with open(out, "w") as f:
    for s in range(n):
        r = random.Random(s); at = 0; page = None; note = ""; steps = []; start = frame(at, page, note)
        for _ in range(40):
            k = r.choice(["down", "up", "enter", "escape", "backspace", "a", "b", "7", "z", "x"]); left = False
            if page is None:
                if k == "down": at = min(2, at + 1)
                elif k == "up": at = max(0, at - 1)
                elif k == "enter": page = at
                elif k == "escape": left = True
            elif k == "escape": page = None
            elif k == "backspace": note = note[:-1]
            elif len(k) == 1: note = (note + k)[:30]
            steps.append([k, 0 if left else frame(at, page, note)])
            if left: break
        f.write(json.dumps({"start": start, "steps": steps}) + "\\n")
`);
const record = (n) => { const out = join(tmp, `menu${n}.jsonl`), r = spawnSync('python3', [join(kos, 'suite', 'record.py'), 'menu', out, '--sessions', String(n)], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return readSessions(out); };

test('screens go to cells and back, blanks cost nothing', () => {
  const rows = ['Títle ▌', '', '  > a 😀'];
  const cells = toCells(rows);
  assert.deepEqual(toRows(cells).slice(0, 3), rows);
  assert.equal(cells.filter((c) => c === 0).length, CELLS - 6 - 3);
});

test('the gradients are the real slopes', () => {
  const sessions = record(8), w = new AppWorld(describe('menu', sessions, 6), 3);
  const steps = sessions.flatMap((s) => s.steps), some = [steps.find((x) => !x.next), ...steps.filter((x) => x.next).slice(0, 12)];
  let r = 1; for (const k in w.p) for (let i = 0; i < w.p[k].w.length; i++) { r = (r * 48271) % 2147483647; w.p[k].w[i] += (r / 2147483647 - 0.5) * 0.4; }
  const loss = () => some.reduce((s, x) => s + w.learn(x), 0), clear = () => { for (const k in w.p) w.p[k].g.fill(0); };
  clear(); loss();
  const g = Object.fromEntries(Object.entries(w.p).map(([k, x]) => [k, x.g.slice()]));
  for (const k in w.p) {
    // the biggest slope of each part, where rounding matters least
    let i = 0; g[k].forEach((v, j) => { if (Math.abs(v) > Math.abs(g[k][i])) i = j; });
    const was = w.p[k].w[i], h = 1e-3;
    w.p[k].w[i] = was + h; const up = loss(); w.p[k].w[i] = was - h; const down = loss(); w.p[k].w[i] = was;
    const real = (up - down) / (2 * h);
    assert.ok(Math.abs(real - g[k][i]) <= 0.03 * Math.abs(real) + 0.02, `${k}: ${g[k][i]} against ${real}`);
  }
});

test('converting an app: it learns it, is kept on unseen sessions, and runs with none of the app left', () => {
  const dir = join(tmp, 'out'), r = convertApp('menu', { kos, dir, minutes: 0.5, sessions: 160 });
  assert.ok(r.kept, JSON.stringify(r));
  assert.ok(r.screens / r.steps > 0.95, `exact screens ${r.screens}/${r.steps}`);
  assert.ok(existsSync(worldFile(dir, 'menu')) && !existsSync(join(dir, 'menu.jsonl.part')));
    const live = LiveApp.load(dir, 'menu');
  for (const k of ['down', 'down', 'enter']) assert.ok(live.press(k));
  assert.deepEqual(live.screen().slice(0, 2), ['Shop > Cheese', 'You picked cheese']);
  live.press('a'); live.press('7');
  assert.equal(live.screen()[2], 'Note: a7_');
  live.press('escape');
  assert.equal(live.screen()[3], '  > Cheese');
  assert.equal(live.press('escape'), false, 'Esc on the menu leaves the app');
  assert.equal(live.press('down'), false);
});

test('any app can be taught from a recording in the same form', () => {
  const dir = join(tmp, 'out'), line = (n) => JSON.stringify({ start: ['off'], steps: Array.from({ length: n }, (_, i) => ['x', [i % 2 ? 'off' : 'on']]) });
  writeFileSync(join(tmp, 'lamp.jsonl'), Array.from({ length: 20 }, (_, i) => line(3 + (i % 5))).join('\n') + '\n');
  const r = convertApp('lamp', { recording: join(tmp, 'lamp.jsonl'), dir, minutes: 0.1 });
  assert.ok(r.kept, JSON.stringify(r));
  assert.ok(existsSync(join(tmp, 'lamp.jsonl')), 'the recording it was handed is left alone');
  const live = LiveApp.load(dir, 'lamp');
  live.press('x'); assert.equal(live.screen()[0], 'on');
});

test('an app that cannot be recorded, or is no better than the baselines, is not kept and says why', () => {
  const dir = join(tmp, 'out'), r = convertApp('broken', { kos, dir });
  assert.equal(r.kept, false);
  assert.match(r.why, /ValueError/);
  assert.ok(!existsSync(worldFile(dir, 'broken')));
  assert.ok(results(dir).some((x) => x.app === 'broken' && !x.kept));
  assert.equal(goodEnough({ screens: 5, still: 5, table: 4 }), false);
  assert.equal(goodEnough({ screens: 6, still: 5, table: 7 }), false);
  assert.equal(goodEnough({ screens: 7, still: 5, table: 7 }), true);
  assert.throws(() => worldFile(dir, '../x'), /not an app name/);
});

test('the measure: sessions are split without overlap, and a perfect list scores perfectly', () => {
  const count = (n) => JSON.stringify({ start: ['0'], steps: Array.from({ length: n }, (_, i) => ['x', [String((i + 1) % 3)]]) });
  writeFileSync(join(tmp, 'count.jsonl'), Array.from({ length: 10 }, (_, i) => count(4 + i)).join('\n'));
  const all = readSessions(join(tmp, 'count.jsonl')), s = split(all);
  assert.equal(s.lessons.length + s.check.length + s.exam.length, all.length);
  const m = measure(new AppWorld(describe('count', all, 4)), s.exam, all);
  assert.equal(m.table, m.steps);
  assert.equal(m.still, 0);
  assert.equal(m.freshOf, 0);
});

test('terminal bytes to KOS key names', () => {
  assert.deepEqual(keysFrom('a\r\x1b[A\x1b[3~\x07\x7f\x1b'), ['a', 'enter', 'up', 'delete', 'ctrl-g', 'backspace', 'escape']);
});
