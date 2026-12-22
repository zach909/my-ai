// The agents `npm run RSI` starts never push to main/master: skill-agent.mjs and skill-drill-agent.mjs refuse a
// protected branch the same way self-improve.mjs does, default to `beta`, and honour NEUROCLAW_SELF_IMPROVE_PUSH=0.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isProtectedBranch, autonomousPushEnabled, PROTECTED_BRANCHES } from '../../scripts/git-worktree-utils.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))

test('main and master are protected, however they are written; review branches are not', () => {
  assert.deepEqual(PROTECTED_BRANCHES, ['main', 'master'])
  for (const b of ['main', 'master', ' main ', 'refs/heads/main', 'refs/heads/master']) assert.equal(isProtectedBranch(b), true, b)
  for (const b of ['beta', 'store', 'mainline', 'feature/main', '', undefined]) assert.equal(isProtectedBranch(b), false, String(b))
})

test('NEUROCLAW_SELF_IMPROVE_PUSH=0 turns pushing off', () => {
  assert.equal(autonomousPushEnabled({}), true)
  for (const v of ['0', 'off', 'false', 'no', ' OFF ']) assert.equal(autonomousPushEnabled({ NEUROCLAW_SELF_IMPROVE_PUSH: v }), false, v)
})

for (const agent of ['skill-agent', 'skill-drill-agent']) {
  // A child process per case, because TARGET_BRANCH is read from the env when the module loads.
  const probe = (env) => {
    const code = `
      const m = await import(${JSON.stringify(`${ROOT}scripts/${agent}.mjs`)});
      console.log(JSON.stringify({ branch: m.TARGET_BRANCH, push: m.refuseProtectedPush(true) }));
      process.exit(0);
    `
    const res = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
      cwd: ROOT, encoding: 'utf8', timeout: 60000,
      env: { ...process.env, NEUROCLAW_SKILL_AGENT: '0', NEUROCLAW_SKILL_DRILLS: '0', ...env },
    })
    assert.equal(res.status, 0, res.stderr)
    const line = res.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop()
    return { ...JSON.parse(line), log: res.stdout }
  }

  test(`${agent}: defaults to beta, not main`, () => {
    const r = probe({ NEUROCLAW_SELF_IMPROVE_BRANCH: '' })
    assert.equal(r.branch, 'beta')
    assert.equal(r.push, true)
  })

  test(`${agent}: refuses main and master even when the env names them`, () => {
    for (const b of ['main', 'master']) {
      const r = probe({ NEUROCLAW_SELF_IMPROVE_BRANCH: b })
      assert.equal(r.push, false, b)
      assert.match(r.log, /refusing to push to (main|master)/)
    }
  })
}
