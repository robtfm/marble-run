// Everything drawn besides the ball: the course, the city round it, the coins, the gates and the moving obstacles.
import { EasingFunction, engine, Entity, GltfContainer, Material, MeshRenderer, Transform, Tween, TweenLoop, TweenSequence, VisibilityComponent } from '@dcl/sdk/ecs'
import { Color3, Color4, Quaternion } from '@dcl/sdk/math'
import { Course, PARCELS } from './sim/course'
import { barEnds, COIN_REACH, platformAt } from './sim/ball'
import { dist, V, v } from './sim/vec'
import { BEAT } from './beat'

const PHASES = 8 // of the running lights, as tools/build-assets.ts makes them
const PHASE_TIME = 0.06 // s
const coins: { entity: Entity; p: V; taken: boolean }[] = []
const bars: Entity[] = []
const platforms: Entity[] = []
const runners: Entity[][] = [[], []]
const meters: { entity: Entity; x: number; top: number; z: number; k: number }[] = []
/** Things that swell for a moment when hit: `kick` 1 dies away to 0. */
type Kicker = { entity: Entity; kick: number; scale: V; amount: number }
const gates: Kicker[] = []
const bumpers: (Kicker & { p: V })[] = []
let clock = 0
let phase = -1

const MODEL = { visibleMeshesCollisionMask: 0, invisibleMeshesCollisionMask: 0 } // drawn only: src/sim does the collisions
function model(name: string, transform: Parameters<typeof Transform.create>[1] = {}): Entity {
  const entity = engine.addEntity()
  Transform.create(entity, transform)
  GltfContainer.create(entity, { src: `assets/models/${name}.glb`, ...MODEL })
  return entity
}
const paint = (entity: Entity, hex: string, glow = 0, dark = 1) => {
  const c = Color3.fromHexString(hex)
  Material.setPbrMaterial(entity, {
    albedoColor: Color4.create(c.r * dark, c.g * dark, c.b * dark, 1), roughness: 0.3, metallic: 0.2, emissiveColor: c, emissiveIntensity: glow
  })
}
const turn = (entity: Entity, axis: V, speed: number) =>
  Tween.setRotateContinuous(entity, Quaternion.fromEulerDegrees(axis.x * 90, axis.y * 90, axis.z * 90), speed)

export function initProps({ track, goal }: Course) {
  model('course')
  for (let i = 0; i < PHASES; i++) {
    runners[0].push(model(`rails${i}`))
    runners[1].push(model(`boosters${i}`))
  }
  for (const list of runners) for (const e of list) VisibilityComponent.create(e, { visible: false })
  initScenery(goal)
  initMeters(track.path.map((q) => q.p))

  for (const p of track.coins) {
    const entity = model('coin', { position: p })
    turn(entity, v(0, 1, 0), 140)
    VisibilityComponent.create(entity, { visible: true })
    coins.push({ entity, p, taken: false })
  }
  track.checkpoints.forEach((c, i) => {
    // no room for one in the pipe under the plughole, and at the start it would hide the leaderboard
    if (c.name === 'Corkscrew' || i === 0) return void gates.push({ entity: engine.RootEntity, kick: 0, scale: v(1, 1, 1), amount: 0 })
    const entity = engine.addEntity()
    Transform.create(entity, { position: v(c.p.x, c.p.y - 1.3, c.p.z), rotation: Quaternion.fromEulerDegrees(0, (c.yaw * 180) / Math.PI, 0) })
    model(`gate${i}`, { parent: entity })
    turn(model(`spinner${i}`, { parent: entity }), v(0, 0, 1), i % 2 ? 40 : -40)
    gates.push({ entity, kick: 0, scale: v(1, 1, 1), amount: 0.35 })
  })
  for (const b of track.bumpers) {
    const position = v(b.p.x, b.p.y + b.height / 2, b.p.z)
    const entity = engine.addEntity()
    const scale = v(b.radius * 2, b.height, b.radius * 2)
    Transform.create(entity, { position, scale })
    MeshRenderer.setCylinder(entity)
    paint(entity, '#ff2d6f', 0.35, 0.3)
    for (const [y, hue] of [[0.32, '#ff7aa8'], [-0.1, '#00e5ff']] as [number, string][]) {
      const band = engine.addEntity()
      Transform.create(band, { parent: entity, position: v(0, y, 0), scale: v(1.05, 0.08, 1.05) })
      MeshRenderer.setCylinder(band)
      paint(band, hue, 1.1)
    }
    bumpers.push({ entity, kick: 0, scale, amount: 0.3, p: position })
  }
  for (const b of track.bars) {
    const post = engine.addEntity()
    Transform.create(post, { position: v(b.pivot.x, b.pivot.y - 0.2, b.pivot.z), scale: v(0.9, 1.7, 0.9) })
    MeshRenderer.setCylinder(post)
    paint(post, '#1a1f3a')
    const arm = engine.addEntity()
    Transform.create(arm, { position: b.pivot })
    for (let i = 0; i < 6; i++) {
      // striped, so the turn shows
      const part = engine.addEntity(), step = (b.length * 2) / 6
      Transform.create(part, { parent: arm, position: v(0, 0, -b.length + (i + 0.5) * step), scale: v(b.radius * 2, b.radius * 2, step) })
      MeshRenderer.setBox(part)
      paint(part, i % 2 ? '#ff5a1f' : '#ffe14d', 0.8, 0.5)
    }
    bars.push(arm)
  }
  for (const p of track.platforms) {
    const entity = engine.addEntity()
    Transform.create(entity, { position: platformAt(p, 0), rotation: Quaternion.fromEulerDegrees(0, (p.yaw * 180) / Math.PI, 0) })
    const slab = (scale: V, y: number, hue: string, glow: number, dark: number) => {
      const part = engine.addEntity()
      Transform.create(part, { parent: entity, position: v(0, y, 0), scale })
      MeshRenderer.setBox(part)
      paint(part, hue, glow, dark)
    }
    slab(v(p.half.x * 2, p.half.y * 2, p.half.z * 2), 0, '#22ff9d', 0.05, 0.18)
    for (const side of [-1, 1]) {
      const edge = engine.addEntity()
      Transform.create(edge, { parent: entity, position: v(side * (p.half.x - 0.1), p.half.y - 0.03, 0), scale: v(0.2, 0.1, p.half.z * 2) })
      MeshRenderer.setBox(edge)
      paint(edge, '#22ff9d', 1.1)
      const end = engine.addEntity()
      Transform.create(end, { parent: entity, position: v(0, p.half.y - 0.03, side * (p.half.z - 0.1)), scale: v(p.half.x * 2, 0.1, 0.2) })
      MeshRenderer.setBox(end)
      paint(end, '#22ff9d', 1.1)
    }
    slab(v(p.half.x, 0.3, p.half.z), -p.half.y - 0.15, '#00e5ff', 0.9, 0.5)
    platforms.push(entity)
  }
}

function initScenery(goal: V) {
  model('city')
  turn(model('planet', { position: v(121, 62, 128), scale: v(0.62, 0.62, 0.62) }), v(0, 1, 0), 9)
  turn(model('planet', { position: v(14, 74, 116), scale: v(0.7, 0.7, 0.7) }), v(0, 1, 0), -7)
  turn(model('goalring', { position: v(goal.x, goal.y + 11, goal.z), scale: v(1, 1, 1) }), v(0, 1, 0), 25)
  for (let i = 0; i < 3; i++) {
    const e = model(`crystals${i}`)
    Tween.setMove(e, v(0, -1.1, 0), v(0, 1.1, 0), 3200 + i * 900, EasingFunction.EF_EASESINE)
    TweenSequence.create(e, { sequence: [], loop: TweenLoop.TL_YOYO })
  }
  const lamps: [number, number, number][] = [[14, 200, 16], [150, 30, -13], [146, 206, 11], [84, 150, -18]]
  for (const [x, z, speed] of lamps) turn(model('beam', { position: v(x, 1, z) }), v(0, 1, 0), speed)

  // traffic along the streets, one car at a time per lane
  const cars = ['#00e5ff', '#ff2d95', '#ffb700', '#ffffff', '#a24dff']
  for (let i = 0; i < 26; i++) {
    const car = engine.addEntity(), long = i % 2 === 0, back = i % 4 > 1
    const street = 16 * (1 + ((i * 5) % ((long ? PARCELS.x : PARCELS.z) - 1))), lane = street + (back ? 0.9 : -0.9), y = 1 + (i % 3) * 1.4
    const end = (long ? PARCELS.z : PARCELS.x) * 16 - 3
    const at = (s: number) => (long ? v(lane, y, s) : v(s, y, lane))
    const [from, to] = back ? [end, 3] : [3, end]
    Transform.create(car, { position: at(from), scale: long ? v(0.28, 0.16, 3.4) : v(3.4, 0.16, 0.28) })
    MeshRenderer.setBox(car)
    paint(car, cars[i % cars.length], 1.6)
    Tween.setMove(car, at(from), at(to), (end / (13 + ((i * 7) % 11))) * 1000)
    TweenSequence.create(car, { sequence: [], loop: TweenLoop.TL_RESTART })
  }

}

/** A row of level meters each side of the first straight, their tops about level with it. */
function initMeters(path: V[]) {
  for (let i = 0; i < 12; i++) for (const side of [-1, 1]) {
    const entity = engine.addEntity(), x = 38 + side * 11.5, z = 64 + i * 3.4
    const road = path.reduce((a, b) => (Math.abs(a.x - 38) + Math.abs(a.z - z) < Math.abs(b.x - 38) + Math.abs(b.z - z) ? a : b)).y
    Transform.create(entity, { position: v(x, road - 10, z), scale: v(1.5, 1, 1.5) })
    MeshRenderer.setBox(entity)
    const texture = { tex: { $case: 'texture' as const, texture: { src: 'assets/ui/meter.png' } } }
    Material.setPbrMaterial(entity, { texture, emissiveTexture: texture, emissiveColor: Color3.White(), emissiveIntensity: 0.9, roughness: 0.4, metallic: 0 })
    meters.push({ entity, x, top: road, z, k: i })
  }
}

/** Moves the obstacles to where they are at course time `time`, and the scenery along by `dt`. */
export function updateProps({ track }: Course, time: number, dt: number) {
  track.bars.forEach((b, i) => {
    const [from, to] = barEnds(b, time)
    Transform.getMutable(bars[i]).rotation = Quaternion.fromEulerDegrees(0, (Math.atan2(to.x - from.x, to.z - from.z) * 180) / Math.PI, 0)
  })
  track.platforms.forEach((p, i) => { Transform.getMutable(platforms[i]).position = platformAt(p, time) })

  clock += dt
  const now = Math.floor(clock / PHASE_TIME) % PHASES
  if (now !== phase) {
    for (const list of runners) {
      if (phase >= 0) VisibilityComponent.getMutable(list[phase]).visible = false
      VisibilityComponent.getMutable(list[now]).visible = true
    }
    phase = now
  }
  const beat = clock / BEAT, thump = Math.exp(-(beat % 1) * 4)
  for (const { entity, x, top, z, k } of meters) {
    const wave = 0.5 + 0.5 * Math.sin(k * 1.3 + beat * 1.7) * Math.sin(k * 0.6 - beat * 0.9)
    const height = 8 + 7 * wave + 4 * thump * (0.4 + 0.6 * Math.abs(Math.sin(k * 2.4)))
    const t = Transform.getMutable(entity)
    t.position = v(x, top - 14 + height / 2, z)
    t.scale = v(1.5, height, 1.5)
  }
  for (const list of [gates, bumpers]) for (const g of list) {
    if (g.kick === 0) continue
    g.kick = g.kick < 0.01 ? 0 : g.kick * Math.exp(-6 * dt)
    const s = 1 + g.amount * g.kick
    Transform.getMutable(g.entity).scale = v(g.scale.x * s, g.scale.y * (list === gates ? s : 1), g.scale.z * s)
  }
}
export const kickGate = (index: number) => { if (gates[index].amount) gates[index].kick = 1 }
export function kickBumper(at: V) {
  bumpers.reduce((a, b) => (dist(a.p, at) < dist(b.p, at) ? a : b)).kick = 1
}

/** Takes the coins the ball touches and returns where they were. */
export function takeCoins(ball: V): V[] {
  const got: V[] = []
  for (const c of coins) {
    if (c.taken || dist(c.p, ball) > COIN_REACH) continue
    c.taken = true
    VisibilityComponent.getMutable(c.entity).visible = false
    got.push(c.p)
  }
  return got
}

export function resetCoins() {
  for (const c of coins) {
    if (!c.taken) continue
    c.taken = false
    VisibilityComponent.getMutable(c.entity).visible = true
  }
}
