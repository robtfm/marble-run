// Writes assets/models/*.glb and assets/sounds/*.mp3. The course model comes from the same triangles the scene rolls on,
// so run this after every change to src/sim/course.ts, track.ts or surfaces.ts: npm run assets
import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { buildCourse } from '../src/sim/course'
import { RADIUS } from '../src/sim/ball'
import { SURFACES } from '../src/sim/surfaces'
import { cornerNormals } from '../src/sim/world'
import { add, cross, dot, mad, mul, norm, sub, UP, V, v, yawDir } from '../src/sim/vec'

// ---------------------------------------------------------------- models

type Paint = { color: string; alpha?: number; glow?: number; rough?: number; metal?: number }
type Part = { paint: Paint; positions: number[]; normals: number[] }

class Model {
  private parts = new Map<string, Part>()
  tri(paint: Paint, p: [V, V, V], n: [V, V, V]) {
    const key = JSON.stringify(paint)
    let part = this.parts.get(key)
    if (!part) this.parts.set(key, (part = { paint, positions: [], normals: [] }))
    // explorers show a glTF's -x as the scene's +x. The mirror swaps the winding, so the corners swap too: with the
    // scene's normal from cross(b - a, c - a), a, b, c mirrored is clockwise and a, c, b counter-clockwise
    for (const i of [0, 2, 1]) {
      part.positions.push(-p[i].x, p[i].y, p[i].z)
      part.normals.push(-n[i].x, n[i].y, n[i].z)
    }
  }
  /** Smooth-shaded grid: `at` returns a point and its normal. */
  grid(nu: number, nv: number, at: (u: number, w: number) => [V, V], paint: (u: number, w: number) => Paint) {
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const q = [at(i / nu, j / nv), at((i + 1) / nu, j / nv), at((i + 1) / nu, (j + 1) / nv), at(i / nu, (j + 1) / nv)]
      const colour = paint((i + 0.5) / nu, (j + 0.5) / nv)
      for (let [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
        const face = cross(sub(q[b][0], q[a][0]), sub(q[c][0], q[a][0]))
        if (dot(face, face) < 1e-14) continue
        if (dot(face, q[a][1]) < 0) [b, c] = [c, b]
        this.tri(colour, [q[a][0], q[b][0], q[c][0]], [q[a][1], q[b][1], q[c][1]])
      }
    }
  }
  torus(centre: V, axis: V, radius: number, thick: number, paint: Paint) {
    const side = norm(Math.abs(axis.y) > 0.9 ? cross(axis, v(1, 0, 0)) : cross(UP, axis)), top = cross(axis, side)
    this.grid(48, 10, (u, w) => {
      const a = u * 2 * Math.PI, b = w * 2 * Math.PI
      const out = add(mul(side, Math.cos(a)), mul(top, Math.sin(a)))
      const n = add(mul(out, Math.cos(b)), mul(axis, Math.sin(b)))
      return [mad(mad(centre, out, radius), n, thick), n]
    }, () => paint)
  }
  write(path: string) {
    const parts = [...this.parts.values()]
    const linear = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2)
    const bufferViews: object[] = [], accessors: object[] = [], chunks: Buffer[] = []
    let offset = 0, triangles = 0
    const push = (data: number[], bounds: boolean) => {
      const buffer = Buffer.from(new Float32Array(data).buffer)
      bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buffer.length, target: 34962 })
      const range = (pick: (...n: number[]) => number) => [0, 1, 2].map((k) => {
        let m = data[k]
        for (let i = k; i < data.length; i += 3) m = pick(m, data[i])
        return Math.fround(m)
      })
      accessors.push({
        bufferView: bufferViews.length - 1, componentType: 5126, count: data.length / 3, type: 'VEC3',
        ...(bounds ? { min: range(Math.min), max: range(Math.max) } : {})
      })
      chunks.push(buffer)
      offset += buffer.length
      return accessors.length - 1
    }
    const primitives = parts.map(({ positions, normals }, material) => {
      triangles += positions.length / 9
      return { attributes: { POSITION: push(positions, true), NORMAL: push(normals, false) }, material }
    })
    const materials = parts.map(({ paint }) => {
      const rgb = linear(paint.color)
      return {
        pbrMetallicRoughness: { baseColorFactor: [...rgb, paint.alpha ?? 1], metallicFactor: paint.metal ?? 0, roughnessFactor: paint.rough ?? 0.55 },
        ...(paint.glow ? { emissiveFactor: rgb.map((c) => Math.min(1, c * paint.glow!)) } : {}),
        ...(paint.alpha !== undefined ? { alphaMode: 'BLEND' } : { doubleSided: true })
      }
    })
    const json = Buffer.from(JSON.stringify({
      asset: { version: '2.0', generator: 'marble-run' }, scene: 0, scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: 'model' }], meshes: [{ primitives, name: 'model' }],
      materials, accessors, bufferViews, buffers: [{ byteLength: offset }]
    }))
    const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)])
    const head = (length: number, type: number) => {
      const b = Buffer.alloc(8)
      b.writeUInt32LE(length, 0); b.writeUInt32LE(type, 4)
      return b
    }
    const file = Buffer.alloc(12)
    file.write('glTF', 0); file.writeUInt32LE(2, 4); file.writeUInt32LE(28 + text.length + offset, 8)
    writeFileSync(path, Buffer.concat([file, head(text.length, 0x4e4f534a), text, head(offset, 0x004e4942), ...chunks]))
    console.log(path, `${triangles} triangles, ${((28 + text.length + offset) / 1024).toFixed(0)} KB`)
  }
}

const { track, goal } = buildCourse()

const course = new Model()
for (const tris of [track.tris, track.rails]) {
  const normals = cornerNormals(tris)
  tris.forEach((t, i) => {
    const s: { colors: [string, string]; glow?: number } = SURFACES[t.surface]
    course.tri({ color: s.colors[t.color], glow: s.glow, rough: t.surface === 'ice' ? 0.1 : 0.55 }, [t.a, t.b, t.c], normals[i])
  })
}
track.checkpoints.forEach((c) => {
  // no room for a hoop in the pipe under the plughole, and the one at the start would hide the leaderboard
  if (c.name !== 'Corkscrew' && c.name !== 'Roll out') course.torus(add(c.p, v(0, -1.3, 0)), yawDir(c.yaw), 8.4, 0.22, { color: '#22ff9d', glow: 1 })
})
for (const [height, radius] of [[4, 17.6], [7.6, 19]]) course.torus(add(goal, v(0, height + 3.5, 0)), UP, radius, 0.3, { color: '#ffc82e', glow: 1 })
course.write('assets/models/course.glb')

// clear shell with a hoop round each axis, so the roll shows and the avatar inside does too
const ball = new Model()
const sphere = (u: number, w: number): V => {
  const a = u * 2 * Math.PI, b = w * Math.PI
  return v(Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a))
}
ball.grid(48, 24, (u, w) => [mul(sphere(u, w), RADIUS), sphere(u, w)], () => ({ color: '#bfe6ff', alpha: 0.2, rough: 0.05 }))
for (const [axis, color] of [[v(1, 0, 0), '#ff3d5a'], [v(0, 1, 0), '#ffffff'], [v(0, 0, 1), '#ffb700']] as [V, string][]) {
  ball.torus(v(0, 0, 0), axis, RADIUS - 0.03, 0.045, { color, glow: 0.35 })
}
ball.write('assets/models/ball.glb')

const coin = new Model()
const gold: Paint = { color: '#ffc400', glow: 0.5, metal: 0.4, rough: 0.3 }
coin.torus(v(0, 0, 0), v(0, 0, 1), 0.48, 0.1, gold)
for (const z of [-0.05, 0.05]) {
  coin.grid(24, 1, (u, w) => [v(0.46 * w * Math.cos(u * 2 * Math.PI), 0.46 * w * Math.sin(u * 2 * Math.PI), z), v(0, 0, Math.sign(z))], () => ({ ...gold, color: '#ffe27a' }))
}
coin.write('assets/models/coin.glb')

// ---------------------------------------------------------------- sounds

const scratch = mkdtempSync(join(tmpdir(), 'marble-run-'))
function writeWav(path: string, rate: number, count: number, sample: (i: number) => number) {
  const wav = Buffer.alloc(44 + count * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + count * 2, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36)
  wav.writeUInt32LE(count * 2, 40)
  for (let i = 0; i < count; i++) wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(i))) * 32000), 44 + i * 2)
  writeFileSync(path, wav)
}
function sound(name: string, seconds: number, sample: (t: number) => number) {
  const rate = 44100
  const file = join(scratch, `${name}.wav`)
  writeWav(file, rate, Math.floor(seconds * rate), (i) => sample(i / rate))
  execFileSync('lame', ['--quiet', '-b', '96', file, `assets/sounds/${name}.mp3`])
}
const tau = 2 * Math.PI
const tone = (f: number, t: number) => Math.sin(tau * f * t)
// a pitch sweep has to integrate its frequency
const sweep = (from: number, to: number, length: number, t: number) => Math.sin(tau * (from * t + ((to - from) * t * t) / (2 * length)))
const notes = (list: number[], step: number, t: number) =>
  list.reduce((sum, f, i) => (t < i * step ? sum : sum + (tone(f, t) + 0.3 * tone(2 * f, t)) * Math.exp(-(t - i * step) * 5)), 0) * 0.35
let seed = 1, low = 0
const noise = (cut: number) => {
  seed = (seed * 48271) % 2147483647
  low += ((seed / 1073741823.5 - 1) - low) * cut
  return low
}
// The rolling loop is a WAV: an MP3 or Ogg keeps the encoder's padding, a gap at every repeat. The noise fades from its
// overrun into its start, and the tones fit whole cycles, so the end runs on into the start.
function loop(name: string, seconds: number, sample: (t: number) => number, tones: (t: number) => number) {
  const rate = 22050, count = seconds * rate, fade = rate / 2
  const raw = Array.from({ length: count + fade }, (_, i) => sample(i / rate))
  writeWav(`assets/sounds/${name}.wav`, rate, count, (i) => {
    const mix = (Math.min(1, i / fade) * Math.PI) / 2
    const body = i < fade ? raw[i] * Math.sin(mix) + raw[count + i] * Math.cos(mix) : raw[i]
    return body * (0.85 + 0.15 * tone(3, i / rate)) + tones(i / rate)
  })
}
for (let i = 0; i < 1000; i++) noise(0.07)
loop('roll', 4, () => noise(0.07) * 1.8, (t) => 0.08 * tone(55, t))
low = 0
sound('boost', 0.7, (t) => (noise(0.25) * 0.8 + sweep(180, 900, 0.7, t) * 0.25) * Math.sin(Math.PI * t / 0.7))
sound('bounce', 0.5, (t) => sweep(160, 620, 0.5, t) * Math.exp(-t * 6) * 0.8)
sound('bumper', 0.35, (t) => (tone(880, t) + tone(1320, t) * 0.6) * Math.exp(-t * 14) * 0.5)
low = 0
sound('hit', 0.25, (t) => (sweep(130, 60, 0.25, t) + noise(0.2)) * Math.exp(-t * 18) * 0.8)
sound('jump', 0.25, (t) => sweep(300, 700, 0.25, t) * Math.exp(-t * 10) * 0.4)
sound('coin', 0.4, (t) => notes([1318, 1976], 0.06, t))
sound('checkpoint', 0.9, (t) => notes([523, 659, 784], 0.1, t))
sound('fall', 0.8, (t) => sweep(600, 120, 0.8, t) * Math.exp(-t * 2.5) * 0.4)
sound('goal', 2, (t) => notes([523, 659, 784, 1047, 784, 1047, 1319], 0.13, t))
rmSync(scratch, { recursive: true })
