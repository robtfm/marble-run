// The track's triangles in a hash grid, with smoothed corner normals: a ball on a curve then feels the curve and not
// the facets, which would cost it speed at every edge.
import { add, clamp, cross, dot, len, mad, mul, norm, sub, V, v } from './vec'
import { Tri } from './track'
import { Surface, surface } from './surfaces'

const CELL = 4
const BLEND = 0.7 // m further off than the nearest surface at which another no longer counts for the footing
const CREASE = Math.cos((35 * Math.PI) / 180)
/** A contact further than this from the smoothed normal is an edge or a rim: the geometry decides there. */
const SMOOTH_LIMIT = Math.cos((14 * Math.PI) / 180)

export type Contact = { depth: number; push: V; normal: V; surface: Surface; forward: V; velocity: V }
type Solid = { tri: Tri; normals: [V, V, V]; surface: Surface; lo: V; hi: V }

const vertexKey = (p: V) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`

/** Per-corner normals of each triangle, smoothed across edges flatter than the crease angle. */
export function cornerNormals(tris: Tri[]): [V, V, V][] {
  const faces = tris.map((t) => cross(sub(t.b, t.a), sub(t.c, t.a)))
  const units = faces.map(norm)
  const around = new Map<string, number[]>()
  tris.forEach((t, i) => {
    for (const p of [t.a, t.b, t.c]) {
      const key = vertexKey(p)
      const list = around.get(key)
      if (list) list.push(i)
      else around.set(key, [i])
    }
  })
  return tris.map((t, i) =>
    [t.a, t.b, t.c].map((p) => {
      let sum = v(0, 0, 0)
      for (const j of around.get(vertexKey(p))!) if (dot(units[i], units[j]) > CREASE) sum = add(sum, faces[j])
      return norm(sum)
    }) as [V, V, V]
  )
}

/** Closest point of a triangle to `p`, as weights of its corners (Ericson, Real-Time Collision Detection 5.1.5). */
function closest(p: V, { a, b, c }: Tri): [number, number, number] {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a)
  const d1 = dot(ab, ap), d2 = dot(ac, ap)
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0]
  const bp = sub(p, b)
  const d3 = dot(ab, bp), d4 = dot(ac, bp)
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0]
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const t = d1 / (d1 - d3)
    return [1 - t, t, 0]
  }
  const cp = sub(p, c)
  const d5 = dot(ab, cp), d6 = dot(ac, cp)
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1]
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const t = d2 / (d2 - d6)
    return [1 - t, 0, t]
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const t = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return [0, 1 - t, t]
  }
  const k = 1 / (va + vb + vc)
  return [1 - vb * k - vc * k, vb * k, vc * k]
}

const blend3 = (a: V, b: V, c: V, w: [number, number, number]): V =>
  v(a.x * w[0] + b.x * w[1] + c.x * w[2], a.y * w[0] + b.y * w[1] + c.y * w[2], a.z * w[0] + b.z * w[1] + c.z * w[2])

export class TriangleWorld {
  private solids: Solid[]
  private cells = new Map<number, number[]>()

  constructor(tris: Tri[]) {
    const normals = cornerNormals(tris)
    this.solids = tris.map((tri, i) => {
      const { a, b, c } = tri
      const lo = v(Math.min(a.x, b.x, c.x), Math.min(a.y, b.y, c.y), Math.min(a.z, b.z, c.z))
      const hi = v(Math.max(a.x, b.x, c.x), Math.max(a.y, b.y, c.y), Math.max(a.z, b.z, c.z))
      return { tri, normals: normals[i], surface: surface(tri.surface), lo, hi }
    })
    this.solids.forEach(({ lo, hi }, i) => this.eachCell(lo, hi, (key) => {
      const list = this.cells.get(key)
      if (list) list.push(i)
      else this.cells.set(key, [i])
    }))
  }

  private eachCell(lo: V, hi: V, visit: (key: number) => void) {
    const at = (n: number) => Math.floor(n / CELL) + 64
    for (let x = at(lo.x); x <= at(hi.x); x++) {
      for (let y = at(lo.y); y <= at(hi.y); y++) {
        for (let z = at(lo.z); z <= at(hi.z); z++) visit((x * 512 + y) * 512 + z)
      }
    }
  }

  private near(lo: V, hi: V, visit: (solid: Solid) => void) {
    const seen = new Set<number>()
    this.eachCell(lo, hi, (key) => {
      for (const i of this.cells.get(key) ?? []) {
        if (seen.has(i)) continue
        seen.add(i)
        const s = this.solids[i]
        if (s.lo.x > hi.x || s.hi.x < lo.x || s.lo.y > hi.y || s.hi.y < lo.y || s.lo.z > hi.z || s.hi.z < lo.z) continue
        visit(s)
      }
    })
  }

  /** The deepest overlap of a ball at `p` with the track. */
  deepest(p: V, radius: number): Contact | null {
    let best: Contact | null = null
    const r = v(radius, radius, radius)
    this.near(sub(p, r), add(p, r), (s) => {
      const w = closest(p, s.tri)
      const out = sub(p, blend3(s.tri.a, s.tri.b, s.tri.c, w))
      const d = len(out)
      const depth = radius - d
      if (depth <= (best?.depth ?? 0) || d < 1e-6) return
      const push = mul(out, 1 / d)
      let normal = norm(blend3(s.normals[0], s.normals[1], s.normals[2], w))
      if (dot(normal, push) < 0) normal = mul(normal, -1)
      if (dot(normal, push) < SMOOTH_LIMIT) normal = push
      best = { depth, push, normal, surface: s.surface, forward: s.tri.forward, velocity: v(0, 0, 0) }
    })
    return best
  }

  /**
   * Which way is up for something standing at `p`: the surfaces within `reach`, the nearer the more they count, so that it
   * turns smoothly from one to the next. Upright where there are none. `from` is on the side of them to stand on: `p` may
   * be a point ahead of it, and already through.
   */
  footing(p: V, reach: number, from: V): V {
    const found: { d: number; normal: V; facing: number }[] = []
    const r = v(reach, reach, reach)
    this.near(sub(p, r), add(p, r), (s) => {
      if (s.surface.clear) return // glass is a wall to stop at, not to stand on
      const w = closest(p, s.tri), foot = blend3(s.tri.a, s.tri.b, s.tri.c, w), out = sub(p, foot), d = len(out)
      if (d > reach || d < 1e-6) return
      const normal = norm(blend3(s.normals[0], s.normals[1], s.normals[2], w)), facing = dot(normal, out) / d
      // off to the side of it, past its edge, it is not underfoot
      found.push({ d, normal: dot(normal, sub(from, foot)) < 0 ? mul(normal, -1) : normal, facing: facing * facing })
    })
    const nearest = Math.min(reach, ...found.map((f) => f.d))
    let up = v(0, 1e-3, 0)
    for (const { d, normal, facing } of found) up = mad(up, normal, facing * facing * clamp(1 - (d - nearest) / BLEND, 0, 1) ** 2)
    // lets go of a surface little by little as it falls away
    const hold = clamp((reach - nearest) / (reach / 3), 0, 1)
    return norm(mad(v(0, 1 - hold, 0), norm(up), hold))
  }

  /** How far along `from`..`to` (0..1) the first triangle is; 1 when nothing is in the way. */
  sight(from: V, to: V): number {
    const d = sub(to, from)
    let first = 1
    const lo = v(Math.min(from.x, to.x), Math.min(from.y, to.y), Math.min(from.z, to.z))
    const hi = v(Math.max(from.x, to.x), Math.max(from.y, to.y), Math.max(from.z, to.z))
    this.near(lo, hi, ({ tri, surface }) => {
      if (surface.clear) return
      const ab = sub(tri.b, tri.a), ac = sub(tri.c, tri.a)
      const h = cross(d, ac)
      const det = dot(ab, h)
      if (Math.abs(det) < 1e-9) return
      const s = sub(from, tri.a)
      const a = dot(s, h) / det
      const q = cross(s, ab)
      const b = dot(d, q) / det
      const t = dot(ac, q) / det
      if (a >= 0 && b >= 0 && a + b <= 1 && t > 0 && t < first) first = t
    })
    return clamp(first, 0, 1)
  }
}

/** Closest point to `p` on the segment `a`..`b`. */
export const onSegment = (p: V, a: V, b: V): V => {
  const ab = sub(b, a)
  return mad(a, ab, clamp(dot(sub(p, a), ab) / Math.max(dot(ab, ab), 1e-9), 0, 1))
}
