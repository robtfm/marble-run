// Which way is up for a ball on the track: round with a loop and over with a banked bend, level everywhere else.
import { PathPoint } from './track'
import { add, dist, dot, LEVEL, mad, mul, norm, Q, qAxis, qBetween, qMul, qSlerp, sub, UP, V, v, wrap, yawDir } from './vec'
import { Ball } from './ball'
import { TriangleWorld } from './world'

/** 1 turns all the way round with a loop. Less only leans up and down with it, by that share of 60 degrees. */
const LOOP = 1
/** Share of a bend's bank. */
const BANK = 1
const STAND = 16 // 1/s, how fast the avatar gets square to the surface
const STAND_LEAD = 1 / STAND // s, it goes by the surface this far ahead, to make up for that
const STAND_REACH = 3 // m from the ball's centre within which there is a surface to stand to
const STAND_MAX = 70 * (Math.PI / 180) // from upright; the network carries up to 90 degrees
const PUSH = 0.25 // how far the avatar leans the way it pushes
const FOLLOW = 18 // 1/s
const LET_GO = 4 // 1/s, back to level off the track
const LEAD = 1 / FOLLOW // s, looks this far ahead of the ball to make up for the smoothing
const AHEAD = 12 // path points from which a loop is announced, about 11 m

export class Tilt {
  /** turns level directions into the track's */
  q: Q = LEVEL
  /** how the avatar stands: square to the surface under the ball, and into the push. Level in a loop, where it is curled up */
  lean: Q = LEVEL
  /** 0..1, eased: 1 in a loop and just before it */
  loop = 0
  private at = -1
  constructor(private path: PathPoint[], private world: TriangleWorld) {}

  reset() {
    this.q = this.lean = LEVEL
    this.loop = 0
    this.at = -1
  }

  update({ position, velocity }: Ball, steer: V, dt: number) {
    const probe = mad(position, velocity, LEAD)
    // on the track the next point is near the last one: a loop's way in and way out lie side by side
    if (this.at >= 0) this.at = this.nearest(probe, this.at - 6, this.at + 10)
    if (this.at < 0 || !this.riding(probe)) this.at = this.nearest(probe, 0, this.path.length)
    const on = this.riding(probe)
    this.q = qSlerp(this.q, on ? this.target(probe) : LEVEL, 1 - Math.exp(-(on ? FOLLOW : LET_GO) * dt))
    const near = on && this.path.slice(this.at, this.at + AHEAD).some((p) => p.loop > 0)
    this.loop += ((near ? 1 : 0) - this.loop) * (1 - Math.exp(-5 * dt))

    // the surfaces round it and not the one it touches: the ball skips, and a pipe's other side comes up fast
    const ground = this.world.footing(mad(position, velocity, STAND_LEAD), STAND_REACH, position)
    const up = near ? UP : norm(add(ground, mul(steer, PUSH)))
    const angle = Math.min(STAND_MAX, Math.acos(Math.max(-1, Math.min(1, up.y)))), flat = norm(v(up.x, 0, up.z))
    this.lean = qSlerp(this.lean, qBetween(UP, norm(mad(mul(UP, Math.cos(angle)), flat, Math.sin(angle)))), 1 - Math.exp(-STAND * dt))
  }

  private nearest(p: V, from: number, to: number) {
    let best = Math.max(0, from)
    for (let i = best; i < Math.min(this.path.length, to); i++) if (dist(this.path[i].p, p) < dist(this.path[best].p, p)) best = i
    return best
  }

  private riding(p: V) {
    const { p: at, up, loop } = this.path[this.at]
    const height = dot(sub(p, at), up)
    // across a loop is its other side
    return height > -2 && height < (loop > 0 ? 4 : 7) && dist(p, at) < 10
  }

  private target(p: V): Q {
    const a = this.path[this.at]
    const b = this.path[Math.max(0, Math.min(this.path.length - 1, this.at + (dot(sub(p, a.p), a.forward) > 0 ? 1 : -1)))]
    const gap = sub(b.p, a.p), t = a === b ? 0 : Math.max(0, Math.min(1, dot(sub(p, a.p), gap) / dot(gap, gap)))
    const mix = (x: number, y: number) => x + wrap(y - x) * t
    const forward = yawDir(mix(a.yaw, b.yaw)), right = yawDir(mix(a.yaw, b.yaw) + Math.PI / 2)
    const way = mix(a.loop, b.loop)
    return qMul(qAxis(right, LOOP < 1 ? -LOOP * Math.sin(way) * (Math.PI / 3) : -way), qAxis(forward, -BANK * mix(a.bank, b.bank)))
  }
}
