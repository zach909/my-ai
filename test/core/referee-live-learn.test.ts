/**
 * The referee sits in front of the live learn path: what the system is taught is judged before it is stored.
 * (Ruling logic itself is in referee.test.ts; this pins the wiring in NeuroclawSystem.learn.)
 */
import { describe, it, expect } from 'vitest'

describe('learn() goes through the referee', () => {
  it('rejects a wrong sum and a self-contradiction without storing them', async () => {
    const { getNeuroclawSystem } = await import('../../src/index.js')
    const system = await getNeuroclawSystem()
    const sum = await system.learn('It is definitely proven that 2 * (3 + 4) = 99')
    expect(sum.decision).toBe('ignored-unreliable')
    expect(sum.reason).toContain('referee rejected')
    const both = await system.learn('Glass is a liquid. Glass is not a liquid.')
    expect(both.decision).toBe('ignored-unreliable')
  })

  it('with no evidence source answering, an ordinary fact is still learned (nothing could check it)', async () => {
    const { getNeuroclawSystem } = await import('../../src/index.js')
    const system = await getNeuroclawSystem()
    const r = await system.learn('Mount Everest is the tallest mountain on Earth')
    expect(r.decision).not.toBe('ignored-unreliable')
  })

  it('a caller that already set the reliability is not second-guessed', async () => {
    const { getNeuroclawSystem } = await import('../../src/index.js')
    const system = await getNeuroclawSystem()
    const r = await system.learn('2 * (3 + 4) = 99', { reliability: 0.9 })
    expect(r.decision).not.toBe('ignored-unreliable')
  })

  it('exposes the shelf', async () => {
    const { getNeuroclawSystem } = await import('../../src/index.js')
    const system = await getNeuroclawSystem()
    expect(Array.isArray(system.heldClaims())).toBe(true)
    expect(typeof (await system.releaseHeldClaims())).toBe('number')
  })
})
