/**
 * The avatar: what it sends the mesh, and that its page keeps to the look and
 * the rules (no blue, no outside code, nothing transcribed).
 */
import { describe, it, expect } from 'vitest'
import { pcmToBytes, bytesToPcm, AVATAR_HTML, VOICE_MAX_BYTES, VOICE_RATE } from '../../interface/avatar.js'
import { AVATAR_BODY_JS } from '../../interface/avatar-body.js'
import { bodyTools } from '../../interface/workbench/body-tool.js'
import { BODY_JOINTS, BODY_MOVES, MAX_STEPS, bodyOnScreen, moveBody, readSteps, runBodyCalls, watchBody } from '../../models && skills/core/body-control.js'
import { createPluginInstance } from '../../plugins/index.js'
import { HTML_TEMPLATE } from '../../interface/chat-page.js'
import { injectAmbient } from '../../interface/ambient.js'

describe('pcmToBytes', () => {
  it('turns sound into 8-bit unsigned bytes with silence in the middle', () => {
    const out = pcmToBytes([0, 0, 0, 0], 8000, 8000)
    expect(Array.from(out)).toEqual([128, 128, 128, 128])
    expect(Array.from(pcmToBytes([-1, 1], 8000, 8000))).toEqual([0, 255])
  })

  it('brings a 48 kHz microphone down to 8 kHz by averaging, not by dropping samples', () => {
    expect(Array.from(pcmToBytes([1, 1, 1, 1, 1, 1], 48000, 8000))).toEqual([255])
    expect(Array.from(pcmToBytes([1, 1, 1, -1, -1, -1], 48000, 8000))).toEqual([128])   // the six average out
    expect(pcmToBytes(new Array(48000).fill(0), 48000, 8000, 10000).length).toBe(8000)
  })

  it('never sends more than the limit, and keeps the start of what was said', () => {
    const long = new Float32Array(48000).map((_, i) => (i < 6 ? 1 : 0))
    const out = pcmToBytes(long, 48000, VOICE_RATE)
    expect(out.length).toBe(VOICE_MAX_BYTES)
    expect(out[0]).toBe(255)
    expect(pcmToBytes(long, 48000, VOICE_RATE, 5).length).toBe(5)
  })

  it('clamps loud peaks and handles empty input', () => {
    expect(Array.from(pcmToBytes([5, -5], 8000, 8000))).toEqual([255, 0])
    expect(pcmToBytes([], 48000).length).toBe(0)
  })

  it('round-trips with bytesToPcm to within one step', () => {
    const wave = [-1, -0.5, 0, 0.5, 1]
    const back = bytesToPcm(pcmToBytes(wave, 8000, 8000))
    back.forEach((v, i) => expect(Math.abs(v - wave[i])).toBeLessThan(0.01))
  })
})

describe('the avatar page', () => {
  it('is in the shared look: glass, pills, neutral silver, no blue', () => {
    expect(AVATAR_HTML).toContain('nc-soft')
    expect(AVATAR_HTML).toContain('nc-glass')
    expect(AVATAR_HTML).not.toMatch(/#4a7dff|#1e3a5f|indigo|cyan/i)
    expect(AVATAR_HTML).not.toMatch(/https?:\/\//)   // nothing fetched from outside
  })

  it('has the ring added by the server, once', () => {
    const page = injectAmbient(AVATAR_HTML)
    expect(page).toContain('/ambient.js')
    expect(injectAmbient(page)).toBe(page)
  })

  it('has no face until a man or a woman is picked, and then follows what is going on', () => {
    for (const body of ['none', 'male', 'female']) expect(AVATAR_HTML).toContain(`data-body="${body}"`)
    expect(AVATAR_HTML).toContain("else pick('none', true)")
    expect(AVATAR_HTML).not.toContain('<script src')   // the body's script is asked for only when one is picked
    for (const mood of ['thinking', 'speaking', 'happy', 'sorry']) expect(AVATAR_HTML).toContain(`face.ncMood('${mood}'`)
    expect(AVATAR_HTML).toContain('prefers-reduced-motion: reduce')
  })

  it('sends sound as raw bytes and has no speech-to-text in it', () => {
    expect(AVATAR_HTML).toContain('/api/doorways/send')
    expect(AVATAR_HTML).not.toMatch(/SpeechRecognition|webkitSpeechRecognition|whisper|vosk/i)
  })

  it('has script that parses', () => {
    const script = AVATAR_HTML.match(/<script>([\s\S]*)<\/script>/)![1]
    expect(() => new Function(script)).not.toThrow()
  })
})

/** The page's own script, run here up to the drawing: shapes, skeleton and moves are plain arithmetic. */
type Pose = Record<string, number>
const page = new Function(`${AVATAR_BODY_JS.replace("(function () {", '').replace(/window\.ncBody = ncBody;\s*\}\)\(\);\s*$/, '')}; return { MOVES, LASTS, NAMES, PEOPLE, BONES, pose, skeleton, joints, build }`)() as {
  MOVES: Record<string, unknown>; LASTS: Record<string, number>; NAMES: string[]; PEOPLE: Record<string, unknown>; BONES: number
  pose(name: string, t: number, open?: number): Pose; skeleton(p: Pose, j: unknown): number[][]; joints(p: unknown): unknown
  build(kind: string): () => null | Array<{ name: string; pos: Float32Array; nor: Float32Array; weight: Float32Array; bone: Float32Array; idx: Uint16Array }>
}

describe('the body', () => {
  it('is made in code only', () => {
    expect(AVATAR_BODY_JS).not.toMatch(/https?:|new Image|texImage|importScripts|<\/script/)
  })

  it('has every move the AI can ask for and every joint it can set', () => {
    expect(Object.keys(page.LASTS).sort()).toEqual(Object.keys(BODY_MOVES).sort())
    for (const m of Object.keys(BODY_MOVES)) expect(page.MOVES[m], m).toBeTypeOf('function')
    for (const [name, j] of Object.entries(BODY_JOINTS)) expect(page.NAMES, name).toContain(j[0])
    for (const mood of ['idle', 'listening', 'thinking', 'speaking', 'happy', 'sorry']) expect(page.MOVES[mood], mood).toBeTypeOf('function')
  })

  it.each(['male', 'female'])('builds a whole %s: no holes in the numbers, every point held by its bones', (kind) => {
    const slice = page.build(kind)
    let parts = slice()
    while (!parts) parts = slice()
    const names = new Set(parts.map((p) => p.name))
    for (const n of ['head', 'hair', 'shirt', 'pants', 'skin', 'hand', 'shoe', 'eye', 'lid', 'teeth']) expect(names.has(n), n).toBe(true)
    let top = 0, bottom = 9
    for (const p of parts) {
      const points = p.pos.length / 3
      expect(p.pos.every(Number.isFinite) && p.nor.every(Number.isFinite), p.name).toBe(true)
      expect(p.idx.every((i) => i < points), p.name).toBe(true)
      for (let i = 0; i < points; i++) {
        const w = p.weight[i * 4] + p.weight[i * 4 + 1] + p.weight[i * 4 + 2] + p.weight[i * 4 + 3]
        if (Math.abs(w - 1) > 1e-4) throw new Error(`${p.name} point ${i} weighs ${w}`)
        top = Math.max(top, p.pos[i * 3 + 1]); bottom = Math.min(bottom, p.pos[i * 3 + 1])
      }
      expect(p.bone.every((b) => b >= 0 && b < page.BONES), p.name).toBe(true)
    }
    expect(top).toBeGreaterThan(1.7)
    expect(Math.abs(bottom)).toBeLessThan(0.01)
  })

  it('never goes through the floor or loses a limb in any move', () => {
    const joints = page.joints(page.PEOPLE.male)
    for (const name of Object.keys(page.MOVES)) for (let t = 0; t < 9; t += 0.13) {
      const p = page.pose(name, t, 0.5)
      for (const k of page.NAMES) expect(Number.isFinite(p[k]), `${name} ${k}`).toBe(true)
      for (const m of page.skeleton(p, joints)) expect(m.every(Number.isFinite), name).toBe(true)
    }
  })
})

describe('the AI moving its body', () => {
  it('reads a move, a pose in degrees, and a list of them', () => {
    expect(readSteps({ move: 'Wave' })).toEqual([{ move: 'wave' }])
    const [pose] = readSteps({ right_arm_out: 90, smile: 50, seconds: 3 })
    expect(pose.seconds).toBe(3)
    expect(pose.pose!.Rout).toBeCloseTo(Math.PI / 2)
    expect(pose.pose!.smile).toBe(0.5)
    expect(readSteps({ steps: [{ move: 'bow' }, 'wave', { left_knee: 20 }] }).length).toBe(3)
    expect(readSteps({ steps: new Array(50).fill({ move: 'nod' }) }).length).toBe(MAX_STEPS)
  })

  it('holds every joint to what a person can do, and says what to write instead of nonsense', () => {
    expect(readSteps({ left_elbow: -400 })[0].pose!.Lelbow).toBeCloseTo(0)
    expect(readSteps({ left_elbow: 999 })[0].pose!.Lelbow).toBeCloseTo((140 * Math.PI) / 180)
    expect(readSteps({ move: 'nod', seconds: 1e9 })[0].seconds).toBe(20)
    expect(() => readSteps({ move: 'fly' })).toThrow(/no move "fly".*wave/)
    expect(() => readSteps({ tail: 3 })).toThrow(/no joint "tail"/)
    expect(() => readSteps({ constructor: 3 } as never)).toThrow(/no joint/)
    expect(() => readSteps({ left_elbow: 'up' })).toThrow(/needs a number/)
    expect(() => readSteps({})).toThrow(/Say a move/)
  })

  it('reaches the page that shows a body, and is offered only then', async () => {
    expect(bodyOnScreen()).toBeNull()
    expect(bodyTools()).toEqual([])
    expect(() => moveBody({ move: 'wave' })).toThrow(/no body on the screen/)
    const got: unknown[] = []
    const stop = watchBody('female', (steps, add) => got.push([steps, add]))
    try {
      expect(bodyOnScreen()).toBe('female')
      expect(bodyTools().map((t) => t.name)).toEqual(['body'])
      expect(await bodyTools()[0].run({ move: 'dance' }, {} as never)).toBe('Moving: dance.')
      expect(await bodyTools()[0].run({ move: 'fly' }, {} as never)).toMatch(/^\[not done\]/)
      // what Kimi writes beside say(): the moves that exist are done, the rest left out
      expect(runBodyCalls([{ name: 'say', arguments: { text: 'hi' } }, { name: 'body', arguments: { move: 'wave' } }, { name: 'body', arguments: { move: 'fly' } }])).toEqual(['wave'])
      expect(got).toEqual([[[{ move: 'dance' }], false], [[{ move: 'wave' }], false]])
    } finally { stop() }
    expect(bodyOnScreen()).toBeNull()
  })

  it('has a neuron-ready tool for every move, and answers "body wave" but not talk about bodies', async () => {
    const body = createPluginInstance('body', { id: 'body', name: 'Body', type: 'api-connection', capabilities: [] } as never) as unknown as { getTools(): Array<{ name: string }>; wouldAct(m: string): boolean; onMessage(m: string): Promise<{ result: string } | null> }
    expect(body.getTools().map((t) => t.name)).toEqual(Object.keys(BODY_MOVES))
    for (const m of ['my body hurts', 'body', 'wave', 'body of water', 'body wave equations']) expect(body.wouldAct(m), m).toBe(false)
    expect((await body.onMessage('body wave'))!.result).toMatch(/no body on the screen/)
    const got: unknown[] = []
    const stop = watchBody('male', (steps, add) => got.push([steps[0].move, add]))
    try {
      expect((await body.onMessage('body bow, then wave'))!.result).toBe('Moving: bow, then wave.')
      expect(got).toEqual([['bow', false], ['wave', true]])
    } finally { stop() }
  })
})

describe('the chat page', () => {
  it('shows no face by default: a ring in the header that opens the avatar', () => {
    expect(HTML_TEMPLATE).toContain('id="nc-face" href="/avatar"')
    expect(HTML_TEMPLATE).toContain("localStorage.getItem('nc_avatar')")
    expect(HTML_TEMPLATE).not.toContain('ncAvatar(')
  })
})
