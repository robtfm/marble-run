// Prints the course's bounds and headings, and where two stretches pass too close to each other.
import { buildCourse, PARCELS } from '../src/sim/course'
import { dist } from '../src/sim/vec'
const { track, goal } = buildCourse()
const lo = { x: 1e9, y: 1e9, z: 1e9 }, hi = { x: -1e9, y: -1e9, z: -1e9 }
for (const t of track.tris) for (const p of [t.a, t.b, t.c]) for (const k of ['x', 'y', 'z'] as const) {
  lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k])
}
const f = (p: any) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`
console.log('bounds', f(lo), '..', f(hi), 'scene', PARCELS.x * 16, PARCELS.z * 16, 'max height', (Math.log2(PARCELS.x * PARCELS.z + 1) * 20).toFixed(0))
console.log('triangles', track.tris.length, 'rails', track.rails.length, 'path', track.path.length, 'coins', track.coins.length)
for (const c of track.checkpoints) console.log(c.name.padEnd(14), f(c.p), 'yaw', ((c.yaw * 180) / Math.PI).toFixed(0), 'kill', c.killY.toFixed(1))
console.log('goal', f(goal))
let bad = 0
track.path.forEach((a, i) => { for (let j = i + 40; j < track.path.length; j += 2) {
  const b = track.path[j]
  const flat = Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z), up = Math.abs(a.p.y - b.p.y)
  if (flat < 13 && up < 6.5 && !(i > 325 && j < 410) && bad++ < 12) console.log('close', i, j, f(a.p), f(b.p))
} })
