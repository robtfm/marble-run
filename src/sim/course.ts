// The course, laid from start to goal. Heights only ever go down, so later pieces can pass under earlier ones.
import { add, dot, RAD, V, v } from './vec'
import { flat, gutter, Track } from './track'

export const PARCELS = { x: 10, z: 14 }
export const START_YAW = 0
const road = flat(9)
const pad = flat(14)
// deep enough to hold a ball that arrives flat out
const banked = gutter(7, 66)
const pipe = gutter(6, 90)
const groove = gutter(3.1, 72)
const slide = gutter(3.4, 105)

const EDGE = 2
/** The ball is about to leave the scene, from where the engine will not teleport the player back. */
export const outside = (p: V) => p.x < EDGE || p.z < EDGE || p.x > PARCELS.x * 16 - EDGE || p.z > PARCELS.z * 16 - EDGE

export type Course = {
  track: Track
  /** the middle of the start line; the clock runs from here on */
  start: V
  bowl: V
  goal: V
}

export function buildCourse(): Course {
  const t = new Track(v(38, 108, 28), START_YAW)

  // coins along the piece about to be laid
  const coins = (from: number, count: number, gap: number, across = (_: number) => 0, up = (_: number) => 1.2) => {
    for (let i = 0; i < count; i++) t.coins.push(t.at(from + i * gap, across(i), up(i)))
  }

  // ---- roll out
  t.checkpoint('Roll out', '#00e5ff', 6)
  // walled in at the back and the sides, up to the line; drawn low, or it would cover the view and the leaderboard
  t.wall([t.at(0, -7.55), t.at(0, 7.55)], 4.6, 0.9)
  for (const side of [-7.55, 7.55]) t.wall([t.at(0, side), t.at(14, side)], 4.6, 2)
  t.straight(12.8, { profile: pad, surface: 'start' })
  const start = t.at(0)
  t.straight(1.2, { surface: 'line' })
  t.coins.push(t.at(12, 0, 0), t.at(17, -2, -1.2), t.at(22, 2, -2.6), t.at(27, 0, -4))
  t.straight(40, { profile: road, drop: 8 })
  t.straight(24, { surface: 'bumps', bump: (s) => 0.55 * (1 - Math.cos((s / 24) * 6 * Math.PI)) })
  t.turn(180, 17, { profile: banked, bank: 14, drop: 3 })

  // ---- halfpipe
  t.checkpoint('Halfpipe', '#a24dff', 4)
  t.straight(8, { profile: road, surface: 'checkpoint' })
  t.straight(7, { surface: 'boost' })
  for (let i = 0; i < 12; i++) {
    // a sine wave of coins up one wall and then the other
    const a = 62 * RAD * Math.sin((i / 11) * 3 * Math.PI)
    t.coins.push(t.at(9 + i * 4, 4.8 * Math.sin(a), 6 - 4.8 * Math.cos(a) - 7 * (i / 11)))
  }
  t.straight(60, { profile: pipe, surface: 'pipe', drop: 8, blend: 9 })
  t.turn(-180, 14, { surface: 'pipe', bank: 18, drop: 2 })

  // ---- moguls
  t.checkpoint('Moguls', '#ff8a1f', 4)
  t.straight(8, { profile: pad, surface: 'checkpoint' })
  coins(6, 6, 5.5, (i) => (i & 1 ? 3 : -3), () => 1.6)
  t.straight(38, {
    surface: 'bumps', drop: 2,
    bump: (s, u) => 0.6 * (1 + Math.sin(s / 1.15) * Math.cos(u / 1.25))
  })

  // ---- loop
  t.checkpoint('Loop', '#ff2d95', 4)
  t.straight(9, { profile: road, surface: 'checkpoint' })
  t.straight(16, { profile: groove, surface: 'boost', drop: 1 })
  for (let i = 1; i < 8; i++) {
    const a = (i / 8) * 2 * Math.PI
    t.coins.push(t.at(5 * Math.sin(a), 7 * (i / 8), 6.4 - 5 * Math.cos(a)))
  }
  t.loop(6.4, 7, { surface: 'loop' })
  t.straight(12, { surface: 'loop' })

  // ---- the big jump
  t.checkpoint('Big jump', '#3d7bff', 4)
  t.straight(9, { profile: road, surface: 'checkpoint' })
  t.straight(12, { surface: 'boost' })
  coins(12, 5, 4.5, () => 0, (i) => 4.6 + 1.5 * Math.sin((i / 4) * Math.PI))
  t.kicker(11, 2.4)
  t.gap(17, -4)
  t.straight(30, { profile: flat(13), drop: 2 })
  // the fastest arrival on the course: walls all the way up
  t.turn(180, 16, { profile: pipe, bank: 20, drop: 3, blend: 12 })

  // ---- ice
  t.checkpoint('Ice', '#7df3ff', 4)
  t.straight(9, { profile: flat(11), surface: 'checkpoint' })
  coins(3, 3, 4)
  t.turn(38, 24, { surface: 'ice', drop: 1 })
  coins(4, 4, 6)
  t.turn(-76, 24, { surface: 'ice', drop: 1 })
  t.turn(38, 24, { surface: 'ice', drop: 1 })

  // ---- trampolines
  t.checkpoint('Trampolines', '#ff3df2', 4)
  t.straight(12, { profile: road, surface: 'checkpoint' })
  t.patch(t.at(9, 0, -4), 13, 'bounce')
  t.patch(t.at(29, 0, -7), 13, 'bounce')
  t.coins.push(t.at(19, 0, 4), t.at(9, 0, 0), t.at(29, 0, -3), t.at(38, 0, 1))
  t.gap(43, -9)
  t.straight(22, { profile: flat(15), drop: 1 })
  t.turn(90, 14, { profile: banked, bank: 12, drop: 1 })

  // ---- pinball
  t.checkpoint('Pinball', '#ff3355', 4)
  t.straight(8, { profile: road, surface: 'checkpoint' })
  for (const [along, across] of [[11, -2.5], [17, -5.5], [17, 5.5], [23, 1.5], [23, -9], [23, 9], [29, -4.5], [29, 4.5]]) {
    t.bumpers.push({ p: t.at(along, across, -0.6), radius: 1.2, height: 2.4 })
    if (across !== 0) t.coins.push(t.at(along + 3, across, 0.8))
  }
  t.straight(36, { profile: flat(24, 1.6), drop: 1, blend: 8 })
  t.straight(10, { profile: road, blend: 8 })

  // ---- the plughole: in along the rim, out through the middle
  t.checkpoint('Plughole', '#00ffc8', 4)
  t.straight(9, { surface: 'checkpoint' })
  const outer = 15, hole = 2.7, depth = 9
  const funnel = (r: number) => -depth * ((1 / r - 1 / outer) / (1 / hole - 1 / outer))
  const outline: [number, number][] = [[18, 4.2], [17.4, 2.7], [16.7, 1.4], [16, 0.5]]
  for (let i = 0; i <= 22; i++) {
    const r = hole + (outer - hole) * (1 - i / 22) ** 1.5
    outline.push([r, funnel(r)])
  }
  outline.push([hole, -depth - 2.5], [hole, -depth - 5])
  const bowl = t.at(7, 10.5, -4.6)
  t.revolve(bowl, outline, 'bowl')
  for (let i = 0; i < 6; i++) t.coins.push(add(bowl, v(9 * Math.cos(i * 60 * RAD), funnel(9) + 1.2, 9 * Math.sin(i * 60 * RAD))))
  t.pos = add(bowl, v(0, -depth - 5 - 3.6, -5))
  t.yaw = 0
  t.gap(1)
  // a wall behind the landing, so a bad bounce does not roll out of the back
  t.quad(t.at(0.4, -4.4, 0), t.at(0.4, 4.4, 0), t.at(0.4, 4.4, 5), t.at(0.4, -4.4, 5), 'bowl', v(0, 0, 0))

  // ---- corkscrew slide
  t.checkpoint('Corkscrew', '#c04dff', 5)
  t.straight(12, { profile: slide, surface: 'pipe', drop: 1 })
  t.turn(720, 12, { surface: 'pipe', drop: 20 })
  t.straight(10, { surface: 'pipe', blend: 10, profile: road })

  // ---- sweepers
  t.checkpoint('Sweepers', '#ff5a36', 4)
  t.straight(9, { profile: flat(11), surface: 'checkpoint' })
  for (let i = 0; i < 3; i++) {
    const along = 9 + i * 12
    t.bars.push({ pivot: t.at(along, 0, 0.9), length: 4.6, radius: 0.35, speed: (i & 1 ? -1 : 1) * (1.1 + i * 0.15), phase: i })
    t.coins.push(t.at(along + 6, i & 1 ? 3 : -3, 1.2))
  }
  t.straight(42)

  // ---- moving platforms
  t.checkpoint('Ferries', '#22ff9d', 4)
  t.straight(9, { surface: 'checkpoint' })
  for (let i = 0; i < 3; i++) {
    const travel = { x: t.right.x * 3, y: 0, z: t.right.z * 3 }
    t.platforms.push({ p: t.at(4.7 + i * 8.6, 0, -0.4), half: v(4, 0.4, 4), yaw: t.yaw, travel, speed: 0.9, phase: i * 1.6 })
    t.coins.push(t.at(4.7 + i * 8.6, 0, 1.2))
  }
  t.gap(26.6)
  t.straight(8, { profile: flat(11) })
  t.straight(10, { surface: 'mud' })
  t.turn(-180, 15, { profile: banked, bank: 12, drop: 2 })

  // ---- balance beam
  t.checkpoint('Beam', '#ffe14d', 4)
  t.straight(9, { profile: road, surface: 'checkpoint' })
  const beam = flat(4.2, 0)
  coins(8, 3, 5)
  t.straight(18, { profile: beam })
  t.turn(35, 16, {})
  coins(2, 3, 4)
  t.turn(-70, 16, {})
  t.turn(35, 16, {})
  t.straight(8)

  // ---- the leap to the goal
  t.checkpoint('Final leap', '#ffae00', 4)
  t.straight(9, { profile: road, surface: 'checkpoint' })
  t.straight(18, { surface: 'boost', drop: 4 })
  t.kicker(12, 3)
  const goal = t.at(33, 0, -9)
  t.gap(33, -9)
  // the lip leans in, for a ball that comes in fast
  t.revolve(goal, [[15.4, 9.6], [16.4, 8.7], [17, 7], [16.6, 5], [15.8, 3.2], [14.6, 1.8], [13, 0.8], [11, 0.2], [9, 0], [6, 0], [3, 0], [0, 0]], 'goal')
  // and glass on top of it, except where the ball comes in: a hop off the ramp goes over the bowl
  const { forward } = t
  t.revolve(goal, [[14.7, 17], [15.1, 13], [15.4, 9.6]], 'glass', (d) => dot(d, forward) > -0.35)

  // the ball is lost once it is well below everything up to the next checkpoint
  t.checkpoints.forEach((c, i) => {
    const next = t.checkpoints[i + 1]
    const stretch = t.path.slice(c.path, next ? next.path + 8 : undefined).map((q) => q.p.y)
    c.killY = Math.min(...stretch, next ? next.p.y : goal.y) - (next ? 9 : 5)
  })
  return { track: t, start, bowl, goal }
}
