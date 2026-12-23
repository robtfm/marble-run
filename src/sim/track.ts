// Lays track: a turtle that sweeps a cross-section along straights, turns, loops and ramps. The result is a list of
// triangles, used both to roll on (world.ts) and to draw (tools/build-assets.ts), so the two always match.
import { add, clamp, cross, dist, mad, mul, norm, RAD, smooth, sub, UP, V, v, yawDir } from './vec'
import { SurfaceName, TILE } from './surfaces'

type UV = [number, number]
export type Tri = {
  a: V; b: V; c: V
  surface: SurfaceName
  /** the section's colour */
  hue: string
  /** texture coordinates of a, b and c: metres across and along, except where a shape has its own */
  uv: [UV, UV, UV]
  /** along the track, for boosters */
  forward: V
}
/** A cross-section: RING points of [across, up], left to right. */
export type Profile = [number, number][]
const RING = 17

/** Flat road `width` wide with sloped kerbs. */
export function flat(width: number, kerb = 0.9): Profile {
  const half = width / 2
  const edge = kerb > 0 ? 0.55 : 0.3
  const points: Profile = [[-half - edge, kerb], [-half - edge / 2, kerb * 0.4]]
  for (let i = 0; i <= 12; i++) points.push([-half + (width * i) / 12, 0])
  points.push([half + edge / 2, kerb * 0.4], [half + edge, kerb])
  return points
}
/** Round gutter: `angle` degrees of a pipe of radius `r` to each side; 90 is a halfpipe. */
export function gutter(r: number, angle: number): Profile {
  return Array.from({ length: RING }, (_, i) => {
    const a = (i / (RING - 1) * 2 - 1) * angle * RAD
    return [r * Math.sin(a), r * (1 - Math.cos(a))] as [number, number]
  })
}

type Frame = { p: V; right: V; up: V; forward: V; yaw?: number; bank?: number; loop?: number }
/** `yaw` is the level heading, `bank` the lean to the right and `loop` the way round a loop, all in radians. */
export type PathPoint = { p: V; forward: V; up: V; air: boolean; yaw: number; bank: number; loop: number }
export type Bar = { pivot: V; length: number; radius: number; speed: number; phase: number }
export type Bumper = { p: V; radius: number; height: number }
/** A strip along the edge of the track, `s` metres from the start of the course. */
export type Rail = { quad: [V, V, V, V]; s: number; hue: string }
export type Patch = { p: V; size: number }
export type Platform = { p: V; half: V; yaw: number; travel: V; speed: number; phase: number }
export type Checkpoint = { p: V; yaw: number; name: string; hue: string; path: number; killY: number }
type Opts = {
  profile?: Profile
  surface?: SurfaceName
  drop?: number
  /** metres over which the cross-section changes from the previous piece's */
  blend?: number
  bump?: (s: number, across: number) => number
}

// Eased 0..1 with constant slope in the middle, so every piece starts and ends level.
function ramp(t: number, edge = 0.2): number {
  const slope = 1 / (1 - edge)
  if (t < edge) return (slope * t * t) / (2 * edge)
  if (t > 1 - edge) return 1 - (slope * (1 - t) * (1 - t)) / (2 * edge)
  return slope * (t - edge / 2)
}

export class Track {
  tris: Tri[] = []
  rails: Rail[] = []
  patches: Patch[] = []
  hue = '#00e5ff'
  path: PathPoint[] = []
  bars: Bar[] = []
  bumpers: Bumper[] = []
  platforms: Platform[] = []
  coins: V[] = []
  checkpoints: Checkpoint[] = []
  private profile: Profile | null = null
  private travelled = 0
  constructor(public pos: V, public yaw: number) {}

  get forward() { return yawDir(this.yaw) }
  get right() { return cross(UP, this.forward) }

  straight(length: number, o: Opts = {}) {
    const { pos, forward, right } = this
    this.sweep(length, (t) => {
      const e = 0.5 / length
      const y = (x: number) => -(o.drop ?? 0) * ramp(clamp(x, 0, 1))
      const f = norm(add(mul(forward, 2 * e * length), v(0, y(t + e) - y(t - e), 0)))
      const level = t <= 0 || t >= 1
      const fwd = level ? forward : f
      return { p: add(mad(pos, forward, t * length), v(0, y(t), 0)), right, forward: fwd, up: cross(fwd, right) }
    }, o)
    return this
  }

  /** Positive degrees turn right; `bank` leans into the turn. */
  turn(degrees: number, radius: number, o: Opts & { bank?: number } = {}) {
    const side = Math.sign(degrees)
    const angle = Math.abs(degrees) * RAD
    const length = angle * radius
    const { yaw } = this
    const centre = mad(this.pos, this.right, side * radius)
    const drop = o.drop ?? 0
    this.sweep(length, (t) => {
      const heading = yaw + side * angle * t
      const flatForward = yawDir(heading)
      const flatRight = cross(UP, flatForward)
      const slope = (drop / length) * (t <= 0 || t >= 1 ? 0 : (ramp(Math.min(1, t + 0.01)) - ramp(Math.max(0, t - 0.01))) / 0.02)
      const forward = norm(add(flatForward, v(0, -slope, 0)))
      const up = cross(forward, flatRight)
      const ease = Math.min(0.5, 7 / length)
      const bank = side * (o.bank ?? 0) * RAD * smooth(Math.min(t, 1 - t) / ease)
      return {
        p: add(mad(centre, flatRight, -side * radius), v(0, -drop * ramp(t), 0)),
        forward,
        right: add(mul(flatRight, Math.cos(bank)), mul(up, -Math.sin(bank))),
        up: add(mul(up, Math.cos(bank)), mul(flatRight, Math.sin(bank))),
        yaw: heading,
        bank
      }
    }, o)
    return this
  }

  /** A full loop that comes down `shift` metres to the right of where it went up. */
  loop(radius: number, shift: number, o: Opts = {}) {
    const { pos, forward, right } = this
    this.sweep(2 * Math.PI * radius, (t) => {
      const a = 2 * Math.PI * t
      return {
        p: add(add(mad(pos, forward, radius * Math.sin(a)), v(0, radius * (1 - Math.cos(a)), 0)), mul(right, shift * smooth(t))),
        forward: add(mul(forward, Math.cos(a)), v(0, Math.sin(a), 0)),
        up: add(mul(forward, -Math.sin(a)), v(0, Math.cos(a), 0)),
        right,
        loop: a
      }
    }, o)
    return this
  }

  /** A jump: curves up to `rise` metres and stops. Follow it with gap(). */
  kicker(length: number, rise: number, o: Opts = {}) {
    const { pos, forward, right } = this
    this.sweep(length, (t) => {
      const f = norm(add(forward, v(0, (2 * rise * t) / length, 0)))
      return { p: add(mad(pos, forward, t * length), v(0, rise * t * t, 0)), right, forward: f, up: cross(f, right) }
    }, o)
    return this
  }

  /** Nothing to roll on for `length` metres; the track goes on `dy` metres higher. */
  gap(length: number, dy = 0) {
    const from = this.pos
    this.pos = add(mad(from, this.forward, length), v(0, dy, 0))
    for (let s = 1; s < length; s++) {
      this.path.push({ p: add(from, mul(sub(this.pos, from), s / length)), forward: this.forward, up: UP, air: true, yaw: this.yaw, bank: 0, loop: 0 })
    }
    this.profile = null
    return this
  }

  /** A point ahead of the turtle: `along` the track, `across` to the right, `up`. */
  at(along: number, across = 0, up = 0): V {
    return add(mad(mad(this.pos, this.forward, along), this.right, across), v(0, up, 0))
  }

  /** Starts a section, in its own colour. */
  checkpoint(name: string, hue: string, along = 5) {
    this.hue = hue
    this.checkpoints.push({ p: this.at(along, 0, 1.3), yaw: this.yaw, name, hue, path: this.path.length, killY: 0 })
    return this
  }

  /** A square patch `size` metres wide, centred at `p`. */
  patch(p: V, size: number, surface: SurfaceName, cells = 6) {
    const { forward, right } = this
    const at = (i: number, j: number) =>
      add(p, add(mul(right, (i / cells - 0.5) * size), mul(forward, (j / cells - 0.5) * size)))
    for (let i = 0; i < cells; i++) {
      for (let j = 0; j < cells; j++) {
        // one repeat of the pattern over the whole patch
        const uv = (x: number, y: number): UV => [(x / cells) * TILE, (y / cells) * TILE]
        this.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), surface, forward, [uv(i, j), uv(i + 1, j), uv(i + 1, j + 1), uv(i, j + 1)])
      }
    }
    this.patches.push({ p, size })
    return this
  }

  /** A wall `height` metres up from each of `feet` to the next. Glass up to `shown`, with a lit edge, and unseen above. */
  wall(feet: V[], height: number, shown: number) {
    let run = 0
    for (let i = 0; i + 1 < feet.length; i++) {
      const [a, b] = [feet[i], feet[i + 1]], next = run + dist(a, b)
      const at = (p: V, up: number) => add(p, v(0, up, 0))
      const pane = (from: number, to: number, surface: SurfaceName) =>
        this.quad(at(a, from), at(b, from), at(b, to), at(a, to), surface, v(0, 0, 0), [[run, from], [next, from], [next, to], [run, to]])
      pane(0, shown, 'glass')
      pane(shown, height, 'field')
      this.rails.push({ quad: [at(a, shown), at(b, shown), at(b, shown + 0.14), at(a, shown + 0.14)], s: run, hue: this.hue })
      run = next
    }
    return this
  }

  /** A surface of revolution about the vertical through `centre`: `outline` is [radius, height], outside in. */
  revolve(centre: V, outline: [number, number][], surface: SurfaceName, within = (_direction: V) => true, segments = 48) {
    const at = (k: number, i: number) => {
      const [r, y] = outline[i]
      const a = ((k % segments) / segments) * 2 * Math.PI
      return add(centre, v(r * Math.cos(a), y, r * Math.sin(a)))
    }
    let run = 0
    for (let i = 0; i + 1 < outline.length; i++) {
      const next = run + Math.hypot(outline[i + 1][0] - outline[i][0], outline[i + 1][1] - outline[i][1])
      for (let k = 0; k < segments; k++) {
        const middle = ((k + 0.5) / segments) * 2 * Math.PI
        if (!within(v(Math.cos(middle), 0, Math.sin(middle)))) continue
        // eight repeats round, so the pattern meets itself
        const uv = (x: number, y: number): UV => [(x / segments) * 8 * TILE, y]
        this.quad(at(k, i), at(k + 1, i), at(k + 1, i + 1), at(k, i + 1), surface, v(0, 0, 0), [uv(k, run), uv(k + 1, run), uv(k + 1, next), uv(k, next)])
        // the top of a glass one is lit, like a wall's
        if (surface === 'glass' && i === 0) {
          const [a, b] = [at(k, 0), at(k + 1, 0)], lift = v(0, 0.14, 0)
          this.rails.push({ quad: [a, b, add(b, lift), add(a, lift)], s: middle * outline[0][0], hue: this.hue })
        }
      }
      run = next
    }
    return this
  }

  /** Corners left to right, then forwards; this order makes the triangles' normals point up. */
  quad(a: V, b: V, c: V, d: V, surface: SurfaceName, forward: V, uv: [UV, UV, UV, UV] = [[0, 0], [TILE, 0], [TILE, TILE], [0, TILE]]) {
    const { hue } = this
    // a surface of revolution can close on a point, where a quad is a triangle
    if (dist(a, b) > 1e-6) this.tris.push({ a, b: c, c: b, surface, hue, forward, uv: [uv[0], uv[2], uv[1]] })
    if (dist(c, d) > 1e-6) this.tris.push({ a, b: d, c, surface, hue, forward, uv: [uv[0], uv[3], uv[2]] })
  }

  private sweep(length: number, frameAt: (t: number) => Frame, o: Opts) {
    const target = o.profile ?? this.profile ?? flat(8)
    const before = this.profile ?? target
    const surface = o.surface ?? 'road'
    const blend = Math.min(o.blend ?? 6, length)
    const steps = Math.max(2, Math.ceil(length / 0.9))
    let prev: V[] = []
    let prevAcross: number[] = []
    // metres across the surface from its middle, so that the pattern is not stretched up the walls
    const spread = (ring: V[]) => {
      const across = [0]
      for (let i = 1; i < RING; i++) across.push(across[i - 1] + dist(ring[i - 1], ring[i]))
      return across.map((x) => x - across[RING >> 1])
    }
    for (let k = 0; k <= steps; k++) {
      const t = k / steps
      const frame = frameAt(t)
      const mix = smooth((t * length) / blend)
      const fade = smooth(Math.min(t, 1 - t) * length / 3)
      const ring = target.map(([tx, ty], i) => {
        const across = before[i][0] + (tx - before[i][0]) * mix
        const up = before[i][1] + (ty - before[i][1]) * mix + (o.bump ? o.bump(t * length, across) * fade : 0)
        return add(mad(frame.p, frame.right, across), mul(frame.up, up))
      })
      const across = spread(ring)
      if (k > 0) {
        const [s0, s1] = [k - 1, k].map((n) => this.travelled + (n / steps) * length)
        for (let i = 0; i + 1 < RING; i++) {
          this.quad(prev[i], prev[i + 1], ring[i + 1], ring[i], surface, frame.forward,
            [[prevAcross[i], s0], [prevAcross[i + 1], s0], [across[i + 1], s1], [across[i], s1]])
        }
        for (const i of [0, RING - 1]) {
          const out = norm(sub(ring[i], ring[i === 0 ? 1 : RING - 2]))
          const w = 0.16
          this.rails.push({ quad: [prev[i], ring[i], mad(ring[i], out, w), mad(prev[i], out, w)], s: s0, hue: this.hue })
        }
      }
      if (k > 0 || this.path.length === 0) {
        const { p, forward, up, yaw = this.yaw, bank = 0, loop = 0 } = frame
        this.path.push({ p, forward, up, air: false, yaw, bank, loop })
      }
      prev = ring
      prevAcross = across
    }
    const end = frameAt(1)
    this.pos = end.p
    this.yaw = Math.abs(end.forward.y) < 0.95 ? Math.atan2(end.forward.x, end.forward.z) : this.yaw
    this.travelled += length
    this.profile = target
  }
}
