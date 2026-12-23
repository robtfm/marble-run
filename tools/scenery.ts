// The world round the course: a neon city that keeps clear of the track, a sun going down behind it, and things in the sky.
import { Course, PARCELS } from '../src/sim/course'
import { add, cross, mul, norm, UP, V, v } from '../src/sim/vec'
import { Model, Paint } from './model'
import { hash, streets, sunset, windows } from './textures'

const [WIDTH, DEPTH] = [PARCELS.x * 16, PARCELS.z * 16]
const PINK = '#ff2d95', CYAN = '#00e5ff', VIOLET = '#a24dff', ORANGE = '#ff8a1f'
const lit = (color: string, glow = 0.2): Paint => ({ color, glow, rough: 0.6 })

export function buildScenery({ track, goal, bowl }: Course) {
  // ---- how high something may stand at a spot without touching the track, the ball or the camera behind it
  const keepOut: { p: V; r: number }[] = track.path.map((q) => ({ p: q.p, r: 13 }))
  keepOut.push({ p: goal, r: 28 }, { p: add(bowl, v(0, -16, 0)), r: 25 }, ...track.patches.map(({ p, size }) => ({ p, r: size / 2 + 10 })))
  track.platforms.forEach(({ p }) => keepOut.push({ p, r: 15 }))
  const headroom = (x: number, z: number, half: number) => {
    let limit = 125
    for (const { p, r } of keepOut) {
      if (Math.max(Math.abs(p.x - x), Math.abs(p.z - z)) < r + half) limit = Math.min(limit, p.y - 9)
    }
    return limit
  }

  // ---- city
  const city = new Model()
  const images = {
    streets: streets(), sunset: sunset(),
    w0: windows(1, [0.1, 0.85, 1], [1, 0.2, 0.6]), w1: windows(2, [1, 0.25, 0.75], [0.6, 0.3, 1]), w2: windows(3, [0.55, 0.35, 1], [0.1, 0.9, 1])
  }
  const BLOCK = 16
  city.quad({ color: '#05060f', glow: 0.17, glowColor: '#ffffff', glowImage: 'streets', rough: 0.25 },
    [v(0, 0.15, 0), v(WIDTH, 0.15, 0), v(WIDTH, 0.15, DEPTH), v(0, 0.15, DEPTH)], UP,
    [[0, 0], [PARCELS.x, 0], [PARCELS.x, PARCELS.z], [0, PARCELS.z]])
  let towers = 0
  for (let i = 0; i < WIDTH / BLOCK; i++) for (let j = 0; j < DEPTH / BLOCK; j++) for (let k = 0; k < 2; k++) {
    const h = (n: number) => hash(i, j, n + k * 40)
    const size = v(5.5 + 3 * h(1), 0, 5.5 + 3 * h(2))
    const x = i * BLOCK + (k ? 11.2 : 4.9) + (h(3) - 0.5), z = j * BLOCK + (k ? 4.9 : 11.2) + (h(4) - 0.5)
    const free = headroom(x, z, 4.5)
    const height = Math.min(free, 8 + 95 * h(5) ** 1.7 + (free > 110 ? 25 * h(6) : 0))
    if (height < 5) continue
    towers++
    const hue = [CYAN, PINK, VIOLET, ORANGE][Math.floor(h(7) * 3.4)]
    const walls: Paint = { color: '#0a0d1c', glow: 0.13, glowColor: '#ffffff', glowImage: `w${Math.floor(h(8) * 3)}`, rough: 0.3 }
    const roof: Paint = { color: '#0a0d1c', rough: 0.7 }
    // one, two or three steps, each narrower and with a lit rim
    const steps = height > 45 ? 3 : height > 22 ? 2 : 1
    let foot = 0
    for (let s = 0; s < steps; s++) {
      const part = steps === 1 ? height : height * [0.55, 0.3, 0.15][s] / (steps === 2 ? 0.85 : 1), narrow = 1 - s * 0.24
      const box = v(size.x * narrow, part, size.z * narrow)
      city.box(walls, roof, v(x, foot, z), box, 16, Math.floor(h(9 + s) * 16) / 16)
      foot += part
      const rim = 0.16
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const along = dx ? v(rim * 2, rim * 2, box.z + rim * 2) : v(box.x + rim * 2, rim * 2, rim * 2)
        city.box(lit(hue), lit(hue), v(x + (dx * box.x) / 2, foot - rim, z + (dz * box.z) / 2), along)
      }
    }
    if (height > 30 && foot + 9 < free) {
      city.box(roof, roof, v(x, foot, z), v(0.3, 7, 0.3))
      city.box(lit('#ff2d2d', 0.3), lit('#ff2d2d', 0.3), v(x, foot + 7, z), v(0.7, 0.7, 0.7))
    }
    // some have a sign running down one side
    if (height > 26 && h(12) > 0.5) {
      const tall = height * 0.3
      city.box(lit(hue, 0.22), lit(hue, 0.22), v(x + size.x / 2 + 0.3, height * 0.18, z), v(0.25, tall, 1.1))
    }
  }
  // the sun, sliced, at the far end of the first straight
  const sun = v(74, 82, DEPTH - 3), R = 46
  for (let s = 0; s < 14; s++) {
    // the slits get wider towards the bottom
    const top = 1 - (s / 14) * 2, bottom = top - (2 / 14) * (1 - Math.max(0, s - 5) * 0.085)
    const rows = 4
    for (let r = 0; r < rows; r++) {
      const [a, b] = [r / rows, (r + 1) / rows].map((t) => top + (bottom - top) * t)
      const [wa, wb] = [a, b].map((y) => Math.sqrt(Math.max(0, 1 - y * y)))
      const at = (w: number, y: number) => add(sun, v(w * R, y * R, 0))
      city.quad({ color: '#000000', glow: 0.24, glowColor: '#ffffff', glowImage: 'sunset', rough: 1 },
        [at(-wa, a), at(wa, a), at(wb, b), at(-wb, b)], v(0, 0, -1), [[0, (1 - a) / 2], [1, (1 - a) / 2], [1, (1 - b) / 2], [0, (1 - b) / 2]])
    }
  }
  city.write('assets/models/city.glb', images)
  console.log(`${towers} towers`)

  // ---- floating crystals, in three groups that bob apart from each other
  for (let g = 0; g < 3; g++) {
    const crystals = new Model()
    let count = 0
    for (let n = 0; n < 400 && count < 16; n++) {
      const [x, y, z] = [hash(n, g, 21) * (WIDTH - 12) + 6, 22 + hash(n, g, 22) * 88, hash(n, g, 23) * (DEPTH - 12) + 6]
      const near = keepOut.some(({ p }) => Math.hypot(p.x - x, p.y - y, p.z - z) < 15) || Math.hypot(x - 24, z - 58, y - 110) < 16
      if (near || y - 8 < Math.min(headroom(x, z, 0), 60) * 0.4) continue
      const size = 0.7 + 1.5 * hash(n, g, 24) ** 2
      const hue = [CYAN, PINK, VIOLET][(count + g) % 3]
      crystals.crystal({ color: hue, glow: 0.11, rough: 0.08, metal: 0.3 }, v(x, y, z), size, size * 2.3, n)
      count++
    }
    crystals.write(`assets/models/crystals${g}.glb`)
  }

  // ---- a ringed planet
  const planet = new Model()
  planet.sphere(v(0, 0, 0), 10, { color: '#140a35', glow: 0.02, glowColor: VIOLET, rough: 0.4 }, 40, 20)
  for (let i = 1; i < 8; i++) {
    const b = (i / 8) * Math.PI
    planet.torus(v(0, 10.05 * Math.cos(b), 0), UP, 10.05 * Math.sin(b), 0.06, lit(VIOLET), 0, 1, 40)
  }
  for (let i = 0; i < 8; i++) planet.torus(v(0, 0, 0), norm(v(Math.cos((i * Math.PI) / 8), 0, Math.sin((i * Math.PI) / 8))), 10.05, 0.06, lit(PINK, 0.16), 0, 1, 40)
  const tilt = norm(v(0.35, 1, 0.15))
  for (const [radius, thick, hue] of [[14, 0.22, CYAN], [15.2, 0.1, CYAN], [16.4, 0.3, PINK]] as [number, number, string][]) {
    planet.torus(v(0, 0, 0), tilt, radius, thick, lit(hue), 0, 1, 72)
  }
  planet.write('assets/models/planet.glb')

  // ---- a searchlight beam, leaning: turn it about the vertical
  const beam = new Model()
  const lean = norm(v(0.32, 1, 0)), side = norm(cross(lean, v(0, 0, 1)))
  for (const [width, alpha] of [[1, 0.05], [0.55, 0.07]]) {
    beam.grid(20, 1, (u, w) => {
      const a = u * 2 * Math.PI, n = add(mul(side, Math.cos(a)), v(0, 0, Math.sin(a)))
      return [add(mul(lean, 2 + 90 * w), mul(n, width * (0.6 + 4.4 * w))), n]
    }, { color: '#7fd8ff', glow: 0.12, alpha, rough: 1 })
  }
  beam.write('assets/models/beam.glb')
}
