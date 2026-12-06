/**
 * Workspaces on any desktop (models && skills/core/desktop/workspaces.ts).
 *
 * Each backend is checked against the real other end of its wire where this
 * machine has one, and a faithful stand-in where it does not:
 *   - EWMH: a real X server (Xvfb). With no window manager running, the test
 *     plays the window manager's part by publishing the root properties.
 *   - KDE: a real D-Bus daemon, with this test owning org.kde.KWin and
 *     answering the VirtualDesktopManager calls the way KWin does.
 *   - sway/i3 and Hyprland: their socket protocols, served by the test.
 *   - GNOME: gsettings through an injected runner.
 * And MultiDesktopManager is checked on top of a backend, so the AI workspace
 * is made, focused and given programs the same way on every desktop.
 */

import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { X11 } from '../../models && skills/core/desktop/x11'
import { DBusConnection, Variant } from '../../models && skills/core/desktop/dbus'
import {
  EwmhWorkspaces, GnomeWorkspaces, HyprlandWorkspaces, I3Workspaces, KdeWorkspaces, NoWorkspaces,
  guessWorkspaces, parseGsettingsStrings, pickWorkspaces, type Workspace, type WorkspaceBackend,
} from '../../models && skills/core/desktop/workspaces'
import { MultiDesktopManager } from '../../interface/multi-desktop'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-ws-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

// ── choosing a backend ────────────────────────────────────────────────────

describe('picking the backend for this desktop', () => {
  it('guesses from the session alone, for every desktop family', () => {
    expect(guessWorkspaces({ XDG_CURRENT_DESKTOP: 'KDE' }, 'linux').kind).toBe('kde')
    expect(guessWorkspaces({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, 'linux').kind).toBe('gnome')
    expect(guessWorkspaces({ SWAYSOCK: '/x' }, 'linux').kind).toBe('sway')
    expect(guessWorkspaces({ HYPRLAND_INSTANCE_SIGNATURE: 'abc' }, 'linux').kind).toBe('hyprland')
    expect(guessWorkspaces({ XDG_CURRENT_DESKTOP: 'XFCE', DISPLAY: ':0' }, 'linux').kind).toBe('ewmh')
    expect(guessWorkspaces({ XDG_CURRENT_DESKTOP: 'i3' }, 'linux').kind).toBe('i3')
    expect(guessWorkspaces({}, 'linux').kind).toBe('none')
  })

  it('takes a compositor socket that is really there, and GNOME by name', async () => {
    const sock = path.join(tmp, 'sway.sock')
    const srv = net.createServer(() => undefined).listen(sock)
    try {
      expect((await pickWorkspaces({ env: { SWAYSOCK: sock }, platform: 'linux' })).kind).toBe('sway')
    } finally { srv.close() }
    expect((await pickWorkspaces({ env: { XDG_CURRENT_DESKTOP: 'GNOME' }, platform: 'linux' })).kind).toBe('gnome')
  })

  it('says why when there is nothing to drive, instead of pretending', async () => {
    const none = await pickWorkspaces({ env: {}, platform: 'linux' })
    expect(none.kind).toBe('none')
    await expect(none.switchTo(1)).rejects.toThrow(/no graphical session/)
    const wl = await pickWorkspaces({ env: { WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'river' }, platform: 'linux' })
    expect(wl.kind).toBe('none')
    await expect(wl.add()).rejects.toThrow(/river/)
    // A Plasma session whose KWin cannot be reached does not claim KDE.
    const kde = await pickWorkspaces({ env: { XDG_CURRENT_DESKTOP: 'KDE', DBUS_SESSION_BUS_ADDRESS: `unix:path=${tmp}/nobus` }, platform: 'linux' })
    expect(kde.kind).toBe('none')
  })
})

// ── EWMH on a real X server ───────────────────────────────────────────────

const haveXvfb = spawnSync('sh', ['-c', 'command -v Xvfb']).status === 0
const NUM = 200 + (process.pid % 50)
let xvfb: ChildProcess | null = null

;(haveXvfb ? describe : describe.skip)('EWMH workspaces against a real X server', () => {
  beforeAll(async () => {
    xvfb = spawn('Xvfb', [`:${NUM}`, '-screen', '0', '640x480x24', '-nolisten', 'tcp', '-noreset'], { stdio: 'ignore' })
    for (let i = 0; i < 100 && !fs.existsSync(`/tmp/.X11-unix/X${NUM}`); i++) await new Promise(r => setTimeout(r, 50))
    for (let i = 0; i < 40; i++) {
      try { (await X11.connect(`:${NUM}`)).close(); break } catch { await new Promise(r => setTimeout(r, 50)) }
    }
  })
  afterAll(() => { xvfb?.kill() })

  /** Publish what a window manager publishes. */
  async function publish(count: number, current: number) {
    await X11.with(async x => {
      const set = (x as unknown as { setProperty(w: number, p: string, t: string, d: Buffer, f: 32): Promise<void> }).setProperty.bind(x)
      const card = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
      await set(x.root, '_NET_NUMBER_OF_DESKTOPS', 'CARDINAL', card(count), 32)
      await set(x.root, '_NET_CURRENT_DESKTOP', 'CARDINAL', card(current), 32)
      await x.sync()
    }, `:${NUM}`)
  }

  it('a bare X server without a window manager has no workspaces, and says so', async () => {
    const b = await pickWorkspaces({ env: { DISPLAY: `:${NUM}` }, platform: 'linux' })
    expect(b.kind).toBe('none')
    await expect(b.add()).rejects.toThrow(/no window manager/)
  })

  it('reads count, current and names the way any window manager publishes them', async () => {
    await publish(3, 1)
    await X11.with(x => x.setDesktopNames(['Main', 'Web']), `:${NUM}`)
    const b = await pickWorkspaces({ env: { DISPLAY: `:${NUM}`, XDG_CURRENT_DESKTOP: 'XFCE' }, platform: 'linux' })
    expect(b.kind).toBe('ewmh')
    expect(b.label).toBe('xfce (EWMH)')
    expect(await b.list()).toEqual<Workspace[]>([
      { index: 0, name: 'Main', active: false },
      { index: 1, name: 'Web', active: true },
      { index: 2, name: 'Desktop 3', active: false },
    ])
    expect(await b.current()).toBe(1)
  })

  it('refuses what is not there instead of sending it', async () => {
    await publish(2, 0)
    const b = new EwmhWorkspaces(`:${NUM}`)
    await expect(b.switchTo(5)).rejects.toThrow(/does not exist/)
    await expect(b.remove(0)).rejects.toThrow(/only drop the last/)
    await expect(b.moveWindow('not-a-window', 1)).rejects.toThrow(/Not an X11 window id/)
    // No window manager answers the request to add one, so it is reported, not assumed.
    await expect(b.add('AI Desktop')).rejects.toThrow(/did not add a workspace/)
  })
})

// ── KDE Plasma over a real D-Bus daemon ───────────────────────────────────

const haveDbus = spawnSync('sh', ['-c', 'command -v dbus-daemon']).status === 0

;(haveDbus ? describe : describe.skip)('KDE workspaces over D-Bus', () => {
  let daemon: ChildProcess
  let kwin: DBusConnection
  const busPath = path.join(tmp, 'bus')
  const connect = () => DBusConnection.connect({ path: busPath })
  /** What KWin holds: [position, id, name]. */
  let desktops: [number, string, string][] = [[0, 'id-a', 'One'], [1, 'id-b', 'Two']]
  let current = 'id-a'

  beforeAll(async () => {
    daemon = spawn('dbus-daemon', ['--session', '--nofork', `--address=unix:path=${busPath}`], { stdio: 'ignore' })
    for (let i = 0; i < 100 && !fs.existsSync(busPath); i++) await new Promise(r => setTimeout(r, 50))
    kwin = await connect()
    await kwin.requestName('org.kde.KWin')
    kwin.onMethodCall(m => {
      const fail = () => kwin.replyError(m, 'org.freedesktop.DBus.Error.UnknownMethod', 'no')
      if (m.path !== '/VirtualDesktopManager') return fail()
      if (m.interface === 'org.freedesktop.DBus.Properties' && m.member === 'Get') {
        const name = m.body[1]
        if (name === 'count') return kwin.reply(m, 'v', [new Variant('u', desktops.length)])
        if (name === 'current') return kwin.reply(m, 'v', [new Variant('s', current)])
        if (name === 'desktops') return kwin.reply(m, 'v', [new Variant('a(uss)', desktops)])
        return fail()
      }
      if (m.interface === 'org.freedesktop.DBus.Properties' && m.member === 'Set' && m.body[1] === 'current') {
        current = (m.body[2] as Variant).value as string
        return kwin.reply(m)
      }
      if (m.interface === 'org.kde.KWin.VirtualDesktopManager' && m.member === 'createDesktop') {
        const [pos, name] = m.body as [number, string]
        desktops.splice(pos, 0, [pos, `id-${desktops.length}`, name])
        desktops = desktops.map(([, id, n], i) => [i, id, n])
        return kwin.reply(m)
      }
      if (m.interface === 'org.kde.KWin.VirtualDesktopManager' && m.member === 'removeDesktop') {
        desktops = desktops.filter(d => d[1] !== m.body[0]).map(([, id, n], i) => [i, id, n])
        return kwin.reply(m)
      }
      fail()
    })
  })
  afterAll(() => { kwin?.close(); daemon?.kill() })

  it('lists, switches, adds and removes desktops through KWin itself (works on Wayland too)', async () => {
    const b = new KdeWorkspaces(undefined, connect)
    expect(await b.reachable()).toBe(true)
    expect(await b.list()).toEqual([{ index: 0, name: 'One', active: true }, { index: 1, name: 'Two', active: false }])
    await b.switchTo(1)
    expect(current).toBe('id-b')
    expect(await b.current()).toBe(1)
    expect(await b.add('AI Desktop')).toBe(2)
    expect((await b.list())[2]).toEqual({ index: 2, name: 'AI Desktop', active: false })
    await b.remove(2)
    expect(desktops.map(d => d[2])).toEqual(['One', 'Two'])
    await expect(b.switchTo(9)).rejects.toThrow(/does not exist/)
    await expect(b.moveWindow('0x1', 0)).rejects.toThrow(/XWayland/)
  })
})

// ── sway / i3 IPC ─────────────────────────────────────────────────────────

describe('sway and i3 workspaces over the i3 IPC socket', () => {
  it('speaks the protocol: lists by number, switches and moves with real commands', async () => {
    const sock = path.join(tmp, 'i3.sock')
    const sent: string[] = []
    let ws = [{ num: 1, name: '1', focused: false }, { num: 3, name: '3: web', focused: true }]
    const srv = net.createServer(c => {
      let buf = Buffer.alloc(0)
      c.on('data', d => {
        buf = Buffer.concat([buf, d])
        if (buf.length < 14 || buf.length < 14 + buf.readUInt32LE(6)) return
        expect(buf.subarray(0, 6).toString()).toBe('i3-ipc')
        const type = buf.readUInt32LE(10)
        const payload = buf.subarray(14, 14 + buf.readUInt32LE(6)).toString()
        let reply: unknown
        if (type === 1) reply = ws
        else { sent.push(payload); reply = [{ success: !payload.includes('fail') }] }
        const body = Buffer.from(JSON.stringify(reply))
        const head = Buffer.alloc(14); head.write('i3-ipc'); head.writeUInt32LE(body.length, 6); head.writeUInt32LE(type, 10)
        c.end(Buffer.concat([head, body]))
      })
    })
    await new Promise<void>(r => srv.listen(sock, r))
    try {
      const b = new I3Workspaces(sock, 'sway')
      expect(await b.list()).toEqual([{ index: 1, name: '1', active: false }, { index: 3, name: '3: web', active: true }])
      expect(await b.current()).toBe(3)
      await b.switchTo(1)
      expect(await b.add('AI Desktop')).toBe(4)
      await b.moveWindow('17', 4)
      await b.moveWindow('0x2a', 1)
      expect(sent).toEqual([
        'workspace number 1',
        '[con_id=17] move container to workspace "4:AI Desktop"',
        '[id=42] move container to workspace number 1',
      ])
      await expect(new I3Workspaces(sock, 'i3').remove()).rejects.toThrow(/by itself/)
      ws = []
      expect(await b.add()).toBe(1)
    } finally { srv.close() }
  })
})

// ── Hyprland ──────────────────────────────────────────────────────────────

describe('Hyprland workspaces over its request socket', () => {
  it('reads JSON and dispatches', async () => {
    const sock = path.join(tmp, 'hypr.sock')
    const sent: string[] = []
    const srv = net.createServer(c => c.on('data', d => {
      const req = d.toString()
      if (req === 'j/workspaces') return c.end(JSON.stringify([{ id: 2, name: '2' }, { id: 1, name: '1' }, { id: -98, name: 'special:scratch' }]))
      if (req === 'j/activeworkspace') return c.end(JSON.stringify({ id: 2 }))
      sent.push(req)
      c.end('ok')
    }))
    await new Promise<void>(r => srv.listen(sock, r))
    try {
      const b = new HyprlandWorkspaces(sock)
      expect(await b.list()).toEqual([{ index: 1, name: '1', active: false }, { index: 2, name: '2', active: true }])
      expect(await b.add()).toBe(3)
      await b.switchTo(3)
      await b.moveWindow('0x55aa', 3)
      expect(sent).toEqual(['dispatch workspace 3', 'dispatch movetoworkspacesilent 3,address:0x55aa'])
      await expect(b.moveWindow('55; rm', 3)).rejects.toThrow(/Not a Hyprland window address/)
    } finally { srv.close() }
  })
})

// ── GNOME ─────────────────────────────────────────────────────────────────

describe('GNOME workspaces (kept working)', () => {
  function fakeGsettings(dynamic: boolean) {
    const state = { num: 2, names: "@as []", calls: [] as string[] }
    const run = async (file: string, args: string[]) => {
      state.calls.push([file, ...args].join(' '))
      if (file !== 'gsettings') throw new Error('unexpected program')
      const [verb, schema, key, value] = args
      if (verb === 'get' && schema === 'org.gnome.mutter') return String(dynamic)
      if (verb === 'get' && key === 'num-workspaces') return `${state.num}\n`
      if (verb === 'get' && key === 'workspace-names') return state.names
      if (verb === 'set' && key === 'num-workspaces') { state.num = Number(value); return '' }
      if (verb === 'set' && key === 'workspace-names') { state.names = value; return '' }
      throw new Error('unexpected')
    }
    return { state, run }
  }

  it('static workspaces: adds one through gsettings and names it', async () => {
    const g = fakeGsettings(false)
    const b = new GnomeWorkspaces(undefined, g.run)
    expect(await b.add('AI Desktop')).toBe(2)
    expect(g.state.num).toBe(3)
    expect(parseGsettingsStrings(g.state.names)).toEqual(['Desktop 1', 'Desktop 2', 'AI Desktop'])
    expect((await b.list()).map(w => w.name)).toEqual(['Desktop 1', 'Desktop 2', 'AI Desktop'])
    await b.remove(2)
    expect(g.state.num).toBe(2)
  })

  it('dynamic workspaces: takes the empty one Mutter keeps at the end, and does not fight Mutter', async () => {
    const g = fakeGsettings(true)
    const b = new GnomeWorkspaces(undefined, g.run)
    expect(await b.add()).toBe(1)
    expect(g.state.num).toBe(2)
    await expect(b.remove(1)).rejects.toThrow(/dynamic/)
  })

  it('parses gsettings string lists, quotes included', () => {
    expect(parseGsettingsStrings('@as []')).toEqual([])
    expect(parseGsettingsStrings("['a', 'it\\'s']")).toEqual(['a', "it's"])
  })
})

// ── MultiDesktopManager on top of any backend ─────────────────────────────

class FakeBackend implements WorkspaceBackend {
  readonly kind = 'sway' as const
  readonly label = 'fake'
  log: string[] = []
  cur = 1
  ws: Workspace[] = [{ index: 1, name: '1', active: true }, { index: 2, name: '2', active: false }]
  async list() { return this.ws }
  async current() { return this.cur }
  async switchTo(i: number) { this.log.push(`switch ${i}`); this.cur = i }
  async add(name?: string) { const n = this.ws.length + 1; this.ws.push({ index: n, name: name ?? String(n), active: false }); this.log.push(`add ${name}`); return n }
  async remove() { /* unused */ }
  async moveWindow(id: string, i: number) { this.log.push(`move ${id} ${i}`) }
}

describe('MultiDesktopManager uses whichever desktop it finds', () => {
  it('makes the AI workspace, focuses it and back, and moves windows there', async () => {
    const fake = new FakeBackend()
    const mgr = new MultiDesktopManager(fake)
    await mgr.getWorkspaceBackend()
    expect(mgr.getDesktopKind()).toBe('sway')
    expect(mgr.hasRealWorkspaces()).toBe(true)
    await mgr.initAiWorkspace()
    expect(mgr.getAiWorkspaceIndex()).toBe(3)
    expect(mgr.getDesktopCount()).toBe(3)
    mgr.focusAiDesktop()
    mgr.focusUserDesktop()
    mgr.moveWindowToDesktop('0x1f', 'ai')
    await mgr.settled()
    expect(fake.log).toEqual(['add AI Desktop', 'switch 3', 'switch 1', 'move 0x1f 3'])
  })

  it('opens a program on the AI workspace and comes back', async () => {
    const fake = new FakeBackend()
    const mgr = new MultiDesktopManager(fake)
    await mgr.initAiWorkspace()
    const marker = path.join(tmp, 'launched')
    mgr.launchOnDesktop(`touch ${marker}`, 'ai')
    await mgr.settled()
    await new Promise(r => setTimeout(r, 200))
    expect(fs.existsSync(marker)).toBe(true)
    expect(fake.log).toEqual(['add AI Desktop', 'switch 3', 'switch 1'])
  })

  it('without a desktop it keeps the simulated sessions', async () => {
    const mgr = new MultiDesktopManager(new NoWorkspaces('none here'))
    await mgr.initAiWorkspace()
    expect(mgr.hasRealWorkspaces()).toBe(false)
    expect(mgr.getDesktopLabel()).toBe('simulated')
    expect(mgr.getAiWorkspaceIndex()).toBe(-1)
    expect(mgr.focusAiDesktop()).toBe(true)
    expect(mgr.getCurrentDesktop()).toBe('ai')
  })
})
