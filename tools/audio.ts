// Synthesises the sounds and the music. One-shots become MP3; loops stay WAV, because an MP3 keeps the encoder's padding,
// a gap at every repeat.
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { BEAT } from '../src/beat'

const tau = 2 * Math.PI
const tone = (f: number, t: number) => Math.sin(tau * f * t)
// a pitch sweep has to integrate its frequency
const sweep = (from: number, to: number, length: number, t: number) => Math.sin(tau * (from * t + ((to - from) * t * t) / (2 * length)))
const saw = (f: number, t: number) => 2 * ((f * t) % 1) - 1
let seed = 1
const white = () => (seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1
/** Noise through a one-pole low pass. */
const rumble = (cut: number) => { let low = 0; return () => (low += (white() - low) * cut) }

function writeWav(path: string, rate: number, samples: ArrayLike<number>) {
  const count = samples.length, wav = Buffer.alloc(44 + count * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + count * 2, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36)
  wav.writeUInt32LE(count * 2, 40)
  for (let i = 0; i < count; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32000), 44 + i * 2)
  writeFileSync(path, wav)
}

export function buildAudio() {
  const scratch = mkdtempSync(join(tmpdir(), 'marble-run-'))
  const sound = (name: string, seconds: number, sample: (t: number) => number) => {
    const rate = 44100, file = join(scratch, `${name}.wav`)
    writeWav(file, rate, Float64Array.from({ length: Math.floor(seconds * rate) }, (_, i) => sample(i / rate)))
    execFileSync('lame', ['--quiet', '-b', '96', file, `assets/sounds/${name}.mp3`])
  }
  const notes = (list: number[], step: number, t: number, decay = 5) =>
    list.reduce((sum, f, i) => (t < i * step ? sum : sum + (tone(f, t) + 0.3 * tone(2 * f, t) + 0.12 * tone(3 * f, t)) * Math.exp(-(t - i * step) * decay)), 0) * 0.35

  let n = rumble(0.25)
  sound('boost', 0.9, (t) => (n() * 0.7 + saw(80 + 420 * t, t) * 0.14 + sweep(180, 1100, 0.9, t) * 0.25) * Math.sin(Math.PI * Math.min(1, t / 0.9)))
  sound('bounce', 0.6, (t) => (sweep(140, 640, 0.6, t) + 0.4 * sweep(280, 1290, 0.6, t)) * Math.exp(-t * 5.5) * 0.65)
  sound('bumper', 0.4, (t) => (tone(880, t) + tone(1320, t) * 0.6 + tone(2217, t) * 0.3) * Math.exp(-t * 13) * 0.45 + sweep(300, 60, 0.4, t) * Math.exp(-t * 20) * 0.5)
  n = rumble(0.12)
  sound('hit', 0.4, (t) => (sweep(120, 38, 0.4, t) * 1.1 + n() * 1.6 * Math.exp(-t * 22)) * Math.exp(-t * 10) * 0.85)
  sound('jump', 0.25, (t) => sweep(300, 760, 0.25, t) * Math.exp(-t * 10) * 0.4)
  sound('coin', 0.5, (t) => notes([1318.5, 1975.5], 0.06, t, 7))
  sound('checkpoint', 1.2, (t) => notes([440, 659.3, 880, 1318.5], 0.07, t, 4))
  n = rumble(0.3)
  sound('fall', 0.9, (t) => (sweep(700, 90, 0.9, t) * 0.4 + n() * 0.25) * Math.exp(-t * 2.5))
  sound('goal', 3, (t) => notes([440, 554.4, 659.3, 880, 659.3, 880, 1108.7, 1318.5, 1760], 0.12, t, 2.6) * 0.8)
  n = rumble(0.2)
  sound('firework', 1.2, (t) => (t < 0.35 ? sweep(500, 1500, 0.35, t) * 0.12 * t : n() * 2 * Math.exp(-(t - 0.35) * 6) + (white() > 0.96 ? 0.35 : 0) * Math.exp(-(t - 0.35) * 3)))

  // noise fades from its overrun into its start, and the tones fit whole cycles, so the end runs on into the start
  const loop = (name: string, seconds: number, noise: () => number, shape: (x: number, t: number) => number) => {
    const rate = 22050, count = seconds * rate, fade = rate / 2
    const raw = Array.from({ length: count + fade }, noise)
    writeWav(`assets/sounds/${name}.wav`, rate, Float64Array.from({ length: count }, (_, i) => {
      const mix = (Math.min(1, i / fade) * Math.PI) / 2
      return shape(i < fade ? raw[i] * Math.sin(mix) + raw[count + i] * Math.cos(mix) : raw[i], i / rate)
    }))
  }
  n = rumble(0.07)
  for (let i = 0; i < 1000; i++) n()
  loop('roll', 4, () => n() * 1.8, (x, t) => x * (0.85 + 0.15 * tone(3, t)) + 0.08 * tone(55, t))
  const slow = rumble(0.35), slower = rumble(0.06)
  loop('wind', 4, () => { const x = white(); return (slow() - slower()) * 0.9 + x * 0.04 }, (x, t) => x * (0.75 + 0.15 * tone(0.5, t) + 0.1 * tone(1.25, t)))
  music()
  rmSync(scratch, { recursive: true })
}

/** Sixteen bars that loop: everything is written round the end into the start, so tails carry over. */
function music() {
  const rate = 22050, beat = BEAT * rate, bars = 16, count = Math.round(bars * 4 * beat)
  const dry = new Float64Array(count), drums = new Float64Array(count), wet = new Float64Array(count)
  const play = (out: Float64Array, at: number, seconds: number, sample: (t: number) => number) => {
    const from = Math.round(at * beat)
    for (let i = 0; i < seconds * rate; i++) out[(from + i) % count] += sample(i / rate)
  }
  const midi = (m: number) => 440 * 2 ** ((m - 69) / 12)
  // Am F C G, a bar each: root, and the chord round middle C
  const chords = [[33, 57, 60, 64], [29, 57, 60, 65], [36, 55, 60, 64], [31, 55, 59, 62]]
  /** A saw with its top rolled off: fewer partials the higher it is. */
  const soft = (f: number, t: number, partials: number) => {
    let sum = 0
    for (let k = 1; k <= partials && f * k < 9000; k++) sum += Math.sin(tau * f * k * t) / k
    return sum * 0.6
  }
  const attack = (t: number, a: number) => Math.min(1, t / a)
  for (let bar = 0; bar < bars; bar++) {
    const [root, ...chord] = chords[bar % 4], start = bar * 4
    // bass: eighths, every other one an octave up
    for (let i = 0; i < 8; i++) {
      const f = midi(root + (i % 2 ? 12 : 0))
      play(dry, start + i / 2, BEAT * 0.46, (t) => soft(f, t, 7) * 0.3 * attack(t, 0.004) * Math.exp(-t * 5))
    }
    // pad: the chord, slightly out of tune with itself
    const hold = 4 * BEAT
    for (const m of chord) for (const cents of [-6, 6]) {
      const f = midi(m) * 2 ** (cents / 1200)
      play(wet, start, hold + 0.4, (t) => soft(f, t, 5) * 0.042 * attack(t, 0.25) * Math.min(1, (hold + 0.4 - t) / 0.4))
    }
    // arpeggio: sixteenths up and down the chord, from the fifth bar
    if (bar >= 4) for (let i = 0; i < 16; i++) {
      const m = [...chord, chord[0] + 12, chord[2], chord[1]][i % 6] + 12
      play(wet, start + i / 4, 0.22, (t) => soft(midi(m), t, 3) * 0.085 * attack(t, 0.003) * Math.exp(-t * 14))
    }
    // a tune over the second half
    const tune: [number, number, number][][] = [
      [[0, 76, 1.5], [1.5, 74, 0.5], [2, 72, 1], [3, 74, 1]], [[0, 72, 1.5], [1.5, 69, 0.5], [2, 69, 2]],
      [[0, 67, 1], [1, 72, 1], [2, 76, 1.5], [3.5, 79, 0.5]], [[0, 74, 3], [3, 71, 1]]
    ]
    if (bar >= 8) for (const [at, m, beats] of tune[bar % 4]) {
      play(wet, start + at, beats * BEAT + 0.15, (t) =>
        soft(midi(m) * (1 + 0.004 * Math.sin(tau * 5 * t) * Math.min(1, t * 2)), t, 4) * 0.12 * attack(t, 0.015) * Math.exp(-t * 1.6) * Math.min(1, (beats * BEAT + 0.15 - t) / 0.1))
    }
    for (let b = 0; b < 4; b++) {
      play(drums, start + b, 0.28, (t) => Math.sin(tau * (48 * t + 5 * (1 - Math.exp(-t * 34)))) * 0.62 * Math.exp(-t * 11))
      if (b % 2) {
        const noise = rumble(0.7)
        play(drums, start + b, 0.24, (t) => (noise() * 0.42 + tone(190, t) * 0.25 * Math.exp(-t * 20)) * Math.exp(-t * 15))
      }
      const hat = rumble(0.95)
      let last = 0
      play(drums, start + b + 0.5, 0.07, (t) => { const x = hat(), y = x - last; last = x; return y * 0.16 * Math.exp(-t * 50) })
    }
  }
  // echo in dotted eighths, twice round the loop so that it settles
  const delay = Math.round(0.75 * beat), echo = Float64Array.from(wet)
  for (let i = 0; i < count * 2; i++) echo[i % count] = wet[i % count] + 0.36 * echo[(i - delay + 2 * count) % count]
  let peak = 0
  const mix = Float64Array.from({ length: count }, (_, i) => {
    const pump = 0.45 + 0.55 * Math.min(1, ((i / beat) % 1) / 0.45) // everything ducks under the kick
    const x = Math.tanh(((dry[i] + echo[i]) * pump + drums[i]) * 1.1)
    peak = Math.max(peak, Math.abs(x))
    return x
  })
  writeWav('assets/sounds/music.wav', rate, mix.map((x) => (x / peak) * 0.9))
}
