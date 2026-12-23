// Two cameras: a chase camera that swings round behind the ball, and the Explorer's own. Both give the yaw that the
// movement keys are relative to.
import { engine, Entity, MainCamera, Transform, VirtualCamera } from '@dcl/sdk/ecs'
import { add, clamp, mad, mul, qAxis, qMul, smooth, UP, v, wrap, yawDir } from './sim/vec'
import { Ball } from './sim/ball'
import { TriangleWorld } from './sim/world'
import { run } from './run'

const DISTANCE = 9.5
const PITCH = 0.36 // rad looking down on the flat
const SWING = 1.9 // rad/s, the most the camera turns to get behind the ball
const SWING_EASE = 5 // 1/s, how fast the swing itself starts and stops
let camera: Entity
let yaw = 0
let swing = 0 // rad/s
let pitch = PITCH
let reach = DISTANCE

export function initCamera() {
  camera = engine.addEntity()
  // Not a child of the avatar: the engine places the camera before it moves the avatar's children, so the camera would
  // hang from last frame's avatar and be thrown sideways whenever the avatar turns.
  Transform.create(camera)
  VirtualCamera.create(camera, { defaultTransition: { transitionMode: VirtualCamera.Transition.Time(0) }, fov: 65 })
  setChase(true)
}

export function setChase(on: boolean) {
  if (on && !run.chase) yaw = playerCameraYaw()
  run.chase = on
  MainCamera.createOrReplace(engine.CameraEntity, { virtualCameraEntity: on ? camera : undefined })
}

export function resetCamera(to: number) {
  yaw = to
  swing = 0
  pitch = PITCH
  reach = DISTANCE
}

function playerCameraYaw(): number {
  const rotation = Transform.getOrNull(engine.CameraEntity)?.rotation
  if (!rotation) return yaw
  const forward = { x: 2 * (rotation.x * rotation.z + rotation.w * rotation.y), z: 1 - 2 * (rotation.x ** 2 + rotation.y ** 2) }
  return Math.atan2(forward.x, forward.z)
}

export const steeringYaw = () => (run.chase ? yaw : playerCameraYaw())

export function updateCamera(ball: Ball, world: TriangleWorld, dt: number) {
  if (!run.chase) return
  const { velocity, contact } = ball
  const speed = Math.hypot(velocity.x, velocity.z)
  // on a wall or upside down the heading flips back and forth: hold the view until the ball is out of it
  const upright = contact ? smooth((contact.normal.y - 0.2) / 0.4) : 1
  // strongest at a right angle and nothing straight behind, where rolling back is braking and not a new heading
  const off = wrap(Math.atan2(velocity.x, velocity.z) - yaw)
  const target = SWING * Math.sin(off) * smooth((speed - 1.5) / 10) * upright
  swing += (target - swing) * (1 - Math.exp(-SWING_EASE * dt))
  yaw = wrap(yaw + swing * dt)

  const slope = clamp(Math.atan2(-velocity.y, Math.max(speed, 4)), -0.35, 0.6) * upright
  pitch += (PITCH + slope * 0.5 - pitch) * (1 - Math.exp(-3 * dt))

  const back = add(mul(yawDir(yaw), -Math.cos(pitch)), v(0, Math.sin(pitch), 0))
  const focus = add(ball.position, v(0, 0.9, 0))
  // come in quickly when something is in the way and ease back out
  const clear = Math.max(2.2, DISTANCE * world.sight(focus, mad(focus, back, DISTANCE)) - 0.4)
  reach += (clear - reach) * (1 - Math.exp(-(clear < reach ? 9 : 1.5) * dt))

  const t = Transform.getMutable(camera)
  t.position = mad(focus, back, reach)
  t.rotation = qMul(qAxis(UP, yaw), qAxis(v(1, 0, 0), pitch))
}
