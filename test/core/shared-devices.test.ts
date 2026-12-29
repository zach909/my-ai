/** Sharing the microphone, camera, computer sound and what is plugged in. Sound and pictures are made here; ffmpeg, where it is installed, makes real streams of them. */
import { describe, it, expect, afterAll } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { cameraOut, captureFor, hearing, NeedsPage, readComputer, seeing, SharedDevices, sharingAllowed, SMALL_H, SMALL_W, UNSEEN_MS } from '../../models && skills/core/shared-devices.js'

const tone = (hz: number, level: number, seconds = 0.5, rate = 16_000) => {
  const b = Buffer.alloc(Math.round(rate * seconds) * 2)
  for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * hz * i) / rate) * 32767 * level), i * 2)
  return b
}
const picture = (paint: (x: number, y: number) => [number, number, number]) => {
  const b = Buffer.alloc(SMALL_W * SMALL_H * 3)
  for (let y = 0; y < SMALL_H; y++) for (let x = 0; x < SMALL_W; x++) b.set(paint(x, y), (y * SMALL_W + x) * 3)
  return b
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 0xff, 0xd9])
const made = (over: ConstructorParameters<typeof SharedDevices>[0] = {}) => {
  const s = { now: 1_000_000, d: null as unknown as SharedDevices }
  s.d = new SharedDevices({ capture: () => null, computer: () => ({}), now: () => s.now, ...over })
  return s
}

describe('measuring', () => {
  it('hears how loud and how high', () => {
    expect(hearing(tone(220, 0.5), 16_000)).toMatchObject({ seconds: 0.5, db: -9 })
    for (const hz of [90, 220, 440]) expect(Math.abs(hearing(tone(hz, 0.3), 16_000).hz! - hz)).toBeLessThan(hz * 0.03)
    expect(Math.abs(hearing(tone(200, 0.3, 0.5, 48_000), 48_000).hz! - 200)).toBeLessThan(5)
    expect(hearing(Buffer.alloc(16_000), 16_000)).toMatchObject({ db: -100, hz: null })
  })
  it('finds no pitch in noise', () => {
    let seed = 1
    const b = Buffer.alloc(16_000)
    for (let i = 0; i < 8000; i++) { seed = (seed * 1103515245 + 12345) & 0x7fffffff; b.writeInt16LE((seed >> 8) % 8000, i * 2) }
    expect(hearing(b, 16_000).hz).toBeNull()
  })
  it('sees light, colours and where something moved', () => {
    const wall = picture(() => [40, 90, 200])
    expect(seeing(wall, null)).toMatchObject({ colours: ['blue'], moved: 0, where: null })
    const hand = picture((x, y) => (x > 50 && y > 10 ? [220, 220, 220] : [40, 90, 200]))
    expect(seeing(hand, wall).where).toBe('on the right of the picture')
    expect(seeing(picture(() => [70, 120, 230]), wall).where).toBeNull() // the camera got brighter all over
    expect(seeing(picture(() => [2, 2, 2]), null)).toMatchObject({ bright: 1, colours: ['black'] })
  })
})

describe('what the AI is told', () => {
  it('is nothing until a device is shared, and each thing once', async () => {
    const s = made()
    expect(s.d.tell()).toBe('')
    await s.d.start('microphone', 'page')
    s.now += 1000
    for (let i = 0; i < 4; i++) { s.d.hear(tone(180, 0.2), 16_000); s.now += 500 }
    const told = s.d.tell()
    expect(told).toMatch(/not the words spoken/)
    expect(told).toMatch(/Microphone: sound in 2 of the last 2 s, at most loud, pitch around 180 Hz/)
    s.now += 1000
    s.d.hear(Buffer.alloc(16_000), 16_000)
    expect(s.d.tell()).toMatch(/Microphone: quiet for 1 s/)
    s.d.stop('microphone')
    expect(s.d.tell()).toBe('')
  })
  it('says what was plugged in and out', async () => {
    let usb = ['Mouse']
    const s = made({ computer: () => ({ USB: usb, battery: ['80% (charging)'] }) })
    await s.d.start('computer')
    usb = ['Mouse', 'Flash Drive']
    s.now += 1000
    s.d.tick()
    expect(s.d.tell()).toMatch(/battery: 80%.*New: Flash Drive was connected \(USB\), 0 s ago/)
    usb = ['Flash Drive']
    s.now += 1000
    s.d.tick()
    expect(s.d.tell()).toMatch(/New: Mouse was disconnected/)
  })
})

describe('a share', () => {
  it('asks the page when the system has no program, and takes only what the page may send', async () => {
    const s = made()
    await expect(s.d.start('camera')).rejects.toThrow(NeedsPage)
    await expect(s.d.start('sound')).rejects.toThrow(/ffmpeg/)
    await expect(s.d.start('sound', 'page')).rejects.toThrow(/NeuroClaw itself/)
    expect(() => s.d.see(JPEG, picture(() => [0, 0, 0]))).toThrow(/not being shared/)
    await s.d.start('camera', 'page')
    expect(() => s.d.see(Buffer.from('<svg>'), picture(() => [0, 0, 0]))).toThrow(/not a camera picture/)
    expect(() => s.d.hear(tone(100, 1), 16_000)).toThrow(/not being shared/)
    s.d.see(JPEG, picture(() => [200, 30, 30]))
    expect(s.d.picture()).toEqual(JPEG)
    expect(s.d.status().camera.aiGets).toMatch(/mostly red/)
    s.d.stopAll()
    expect(s.d.picture()).toBeNull()
  })
  it('ends when its page is gone, and when nobody sees that it is on', async () => {
    const s = made()
    await s.d.start('microphone', 'page')
    s.now += 20_000
    s.d.tick()
    expect(s.d.status().microphone).toMatchObject({ on: false, trouble: expect.stringMatching(/page/) })
    await s.d.start('computer')
    s.now += UNSEEN_MS + 1
    s.d.tick()
    expect(s.d.isOn('computer')).toBe(false)
  })
  it('can be switched off for good', () => {
    expect([sharingAllowed({}, 'linux'), sharingAllowed({ NEUROCLAW_SHARE: '0' }, 'linux'), sharingAllowed({}, 'android')]).toEqual([true, false, false])
  })
  it('uses the programs of the system, never one that is missing', () => {
    expect(captureFor('microphone', p => p === 'arecord')?.command).toBe('arecord')
    expect(captureFor('sound', () => false)).toBeNull()
    expect(captureFor('camera', () => true, () => false)).toBeNull()
    expect(captureFor('camera', () => true, f => f === '/dev/video1')?.args).toContain('/dev/video1')
  })
})

const ff = spawnSync('sh', ['-c', 'command -v ffmpeg']).status === 0 ? describe : describe.skip
ff('a real stream from ffmpeg', () => {
  const src = (input: string, out: string[]) => () => ({ command: 'ffmpeg', args: ['-loglevel', 'error', '-nostdin', '-re', '-f', 'lavfi', '-i', input, ...out] })
  it('is heard', async () => {
    const d = new SharedDevices({ capture: src('sine=frequency=220:sample_rate=16000', ['-f', 's16le', 'pipe:1']) })
    await d.start('sound')
    expect(d.status().sound.level).toBeGreaterThan(20)
    expect(d.preview()).toMatch(/Sound the computer plays: sound in/)
    d.stopAll()
  }, 15_000)
  it('is seen, and ends with a reason when the camera goes', async () => {
    const d = new SharedDevices({ capture: src('color=c=green:s=640x480:r=10:d=2', cameraOut) })
    await d.start('camera')
    for (let i = 0; i < 40 && !d.status().camera.aiGets.includes('green'); i++) await new Promise(r => setTimeout(r, 50))
    expect(d.status().camera.aiGets).toMatch(/mostly green/)
    expect(d.picture()!.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]))
    for (let i = 0; i < 100 && d.isOn('camera'); i++) await new Promise(r => setTimeout(r, 50))
    expect(d.status().camera.trouble).toMatch(/could not be used/)
  }, 15_000)
  it('gives the reason when the device is not there', async () => {
    const d = new SharedDevices({ capture: () => ({ command: 'ffmpeg', args: ['-loglevel', 'error', '-f', 's16le', '-i', '/no/such/device', '-f', 's16le', 'pipe:1'] }) })
    await expect(d.start('microphone')).rejects.toThrow(/No such file/)
    expect(d.isOn('microphone')).toBe(false)
  }, 15_000)
})

describe('what is plugged in', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'nc-sys-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  const put = (f: string, text: string) => { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), text) }
  it('is read by name, with no serial numbers or addresses', () => {
    put('proc/bus/input/devices', 'N: Name="Logitech Mouse"\nP: Phys=usb-1\nH: Handlers=mouse0 event3\n\nN: Name="AT Keyboard"\nH: Handlers=sysrq kbd event0\n\nN: Name="Power Button"\nH: Handlers=kbd event1\n')
    put('sys/class/drm/card1-HDMI-A-1/status', 'connected\n')
    put('sys/class/drm/card1-DP-1/status', 'disconnected\n')
    put('sys/bus/usb/devices/1-1/product', 'USB Stick\n')
    put('sys/bus/usb/devices/1-1/serial', 'SECRET123\n')
    put('sys/bus/usb/devices/usb1/product', 'xHCI Host Controller\n')
    put('sys/class/power_supply/BAT0/type', 'Battery\n')
    put('sys/class/power_supply/BAT0/capacity', '81\n')
    put('sys/class/power_supply/BAT0/status', 'Discharging\n')
    put('sys/block/sda/size', '62500000\n')
    put('sys/block/sda/removable', '1\n')
    put('sys/block/sda/device/model', 'Flash\n')
    put('proc/asound/cards', ' 0 [Generic        ]: HDA-Intel - HD-Audio Generic\n                      HD-Audio Generic at 0xfd3c8000 irq 90\n')
    put('sys/class/net/wlp2s0/operstate', 'up\n')
    put('sys/class/net/wlp2s0/wireless/x', '')
    put('sys/class/net/wlp2s0/address', 'aa:bb:cc:dd:ee:ff\n')
    const c = readComputer(root)
    expect(c).toEqual({ screens: ['HDMI-A-1'], mice: ['Logitech Mouse'], keyboards: ['AT Keyboard'], 'sound cards': ['HD-Audio Generic'], USB: ['USB Stick'], drives: ['Flash (removable), 32 GB'], battery: ['81% (discharging)'], network: ['Wi-Fi'] })
    expect(JSON.stringify(c)).not.toMatch(/SECRET|aa:bb/)
    expect(readComputer('/no/such/root')).toEqual({})
  })
})
