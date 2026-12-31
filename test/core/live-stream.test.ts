import { describe, it, expect } from 'vitest'
import { LiveStream, liveTurns, nothingToSay, PER_HOUR } from '../../models && skills/core/live-stream.js'
import { LiveScreen } from '../../models && skills/core/live-screen.js'
import { SharedDevices, SMALL_H, SMALL_W } from '../../models && skills/core/shared-devices.js'
import type { ScreenWindow } from '../../models && skills/core/desktop/screen-words.js'

const win = (app: string, title: string, words: string[], active = false): ScreenWindow => ({ app, pid: app.length, title, active, items: words.map(text => ({ role: 'label', text, x: 0, y: 0, width: 1, height: 1 })) })

describe('the stream', () => {
  it('gives what came after an event, keeps the newest, and caps the answers of an hour', () => {
    let now = 0
    const s = new LiveStream(() => now)
    for (let i = 1; i <= 250; i++) s.push(`event ${i}`)
    expect(s.last()).toBe(250)
    expect(s.after(248).map(e => e.text)).toEqual(['event 249', 'event 250'])
    expect(s.after(0).length).toBe(200)
    for (let i = 0; i < PER_HOUR; i++) expect(s.mayAnswer()).toBe(true)
    expect(s.mayAnswer()).toBe(false)
    now = 3_600_001
    expect(s.mayAnswer()).toBe(true)
    s.clear()
    expect(s.after(0)).toEqual([])
    s.push('later')
    expect(s.last()).toBe(251)
  })
  it('hears the screen as it changes, but not a clock, nor its own chat in a browser', async () => {
    let now = 1000, windows = [win('gedit', 'notes.txt', ['milk', '14:02'], true)]
    const heard: string[] = []
    const live = new LiveScreen({ shot: null, words: async () => windows, now: () => now })
    ;(live as unknown as { loop(): void }).loop = () => undefined
    live.onEvent = t => heard.push(t)
    let ended = 0
    live.onEnd = () => { ended++ }
    live.start()
    const look = async () => { for (let i = 0; i < 2; i++) { now += 1000; await live.tick() } }
    await look()
    expect(heard).toEqual([])
    windows = [win('gedit', 'notes.txt', ['milk', '14:03'], true), win('firefox', '(1) Neuroclaw Terminal - Firefox', ['my chat'])]
    await look()
    expect(heard).toEqual([])
    expect(live.preview()).toMatch(/14:03/)
    windows = [win('gedit', 'notes.txt', ['milk', '14:03', 'eggs'], true), win('files', 'Downloads', [])]
    await look()
    expect(heard).toEqual(['opened files: Downloads', 'new on screen: "eggs"'])
    live.stop()
    expect(ended).toBe(1)
  })
  it('hears one start and one end of a sound and of a movement', async () => {
    let now = 1000
    const d = new SharedDevices({ now: () => now }), heard: string[] = []
    d.onEvent = t => heard.push(t)
    const tone = Buffer.alloc(16_000)
    for (let i = 0; i < 8000; i++) tone.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 200 * i) / 16_000)), i * 2)
    const hear = (b: Buffer, times: number) => { for (let i = 0; i < times; i++) { now += 500; d.hear(b, 16_000) } }
    await d.start('microphone', 'page')
    hear(Buffer.alloc(16_000), 4)
    expect(heard).toEqual([])
    hear(tone, 4); hear(Buffer.alloc(16_000), 2); hear(tone, 4); hear(Buffer.alloc(16_000), 8)
    expect(heard).toEqual([expect.stringMatching(/^Microphone: a sound started/), expect.stringMatching(/^Microphone: quiet again after 5 s of sound/)])
    d.stopAll()
    heard.length = 0
    const picture = (bright: boolean) => { const b = Buffer.alloc(SMALL_W * SMALL_H * 3, 20); if (bright) for (let y = 0; y < SMALL_H; y++) b.fill(250, y * SMALL_W * 3, y * SMALL_W * 3 + 12); return b }
    await d.start('camera', 'page')
    const see = (b: Buffer) => { now += 500; d.see(Buffer.from([0xff, 0xd8, 0xff]), b) }
    see(picture(false)); see(picture(true)); see(picture(false))
    for (let i = 0; i < 12; i++) see(picture(false))
    expect(heard).toEqual(['Camera: something moves on the left of the picture', expect.stringMatching(/^Camera: still again/)])
  })
})

describe('the turn the model gets', () => {
  it('starts with the person, says who sent it, and knows when there was nothing to say', () => {
    const t = liveTurns([{ id: 1, at: 1000, text: 'Screen: opened files' }], 'THE SHARE', [{ role: 'assistant', content: 'hi' }, { role: 'user', content: 'hello' }, { role: 'tool', content: 'x' }], 4000)
    expect(t.map(x => x.role)).toEqual(['system', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user'])
    expect(t.at(-1)!.content).toMatch(/^THE SHARE\n\nOur chat before this:\nYou: hi\nMe: hello\n\n[\s\S]*I did not write it[\s\S]*3 s ago: Screen: opened files/)
    expect(['OK', 'ok.', '"Okay"', '', ' '].map(nothingToSay)).toEqual([true, true, true, true, true])
    expect(['OK, your build failed.', 'Milk'].map(nothingToSay)).toEqual([false, false])
  })
})
