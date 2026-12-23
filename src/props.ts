// Everything drawn besides the ball: the course model, the coins and the moving obstacles.
import { engine, Entity, GltfContainer, Material, MeshRenderer, Transform, Tween, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion } from '@dcl/sdk/math'
import { Course, PARCELS } from './sim/course'
import { barEnds, COIN_REACH, platformAt } from './sim/ball'
import { dist, V, v } from './sim/vec'

const coins: { entity: Entity; p: V; taken: boolean }[] = []
const bars: Entity[] = []
const platforms: Entity[] = []

const paint = (entity: Entity, hex: string, glow = 0) =>
  Material.setPbrMaterial(entity, {
    albedoColor: Color4.fromHexString(hex + 'ff'), roughness: 0.5, metallic: 0,
    emissiveColor: Color3.fromHexString(hex), emissiveIntensity: glow
  })

export function initProps({ track }: Course) {
  // GLB visuals only: src/sim does the collisions
  GltfContainer.create(engine.addEntity(), { src: 'assets/models/course.glb', visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })

  const sea = engine.addEntity()
  Transform.create(sea, {
    position: v(PARCELS.x * 8, 0.1, PARCELS.z * 8), rotation: Quaternion.fromEulerDegrees(90, 0, 0),
    scale: v(PARCELS.x * 16, PARCELS.z * 16, 1)
  })
  MeshRenderer.setPlane(sea)
  Material.setPbrMaterial(sea, { albedoColor: Color4.fromHexString('#123a6bff'), roughness: 0.15, metallic: 0.1 })

  for (const p of track.coins) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: p })
    GltfContainer.create(entity, { src: 'assets/models/coin.glb', visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 })
    Tween.setRotateContinuous(entity, Quaternion.fromEulerDegrees(0, 90, 0), 120)
    VisibilityComponent.create(entity, { visible: true })
    coins.push({ entity, p, taken: false })
  }
  for (const b of track.bumpers) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: v(b.p.x, b.p.y + b.height / 2, b.p.z), scale: v(b.radius * 2, b.height, b.radius * 2) })
    MeshRenderer.setCylinder(entity)
    paint(entity, '#ff2d6f', 0.6)
  }
  for (const b of track.bars) {
    const post = engine.addEntity()
    Transform.create(post, { position: v(b.pivot.x, b.pivot.y - 0.2, b.pivot.z), scale: v(0.9, 1.6, 0.9) })
    MeshRenderer.setCylinder(post)
    paint(post, '#30343f')
    const arm = engine.addEntity()
    Transform.create(arm, { position: b.pivot, scale: v(b.radius * 2, b.radius * 2, b.length * 2) })
    MeshRenderer.setBox(arm)
    paint(arm, '#ff4326', 0.6)
    bars.push(arm)
  }
  for (const p of track.platforms) {
    const entity = engine.addEntity()
    Transform.create(entity, {
      position: platformAt(p, 0), rotation: Quaternion.fromEulerDegrees(0, (p.yaw * 180) / Math.PI, 0),
      scale: v(p.half.x * 2, p.half.y * 2, p.half.z * 2)
    })
    MeshRenderer.setBox(entity)
    paint(entity, '#22c98b', 0.2)
    platforms.push(entity)
  }
}

/** Moves the obstacles to where they are at course time `time`. */
export function updateProps({ track }: Course, time: number) {
  track.bars.forEach((b, i) => {
    const [from, to] = barEnds(b, time)
    Transform.getMutable(bars[i]).rotation = Quaternion.fromEulerDegrees(0, (Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI, 0)
  })
  track.platforms.forEach((p, i) => { Transform.getMutable(platforms[i]).position = platformAt(p, time) })
}

/** Takes the coins the ball touches and returns how many. */
export function takeCoins(ball: V): number {
  let count = 0
  for (const c of coins) {
    if (c.taken || dist(c.p, ball) > COIN_REACH) continue
    c.taken = true
    VisibilityComponent.getMutable(c.entity).visible = false
    count++
  }
  return count
}

export function resetCoins() {
  for (const c of coins) {
    if (!c.taken) continue
    c.taken = false
    VisibilityComponent.getMutable(c.entity).visible = true
  }
}
