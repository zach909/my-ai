/**
 * The forever guesser (models && skills/core/forever-guess.ts) and what the agent's bash tool does with it
 * (interface/workbench/forever-jobs.ts): guess whether a command runs forever, leave one that does running as a
 * background job with a note to keep going, catch one that says "listening on" while it runs, learn from real runs,
 * and stay off unless NEUROCLAW_FOREVER_GUESS=on.
 *
 * Accuracy is measured on two held-out lists that are not in the seed. List A was used to find rule bugs (so its
 * score is a little flattering); list B was written afterwards and never tuned on. Both were labelled by hand.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { dist, ensureBuilt, tempDir, removeDir } from './helpers.mjs';

const data = tempDir('fg-data-');
process.env.CORONA_DATA_DIR = data;
process.env.NEUROCLAW_MANAGED_FILE = path.join(data, 'no-managed.json');
process.env.CORONA_SAFETY_FILE = path.join(data, 'tool-safety.json');
delete process.env.NEUROCLAW_FOREVER_GUESS;
ensureBuilt();
const G = await import(dist('models && skills/core/forever-guess.js'));
const D = await import(dist('models && skills/core/forever-guess-data.js'));
const J = await import(dist('interface/workbench/forever-jobs.js'));
const T = await import(dist('interface/workbench/agent-tools.js'));
const X = await import(dist('interface/workbench/agent-executor.js'));

// Held-out commands: written separately from the seed, none appear there.
const HELD_OUT_A = [
  ['pnpm run dev --host', 1], ['yarn start', 1], ['bun run start', 1], ['npm run dev:web', 1], ['npm run serve:docs', 1],
  ['npx vite --host 0.0.0.0', 1], ['next dev --turbo', 1], ['npx astro dev --port 4321', 1], ['ng serve --open', 1],
  ['python3 -m http.server 9000 --bind 127.0.0.1', 1], ['uvicorn api.main:app --host 0.0.0.0', 1], ['flask --app hello run', 1],
  ['gunicorn -w 4 wsgi:app', 1], ['jupyter-lab --port 8888', 1], ['rails s -p 4000', 1], ['php -S 0.0.0.0:8080 -t public', 1],
  ['node src/server.js', 1], ['node dist/index.js', 1], ['node bot.js', 1], ['bun run src/server.ts', 1], ['python main.py --serve', 1],
  ['python3 discord_bot.py', 1], ['python websocket_server.py', 1], ['python3 -m myapp.worker', 1], ['./bin/server --config prod.yml', 1],
  ['go run main.go serve', 1], ['cargo run --release -- serve', 1], ['deno task dev', 1], ['docker compose up --build', 1],
  ['docker-compose up', 1], ['podman logs --follow api', 1], ['kubectl logs -f deploy/api -c app', 1], ['tail -f nohup.out', 1],
  ['tail -n 100 -f /var/log/nginx/access.log', 1], ['journalctl -fu docker', 1], ['dmesg --follow', 1], ['ping -i 0.2 192.168.1.1', 1],
  ['ping6 ::1', 1], ['watch -d ls -l', 1], ['watch "kubectl get pods"', 1], ['vmstat 5', 1], ['yes y', 1], ['sleep infinity &', 1],
  ['npx tsc --watch --noEmit', 1], ['npx tsc -w', 1], ['jest --watchAll', 1], ['npx vitest --ui', 1], ['npx nodemon server.js', 1],
  ['node --watch --env-file=.env src/index.js', 1], ['bun --watch test', 1], ['npx tailwindcss -w -o out.css', 1],
  ['npx esbuild src/app.ts --bundle --serve', 1], ['npx rollup --config --watch', 1], ['cargo watch -x test', 1],
  ['while true; do curl -s localhost:3000/health; sleep 5; done', 1], ['while sleep 1; do date; done', 1],
  ['for (( ; ; )); do echo tick; sleep 1; done', 1], ['node -e "require(\'http\').createServer((q,s)=>s.end(\'ok\')).listen(3000)"', 1],
  ['python3 -c "import time\nwhile True: time.sleep(1)"', 1], ['nc -lk 4444', 1], ['ssh -fN -L 8080:localhost:80 host', 1],
  ['htop -d 10', 1], ['top -d 2', 1], ['vi config.yaml', 1], ['nvim .', 1], ['npm run app -- --page /pill', 1],
  ['ollama serve &', 1], ['redis-server --port 6380', 1], ['caddy run --config Caddyfile', 1], ['python3 -m celery -A app worker -l info', 1],
  ['node server.mjs > server.log 2>&1', 1], ['npm start 2>&1 | tee run.log', 1],
  // ends by itself
  ['ls -lah src', 0], ['cat README.md | head -20', 0], ['git log --stat -3', 0], ['git checkout -b feature', 0], ['git rebase main', 0],
  ['npm run build:prod', 0], ['npm run test:unit', 0], ['npm run lint -- --fix', 0], ['pnpm test', 0], ['yarn lint', 0], ['bun run test', 0],
  ['npx vitest run src/math.test.ts', 0], ['npx tsc --noEmit', 0], ['npx jest --coverage', 0], ['npx eslint .', 0], ['npx prettier --check .', 0],
  ['node scripts/migrate.js', 0], ['node -e "console.log(process.version)"', 0], ['node --test test/', 0], ['python3 -m unittest', 0],
  ['python3 scripts/clean.py', 0], ['python -m pip list', 0], ['python3 -c "import sys; print(sys.path)"', 0], ['pytest tests/test_api.py -x', 0],
  ['go test -run TestFoo ./pkg', 0], ['cargo clippy -- -D warnings', 0], ['cargo fmt', 0], ['make test', 0], ['make clean', 0],
  ['docker build . -t web:latest', 0], ['docker run --rm -v $PWD:/w alpine ls /w', 0], ['docker compose up -d db', 0],
  ['docker compose logs --tail 50', 0], ['kubectl get svc -A', 0], ['kubectl describe pod web-1', 0], ['curl -X POST localhost:3000/api -d x', 0],
  ['wget -q -O- https://example.com', 0], ['ping -c 5 example.com', 0], ['ping -W 1 -c 1 10.0.0.1', 0], ['timeout 30 npm start', 0],
  ['timeout 3 tail -f log.txt', 0], ['yes | head -100 > y.txt', 0], ['tail -f app.log | grep -m 1 ready', 0], ['top -bn1 | head -15', 0],
  ['vmstat 1 3', 0], ['sleep 1 && echo done', 0], ['echo $PATH', 0], ['mkdir -p a/b && cd a/b && touch c', 0], ['find . -type f | wc -l', 0],
  ['grep -c error log.txt', 0], ['du -sh * | sort -h', 0], ['tar xzf archive.tgz', 0], ['chmod 644 *.md', 0], ['ssh server "df -h"', 0],
  ['rsync -az ./ host:/srv/app', 0], ['systemctl --user status app', 0], ['journalctl -u nginx -n 20 --no-pager', 0], ['ps -ef | grep node', 0],
  ['pkill -f server.js', 0], ['lsof -i :8080', 0], ['npm run launch -- --quiet', 0], ['npm run dev -- --stop', 0], ['npm run train -- --quiet', 0],
  ['vite build --mode staging', 0], ['next build && next export', 0], ['hugo --minify', 0], ['nodemon --version', 0], ['uvicorn --help', 0],
  ['nohup ./server > /dev/null 2>&1 &', 0], ['bun scripts/open-model.mjs fetch', 0], ['node scripts/check-no-third-party.mjs', 0],
  ['python3 benchmark.py --runs 3', 0], ['python3 export_onnx.py', 0], ['./scripts/release.sh 1.2.3', 0], ['bash -c "echo hi"', 0],
  ['for i in $(seq 1 10); do echo $i; done', 0], ['while read -r line; do echo "$line"; done < input.txt', 0], ['cat /dev/null', 0],
];
// Second held-out set, written after the rules were last changed and never tuned on.
const HELD_OUT_B = [
  ['npm run start:dev', 1], ['yarn run serve', 1], ['pnpm start', 1], ['bun --bun vite', 1], ['npx expo start', 1], ['npx remix dev', 1],
  ['npx serve -s build -l 5000', 1], ['python -m flask run', 1], ['python3 -m uvicorn app:app --reload', 1], ['python3 -m streamlit run ui.py', 1],
  ['hypercorn app:app', 1], ['php artisan queue:work', 1], ['bundle exec puma', 1], ['mix phx.server', 1], ['dotnet run --project Api', 1],
  ['dotnet watch run', 1], ['java -jar target/app.jar', 1], ['./gradlew bootRun', 1], ['mvn spring-boot:run', 1], ['node ./bin/www', 1],
  ['npx ts-node src/server.ts', 1], ['bun index.ts --listen 8080', 1], ['python3 telegram_bot.py', 1], ['python scheduler.py', 1],
  ['python3 -m rq worker', 1], ['./node_modules/.bin/webpack --watch', 1], ['npx chokidar "src/**" -c "npm run build"', 1],
  ['watchexec -e rs cargo test', 1], ['tail --follow=name app.log', 1], ['less +F app.log', 1], ['stern api', 1], ['adb logcat -s MyApp', 1],
  ['mosquitto_sub -t "#"', 1], ['tcpdump -i eth0', 1], ['iftop -i wlan0', 1], ['nvidia-smi -l 1', 1], ['speedtest --server 1 && sleep infinity', 1],
  ['while true; do npm test; done', 1], ['until [ 1 = 2 ]; do sleep 2; done', 1], ['node -e "setInterval(()=>console.log(Date.now()),500)"', 1],
  ['python3 -c "import http.server as h; h.HTTPServer((\'\',8000),h.SimpleHTTPRequestHandler).serve_forever()"', 1],
  ['socat - TCP-LISTEN:7000', 1], ['ncat -l 5555 --keep-open', 1], ['kubectl port-forward pod/db 5432', 1], ['minikube tunnel', 1],
  ['node src/main.js', 1], ['bun run watch', 1], ['npm exec -- vite', 1], ['emacs -nw notes.org', 1], ['micro main.go', 1],
  // ends by itself
  ['npm run start -- --help', 0], ['npm run build && npm test', 0], ['yarn install --frozen-lockfile', 0], ['bun build ./index.ts --outdir out', 0],
  ['npx expo export', 0], ['npx serve --version', 0], ['python -m compileall .', 0], ['python3 manage.py migrate', 0], ['python3 manage.py test', 0],
  ['php artisan migrate', 0], ['bundle exec rspec', 0], ['mix test', 0], ['dotnet build', 0], ['dotnet test', 0], ['./gradlew build', 0],
  ['mvn -q package', 0], ['java -version', 0], ['node ./bin/cli.js --list', 0], ['npx ts-node scripts/seed.ts', 0], ['python3 count_lines.py src', 0],
  ['python3 -m json.tool data.json', 0], ['cargo run --example hello', 0], ['go run ./cmd/migrate', 0], ['tail -c 200 app.log', 0],
  ['adb logcat -d', 0], ['tcpdump -c 10 -i eth0', 0], ['nvidia-smi --query-gpu=name --format=csv', 0], ['git stash list', 0],
  ['git branch -a', 0], ['gh api repos/x/y', 0], ['for i in {1..5}; do sleep 0.1; done', 0], ['seq 1 100 | paste -sd+ | bc', 0],
  ['timeout --signal=INT 20 python3 server.py', 0], ['curl -sf localhost:3000 || echo down', 0], ['xargs -n1 echo < list.txt', 0],
  ['docker image prune -f', 0], ['docker exec web ls /app', 0], ['kubectl rollout status deploy/web', 0], ['helm upgrade --install web ./chart', 0],
  ['terraform plan', 0], ['ansible-playbook site.yml', 0], ['shellcheck *.sh', 0], ['zip -r out.zip dist', 0], ['sha256sum file.iso', 0],
];

function score(list, use) {
  const g = new G.ForeverGuesser(null);
  let right = 0;
  for (const [c, y] of list) if ((g.guess(c, use).forever ? 1 : 0) === y) right++;
  return right / list.length;
}

test('held-out lists share nothing with the seed', () => {
  const seed = new Set(D.FOREVER_SEED.map(([c]) => c));
  for (const [c] of [...HELD_OUT_A, ...HELD_OUT_B]) assert.ok(!seed.has(c), `held-out command is in the seed: ${c}`);
});

test('accuracy on held-out commands: rules + net beat either alone', () => {
  const a = { rules: score(HELD_OUT_A, { history: false, net: false }), net: score(HELD_OUT_A, { rules: false, history: false }), both: score(HELD_OUT_A, {}) };
  const b = { rules: score(HELD_OUT_B, { history: false, net: false }), net: score(HELD_OUT_B, { rules: false, history: false }), both: score(HELD_OUT_B, {}) };
  const pct = (o) => Object.entries(o).map(([k, v]) => `${k} ${(v * 100).toFixed(1)}%`).join(', ');
  console.log(`  list A (${HELD_OUT_A.length}): ${pct(a)}\n  list B (${HELD_OUT_B.length}, never tuned on): ${pct(b)}`);
  assert.ok(a.both >= 0.9, `list A ${a.both}`);
  assert.ok(b.both >= 0.75, `list B ${b.both}`);
  assert.ok(a.both > a.rules && a.both > a.net && b.both >= b.rules && b.both >= b.net);
});

test('rules: pipes, bounds, loops and & are read right', () => {
  const r = (c) => G.ruleGuess(c);
  assert.equal(r('yes').forever, true);
  assert.equal(r('yes | head -n 3').forever, false);
  assert.equal(r('ping 1.1.1.1').forever, true);
  assert.equal(r('ping -c 2 1.1.1.1').forever, false);
  assert.equal(r('timeout 5 npm run dev').forever, false);
  assert.equal(r('npm run build && npm run dev').forever, true);
  assert.equal(r('npm run app -- --quiet').forever, false);
  assert.equal(r('while true; do sleep 1; done').forever, true);
  assert.equal(r('while true; do read x || break; done'), null, 'a loop that can break is not sure');
  assert.equal(r('node server.js &').forever, true, 'still writes to the call');
  assert.equal(r('node server.js > log 2>&1 &').forever, false);
  assert.equal(r('echo "a | b; c" && ls').forever, false, 'quotes are kept whole');
  assert.equal(r('node app.js'), null, 'left to history and the net');
  assert.equal(r('FOO=1 sudo -E tail -f /var/log/x').forever, true);
});

test('history beats the rules and the net once a command has really run', () => {
  const g = new G.ForeverGuesser(null);
  assert.equal(g.guess('npm run dev').forever, true);
  g.record('npm run dev', 'finished', 800);
  g.record('npm run dev', 'finished', 700);
  const after = g.guess('npm run dev');
  assert.equal(after.forever, false);
  assert.equal(after.source, 'history');
  assert.match(after.why, /ended by itself 2 of the 2/);
});

test('the net learns from real runs (retrained on the next guess) and the log survives a restart', () => {
  const file = path.join(tempDir('fg-log-'), 'runs.jsonl');
  const g = new G.ForeverGuesser(file);
  const cmd = 'zork-daemon --mode quiet --n 9';
  const before = g.guess(cmd, { rules: false, history: false }).p;
  // teach it the opposite of what it first thinks, and it changes its mind
  const truth = before < 0.5 ? 'forever' : 'finished';
  for (let i = 0; i < 4; i++) g.record(`zork-daemon --mode quiet --n ${i}`, truth, 300);
  const after = g.guess(cmd, { rules: false, history: false }).p;
  assert.equal(after >= 0.5, truth === 'forever', `${before} -> ${after}`);
  const again = new G.ForeverGuesser(file);
  assert.equal(again.history(cmd).total, 4);
  assert.equal(again.guess(cmd).source, 'history');
});

test('a command guessed to run forever is left running as a job, and the AI is told to keep going', async () => {
  process.env.NEUROCLAW_FOREVER_PEEK_MS = '600';
  const g = new G.ForeverGuesser(null);
  const t0 = Date.now();
  const r = await J.runWithForeverGuess('echo started; while true; do sleep 0.2; done', data, 60000, g);
  assert.ok(Date.now() - t0 < 5000, 'did not wait on it');
  assert.ok(r.job > 0);
  assert.match(r.text, /^started/);
  assert.match(r.text, /\[runs forever\].*Keep going with your next step.*job_output \{"job": \d+\}/s);
  assert.equal(J.getJob(r.job).running, true);
  assert.match(J.jobOutput(r.job), /still running/);
  assert.match(await J.jobStop(r.job), /Stopped job/);
  assert.equal(J.getJob(r.job).running, false);
  assert.equal(g.history('echo started; while true; do sleep 0.2; done').forever, 1);
});

test('a forever guess that ends during the look just gives the output, and is learned as wrong', async () => {
  process.env.NEUROCLAW_FOREVER_PEEK_MS = '3000';
  const g = new G.ForeverGuesser(null);
  const r = await J.runWithForeverGuess('npm run dev --definitely-not-a-script-here 2>/dev/null; echo quick', data, 60000, g);
  assert.equal(r.guess.forever, true);
  assert.equal(r.job, null);
  assert.match(r.text, /quick\n\[exit code 0\]/);
  assert.equal(g.stats().right, 0);
});

test('a command guessed to end that prints "listening on" is handed to the background, not waited on to the limit', async () => {
  process.env.NEUROCLAW_FOREVER_READY_MS = '300';
  const dir = tempDir('fg-srv-');
  writeFileSync(path.join(dir, 'thing.mjs'), "import http from 'node:http'; const s = http.createServer((q, r) => r.end('ok')); s.listen(0, () => console.log('listening on ' + s.address().port));\n");
  const g = new G.ForeverGuesser(null, [['ls', 0], ['cat thing.mjs', 0], ['npm run dev', 1], ['node thing.mjs', 0]]);
  const t0 = Date.now();
  const r = await J.runWithForeverGuess(`${JSON.stringify(process.execPath)} thing.mjs`, dir, 60000, g);
  assert.ok(Date.now() - t0 < 10000, 'not waited on to the limit');
  assert.ok(r.job > 0, r.text);
  assert.match(r.text, /listening on \d+[\s\S]*\[runs forever\] This command looks like it runs forever/);
  await J.jobStop(r.job);
  removeDir(dir);
});

test('a command guessed to end still stops at the time limit, and that is learned as forever', async () => {
  const g = new G.ForeverGuesser(null, [['ls', 0], ['npm run dev', 1], ['sh quiet.sh', 0]]);
  const r = await J.runWithForeverGuess('sleep 30 # quiet.sh', data, 1200, g);
  assert.equal(r.job, null);
  assert.match(r.text, /\[stopped after 1 s\]/);
  assert.equal(g.history('sleep 30 # quiet.sh').forever, 1);
});

test('off by default: bash waits as before and the job tools are not offered', async () => {
  delete process.env.NEUROCLAW_FOREVER_GUESS;
  assert.equal(G.foreverGuessOn(), false);
  assert.deepEqual(T.foreverJobTools(), []);
  const names = (await X.toolsFor({ name: 'build', tools: null }, null, null)).map((t) => t.name);
  assert.ok(!names.includes('job_output'));
  process.env.NEUROCLAW_FOREVER_GUESS = 'on';
  try {
    const on = (await X.toolsFor({ name: 'build', tools: null }, null, null)).map((t) => t.name);
    assert.ok(on.includes('job_output') && on.includes('job_stop'));
  } finally { delete process.env.NEUROCLAW_FOREVER_GUESS; }
});

test('the terminal plugin starts a forever command as a background terminal when switched on', async () => {
  process.env.NEUROCLAW_FOREVER_GUESS = 'on';
  process.env.NEUROCLAW_FOREVER_PEEK_MS = '500';
  try {
    const { default: Terminal } = await import(dist('plugins/terminal.js')).then((m) => ({ default: m.TerminalPlugin ?? m.default }));
    const t = new Terminal();
    const r = await t.run('tail -f /dev/null');
    assert.ok(r.background > 0, JSON.stringify(r));
    assert.match(r.note, /\[runs forever\].*read_terminal \{"pid": \d+\}/);
    spawnSync('pkill', ['-P', String(r.background)]);
    try { process.kill(r.background); } catch { /* already gone */ }
    const quick = await t.run('echo hi');
    assert.equal(quick.stdout.trim(), 'hi');
    assert.equal(quick.background, undefined);
  } finally { delete process.env.NEUROCLAW_FOREVER_GUESS; delete process.env.NEUROCLAW_FOREVER_PEEK_MS; }
});

test.after(() => removeDir(data));
