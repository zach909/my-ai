/**
 * More than one mouse on one display, against a real X server (Xvfb, a test oracle only; skipped, by name, without it).
 *
 * What matters: input for the AI's own mouse and keyboard must never move the person's cursor or type into their window.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { X11, X11Error, parseKeys } from '../../models && skills/core/desktop/x11.js'

const have = spawnSync('sh', ['-c', 'command -v Xvfb']).status === 0
let server: ChildProcess | null = null
let display = ''
let x: X11
let ai = { pointer: 0, keyboard: 0 }

beforeAll(async () => {
  if (!have) return
  server = spawn('Xvfb', ['-displayfd', '3', '-screen', '0', '640x480x24', '-nolisten', 'tcp', '-noreset'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] })
  display = await new Promise<string>(resolve => (server!.stdio[3] as NodeJS.ReadableStream).once('data', d => resolve(`:${String(d).trim()}`)))
  x = await X11.connect(display)
  ai = await x.addMaster('ai')
})
afterAll(() => { x?.close(); server?.kill() })

const on = have ? describe : describe.skip
const PERSON = 2 // the display's own first mouse

on('a second mouse on the same display', () => {
  it('moves only its own cursor', async () => {
    const person = await x.pointerOf(PERSON)
    await X11.with(c => c.movePointerOnDevice(111, 99, ai.pointer), display)
    expect(await x.pointerOf(ai.pointer)).toMatchObject({ x: 111, y: 99 })
    expect(await x.pointerOf(PERSON)).toEqual(person)
  })

  it('finds the mouse that belongs to a keyboard', async () => {
    await X11.with(c => c.movePointerOnDevice(50, 60, ai.keyboard), display)
    expect(await x.pointerOf(ai.pointer)).toMatchObject({ x: 50, y: 60 })
  })

  it("refuses the person's own mouse and keyboard, and devices that are not there", async () => {
    const person = await x.pointerOf(PERSON)
    for (const id of [PERSON, 3, 4, 200]) await expect(X11.with(c => c.movePointerOnDevice(5, 5, id), display)).rejects.toThrow(X11Error)
    expect(await x.pointerOf(PERSON)).toEqual(person)
  })

  it("types into the window under its own mouse and leaves the person's focus alone", async () => {
    const events: number[] = []
    x.onEvent = e => { if ((e[0] & 0x7f) === 2) events.push(e.readUInt32LE(12)) }
    const mine = await x.createWindow({ title: 'person', x: 0, y: 0, width: 100, height: 100, events: true })
    const its = await x.createWindow({ title: 'ai', x: 300, y: 300, width: 100, height: 100, events: true })
    await x.focus(mine)
    await X11.with(async c => {
      await c.clickAtOnDevice(350, 350, 1, ai.pointer)
      await c.typeText('hi', 0, ai.pointer)
    }, display)
    await x.sync()
    expect(events).toEqual([its, its])
    expect(await x.inputFocus()).toBe(mine)
    x.onEvent = null
  })
})

describe('key names', () => {
  it('reads combinations', () => {
    expect(parseKeys('ctrl+S')).toEqual([0xffe3, 0x73])
    expect(parseKeys('F5')).toEqual([0xffc2])
    expect(parseKeys('+')).toEqual([0x2b])
    expect(() => parseKeys('ctrl+nonsense')).toThrow(/not a key name/)
  })
})
