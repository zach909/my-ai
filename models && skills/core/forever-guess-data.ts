/**
 * The forever guesser's first lessons (forever-guess.ts): shell commands, each marked with whether it keeps running
 * until something stops it (1: a server, a watcher, a follow, an endless loop, a program waiting for input) or ends by
 * itself (0). The small network learns from these before it has seen any real run; after that, every real run the
 * owner's machine makes is a lesson too (runs.jsonl), and those count more.
 *
 * Written by hand. The held-out commands the accuracy is measured on are in the test (test/platform/forever-guess.test.mjs),
 * not here, so the measurement is not on what it learned from.
 */
export const FOREVER_SEED: Array<[string, 0 | 1]> = [
  // servers and dev servers
  ['npm run dev', 1], ['npm start', 1], ['npm run serve', 1], ['yarn dev', 1], ['pnpm dev', 1], ['bun run dev', 1],
  ['bun dev', 1], ['npm run preview', 1], ['npm run storybook', 1], ['npx vite', 1], ['vite --port 3000', 1],
  ['npx next dev', 1], ['next start -p 8080', 1], ['nuxt dev', 1], ['ng serve', 1], ['react-scripts start', 1],
  ['webpack serve --mode development', 1], ['npx webpack-dev-server', 1], ['parcel index.html', 1], ['astro dev', 1],
  ['hugo server -D', 1], ['bundle exec jekyll serve', 1], ['mkdocs serve', 1], ['python3 -m http.server 8000', 1],
  ['python -m http.server', 1], ['python manage.py runserver', 1], ['flask run --port 5000', 1],
  ['uvicorn main:app --reload', 1], ['gunicorn app:app -b 0.0.0.0:8000', 1], ['streamlit run app.py', 1],
  ['jupyter lab', 1], ['jupyter notebook --no-browser', 1], ['rails server', 1], ['bin/rails s', 1], ['php -S localhost:8000', 1],
  ['php artisan serve', 1], ['npx http-server -p 8080', 1], ['npx serve dist', 1], ['live-server', 1],
  ['node server.js', 1], ['node index.js --port 3000', 1], ['node app.js', 1], ['bun server.ts', 1], ['deno run -A server.ts', 1],
  ['python app.py', 1], ['python3 server.py', 1], ['python bot.py', 1], ['go run ./cmd/server', 1], ['cargo run --bin server', 1],
  ['./server', 1], ['./start-server.sh', 1], ['redis-server', 1], ['mongod --dbpath ./data', 1], ['postgres -D /var/lib/pg', 1],
  ['nginx -g "daemon off;"', 1], ['caddy run', 1], ['ollama serve', 1], ['llama-server -m model.gguf', 1], ['tensorboard --logdir runs', 1],
  ['docker compose up', 1], ['docker-compose up web', 1], ['docker run -p 80:80 nginx', 1], ['kubectl port-forward svc/web 8080:80', 1],
  ['ngrok http 3000', 1], ['ssh -N -L 5432:localhost:5432 db', 1], ['nc -l 9000', 1], ['socat TCP-LISTEN:8080,fork -', 1],
  ['npm run app', 1], ['npm run server', 1], ['npm run RSI', 1], ['npm run rsi', 1], ['npm run launch', 1], ['bun scripts/serve.mjs', 1], ['node worker.js', 1],
  ['python -m celery -A proj worker', 1], ['sidekiq', 1], ['node daemon.js', 1], ['python listener.py', 1], ['python3 monitor.py', 1],
  // watchers
  ['npm run watch', 1], ['tsc --watch', 1], ['tsc -w -p .', 1], ['npx jest --watch', 1], ['npx vitest', 1], ['vitest', 1],
  ['mocha --watch', 1], ['nodemon index.js', 1], ['nodemon --exec python app.py', 1], ['node --watch app.js', 1], ['bun --watch run index.ts', 1],
  ['bun --hot server.ts', 1], ['tsx watch src/index.ts', 1], ['ts-node-dev src/index.ts', 1], ['cargo watch -x run', 1],
  ['sass --watch in.scss:out.css', 1], ['npx tailwindcss -i in.css -o out.css --watch', 1], ['esbuild app.js --watch', 1],
  ['rollup -c -w', 1], ['gulp watch', 1], ['ls *.go | entr go test', 1], ['inotifywait -m .', 1], ['fswatch src', 1],
  ['karma start', 1], ['air', 1],
  // follows and endless output
  ['tail -f /var/log/syslog', 1], ['tail -F app.log', 1], ['journalctl -f', 1], ['journalctl -u nginx --follow', 1],
  ['kubectl logs -f pod/web', 1], ['docker logs -f web', 1], ['dmesg -w', 1], ['adb logcat', 1], ['ping 8.8.8.8', 1], ['ping google.com', 1],
  ['watch -n 1 df -h', 1], ['watch nvidia-smi', 1], ['vmstat 1', 1], ['iostat 2', 1], ['yes', 1], ['yes > /dev/null', 1],
  ['cat /dev/urandom', 1], ['sleep infinity', 1], ['top', 1], ['htop', 1],
  // endless loops
  ['while true; do date; sleep 1; done', 1], ['while :; do echo hi; done', 1], ['until false; do sleep 5; done', 1],
  ['for ((;;)); do echo x; done', 1], ['node -e "setInterval(() => {}, 1000)"', 1], ['python -c "while True: pass"', 1],
  // waiting for a person
  ['vim notes.txt', 1], ['nano README.md', 1], ['emacs file.c', 1],

  // ends by itself
  ['ls -la', 0], ['ls', 0], ['pwd', 0], ['cat package.json', 0], ['head -n 20 log.txt', 0], ['tail -n 50 app.log', 0], ['tail app.log', 0],
  ['grep -rn TODO src', 0], ['find . -name "*.ts"', 0], ['wc -l src/*.ts', 0], ['echo hello', 0], ['mkdir -p build', 0], ['cp a b', 0],
  ['mv old new', 0], ['rm -f out.txt', 0], ['touch x', 0], ['chmod +x run.sh', 0], ['du -sh .', 0], ['df -h', 0], ['date', 0], ['whoami', 0],
  ['uname -a', 0], ['env', 0], ['which node', 0], ['git status', 0], ['git log --oneline -5', 0], ['git diff', 0], ['git add -A', 0],
  ['git commit -m "fix"', 0], ['git push origin main', 0], ['git pull', 0], ['git clone https://github.com/x/y', 0], ['git fetch', 0],
  ['npm install', 0], ['npm ci', 0], ['npm run build', 0], ['npm test', 0], ['npm run test', 0], ['npm run lint', 0], ['npm run typecheck', 0],
  ['npm run check', 0], ['yarn build', 0], ['pnpm install', 0], ['bun install', 0], ['bun test', 0], ['bun run build', 0], ['npx tsc', 0],
  ['tsc -p tsconfig.json', 0], ['npx jest', 0], ['npx vitest run', 0], ['vitest --run', 0], ['mocha', 0], ['node --test', 0],
  ['node build.js', 0], ['node scripts/build-backend.mjs', 0], ['node -e "console.log(1+1)"', 0], ['node --version', 0], ['python --version', 0],
  ['python -c "print(2)"', 0], ['python3 setup.py build', 0], ['python -m pytest', 0], ['pytest -q', 0], ['pip install -r requirements.txt', 0],
  ['python train.py --epochs 1', 0], ['python3 convert.py in.csv out.json', 0], ['python -m black .', 0], ['ruff check .', 0],
  ['cargo build --release', 0], ['cargo test', 0], ['cargo check', 0], ['go build ./...', 0], ['go test ./...', 0], ['go vet ./...', 0],
  ['make', 0], ['make install', 0], ['cmake ..', 0], ['gcc main.c -o main', 0], ['./configure', 0], ['./build.sh', 0], ['bash test.sh', 0],
  ['docker build -t app .', 0], ['docker compose up -d', 0], ['docker run --rm alpine echo hi', 0], ['docker run -d -p 80:80 nginx', 0],
  ['docker ps', 0], ['docker compose down', 0], ['kubectl get pods', 0], ['kubectl apply -f deploy.yaml', 0], ['curl -s https://example.com', 0],
  ['curl -I http://localhost:3000', 0], ['wget https://example.com/file.zip', 0], ['ping -c 3 8.8.8.8', 0], ['ping -c1 localhost', 0],
  ['top -b -n 1', 0], ['vmstat 1 5', 0], ['watch --help', 0], ['yes | head -n 5', 0], ['sleep 2', 0], ['sleep 0.5', 0], ['timeout 10 npm run dev', 0],
  ['timeout 5s tail -f log', 0], ['npm run dev -- --help', 0], ['vite build', 0], ['next build', 0], ['ng build', 0], ['hugo', 0],
  ['mkdocs build', 0], ['npm run app -- --quiet', 0], ['npm run server -- --stop', 0], ['npm run RSI -- --stop', 0], ['npm run background', 0], ['npm run stop', 0],
  ['tar -czf out.tgz dist', 0], ['unzip file.zip', 0], ['ssh host uptime', 0], ['scp a host:b', 0], ['rsync -av src/ dst/', 0],
  ['sed -i s/a/b/ f.txt', 0], ['awk "{print $1}" f', 0], ['sort data.txt | uniq -c', 0], ['jq . data.json', 0], ['openssl rand -hex 16', 0],
  ['systemctl status nginx', 0], ['systemctl restart nginx', 0], ['journalctl -n 100', 0], ['dmesg | tail', 0], ['ps aux', 0], ['kill 1234', 0],
  ['lsof -i :3000', 0], ['free -h', 0], ['nvidia-smi', 0], ['man ls', 0], ['node server.js --help', 0], ['python app.py --version', 0],
  ['bun scripts/open-model.mjs get', 0], ['node scripts/bench.mjs', 0], ['npm run bench:math', 0], ['npm run train:once', 0],
  ['for f in *.txt; do wc -l $f; done', 0], ['while read l; do echo $l; done < list.txt', 0], ['for i in 1 2 3; do echo $i; done', 0],
  ['nohup node server.js > out.log 2>&1 &', 0], ['setsid npm run dev > /dev/null 2>&1 &', 0],
];
