// Two cameras: a chase camera that swings round behind the ball, and the Explorer's own. Both give the yaw that the
// movement keys are relative to.
import { engine, Entity, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { add, clamp, cross, dot, len, LEVEL, mad, mul, qAxis, qInv, qMul, rotate, smooth, UP, V, v, wrap, yawDir } from './sim/vec'
import { Ball } from './sim/ball'
import { TriangleWorld } from './sim/world'
import { Tilt } from './sim/tilt'
import { PathPoint } from './sim/track'
import { run } from './run'

const DISTANCE = 9.5
const LOOP_DISTANCE = 6 // to stay inside the loop
const PITCH = 0.36 // rad looking down on the flat
const SWING = 1.9 // rad/s, the most the camera turns to get behind the ball
const SWING_EASE = 5 // 1/s, how fast the swing itself starts and stops
const FOV = 60
const FOV_SPEED = 34 // degrees more at FULL_SPEED straight ahead
const FULL_SPEED = 34
const ROLL = 0.075 // rad of lean in the hardest turn
let camera: Entity
let tilt: Tilt
let yaw = 0
let swing = 0 // rad/s
let pitch = PITCH
let reach = DISTANCE
let fov = FOV
let sentFov = FOV
let kick = 0 // degrees of field of view, dying away
let trauma = 0 // 0..1, how hard the camera shakes
let roll = 0
let clock = 0
let looking = v(0, 0, 1)

export function initCamera(path: PathPoint[]) {
  tilt = new Tilt(path)
  camera = engine.addEntity()
  // WORKAROUND(camera-anchor): see WORKAROUNDS.md.
  // Not a child of the avatar: the engine places the camera before it moves the avatar's children, so the camera would
  // hang from last frame's avatar and be thrown sideways whenever the avatar turns.
  Transform.create(camera)
  VirtualCamera.create(camera, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) }, fov: FOV })
  setChase(true)
}

export function setChase(on: boolean) {
  if (on && !run.chase) yaw = playerCameraYaw()
  run.chase = on
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: on ? camera : undefined })
}

export function resetCamera(to: number) {
  yaw = to
  swing = roll = 0
  pitch = PITCH
  reach = DISTANCE
  tilt.reset()
}
export const shake = (amount: number) => { trauma = Math.min(1, trauma + amount) }
export const kickFov = (degrees: number) => { kick = Math.max(kick, degrees) }
/** Where the chase camera looks. */
export const viewDirection = () => looking

function playerCameraYaw(): number {
  const rotation = Transform.getOrNull(engine.CameraEntity)?.rotation
  if (!rotation) return yaw
  const forward = { x: 2 * (rotation.x * rotation.z + rotation.w * rotation.y), z: 1 - 2 * (rotation.x ** 2 + rotation.y ** 2) }
  return Math.atan2(forward.x, forward.z)
}

export const steeringYaw = () => (run.chase ? yaw : playerCameraYaw())
/** Turns level directions into the ones the player sees: the chase camera goes round loops and leans into banks. */
export const viewTilt = () => (run.chase ? tilt.q : LEVEL)

/** Smooth noise, -1..1, a different one for each `k`. */
const wobble = (k: number) => 0.6 * Math.sin(clock * (31 + k * 7) + k * 2.1) + 0.4 * Math.sin(clock * (53 + k * 11) + k)

/** `show` circles the ball and looks up at the sky: for the fireworks. */
export function updateCamera(ball: Ball, world: TriangleWorld, dt: number, show = false) {
  clock += dt
  trauma *= Math.exp(-2.6 * dt)
  kick *= Math.exp(-3 * dt)
  if (!run.chase) return
  tilt.update(ball.position, ball.velocity, dt)
  const up = rotate(tilt.q, UP)
  // from here to the view itself everything is level: the tilt goes on at the end
  const velocity = rotate(qInv(tilt.q), ball.velocity), { contact } = ball
  const speed = Math.hypot(velocity.x, velocity.z)
  // on a wall the heading flips back and forth: hold the view until the ball is out of it
  const upright = contact ? smooth((dot(contact.normal, up) - 0.2) / 0.4) : 1
  // strongest at a right angle and nothing straight behind, where rolling back is braking and not a new heading
  const off = wrap(Math.atan2(velocity.x, velocity.z) - yaw)
  const target = show ? 0.3 : SWING * Math.sin(off) * smooth((speed - 1.5) / 10) * upright
  swing += (target - swing) * (1 - Math.exp(-SWING_EASE * dt))
  yaw = wrap(yaw + swing * dt)
  roll += (-ROLL * clamp(swing / SWING, -1, 1) * smooth((speed - 6) / 14) - roll) * (1 - Math.exp(-4 * dt))

  const slope = clamp(Math.atan2(-velocity.y, Math.max(speed, 4)), -0.35, 0.6) * upright
  pitch += ((show ? -0.16 : PITCH + slope * 0.5) - pitch) * (1 - Math.exp(-(show ? 1 : 3) * dt))

  const back = rotate(tilt.q, add(mul(yawDir(yaw), -Math.cos(pitch)), v(0, Math.sin(pitch), 0)))
  const focus = mad(ball.position, up, 0.9)
  const distance = DISTANCE + (LOOP_DISTANCE - DISTANCE) * tilt.loop
  // come in quickly when something is in the way and ease back out
  const clear = Math.max(2.2, distance * world.sight(focus, mad(focus, back, distance)) - 0.4)
  reach += (clear - reach) * (1 - Math.exp(-(clear < reach ? 9 : 1.5) * dt))

  // the view widens with the speed along it: rolling across it or straight up a wall does not count
  looking = mul(back, -1)
  const ahead = clamp(dot(ball.velocity, looking) / FULL_SPEED, 0, 1)
  fov += (FOV + FOV_SPEED * ahead ** 1.4 + kick - fov) * (1 - Math.exp(-6 * dt))
  if (Math.abs(fov - sentFov) > 0.1) {
    sentFov = fov
    VirtualCamera.getMutable(camera).fov = fov
  }

  const jolt = trauma * trauma
  const side = rotate(tilt.q, cross(UP, yawDir(yaw)))
  const t = Transform.getMutable(camera)
  // a wide view pushes the ball away: go in a little to keep its size
  const near = reach * (1 - 0.22 * clamp((fov - FOV) / FOV_SPEED, 0, 1))
  t.position = add(mad(focus, back, near), add(mul(side, wobble(0) * jolt * 0.45), mul(up, wobble(1) * jolt * 0.45)))
  t.rotation = qMul(tilt.q, qMul(qMul(qAxis(UP, yaw + wobble(2) * jolt * 0.02), qAxis(v(1, 0, 0), pitch + wobble(3) * jolt * 0.02)), qAxis(v(0, 0, 1), roll + wobble(4) * jolt * 0.05)))
}

export const cameraPosition = (): V => Transform.get(run.chase ? camera : engine.CameraEntity).position
export const speedAlongView = (velocity: V) => (len(velocity) < 1 ? 0 : dot(velocity, looking))
