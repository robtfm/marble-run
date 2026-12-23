// The ball models: ours, and one round every other player in the scene.
import { AvatarAnchorPointType, AvatarAttach, engine, Entity, GltfContainer, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { cross, len, mul, Q, qAxis, qBetween, qInv, qMul, qSpin, sub, UP, V, v } from './sim/vec'
import { Ball, RADIUS } from './sim/ball'
import { avatarYaw, FEET } from './avatar'

const SRC = 'assets/models/ball.glb'
const SPRING = 420 // 1/s², how stiff the ball is
const SPRING_DRAG = 13 // 1/s
let root: Entity
let squash: Entity
let own: Entity
let flat = 0 // how far it is squashed: 0.2 is a fifth shorter along `axis`
let flatRate = 0
let axis: V = UP

function model(parent: Entity, position = v(0, 0, 0)): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position })
  GltfContainer.create(entity, { src: SRC, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  return entity
}

export function initBalls() {
  root = engine.addEntity()
  Transform.create(root, { parent: engine.PlayerEntity, position: v(0, FEET, 0) })
  squash = engine.addEntity()
  Transform.create(squash, { parent: root })
  own = model(squash)
  engine.addSystem(updateOthers)
}

/** Dents the ball along `normal`; it springs back. */
export function dent(normal: V, strength: number) {
  axis = normal
  flatRate += 5.5 * strength
}

export function updateBall(ball: Ball, dt: number) {
  const steps = Math.max(1, Math.ceil(dt / 0.008)), h = dt / steps
  for (let i = 0; i < steps; i++) {
    flatRate += (-SPRING * flat - SPRING_DRAG * flatRate) * h
    flat = Math.max(-0.3, Math.min(0.35, flat + flatRate * h))
  }
  // the model hangs from the avatar: take the avatar's own turn out
  Transform.getMutable(root).rotation = qAxis(UP, -avatarYaw())
  // squashed along the axis it was hit on, whatever way round the ball has rolled
  const lean = qBetween(UP, axis)
  const t = Transform.getMutable(squash)
  t.rotation = lean
  t.scale = v(1 + flat * 0.5, 1 - flat, 1 + flat * 0.5)
  Transform.getMutable(own).rotation = qMul(qInv(lean), ball.rotation)
}

type Other = { root: Entity; ball: Entity; last: V; rotation: Q }
const others = new Map<Entity, Other>()

function updateOthers() {
  for (const [player, { address }, { position, rotation }] of engine.getEntitiesWith(PlayerIdentityData, Transform)) {
    if (player === engine.PlayerEntity) continue
    let other = others.get(player)
    if (!other) {
      const anchor = engine.addEntity()
      AvatarAttach.create(anchor, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_POSITION })
      other = { root: anchor, ball: model(anchor, v(0, FEET, 0)), last: { ...position }, rotation: { x: 0, y: 0, z: 0, w: 1 } }
      others.set(player, other)
    }
    // their spin is not sent: roll the ball as if on the flat, which is right most of the time
    const moved = sub(position, other.last)
    other.last = { ...position }
    if (len(moved) < 5) other.rotation = qSpin(other.rotation, mul(cross(UP, moved), 1 / RADIUS), 1)
    Transform.getMutable(other.ball).rotation = qMul({ x: 0, y: -rotation.y, z: 0, w: rotation.w }, other.rotation)
  }
  for (const [player, other] of others) {
    if (PlayerIdentityData.has(player)) continue
    engine.removeEntityWithChildren(other.root)
    others.delete(player)
  }
}
