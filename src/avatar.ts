// Puts the avatar in the ball. The ball is simulated here; each tick the avatar gets, through AvatarMovement, the
// velocity that brings it to where the ball will be at the end of the frame. The course has no physics colliders, so
// nothing else moves the avatar.
import { AssetLoad, AvatarMovement, AvatarMovementInfo, engine, InputModifier, Transform } from '@dcl/sdk/ecs'
import { movePlayerTo } from '~system/RestrictedActions'
import { dist, dot, len, LEVEL, mad, mul, Q, qAxis, qMul, rotate, sub, UP, V, v, wrap, yawDir } from './sim/vec'
import { Ball, FEET, RADIUS } from './sim/ball'

const MAX_TICK = 0.1 // s; after a longer stall the ball waits instead of leaping
const LATE_CATCH_UP = 0.5
const REPORT_STEP = 0.01 // m; the Explorer reports the avatar's position only once it has moved this far from the last report
const WALK_CLIP_SPEED = 1.5 // m/s of ground the clips cover at speed 1
const RUN_CLIP_SPEED = 10
const TUMBLE = 0.5 // turns of the curled avatar to one of the ball: as fast as the ball is a blur
const ANIM = 'assets/animations/'
const CLIPS = { idle: ANIM + 'Idle.glb', walk: ANIM + 'Walk.glb', run: ANIM + 'Run.glb', fall: ANIM + 'Jump_Fall_Loop.glb', curl: ANIM + 'Curl.glb', brace: ANIM + 'Brace.glb', balance: ANIM + 'Balance.glb' }
type Clip = keyof typeof CLIPS
const CHANGE_AFTER = 0.08 // s a new clip has to be the right one for, so that they do not flicker

let applied = 0 // s of movement the engine had applied when this tick began
let simulated = 0 // s the ball has been simulated for
let facing = 0
let lean: Q = LEVEL
let clip: Clip = 'idle'
let unlike = 0 // s for which another clip would have been right
let feet = v(0, 0, 0) // where they are to be at the end of this frame
let placing: { p: V; wait: number } | null = null

/** How the avatar is turned: the way it faces, and over with the banks. */
export const avatarRotation = () => qMul(lean, qAxis(UP, facing))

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
  lean = LEVEL
  clip = 'idle'
  feet = sub(centre, v(0, FEET, 0))
  placing = { p: feet, wait: 0 }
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
  if (at && placing.wait > 1.5) send(mul(sub(placing.p, at), 4), 'idle', 0)
  else send(v(0, 0, 0), 'idle', 0)
  return false
}

/** Sends the velocity that takes the avatar along with the ball, which moved for `advance` seconds, leaning by `over`, or curled up. */
export function followBall(ball: Ball, advance: number, step: number, steer: V, over: Q, curled: boolean) {
  const at = Transform.getOrNull(engine.PlayerEntity)?.position
  if (!at || advance <= 0 || step <= 0) return
  // it leans about its feet: move them, so that the middle stays in the middle of the ball
  lean = over
  const before = feet
  feet = mad(ball.position, rotate(lean, UP), -FEET)
  let velocity = mul(sub(feet, before), 1 / advance)
  // On time, the avatar is exactly where the ball was a frame ago and this is zero. When the scene missed a frame the
  // engine carried the last velocity on; half the difference per tick takes it out without a visible jerk.
  const error = sub(mad(feet, velocity, -step), at)
  // WORKAROUND(position-report): see WORKAROUNDS.md.
  // what may only be an old report is left alone: correcting it over and over makes a still avatar bob
  const real = Math.max(0, 1 - REPORT_STEP / Math.max(len(error), 1e-9))
  velocity = mad(velocity, error, (LATE_CATCH_UP * real) / step)

  const rolling = v(ball.velocity.x, 0, ball.velocity.z), speed = len(rolling), pushing = len(steer) > 0.1
  const against = pushing && speed > 2 && dot(steer, rolling) < -0.35 * speed
  // it faces where it pushes, but the faster the ball the more along the roll, unless it pushes against that
  const look = against || (pushing && speed < 1) ? steer : pushing ? mad(steer, rolling, 0.12) : speed > 1.5 ? rolling : null
  // curled up it tumbles on the way it went in: over the top of a loop its level heading turns round
  if (look && !curled) facing = wrap(facing + wrap(Math.atan2(look.x, look.z) - facing) * (1 - Math.exp(-10 * advance)))

  const right: Clip = curled ? 'curl' : ball.airTime > 0.35 ? 'fall' : against ? 'brace'
    : pushing ? (speed < 4 ? 'walk' : 'run')
    : speed < 0.4 ? 'idle' : speed < 3 ? 'walk' : 'balance'
  unlike = right === clip ? 0 : unlike + advance
  if (unlike > CHANGE_AFTER || right === 'curl') clip = right
  // the legs go as fast as the ball rolls the way it faces
  send(velocity, clip, curled ? len(ball.velocity) : Math.max(0, dot(rolling, yawDir(facing))))
}

/** The avatar's rotation the way the engine takes it: yaw, then pitch, then roll, in degrees. Its z axis is the other way round. */
function engineAngles() {
  const q = avatarRotation(), x = -q.x, y = -q.y, { z, w } = q, DEG = 180 / Math.PI
  return {
    orientation: (Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) * DEG + 360) % 360,
    tiltPitch: Math.asin(Math.max(-1, Math.min(1, 2 * (w * x - y * z)))) * DEG,
    tiltRoll: Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)) * DEG
  }
}

function send(velocity: V, clip: Clip, speed: number) {
  const rate = clip === 'walk' ? Math.max(0.6, speed / WALK_CLIP_SPEED)
    : clip === 'run' ? Math.min(2, Math.max(0.6, speed / RUN_CLIP_SPEED))
    // in quarters: every change is a message to the other players
    : clip === 'curl' ? Math.max(0.5, Math.round(((speed * TUMBLE) / (2 * Math.PI * RADIUS)) * 4) / 4)
    : 1
  AvatarMovement.createOrReplace(engine.PlayerEntity, {
    velocity,
    ...engineAngles(),
    groundDirection: v(0, -1, 0),
    animation: { src: CLIPS[clip], speed: rate, loop: true, idle: clip === 'idle', transitionSeconds: 0.2, sounds: [] }
  })
}
