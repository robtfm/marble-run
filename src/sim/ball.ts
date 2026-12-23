// The ball: steering is an acceleration, never a velocity. Gravity, the track and the moving obstacles do the rest.
import { add, clamp, cross, dot, len, mad, mul, norm, Q, qSpin, sub, UP, V, v, yawDir } from './vec'
import { Bar, Bumper, Platform, Track } from './track'
import { Contact, onSegment, TriangleWorld } from './world'
import { SURFACES } from './surfaces'

export const RADIUS = 1.1
/** The avatar's feet are this far below the ball's centre. */
export const FEET = 0.95
/** A coin is taken this far from the ball's centre. */
export const COIN_REACH = RADIUS + 0.7
export const GRAVITY = 20
const STEER_ACCEL = 9 // m/s² at rest, falling to 0 at STEER_SPEED
const STEER_SPEED = 19 // m/s, the most the player reaches on the flat without help
const AIR_STEER = 0.5 // share of it in the air
const IDLE_DRAG = 0.12 // 1/s, extra while no key is held
const JUMP = 8.5 // m/s
const BOOST_SPEED = 30
export const MAX_SPEED = 44 // under the engine's 50 m/s cap, so the avatar can always keep up
const RESTITUTION = 0.3
const BUMPER_KICK = 13
const PLATFORM_HOLD = 4 // 1/s, how fast a platform takes the ball along
const STEP = 1 / 240
const COYOTE = 0.1 // s after leaving the ground in which a jump still counts

/** `steer` is a world direction at most 1 long, in the plane the player steers in; `up` is square to that plane. */
export type Input = { steer: V; jump: boolean; up?: V }
export type BallEvent = { kind: 'hit' | 'bounce' | 'bumper' | 'jump' | 'boost'; strength: number }

export const barEnds = (b: Bar, t: number): [V, V] => {
  const arm = mul(yawDir(b.phase + b.speed * t), b.length)
  return [sub(b.pivot, arm), add(b.pivot, arm)]
}
export const platformAt = (p: Platform, t: number): V => mad(p.p, p.travel, Math.sin(p.phase + p.speed * t))
const platformVelocity = (p: Platform, t: number): V => mul(p.travel, p.speed * Math.cos(p.phase + p.speed * t))

export class Ball {
  velocity = v(0, 0, 0)
  spin = v(0, 0, 0)
  rotation: Q = { x: 0, y: 0, z: 0, w: 1 }
  contact: Contact | null = null
  /** s since the ball last touched anything */
  airTime = 0
  boosting = false
  events: BallEvent[] = []
  private jumpHeld = false

  constructor(public position: V, private world: TriangleWorld, private track: Track) {}

  place(position: V) {
    this.position = position
    this.velocity = v(0, 0, 0)
    this.spin = v(0, 0, 0)
    this.contact = null
    this.airTime = 0
  }

  /** Advances by `dt` seconds, ending at course time `time`. */
  advance(dt: number, time: number, input: Input) {
    const steps = Math.max(1, Math.ceil(dt / STEP))
    const h = dt / steps
    this.boosting = false
    if (input.jump && !this.jumpHeld && this.airTime < COYOTE) {
      const away = this.contact ? norm(add(this.contact.normal, UP)) : UP
      this.velocity = mad(this.velocity, away, JUMP)
      this.airTime = COYOTE
      this.contact = null
      this.events.push({ kind: 'jump', strength: 1 })
    }
    this.jumpHeld = input.jump
    for (let i = 1; i <= steps; i++) this.step(h, time - dt + i * h, input)
  }

  private step(h: number, time: number, { steer, up = UP }: Input) {
    let vel = mad(this.velocity, UP, -GRAVITY * h)
    const c = this.contact
    if (c) {
      const { surface, normal } = c
      let rel = sub(vel, c.velocity)
      rel = mad(rel, normal, -dot(rel, normal))
      if (len(steer) > 0.01) {
        vel = mad(vel, this.steerAlong(steer, normal, rel, up), surface.grip * h)
      }
      const idle = len(steer) > 0.01 ? 0 : IDLE_DRAG * surface.grip
      const hold = len(c.velocity) > 0 ? PLATFORM_HOLD : 0
      vel = mad(vel, rel, -Math.min(1, (surface.drag + idle + hold) * h))
      if (surface.boost && dot(vel, c.forward) < BOOST_SPEED) {
        vel = mad(vel, c.forward, surface.boost * h)
        this.boosting = true
      }
      this.spin = mul(cross(normal, rel), 1 / RADIUS)
    } else if (len(steer) > 0.01) {
      vel = mad(vel, this.steerAlong(steer, UP, v(vel.x, 0, vel.z), UP), AIR_STEER * h)
    }
    const speed = len(vel)
    if (speed > MAX_SPEED) vel = mul(vel, MAX_SPEED / speed)

    this.velocity = vel
    this.position = mad(this.position, vel, h)
    this.rotation = qSpin(this.rotation, this.spin, h)
    this.airTime += h
    this.contact = null
    for (let i = 0; i < 4; i++) {
      const hit = this.deepest(time)
      if (!hit) break
      this.resolve(hit)
    }
  }

  /** The steering acceleration in the plane of `normal`, less the closer the ball is to full speed that way. */
  private steerAlong(steer: V, normal: V, moving: V, up: V): V {
    // upside down to the player, "forward" along the ground would push back: it means "keep going" there
    const speed = len(moving)
    const inverted = dot(normal, up) < -0.05 && speed > 3
    const along = inverted ? mul(moving, Math.sign(dot(steer, steer)) / speed) : mad(steer, normal, -dot(steer, normal))
    const amount = Math.min(1, len(along))
    if (amount < 1e-3) return v(0, 0, 0)
    const direction = norm(along)
    return mul(direction, amount * STEER_ACCEL * clamp(1 - dot(moving, direction) / STEER_SPEED, 0, 1))
  }

  private resolve(hit: Contact) {
    this.position = mad(this.position, hit.push, hit.depth)
    const into = dot(sub(this.velocity, hit.velocity), hit.normal)
    if (into < 0) {
      const { launch } = hit.surface
      const fresh = this.airTime > 0.06
      if (launch) {
        this.velocity = mad(this.velocity, hit.normal, launch - into)
        this.events.push({ kind: 'bounce', strength: 1 })
      } else {
        const bounce = into < -3 ? RESTITUTION : 0
        this.velocity = mad(this.velocity, hit.normal, -into * (1 + bounce))
        if (fresh && into < -2) this.events.push({ kind: 'hit', strength: clamp(-into / 18, 0.1, 1) })
      }
    }
    this.airTime = 0
    // of several contacts, the one most underneath is what the ball rolls on
    if (!this.contact || hit.normal.y > this.contact.normal.y) this.contact = hit
  }

  private deepest(time: number): Contact | null {
    const p = this.position
    let best = this.world.deepest(p, RADIUS)
    const consider = (point: V, radius: number, velocity: V, kick = 0) => {
      const out = sub(p, point)
      const d = len(out)
      const depth = RADIUS + radius - d
      if (depth <= (best?.depth ?? 0) || d < 1e-6) return
      const push = mul(out, 1 / d)
      if (kick) this.events.push({ kind: 'bumper', strength: 1 })
      best = {
        depth, push, normal: push, forward: v(0, 0, 0), surface: SURFACES.road,
        velocity: kick ? mul(push, kick / (1 + RESTITUTION)) : velocity
      }
    }
    for (const b of this.track.bumpers) {
      if (Math.abs(b.p.x - p.x) > 5 || Math.abs(b.p.z - p.z) > 5 || Math.abs(b.p.y - p.y) > 6) continue
      const centre = v(b.p.x, clamp(p.y, b.p.y, b.p.y + b.height), b.p.z)
      consider(centre, b.radius, v(0, 0, 0), p.y < b.p.y + b.height ? BUMPER_KICK : 0)
    }
    for (const b of this.track.bars) {
      if (len(sub(b.pivot, p)) > b.length + 3) continue
      const [from, to] = barEnds(b, time)
      const at = onSegment(p, from, to)
      consider(at, b.radius, cross(v(0, b.speed, 0), sub(at, b.pivot)))
    }
    for (const b of this.track.platforms) {
      const centre = platformAt(b, time)
      const rel = sub(p, centre)
      if (len(rel) > len(b.half) + 2) continue
      const forward = yawDir(b.yaw)
      const right = cross(UP, forward)
      const point = add(
        mad(mad(centre, right, clamp(dot(rel, right), -b.half.x, b.half.x)), forward, clamp(dot(rel, forward), -b.half.z, b.half.z)),
        v(0, clamp(rel.y, -b.half.y, b.half.y), 0)
      )
      consider(point, 0, platformVelocity(b, time))
    }
    return best
  }
}
