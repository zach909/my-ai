/**
 * Live screen share. The words are read over a real D-Bus bus from a stand-in program written here: it answers the
 * accessibility calls the way the AT-SPI interface files describe, but it is this project's reading of them on both sides.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { LiveScreen, halve, UNWATCHED_MS, type LiveScreenParts } from '../../models && skills/core/live-screen.js'
import { pressItem, readScreenWords, socketOf, writeItem, type ScreenWindow } from '../../models && skills/core/desktop/screen-words.js'
import { DBusConnection, Variant } from '../../models && skills/core/desktop/dbus.js'
import { BunTurn, SCREEN_FILE } from '../../models && skills/core/bun-loop.js'

const win = (app: string, title: string, words: string[], active = false): ScreenWindow => ({ app, pid: app.length, title, active, items: words.map(text => ({ role: 'label', text, x: 0, y: 0, width: 1, height: 1 })) })

function share(over: Partial<LiveScreenParts> = {}) {
  const s = { now: 1_000_000, windows: [] as ScreenWindow[], live: null as unknown as LiveScreen }
  s.live = new LiveScreen({ shot: null, words: async () => s.windows, now: () => s.now, ...over })
  // The clock in here is the test's, so its own loop is not wanted.
  ;(s.live as unknown as { loop(): void }).loop = () => undefined
  return s
}
/** Words are read every other tick. */
const look = async (s: ReturnType<typeof share>) => { s.now += 1000; await s.live.tick(); s.now += 1000; await s.live.tick() }

describe('what the AI is told', () => {
  it('is nothing until something is shared, and nothing after it stops', async () => {
    const s = share()
    s.windows = [win('gedit', 'notes.txt', ['milk'], true)]
    await look(s)
    expect(s.live.tell()).toBe('')
    s.live.start()
    await look(s)
    expect(s.live.tell()).toMatch(/In use: gedit: notes\.txt[\s\S]*milk/)
    s.live.stop()
    expect(s.live.tell()).toBe('')
    expect(s.live.status()).toMatchObject({ sharing: false, frames: 0, windows: [] })
  })

  it('keeps the window in use while the person writes to NeuroClaw, whose own window is left out', async () => {
    const s = share()
    s.live.start()
    s.windows = [win('gedit', 'notes.txt', ['milk'], true), win('neuroclaw', 'NeuroClaw', ['my chat'])]
    await look(s)
    s.windows = [win('gedit', 'notes.txt', ['milk']), win('neuroclaw', 'NeuroClaw', ['my chat'], true)]
    await look(s)
    expect(s.live.tell()).toMatch(/In use: gedit/)
    expect(s.live.preview()).not.toMatch(/my chat|NeuroClaw/)
  })

  it('says what changed since the last message, once', async () => {
    const s = share()
    s.live.start()
    s.windows = [win('gedit', 'notes.txt', ['milk'], true)]
    await look(s)
    s.live.tell()
    s.windows = [win('gedit', 'notes.txt', ['milk', 'eggs'], true), win('files', 'Downloads', [])]
    await look(s)
    const told = s.live.tell()
    expect(told).toMatch(/new on screen: "eggs"/)
    expect(told).toMatch(/opened files: Downloads/)
    await look(s)
    expect(s.live.tell()).not.toMatch(/Since their last message/)
  })

  it('stays short however much is on screen', async () => {
    const s = share()
    s.live.start()
    s.windows = [win('gedit', 'big', Array.from({ length: 500 }, (_, i) => `line ${i} of a very long file`), true)]
    await look(s)
    expect(s.live.tell().length).toBeLessThan(1700)
  })

  it('goes beside the message, not into it', () => {
    const t = new BunTurn(1).fill({ prompt: 'what is this?', screen: 'SCREEN' })
    expect(t.askText()).toBe('SCREEN\n\nwhat is this?')
    expect(t.asked).toBe('what is this?')
    expect(t.fill({ prompt: 'and now?' }).read(SCREEN_FILE)).toBeUndefined()
  })
})

describe('the share itself', () => {
  it('keeps a picture only when the screen changed', async () => {
    const shot = { width: 4, height: 4, rgb: Buffer.alloc(48, 7) }
    const s = share({ shot: async () => shot })
    s.live.start()
    await look(s)
    expect(s.live.status().frames).toBe(1)
    shot.rgb = Buffer.alloc(48, 9)
    await look(s)
    expect(s.live.status().frames).toBe(2)
    expect(halve(shot)).toMatchObject({ width: 2, height: 2 })
  })

  it('drops what it was still looking at when the person pressed stop', async () => {
    let done!: (w: ScreenWindow[]) => void
    const s = share({ words: () => new Promise(r => { done = r }) })
    s.live.start()
    const t = s.live.tick()
    s.live.stop()
    done([win('bank', 'Balance', ['1000'], true)])
    await t
    s.live.start()
    expect(s.live.preview()).toBe('')
  })

  it('ends by itself when nobody watches it', async () => {
    const s = share()
    s.live.start()
    s.now += UNWATCHED_MS + 1
    await s.live.tick()
    expect(s.live.sharing()).toBe(false)
  })

  it('takes only pictures, and only while sharing', () => {
    const s = share()
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0])
    expect(() => s.live.frame(jpeg)).toThrow(/not being shared/)
    s.live.start()
    expect(() => s.live.frame(Buffer.from('<script>alert(1)'))).toThrow(/JPEG or PNG/)
    s.live.frame(jpeg)
    expect(s.live.latest()?.mime).toBe('image/jpeg')
  })
})

const haveBus = spawnSync('sh', ['-c', 'command -v dbus-daemon']).status === 0
const onBus = haveBus ? describe : describe.skip
onBus('reading the words on screen', () => {
  let daemon: ChildProcess
  let address = ''
  const conns: DBusConnection[] = []
  type Node = { role: number; roleName: string; name: string; text?: string; states: number[]; kids?: string[] }
  const S = 25, A = 1
  const done: unknown[] = []
  const nodes: Record<string, Node> = {
    '/app': { role: 75, roleName: 'application', name: 'editor', states: [], kids: ['/win', '/hiddenwin'] },
    '/win': { role: 23, roleName: 'frame', name: 'Shopping', states: [S, A], kids: ['/btn', '/pass', '/off', '/doc'] },
    '/hiddenwin': { role: 23, roleName: 'frame', name: 'Minimised', states: [] },
    '/btn': { role: 43, roleName: 'push button', name: 'Save', states: [S], kids: ['/lbl'] },
    '/lbl': { role: 29, roleName: 'label', name: 'Save', states: [S] },
    '/pass': { role: 40, roleName: 'password text', name: 'Password', text: 'hunter2', states: [S] },
    '/off': { role: 29, roleName: 'label', name: 'on another tab', states: [] },
    '/doc': { role: 61, roleName: 'text', name: '', text: 'milk\neggs', states: [S, 7] },
  }

  beforeAll(async () => {
    daemon = spawn('dbus-daemon', ['--session', '--nofork', '--print-address=1'], { stdio: ['ignore', 'pipe', 'ignore'] })
    address = await new Promise<string>(r => daemon.stdout!.once('data', d => r(String(d).trim())))
    const connect = async () => { const c = await DBusConnection.connect(socketOf(address)!); conns.push(c); return c }
    const [bus, registry, app] = [await connect(), await connect(), await connect()]
    bus.onMethodCall(m => bus.reply(m, 's', [address]))
    await bus.requestName('org.a11y.Bus')
    registry.onMethodCall(m => registry.reply(m, 'a(so)', [[[app.uniqueName, '/app']]]))
    await registry.requestName('org.a11y.atspi.Registry')
    app.onMethodCall(m => {
      const n = nodes[m.path!]
      const bits = [0, 0]
      for (const s of n.states) bits[s >> 5] = (bits[s >> 5] | (1 << (s & 31))) >>> 0
      if (m.member === 'Get') app.reply(m, 'v', [m.body[1] === 'CaretOffset' ? new Variant('i', 4) : new Variant('s', n.name)])
      else if (m.member === 'DoAction' && m.path === '/btn') { done.push('pressed'); app.reply(m, 'b', [true]) }
      else if (m.member === 'GrabFocus' && m.path === '/doc') { done.push('focus'); app.reply(m, 'b', [true]) }
      else if (m.member === 'InsertText') { done.push(m.body); app.reply(m, 'b', [true]) }
      else if (m.member === 'GetChildren') app.reply(m, 'a(so)', [(n.kids ?? []).map(k => [app.uniqueName, k])])
      else if (m.member === 'GetState') app.reply(m, 'au', [bits])
      else if (m.member === 'GetRole') app.reply(m, 'u', [n.role])
      else if (m.member === 'GetRoleName') app.reply(m, 's', [n.roleName])
      else if (m.member === 'GetExtents') app.reply(m, '(iiii)', [[10, 20, 30, 40]])
      else if (m.member === 'GetText' && n.text !== undefined) app.reply(m, 's', [n.text])
      else app.replyError(m, 'org.freedesktop.DBus.Error.UnknownMethod', 'no')
    })
  })
  afterAll(() => { for (const c of conns) c.close(); daemon.kill() })

  it('gives what is showing, never a password, never a hidden window', async () => {
    const [w, ...more] = await readScreenWords({ session: address })
    expect(more).toEqual([])
    expect(w).toMatchObject({ app: 'editor', title: 'Shopping', active: true, pid: process.pid })
    expect(w.items.map(i => i.text)).toEqual(['Save', '(password, not read)', 'milk\neggs'])
    expect(w.items[0]).toMatchObject({ role: 'push button', x: 10, y: 20, width: 30, height: 40 })
    expect(JSON.stringify(w)).not.toMatch(/hunter2|another tab/)
  })

  it('presses and writes by asking the program, with no mouse', async () => {
    const [save, secret, doc] = (await readScreenWords({ session: address }))[0].items
    await pressItem(save, address)
    await pressItem(doc, address)
    await writeItem(doc, 'é!', address)
    expect(done).toEqual(['pressed', 'focus', [4, 'é!', 3]])
    await expect(writeItem(secret, 'x', address)).rejects.toThrow(/not something to write in/)
    await expect(pressItem(secret, address)).rejects.toThrow(/does not let/)
  })

  it('stops at its limit', async () => {
    expect((await readScreenWords({ session: address, maxItems: 1 }))[0].items.length).toBe(1)
  })
})
