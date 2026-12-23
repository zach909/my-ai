#!/usr/bin/env node
/**
 * Publishes one day of scripts/daily-improve.mjs, from .github/workflows/daily-improvement.yml.
 *
 *   node scripts/daily-publish.mjs /tmp/daily.json        (GH_TOKEN and REPO=owner/name in the environment)
 *
 *   kept      the report, the log and the skill go on a new branch daily/<date>, the same files onto beta, and a
 *             pull request from daily/<date> to main is opened for a person to merge. Never pushed to main.
 *   not kept  nothing is pushed.
 *   always    the day's report is a comment on the "Daily improvement log" issue (made the first time).
 *
 * Node built-ins and git only.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const LOG_ISSUE = 'Daily improvement log';
const git = (...a) => execFileSync('git', a, { stdio: ['ignore', 'pipe', 'inherit'] }).toString().trim();

/** The branch name for a day, and a refusal for anything that would land on main or master. */
export function dayBranch(date) {
  if (!/^\d{4}-\d{2}-\d{2}(T\d{2})?$/.test(date)) throw new Error(`bad slot ${date}`);
  return `daily/${date}`;
}

async function gh(method, path, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GH_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'neuroclaw-daily' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? null : res.json();
}

async function main() {
  const day = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const repo = process.env.REPO;
  if (!repo || !process.env.GH_TOKEN) throw new Error('needs REPO and GH_TOKEN');
  const date = day.report.match(/(\d{4}-\d{2}-\d{2}(?:T\d{2})?)\.md$/)[1];
  const report = readFileSync(day.report, 'utf8');
  let link = '';

  if (day.kept) {
    const branch = dayBranch(date);
    const files = ['daily-improvement', day.skill];
    git('config', 'user.name', 'neuroclaw-daily');
    git('config', 'user.email', 'neuroclaw-daily@users.noreply.github.com');
    // today's files, set aside while branches are switched
    const keep = mkdtempSync(path.join(tmpdir(), 'daily-'));
    for (const f of files) cpSync(f, path.join(keep, f), { recursive: true });
    const putBack = () => { for (const f of files) { rmSync(f, { recursive: true, force: true }); cpSync(path.join(keep, f), f, { recursive: true }); } };
    git('fetch', 'origin', 'main');
    const hasBeta = git('ls-remote', '--heads', 'origin', 'beta') !== '';
    if (hasBeta) git('fetch', 'origin', 'beta');
    // the day's branch: main plus today's files only
    git('reset', '--hard', '-q');
    git('clean', '-fdq', '--', ...files);
    git('checkout', '-q', '-B', branch, 'origin/main');
    putBack();
    git('add', '--', ...files);
    git('commit', '-q', '-m', `Improvement ${date}: Kimi learned ${day.page}\n\n${report}`);
    git('push', 'origin', `HEAD:refs/heads/${branch}`);
    // the same files onto beta, where the next day starts from (beta is made from main if it is not there yet)
    git('checkout', '-q', '-B', 'beta-daily', hasBeta ? 'origin/beta' : 'origin/main');
    putBack();
    git('add', '--', ...files);
    git('commit', '-q', '-m', `Daily improvement ${date} (from ${branch})`);
    git('push', 'origin', 'HEAD:refs/heads/beta');
    try {
      const pr = await gh('POST', `/repos/${repo}/pulls`, {
        title: `Improvement ${date}: Kimi learned ${day.page}`,
        head: branch, base: 'main',
        body: `${report}\nMade by the improvement job. Nothing merges by itself: a person decides.`,
      });
      link = `\n\nPull request: ${pr.html_url}`;
      console.log(`opened ${pr.html_url}`);
    } catch (err) {
      // GitHub refuses it while the repository setting "Allow GitHub Actions to create and approve pull requests" is
      // off (Dec 23, first run). The branch is pushed; the log says where it is and what to switch on.
      link = `\n\nBranch: https://github.com/${repo}/compare/main...${branch} (the job could not open the pull request: ${String(err.message).slice(0, 160)}. Settings, Actions, General: "Allow GitHub Actions to create and approve pull requests".)`;
      console.log(`pull request not opened: ${err.message}`);
    }
  }

  // the log issue: every day, kept or not
  const open = await gh('GET', `/repos/${repo}/issues?state=open&per_page=100`);
  let issue = open.find((i) => i.title === LOG_ISSUE && !i.pull_request);
  if (!issue) issue = await gh('POST', `/repos/${repo}/issues`, { title: LOG_ISSUE, body: 'One comment a day from the daily improvement job (.github/workflows/daily-improvement.yml): what Kimi tried to learn, the scores, and whether it cleared the bar.' });
  await gh('POST', `/repos/${repo}/issues/${issue.number}/comments`, { body: report + link });
  console.log(`logged on issue #${issue.number}`);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  main().catch((err) => { console.error(`[daily-publish] failed: ${err.message}`); process.exit(1); });
}
