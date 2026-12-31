/**
 * A spoken copy of a reply: response/reply.wav, which is also what the voice orb plays.
 *
 * Made by the text to voice net skill (voices.ts, core/voice-box.ts) in the voice the person chose. It is not the mesh
 * speaking: the mesh has no sound output trained into it. The bytes are the same for the same text and voice, so a reply
 * can be checked by hash. `renderSpeechWav` is the single seam: when the mesh can emit audio of its own, it is replaced
 * there and nothing else changes.
 */
import { VOICE_RATE } from '../models && skills/core/voice-box.js';
import { spokenText } from './voice-orb.js';
import { sayWav } from './voices.js';

export const SAMPLE_RATE = VOICE_RATE;
/** Longest clip made; the text past this point is left unspoken. */
export const MAX_SECONDS = 120;

/** Plain 16-bit mono PCM WAV of the reply as it should sound (no code, markers or links), or null if there is nothing to say. */
export function renderSpeechWav(text: string, opts: { sampleRate?: number; maxSeconds?: number } = {}): Buffer | null {
  return sayWav(spokenText(text), { sampleRate: opts.sampleRate, maxSeconds: opts.maxSeconds ?? MAX_SECONDS });
}
