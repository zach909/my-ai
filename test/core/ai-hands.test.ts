/**
 * The AI's own mouse and keyboard on the person's desktop, driven for real: a desktop (Xvfb stands in for it), a program
 * of the person's and one of the AI's on it. Skipped, by name, where Xvfb or xterm is not installed.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AiHands, aiHandsOn, processesOf, setAiHands } from '../../models && skills/core/ai-hands.js'
import { AccessManager, type AccessGrant } from '../../models && skills/core/access-manager.js'
import { NoWorkspaces, type WorkspaceBackend } from '../../models && skills/core/desktop/workspaces.js'
import { X11 } from '../../models && skills/core/desktop/x11.js'
import { MultiInputPlugin, parseHands, runHands } from '../../plugins/multi-input.js'

const have = ['Xvfb', 'xterm'].every(p => spawnSync('sh', ['-c', `command -v ${p}`]).status === 0)
const DEF = { id: 'multi-input', name: 'Multi Input', type: 'api-connection', capabilities: ['multi-input'] } as never
const ALL: AccessGrant[] = [
  { capability: 'app.launch', level: 'execute' }, { capability: 'mouse.control', level: 'interact' }, { capability: 'window.manage', level: 'interact' },
  { capability: 'keyboard.control', level: 'interact' }, { capability: 'screen.observe', level: 'observe' },
]
const dir = mkdtempSync(path.join(os.tmpdir(), 'nc-hands-'))
const none = async () => new NoWorkspaces('There is no graphical session.')
const make = (env: Record<string, string | undefined> = {}, grants = ALL, desktops: () => Promise<WorkspaceBackend> = none) =>
  new AiHands(new AccessManager(grants), { ...process.env, WAYLAND_DISPLAY: undefined, DISPLAY: ':0', NEUROCLAW_AI_SECOND_MOUSE: '1', ...env }, desktops)
const until = async (ok: () => boolean) => { for (let i = 0; i < 80 && !ok(); i++) await new Promise(r => setTimeout(r, 50)); return ok() }

beforeEach(() => { process.env.NEUROCLAW_AI_MOUSE_FILE = path.join(dir, 'ai-mouse.json'); delete process.env.NEUROCLAW_AI_SECOND_MOUSE })
afterEach(() => { rmSync(path.join(dir, 'ai-mouse.json'), { force: true }) })
afterAll(() => { delete process.env.NEUROCLAW_AI_MOUSE_FILE; rmSync(dir, { recursive: true, force: true }) })

describe('the switch', () => {
  it('is off until switched on, and the environment wins', () => {
    expect(aiHandsOn({})).toBe(false)
    setAiHands(true)
    expect(aiHandsOn({})).toBe(true)
    expect(aiHandsOn({ NEUROCLAW_AI_SECOND_MOUSE: '0' })).toBe(false)
    setAiHands(false)
    expect(aiHandsOn({})).toBe(false)
  })
  it('refuses everything while off, and each thing without its permission', async () => {
    await expect(make({ NEUROCLAW_AI_SECOND_MOUSE: '0' }).launch('xterm')).rejects.toThrow(/are off/)
    const h = make({}, [])
    await expect(h.launch('xterm')).rejects.toThrow(/app\.launch/)
    await expect(h.click({ x: 1, y: 1 })).rejects.toThrow(/mouse\.control/)
    await expect(h.type('x')).rejects.toThrow(/keyboard\.control/)
    await expect(h.look()).rejects.toThrow(/screen\.observe/)
    await expect(h.goToDesktop(1)).rejects.toThrow(/window\.manage/)
  })
})

describe('commands in chat', () => {
  it('reads its own forms and nothing else', () => {
    expect(parseHands('what is an ai mouse?')).toBeNull()
    expect(parseHands('ai-mouse click 10, 20')).toEqual({ do: 'click', at: { x: 10, y: 20 }, button: 1 })
    expect(parseHands('AI mouse click "Save as"')).toEqual({ do: 'click', at: 'Save as', button: 1 })
    expect(parseHands('ai-mouse type  two  spaces')).toEqual({ do: 'type', text: ' two  spaces' })
    expect(parseHands('ai-mouse desktop new Work')).toEqual({ do: 'desktop-new', name: 'Work' })
    expect(parseHands('ai-mouse desktop send 2')).toEqual({ do: 'desktop-send', n: 2 })
  })
  it('asks first for what acts, not for what looks', async () => {
    const p = new MultiInputPlugin(DEF, () => make())
    expect(p.wouldAct('ai-mouse launch xterm')).toBe(false) // off
    expect(await p.onMessage('ai-mouse launch xterm')).toMatch(/are off/)
    expect(await p.onMessage('move the meeting to Friday')).toBeNull()
    setAiHands(true)
    expect(p.wouldAct('ai-mouse launch xterm')).toBe(true)
    expect(p.wouldAct('ai-mouse desktop go 2')).toBe(true)
    expect(p.wouldAct('ai-mouse look')).toBe(false)
    expect(p.wouldAct({ type: 'click', x: 1, y: 1 })).toBe(true)
    expect(await p.onMessage(`ai-mouse type ${'x'.repeat(700)}`)).toMatch(/longer than 600/)
  })
})

describe('desktops', () => {
  const real = () => {
    const names = ['Home']
    let now = 0
    const moved: string[] = []
    const b = { kind: 'ewmh', label: 'test', moved, list: async () => names.map((name, index) => ({ index, name, active: index === now })), current: async () => now, switchTo: async (i: number) => { now = i }, add: async (n?: string) => names.push(n ?? '') - 1, remove: async () => undefined, moveWindow: async (w: string, i: number) => { moved.push(`${w}>${i}`) } }
    return b as typeof b & WorkspaceBackend
  }
  it('are the real ones, counted from 1', async () => {
    const h = make({}, ALL, async () => real())
    expect(await runHands(parseHands('ai-mouse desktop new Work')!, h)).toBe('Made desktop 2.')
    await h.goToDesktop(2)
    expect(await runHands({ do: 'desktops' }, h)).toBe('Desktops (test): 1 Home, 2 Work (showing).')
    await expect(h.goToDesktop(9)).rejects.toThrow(/no desktop 9/)
  })
  it('are never made up', async () => {
    await expect(make().newDesktop()).rejects.toThrow(/does not make pretend ones/)
    const p = new MultiInputPlugin(DEF)
    ;(p as unknown as { desktopManager: { getWorkspaceBackend: () => unknown } }).desktopManager.getWorkspaceBackend = none
    await expect(p.onMessage({ type: 'create-desktop', name: 'AI' })).rejects.toThrow(/does not make pretend ones/)
    expect(((await p.onMessage({ type: 'list-desktops' })) as { desktops: Array<{ name: string }> }).desktops.map(d => d.name)).not.toContain('AI')
  })
})

describe('on Wayland', () => {
  it('says what cannot be done there instead of moving the mouse of the person', async () => {
    const h = make({ WAYLAND_DISPLAY: 'wayland-0' })
    for (const act of [h.move({ x: 1, y: 1 }), h.click({ x: 1, y: 1 }), h.press('Return'), h.scroll('up')]) await expect(act).rejects.toThrow(/no second mouse/)
  })
})

const real = have ? describe : describe.skip
real('on a real display', () => {
  let desk: ChildProcess, display = '', x: X11, theirs: ChildProcess, h: AiHands
  beforeAll(async () => {
    desk = spawn('Xvfb', ['-displayfd', '3', '-screen', '0', '1000x700x24', '-nolisten', 'tcp', '-noreset'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] })
    display = await new Promise<string>(r => (desk.stdio[3] as NodeJS.ReadableStream).once('data', b => r(`:${String(b).trim()}`)))
    x = await X11.connect(display)
    theirs = spawn('xterm', ['-geometry', '40x10+0+0', '-T', 'person', '-e', 'sh', '-c', `read line; echo "$line" > ${dir}/theirs.txt; sleep 60`], { env: { ...process.env, DISPLAY: display }, stdio: 'ignore' })
    for (let i = 0; i < 80 && !(await x.listWindows()).some(w => w.title === 'person'); i++) await new Promise(r => setTimeout(r, 50))
    await x.movePointer(100, 50) // the person's mouse, over their own window
    h = make({ DISPLAY: display, NEUROCLAW_WEB_PASSWORD: 'secret' })
  }, 20_000)
  afterAll(async () => { await h.close(); theirs.kill(); x.close(); desk.kill() })

  it("uses its own window beside the person's, whose mouse stays where it is", async () => {
    await h.launch('xterm', ['-geometry', '60x20+400+200', '-T', 'its own', '-e', 'sh', '-c', `env > ${dir}/env.txt; read line; echo "$line" > ${dir}/its.txt; sleep 60`])
    const [w, ...more] = (await h.look()).windows
    expect(more).toEqual([])
    expect(w.title).toBe('its own')
    await h.click({ x: w.x + 20, y: w.y + 20 })
    await h.type('Hello from its own keyboard')
    await h.press('Return')
    expect(await until(() => existsSync(`${dir}/its.txt`) && readFileSync(`${dir}/its.txt`, 'utf8').length > 0)).toBe(true)
    expect(readFileSync(`${dir}/its.txt`, 'utf8')).toBe('Hello from its own keyboard\n')
    expect(await x.pointerOf(2)).toMatchObject({ x: 100, y: 50 })
    expect(existsSync(`${dir}/theirs.txt`)).toBe(false)
    expect(readFileSync(`${dir}/env.txt`, 'utf8')).not.toMatch(/NEUROCLAW_|secret/)
  }, 30_000)

  it("gives the person's keyboard back when a window manager moves it to the window the AI clicked", async () => {
    const windows = await x.listWindows()
    const [person, its] = ['person', 'its own'].map(t => parseInt(windows.find(v => v.title === t)!.id, 16))
    const w = (await h.look()).windows[0]
    // Stands in for the window manager, which there is none of here: a click moves the focus of every keyboard.
    const click = X11.prototype.clickAtOnDevice
    const wm = vi.spyOn(X11.prototype, 'clickAtOnDevice').mockImplementation(async function (this: X11, ...a) { await click.apply(this, a); await this.setKeyboardFocus(its, 3) })
    try {
      await x.setKeyboardFocus(person, 3)
      await h.click({ x: w.x + 20, y: w.y + 20 })
      expect(wm).toHaveBeenCalled()
      expect(await x.keyboardFocus(3)).toBe(person)
      // Unless the person was using the AI's window themselves.
      await x.setKeyboardFocus(its, 3)
      await h.click({ x: w.x + 20, y: w.y + 20 })
      expect(await x.keyboardFocus(3)).toBe(its)
    } finally { wm.mockRestore() }
  }, 30_000)

  it("does not click, drag, scroll or type in the person's window, nor on the empty desktop", async () => {
    await expect(h.click({ x: 100, y: 50 })).rejects.toThrow(/not in a window the AI opened/)
    await expect(h.type('oops')).rejects.toThrow(/not in a window the AI opened/)
    await expect(h.press('Return')).rejects.toThrow(/not in a window the AI opened/)
    await expect(h.scroll('down')).rejects.toThrow(/not in a window the AI opened/)
    await expect(h.click({ x: 990, y: 690 })).rejects.toThrow(/not in a window the AI opened/)
    const w = (await h.look()).windows[0]
    await expect(h.drag({ x: w.x + 5, y: w.y + 5 }, { x: 100, y: 50 })).rejects.toThrow(/not in a window the AI opened/)
    expect(existsSync(`${dir}/theirs.txt`)).toBe(false)
  }, 30_000)

  it("does not click where the person's window covers its own", async () => {
    const w = (await h.look()).windows[0]
    const person = (await x.listWindows()).find(v => v.title === 'person')!
    await x.moveResize(parseInt(person.id, 16), w.x, w.y, 300, 200)
    await x.focus(parseInt(person.id, 16)) // raises it
    await expect(h.click({ x: w.x + 20, y: w.y + 20 })).rejects.toThrow(/one of yours is in front/)
  }, 30_000)

  it('says so when a program does not exist or nothing has those words', async () => {
    await expect(h.launch('no-such-program-here')).rejects.toThrow(/no such program/)
    await expect(h.click('Save')).rejects.toThrow(/Nothing in the AI's windows says "Save"|cannot be read/)
  }, 30_000)

  it('takes its programs, its mouse and its keyboard away when it is done', async () => {
    const pid = (h as unknown as { programs: Array<{ child: ChildProcess }> }).programs[0].child.pid!
    expect((await x.inputDevices()).filter(d => d.use === 1).length).toBe(2)
    await h.close()
    expect(await until(() => processesOf(new Set([pid])).size === 0)).toBe(true)
    expect((await x.inputDevices()).filter(d => d.use === 1).length).toBe(1)
    expect((await x.listWindows()).map(w => w.title)).toContain('person')
    await expect(x.removeMaster(2)).rejects.toThrow(/person's own mouse/)
  }, 30_000)
})
