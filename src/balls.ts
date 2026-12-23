// The ball models: ours, and one round every other player in the scene.
import {
  AvatarAnchorPointType, AvatarAttach, engine, Entity, GltfContainer, PlayerIdentityData, Raycast, RaycastQueryType, RaycastResult, Transform
} from '@dcl/sdk/ecs'
import { cross, len, mul, Q, qBetween, qInv, qLook, qMul, qSpin, sub, UP, V, v } from './sim/vec'
import { Ball, FEET, RADIUS } from './sim/ball'
import { avatarRotation } from './avatar'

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
  // the model hangs from the avatar: take the avatar's own turn and lean out
  Transform.getMutable(root).rotation = qInv(avatarRotation())
  // squashed along the axis it was hit on, whatever way round the ball has rolled
  const lean = qBetween(UP, axis)
  const t = Transform.getMutable(squash)
  t.rotation = lean
  t.scale = v(1 + flat * 0.5, 1 - flat, 1 + flat * 0.5)
  Transform.getMutable(own).rotation = qMul(qInv(lean), ball.rotation)
}

type Other = { root: Entity; head: Entity; ball: Entity; last: V | undefined; rotation: Q }
const others = new Map<Entity, Other>()

function updateOthers() {
  for (const [player, { address }] of engine.getEntitiesWith(PlayerIdentityData)) {
    if (player === engine.PlayerEntity) continue
    let other = others.get(player)
    if (!other) {
      const anchor = engine.addEntity()
      AvatarAttach.create(anchor, { avatarId: address, anchorPointId: AvatarAnchorPointType.AAPT_POSITION })
      // WORKAROUND(foreign-pose): see WORKAROUNDS.md.
      // Another player's Transform holds the last packet, but the avatar is drawn gliding between packets. A ray that hits
      // nothing tells where: its result has the position and the direction the anchor was drawn with.
      const ray = (entity: Entity, localDirection: V) => Raycast.create(entity, {
        originOffset: v(0, FEET, 0), direction: { $case: 'localDirection', localDirection }, maxDistance: 1, queryType: RaycastQueryType.RQT_NONE, continuous: true
      })
      const head = engine.addEntity()
      Transform.create(head, { parent: anchor })
      ray(anchor, v(0, 0, 1))
      ray(head, UP)
      other = { root: anchor, head, ball: model(anchor, v(0, FEET, 0)), last: undefined, rotation: { x: 0, y: 0, z: 0, w: 1 } }
      others.set(player, other)
    }
    const drawn = RaycastResult.getOrNull(other.root), up = RaycastResult.getOrNull(other.head)?.direction
    if (!drawn?.globalOrigin || !drawn.direction || !up) continue
    // their spin is not sent: roll the ball as if on the flat, which is right most of the time
    const moved = sub(drawn.globalOrigin, other.last ?? drawn.globalOrigin)
    other.last = { ...drawn.globalOrigin }
    if (len(moved) < 5) other.rotation = qSpin(other.rotation, mul(cross(UP, moved), 1 / RADIUS), 1)
    // the model hangs from the avatar: take the avatar's own turn and lean out
    Transform.getMutable(other.ball).rotation = qMul(qInv(qLook(drawn.direction, up)), other.rotation)
  }
  for (const [player, other] of others) {
    if (PlayerIdentityData.has(player)) continue
    engine.removeEntityWithChildren(other.root)
    others.delete(player)
  }
}
