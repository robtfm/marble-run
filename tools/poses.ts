// Makes the avatar's own clips: curled up for the loop, bracing against the ball's drift, and balancing while it coasts.
// They use the skeleton in Idle.glb. A pose gives the bones the direction they point in, and plants the feet.
import { readFileSync, writeFileSync } from 'fs'
import { add, dot, len, mad, mul, norm, Q, qAxis, qBetween, qInv, qMul, rotate, sub, V, v } from '../src/sim/vec'
import { FEET } from '../src/sim/ball'

/** In metres and the avatar's own axes: x to its left, y up, z forward, from the ground between its feet. */
type Pose = {
  hips: V
  /** turns the hips, and with them all that has no direction of its own */
  turn: Q
  /** which way each bone points, by its name without Avatar_; a bone left out goes with its parent */
  bones: Record<string, V>
  /** where the ankles are; the knees bend forwards to suit */
  ankles?: { Left: V; Right: V }
}
type Clip = { seconds: number; keys: number; pose: (phase: number) => Pose }
const X = v(1, 0, 0)
/** Up, tipped forwards and to the left by degrees. */
const lean = (forward: number, left = 0): V => {
  const [f, l] = [forward, left].map((a) => (a * Math.PI) / 180)
  return norm(v(Math.sin(l), Math.cos(f) * Math.cos(l), Math.sin(f)))
}
const spine = (a: number, b: number, c: number, neck: number, head: number, left = 0) => ({
  Spine: lean(a, left * 0.4), Spine1: lean(b, left * 0.7), Spine2: lean(c, left), Neck: lean(neck, left * 0.4), Head: lean(head)
})
const wave = (phase: number, times = 1, shift = 0) => Math.sin((phase * times + shift) * 2 * Math.PI)

const curled: Pose = {
  hips: v(0, FEET - 0.24, -0.28), turn: qAxis(X, -0.35),
  bones: {
    ...spine(12, 32, 52, 76, 98),
    ...Object.fromEntries(([['Left', 1], ['Right', -1]] as [string, number][]).flatMap(([side, s]) => Object.entries({
      UpLeg: v(s * 0.16, 0.62, 0.77), Leg: v(-s * 0.05, -0.9, -0.42), Foot: v(0, -0.45, 0.9), ToeBase: v(0, -0.1, 1),
      Arm: v(s * 0.4, -0.88, 0.25), ForeArm: v(-s * 0.62, -0.42, 0.62), Hand: v(-s * 0.95, -0.25, 0.1)
    }).map(([bone, d]) => [side + bone, d])))
  }
}

const CLIPS: Record<string, Clip> = {
  // one turn forwards about the middle of the ball
  Curl: {
    seconds: 1, keys: 24,
    pose: (phase) => {
      const spin = qAxis(X, phase * 2 * Math.PI), middle = v(0, FEET, 0)
      return {
        hips: add(middle, rotate(spin, sub(curled.hips, middle))), turn: qMul(spin, curled.turn),
        bones: Object.fromEntries(Object.entries(curled.bones).map(([bone, d]) => [bone, rotate(spin, d)]))
      }
    }
  },
  // pushing at the front of the ball with both hands, feet dug in, shaking a little with the strain
  Brace: {
    seconds: 0.8, keys: 24,
    pose: (phase) => {
      const strain = wave(phase, 4) * 0.012, heave = wave(phase) * 0.02
      return {
        hips: v(strain * 0.5, 0.72 + strain * 0.4, -0.1 + heave), turn: qAxis(X, 0.35),
        ankles: { Left: v(0.13, 0.1, 0.24), Right: v(-0.14, 0.14, -0.62) },
        bones: {
          ...spine(24, 34, 42, 24, 12, wave(phase, 2) * 2),
          LeftArm: v(0.42, -0.1 + strain, 0.9), RightArm: v(-0.42, -0.1 - strain, 0.9),
          LeftForeArm: v(-0.05, 0.3, 0.95), RightForeArm: v(0.05, 0.3, 0.95),
          LeftHand: v(0.1, 0.95, 0.3), RightHand: v(-0.1, 0.95, 0.3)
        }
      }
    }
  },
  // riding it like a board: knees soft, arms out, swaying
  Balance: {
    seconds: 2.4, keys: 32,
    pose: (phase) => {
      const sway = wave(phase), dip = wave(phase, 2, 0.15)
      return {
        hips: v(sway * 0.05, 0.8 + dip * 0.025, -0.03), turn: qAxis(v(0, 0, 1), sway * 0.05),
        ankles: { Left: v(0.2, 0.1, 0.2), Right: v(-0.2, 0.1, -0.22) },
        bones: {
          ...spine(10, 15, 18, 8, 2, -sway * 9),
          LeftArm: v(0.95, -0.18 + sway * 0.28, 0.2), RightArm: v(-0.95, -0.18 - sway * 0.28, 0.1),
          LeftForeArm: v(0.9, 0.12 + sway * 0.35 + dip * 0.08, 0.35), RightForeArm: v(-0.9, 0.12 - sway * 0.35 + dip * 0.08, 0.3),
          LeftHand: v(0.95, 0.15 + dip * 0.15, 0.2), RightHand: v(-0.95, 0.15 - dip * 0.15, 0.2)
        }
      }
    }
  }
}

type Node = { name: string; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }
type Placed = { rotation: Q; at: V }

export function buildClips(folder: string, only?: string) {
  const file = readFileSync(`${folder}/Idle.glb`), length = file.readUInt32LE(12)
  const json = JSON.parse(file.subarray(20, 20 + length).toString()) as { nodes: Node[] } & Record<string, unknown>
  const { nodes } = json
  const parent = new Map<number, number>()
  nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)))
  const find = (name: string) => nodes.findIndex((n) => n.name === name)
  const local = (i: number): Q => { const [x, y, z, w] = nodes[i].rotation ?? [0, 0, 0, 1]; return { x, y, z, w } }
  const offset = (i: number) => { const [x, y, z] = nodes[i].translation ?? [0, 0, 0]; return v(x, y, z) }
  const scale = nodes[find('Armature')].scale?.[0] ?? 1, hips = find('Avatar_Hips')
  // how each bone is turned as the skeleton stands
  const stood = (i: number): Q => (parent.has(i) ? qMul(stood(parent.get(i)!), local(i)) : local(i))
  const armature = stood(find('Armature'))
  const point = (q: Q, d: V) => qMul(qBetween(norm(rotate(q, v(0, 1, 0))), norm(d)), q)

  const place = ({ hips: at, turn, bones, ankles }: Pose) => {
    const placed = new Map<number, Placed>([[hips, { rotation: qMul(turn, stood(hips)), at }]])
    const directions = new Map(Object.entries(bones).map(([bone, d]) => [find(`Avatar_${bone}`), d]))
    const walk = (i: number) => {
      const up = placed.get(parent.get(i)!)
      if (up) {
        const from = add(up.at, rotate(up.rotation, mul(offset(i), scale))), d = directions.get(i)
        const side = ankles && (['Left', 'Right'] as const).find((s) => nodes[i].name === `Avatar_${s}UpLeg`)
        if (side) {
          // two bones from the hip to the ankle: the knee is where they meet, on the front
          const [upper, lower] = ['Leg', 'Foot'].map((b) => len(offset(find(`Avatar_${side}${b}`))) * scale)
          const line = sub(ankles[side], from), reach = Math.min(len(line), (upper + lower) * 0.999), along = norm(line)
          const near = (upper * upper - lower * lower + reach * reach) / (2 * reach)
          const front = norm(mad(v(0, 0.2, 1), along, -dot(v(0, 0.2, 1), along)))
          const knee = add(mad(from, along, near), mul(front, Math.sqrt(Math.max(0, upper * upper - near * near))))
          directions.set(i, sub(knee, from))
          directions.set(find(`Avatar_${side}Leg`), sub(ankles[side], knee))
        }
        const want = directions.get(i) ?? d
        // planted feet stay flat, whatever the leg does
        const flat = ankles && /(Foot|ToeBase)$/.test(nodes[i].name)
        placed.set(i, { at: from, rotation: want ? point(stood(i), want) : flat ? stood(i) : qMul(up.rotation, local(i)) })
      }
      nodes[i].children?.forEach(walk)
    }
    walk(hips)
    return placed
  }

  for (const [name, { seconds, keys, pose }] of Object.entries(CLIPS)) {
    if (only && only !== name) continue
    const frames = Array.from({ length: keys + 1 }, (_, k) => place(pose((k % keys) / keys)))
    const chunks: Buffer[] = [], accessors: object[] = [], bufferViews: object[] = [], samplers: object[] = [], channels: object[] = []
    let bytes = 0
    const put = (data: number[], type: 'SCALAR' | 'VEC3' | 'VEC4', range = false) => {
      const chunk = Buffer.from(new Float32Array(data).buffer)
      bufferViews.push({ buffer: 0, byteOffset: bytes, byteLength: chunk.length })
      chunks.push(chunk)
      bytes += chunk.length
      accessors.push({
        bufferView: bufferViews.length - 1, componentType: 5126, type, count: data.length / { SCALAR: 1, VEC3: 3, VEC4: 4 }[type],
        ...(range ? { min: [Math.fround(data[0])], max: [Math.fround(data[data.length - 1])] } : {})
      })
      return accessors.length - 1
    }
    const times = put(frames.map((_, k) => (k / keys) * seconds), 'SCALAR', true), ends = put([0, seconds], 'SCALAR', true)
    const channel = (node: number, path: string, values: number[][]) => {
      // a bone that keeps still needs only its two ends
      const still = values.every((x) => x.every((y, i) => Math.abs(y - values[0][i]) < 1e-5))
      const output = put((still ? [values[0], values[0]] : values).flat(), path === 'rotation' ? 'VEC4' : 'VEC3')
      samplers.push({ input: still ? ends : times, output, interpolation: 'LINEAR' })
      channels.push({ sampler: samplers.length - 1, target: { node, path } })
    }
    for (const i of frames[0].keys()) {
      if (!nodes[i].name.startsWith('Avatar_')) continue
      let last: Q | null = null
      channel(i, 'rotation', frames.map((f) => {
        let q = qMul(qInv(i === hips ? armature : f.get(parent.get(i)!)!.rotation), f.get(i)!.rotation)
        // neighbouring keys on the same side, or it would turn back between them
        if (last && last.x * q.x + last.y * q.y + last.z * q.z + last.w * q.w < 0) q = { x: -q.x, y: -q.y, z: -q.z, w: -q.w }
        last = q
        return [q.x, q.y, q.z, q.w]
      }))
      if (i === hips) channel(i, 'translation', frames.map((f) => { const p = mul(rotate(qInv(armature), f.get(i)!.at), 1 / scale); return [p.x, p.y, p.z] }))
    }
    const out = { ...json, animations: [{ name, samplers, channels }], accessors, bufferViews, buffers: [{ byteLength: bytes }] }
    const text = Buffer.from(JSON.stringify(out)), body = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)])
    const u32 = (...n: number[]) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32LE(x, i * 4)); return b }
    const to = `${folder}/${name}.glb`
    writeFileSync(to, Buffer.concat([u32(0x46546c67, 2, 28 + body.length + bytes, body.length, 0x4e4f534a), body, u32(bytes, 0x004e4942), ...chunks]))
    console.log(to.padEnd(34), `${channels.length} channels, ${((28 + body.length + bytes) / 1024).toFixed(0)} KB`)
  }
  return { nodes, parent, place, clips: CLIPS }
}
