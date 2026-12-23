// The ball models: ours, and one round every other player in the scene.
import { AvatarAnchorPointType, AvatarAttach, engine, Entity, GltfContainer, PlayerIdentityData, Transform } from '@dcl/sdk/ecs'
import { cross, len, mul, Q, qAxis, qMul, qSpin, sub, UP, V, v } from './sim/vec'
import { Ball, RADIUS } from './sim/ball'
import { avatarYaw, FEET } from './avatar'

const SRC = 'assets/models/ball.glb'
let own: Entity

function model(parent: Entity): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, { parent, position: v(0, FEET, 0) })
  GltfContainer.create(entity, { src: SRC, visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
  return entity
}

export function initBalls() {
  own = model(engine.PlayerEntity)
  engine.addSystem(updateOthers)
}

export function updateBall(ball: Ball) {
  // the model is a child of the avatar: take the avatar's own turn out
  Transform.getMutable(own).rotation = qMul(qAxis(UP, -avatarYaw()), ball.rotation)
}

type Other = { root: Entity; ball: Entity; last: V; rotation: Q }
const others = new Map<Entity, Other>()

function updateOthers() {
  for (const [player, { address }, { position, rotation }] of engine.getEntitiesWith(PlayerIdentityData, Transform)) {
    if (player === engine.PlayerEntity) continue
    let other = others.get(player)
    if (!other) {
      const root = engine.addEntity()
      AvatarAttach.create(root, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_POSITION })
      other = { root, ball: model(root), last: { ...position }, rotation: { x: 0, y: 0, z: 0, w: 1 } }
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
