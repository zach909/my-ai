/**
 * The avatar: what it sends the mesh, and that its page keeps to the look and
 * the rules (no blue, no outside code, nothing transcribed).
 */
import { describe, it, expect } from 'vitest'
import { pcmToBytes, bytesToPcm, AVATAR_HTML, VOICE_MAX_BYTES, VOICE_RATE } from '../../interface/avatar.js'
import { AVATAR_CSS, AVATAR_MOODS, avatarFile, avatarSvg } from '../../interface/avatar-character.js'
import { AVATAR_HEAD_CLIENT_JS, AVATAR_HEAD_SHADER, AVATAR_POSES } from '../../interface/avatar-head.js'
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

  it('shows the one portrait, and changes its mood with what is going on', () => {
    expect(AVATAR_HTML).toContain('id="portrait"')
    expect(AVATAR_HTML).toContain('function ncAvatar(')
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

describe('the 3D head', () => {
  it('has a pose for every mood, each different', () => {
    expect(Object.keys(AVATAR_POSES).sort()).toEqual([...AVATAR_MOODS].sort())
    expect(new Set(Object.values(AVATAR_POSES).map((p) => JSON.stringify(p))).size).toBe(AVATAR_MOODS.length)
  })

  it('is drawn in code only, sets every number its shader reads, and has the drawn face to fall back on', () => {
    expect(AVATAR_HEAD_CLIENT_JS).not.toMatch(/https?:|new Image|texImage|importScripts|<\/script/)
    const read = [...AVATAR_HEAD_SHADER.matchAll(/uniform \w+ ([^;]+);/g)].flatMap((m) => m[1].split(',').map((x) => x.trim()))
    expect(read.length).toBeGreaterThan(5)
    for (const name of read) expect(AVATAR_HEAD_CLIENT_JS).toContain(`at.${name}`)
    for (const page of [AVATAR_HTML, HTML_TEMPLATE]) {
      expect(page).toContain('function ncDrawnAvatar(')
      expect(page).toContain('function ncAvatar(')
    }
  })
})

describe('the character', () => {
  it('uses only greys, its green and the smiley yellow: no orange, no blue, nothing fetched', () => {
    const all = AVATAR_MOODS.map((m) => avatarSvg(200, m)).join('') + AVATAR_CSS
    const yellow = '#f6e878'
    for (const hex of new Set(all.match(/#[0-9a-f]{6}\b/g))) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
      const grey = Math.max(r, g, b) - Math.min(r, g, b) <= 4
      expect(grey || (g > r && g > b) || hex === yellow, hex).toBe(true)
    }
    expect(all).not.toMatch(/https?:|<image|url\((?!#)/)
  })

  it('has a face for every mood', () => {
    for (const mood of AVATAR_MOODS) expect(AVATAR_CSS).toMatch(new RegExp(`data-mood='${mood}'\\] \\.nc-av-m-`))
  })

  it('gives each copy its own ids, and can sit in a JavaScript string', () => {
    const ids = (id: string) => [...avatarSvg(200, 'idle', id).matchAll(/ id='([^']+)'/g)].map((m) => m[1])
    expect(ids('a').length).toBeGreaterThan(0)
    expect(ids('a').some((x) => ids('b').includes(x))).toBe(false)
    expect(avatarSvg(200) + avatarSvg(32)).not.toMatch(/["\n@]/)
  })

  it('is a picture file of its own too', () => {
    const file = avatarFile('happy')
    expect(file).toContain("xmlns='http://www.w3.org/2000/svg'")
    expect(file).toContain("data-mood='happy'")
    expect(file).toContain('<style>')
  })

  it('is on the chat page: in the header, linking to its window, and beside each reply', () => {
    expect(HTML_TEMPLATE).toContain('id="nc-face" href="/avatar"')
    expect(HTML_TEMPLATE).toContain('div.appendChild(ncAvatar(32))')
  })
})
