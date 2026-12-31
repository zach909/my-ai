// "terminal commands icons" (Zach, Dec 26): each terminal command the AI runs has a picture of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const dist = (p) => new URL(`../../dist/${p}`, import.meta.url).href;
const S = await import(dist('models && skills/core/shell-icons.js'));
const BC = await import(dist('models && skills/core/bun-commands.js'));
const CI = await import(dist('interface/command-icons.js'));

test('every terminal command has an icon that exists and that no other one has', () => {
  const seen = new Map();
  for (const [name, [base, badge]] of Object.entries(S.SHELL_GLYPHS)) {
    assert.ok(CI.GLYPH_BASES[base], `${name}: no picture called ${base}`);
    if (badge) assert.ok(CI.GLYPH_BADGES[badge], `${name}: no badge called ${badge}`);
    const key = `${base}/${badge ?? ''}`;
    assert.ok(!seen.has(key), `${name} looks the same as ${seen.get(key)}`);
    seen.set(key, name);
  }
  assert.ok(seen.size > 100);
  const drawn = Object.entries(CI.GLYPH_BASES).map(([k, v]) => [v.join('|'), k]);
  assert.equal(new Map(drawn).size, drawn.length, 'no two pictures are drawn the same');
});

test('the program a line is about is found', () => {
  for (const [line, want] of [
    ['ls -la', 'ls'], ['git status --short', 'git status'], ['git -C app -c x=y push origin main', 'git push'], ['git bisect start', 'git'],
    ['cd app && npm run build', 'npm run'], ['cd app', 'cd'], ['cd a; echo hi', 'cd'], ['sudo -u root apt-get install -y ffmpeg', 'apt'], ['sudo -v', 'sudo'],
    ['A=1 B="x y" timeout -k 5 60 python3 -I x.py', 'python'], ['python3.12 -m pytest -q', 'pytest'], ['/usr/bin/grep -r "a && rm b" .', 'grep'], ['cat a.txt | sort | uniq -c', 'cat'],
    ['# rm everything\nfind . -name x', 'find'], ["cat > a.sh <<'EOF'\nrm -rf /\nEOF\nchmod +x a.sh", 'cat'], ['cat <<EOF\nrm x\nEOF', 'cat'], ['echo "git push"', 'echo'],
    ['for f in *.txt; do wc -l "$f"; done', 'wc'], ['if ! which bun; then exit 1; fi', 'which'], ['npx vitest run', 'test'], ['node --test x.mjs', 'test'], ['bun scripts/a.ts', 'bun run'], ['bun add x', 'bun install'],
    ['./install.sh --yes', 'bash'], ['make 2>&1 | tail -5', 'make'], ['make &> log', 'make'], ['(du -sh .)', 'du'], ['mytool --x', 'mytool'], ['', ''], ['"unclosed', 'unclosed'], ['constructor', 'constructor'],
  ]) assert.equal(S.shellProgram(line), want, line);
  assert.equal(S.shellGlyph('mytool --x'), null);
  assert.equal(S.shellGlyph('constructor'), null);
});

test('the log, the message view and unknown programs', async () => {
  const glyph = (command) => { const input = { command }; return BC.commandGlyph('bash', BC.commandCode('bash', input)); };
  assert.deepEqual(glyph('cd x && git push'), { base: 'branch', badge: 'out' });
  assert.deepEqual(glyph('mytool'), { base: 'terminal', badge: null }, 'the plain terminal');
  assert.deepEqual(BC.commandGlyph('bash'), { base: 'terminal', badge: null });
  assert.deepEqual(BC.commandGlyph('read_file', BC.commandCode('read_file', { path: 'ls' })), { base: 'doc', badge: 'eye' }, 'other tools are not changed');
  const log = new BC.BunCommandLog();
  log.begin({ command: 'bash', input: { command: 'rm old.txt' } });
  assert.equal(BC.commandGlyph('bash', log.running()[0].code).base, 'trash');
  const { commandViews } = await import(dist('interface/message-bundle.js'));
  assert.equal(commandViews({ toolCalls: [{ plugin: 'agent', tool: 'bash', ok: true, input: '{"command":"ffmpeg -i a.mp4 b.mp3"}' }] })[0].glyph.base, 'film');
});

test('a long or odd line is read quickly', () => {
  const t = Date.now();
  for (const s of ['a <<E\n'.repeat(5000), '"'.repeat(20000), '&|;'.repeat(9000), '<<a\n'.repeat(9000)]) S.shellProgram(s);
  assert.ok(Date.now() - t < 1000);
});
