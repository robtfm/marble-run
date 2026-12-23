// Puts the avatar in the ball. The ball is simulated here; each tick the avatar gets, through AvatarMovement, the
// velocity that brings it to where the ball will be at the end of the frame. The course has no physics colliders, so
// nothing else moves the avatar.
import { AssetLoad, AvatarMovement, AvatarMovementInfo, engine, InputModifier, Transform } from '@dcl/sdk/ecs'
import { movePlayerTo } from '~system/RestrictedActions'
import { dist, len, mad, mul, sub, V, v, wrap } from './sim/vec'
import { Ball } from './sim/ball'

/** The feet are this far below the ball's centre. */
export const FEET = 0.95
const MAX_TICK = 0.1 // s; after a longer stall the ball waits instead of leaping
const LATE_CATCH_UP = 0.5
const REPORT_STEP = 0.01 // m; the Explorer reports the avatar's position only once it has moved this far from the last report
const WALK_CLIP_SPEED = 1.5 // m/s of ground the clips cover at speed 1
const RUN_CLIP_SPEED = 10
const ANIM = 'assets/animations/'
const CLIPS = { idle: ANIM + 'Idle.glb', walk: ANIM + 'Walk.glb', run: ANIM + 'Run.glb', fall: ANIM + 'Jump_Fall_Loop.glb' }

let applied = 0 // s of movement the engine had applied when this tick began
let simulated = 0 // s the ball has been simulated for
let facing = 0
let placing: { p: V; wait: number } | null = null

export const avatarYaw = () => facing

export function initAvatar() {
  AssetLoad.create(engine.addEntity(), { assets: Object.values(CLIPS) })
  // The Explorer's own movement still runs behind this one. Without these it would open the glider in mid-air.
  InputModifier.create(engine.PlayerEntity, {
    mode: { $case: 'standard', standard: { disableJump: true, disableDoubleJump: true, disableGliding: true } }
  })
}

/** Seconds to simulate this tick, or undefined while the client reports no movement. */
export function movementTime(): { advance: number; step: number } | undefined {
  const info = AvatarMovementInfo.getOrNull(engine.PlayerEntity)
  if (!info) return undefined
  applied += info.previousStepTime
  // up to the end of the frame this tick's velocity is applied in
  const target = applied + info.stepTime
  const advance = Math.min(Math.max(target - simulated, 0), MAX_TICK)
  simulated = target
  return { advance, step: info.stepTime }
}

/** Teleports the avatar into the ball at `centre`. */
export function placeAvatar(centre: V, yaw: number) {
  facing = yaw
  placing = { p: sub(centre, v(0, FEET, 0)), wait: 0 }
  void movePlayerTo({ newRelativePosition: placing.p }).catch((e) => console.error('movePlayerTo failed', e))
}

/** True once the avatar has reached the place it was sent to. Until then the ball waits. */
export function avatarPlaced(dt: number): boolean {
  if (!placing) return true
  placing.wait += dt
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  if (at && dist(at, placing.p) < 0.5) {
    placing = null
    return true
  }
  // no teleport (refused, or lost): fly there, nothing is in the way
  if (at && placing.wait > 1.5) send(mul(sub(placing.p, at), 4), 0, false)
  else send(v(0, 0, 0), 0, false)
  return false
}

/** Sends the velocity that takes the avatar along with the ball, which moved from `from` in `advance` seconds. */
export function followBall(ball: Ball, from: V, advance: number, step: number, steer: V) {
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!at || advance <= 0 || step <= 0) return
  let velocity = mul(sub(ball.position, from), 1 / advance)
  // On time, the avatar is exactly where the ball was a frame ago and this is zero. When the scene missed a frame the
  // engine carried the last velocity on; half the difference per tick takes it out without a visible jerk.
  const feet = sub(ball.position, v(0, FEET, 0))
  const error = sub(mad(feet, velocity, -step), at)
  // WORKAROUND(position-report): see WORKAROUNDS.md.
  // what may only be an old report is left alone: correcting it over and over makes a still avatar bob
  const real = Math.max(0, 1 - REPORT_STEP / Math.max(len(error), 1e-9))
  velocity = mad(velocity, error, (LATE_CATCH_UP * real) / step)

  const rolling = v(ball.velocity.x, 0, ball.velocity.z)
  const look = len(steer) > 0.1 ? steer : len(rolling) > 1.5 ? rolling : null
  if (look) facing = wrap(facing + wrap(Math.atan2(look.x, look.z) - facing) * (1 - Math.exp(-10 * advance)))
  send(velocity, len(rolling), ball.airTime > 0.35)
}

function send(velocity: V, speed: number, falling: boolean) {
  const [src, rate] = falling ? [CLIPS.fall, 1]
    : speed < 0.4 ? [CLIPS.idle, 1]
    : speed < 4 ? [CLIPS.walk, Math.max(0.6, speed / WALK_CLIP_SPEED)]
    : [CLIPS.run, Math.min(2, Math.max(0.6, speed / RUN_CLIP_SPEED))]
  AvatarMovement.createOrReplace(engine.PlayerEntity, {
    velocity,
    // the engine's yaw turns the other way
    orientation: ((-facing * 180) / Math.PI + 360) % 360,
    groundDirection: v(0, -1, 0),
    animation: { src, speed: rate, loop: true, idle: src === CLIPS.idle, transitionSeconds: 0.2, sounds: [] }
  })
}
