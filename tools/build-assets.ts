// Writes assets/models, assets/ui and assets/sounds. The course model comes from the same triangles the scene rolls on, so
// run this after every change to src/sim/course.ts, track.ts or surfaces.ts: npm run assets
// "npm run assets -- models" skips the sounds, which need `lame`.
import { mkdirSync, writeFileSync } from 'fs'
import { buildCourse } from '../src/sim/course'
import { RADIUS } from '../src/sim/ball'
import { Pattern, surface, TILE } from '../src/sim/surfaces'
import { cornerNormals } from '../src/sim/world'
import { cross, mad, norm, sub, UP, V, v } from '../src/sim/vec'
import { buildAudio } from './audio'
import { buildClips } from './poses'
import { linear, Model, Paint } from './model'
import { buildScenery } from './scenery'
import { chevronLights, levelMeter, patternTextures, shockwave, softDot, speedLines, star, vignette } from './textures'

const course = buildCourse()
const { track } = course
mkdirSync('assets/ui', { recursive: true })

/** A section's colour at an even brightness: yellow glares where violet hardly shows. */
const evenGlow = (hue: string, glow: number) => {
  const [r, g, b] = linear(hue)
  return glow * Math.min(1.5, Math.max(0.6, 0.3 / (0.21 * r + 0.72 * g + 0.07 * b)))
}
const dim = (hue: string, share: number) => '#' + [1, 3, 5].map((i) => {
  const c = parseInt(hue.slice(i, i + 2), 16)
  return Math.round(c * share + [16, 20, 42][(i - 1) / 2] * (1 - share)).toString(16).padStart(2, '0')
}).join('')

// ---------------------------------------------------------------- the course
const model = new Model()
const images: Record<string, Buffer> = {}
const normals = cornerNormals(track.tris)
track.tris.forEach((t, i) => {
  const { pattern, hue = t.hue, hidden } = surface(t.surface)
  if (hidden) return
  if (!images[`${pattern}-base`]) {
    const { base, glow } = patternTextures(pattern as Pattern)
    images[`${pattern}-base`] = base
    images[`${pattern}-glow`] = glow
  }
  const paint: Paint = {
    ...(surface(t.surface).clear ? { alpha: 0.2, cutout: true } : {}),
    color: dim(hue, 0.42), baseImage: `${pattern}-base`, glowImage: `${pattern}-glow`, glowColor: hue, glow: evenGlow(hue, 0.17),
    rough: t.surface === 'ice' ? 0.08 : 0.32, metal: 0.15
  }
  model.tri(paint, [t.a, t.b, t.c], normals[i], t.uv.map(([x, y]) => [x / TILE, y / TILE]) as typeof t.uv)
})
for (const { quad: [a, b, c, d], hue } of track.rails) {
  model.quad({ color: dim(hue, 0.5), glow: evenGlow(hue, 0.1), glowColor: hue, rough: 0.4 }, [a, b, c, d], norm(cross(sub(b, a), sub(d, a))))
}
model.write('assets/models/course.glb', images)

// ---------------------------------------------------------------- lights that run: eight models each, shown one at a time
export const PHASES = 8
for (let phase = 0; phase < PHASES; phase++) {
  const rails = new Model()
  for (const { quad, s, hue } of track.rails) {
    if (Math.floor(s / 2.7) % PHASES !== phase) continue
    const [a, b, c, d] = quad, n = norm(cross(sub(b, a), sub(d, a)))
    // a sleeve round the rail, so that it shows from both sides
    for (const lift of [0.025, -0.025]) rails.quad({ color: '#ffffff', glow: evenGlow(hue, 0.24), glowColor: hue }, quad.map((p) => mad(p, n, lift)) as typeof quad, n)
  }
  rails.write(`assets/models/rails${phase}.glb`)

  const boosters = new Model()
  track.tris.forEach((t, i) => {
    if (t.surface !== 'boost') return
    const lift = (p: V, k: number) => mad(p, normals[i][k], 0.05)
    boosters.tri({ color: '#ffcf4d', glow: 0.22, glowColor: '#ffb020', baseImage: 'chevron', cutout: true },
      [lift(t.a, 0), lift(t.b, 1), lift(t.c, 2)], normals[i], t.uv.map(([x, y]) => [x / TILE, y / TILE - phase / PHASES / 2]) as typeof t.uv)
  })
  boosters.write(`assets/models/boosters${phase}.glb`, { chevron: chevronLights() })
}

// ---------------------------------------------------------------- things
// clear shell with a hoop round each axis, so the roll shows and the avatar inside does too
const ball = new Model()
ball.sphere(v(0, 0, 0), RADIUS, { color: '#7fc8ff', alpha: 0.13, rough: 0.03, glow: 0.01, glowColor: '#3fa0ff' }, 48, 24)
for (const [axis, color] of [[v(1, 0, 0), '#ff2d95'], [v(0, 1, 0), '#00e5ff'], [v(0, 0, 1), '#ffb700']] as [V, string][]) {
  ball.torus(v(0, 0, 0), axis, RADIUS - 0.03, 0.04, { color, glow: 0.17 })
}
ball.write('assets/models/ball.glb')

const coin = new Model()
const gold: Paint = { color: '#ffb300', glow: 0.09, metal: 0.7, rough: 0.2 }
coin.torus(v(0, 0, 0), v(0, 0, 1), 0.5, 0.1, { ...gold, glow: 0.2 }, 0, 1, 32)
for (const z of [-0.05, 0.05]) {
  const n = v(0, 0, Math.sign(z))
  coin.grid(24, 1, (u, w) => [v(0.46 * w * Math.cos(u * 2 * Math.PI), 0.46 * w * Math.sin(u * 2 * Math.PI), z), n], gold)
  // a bolt in the middle
  for (const q of [[[0.06, 0.3], [0.16, 0.3], [0.04, 0.02], [-0.14, 0.02]], [[0.1, 0.05], [0.14, 0.05], [-0.1, -0.32], [-0.02, -0.04]]]) {
    coin.quad({ color: '#fff0b0', glow: 0.2 }, q.map(([x, y]) => v(x, y, z * 1.4)) as [V, V, V, V], n)
  }
}
coin.write('assets/models/coin.glb')

// a gate for each checkpoint: a ring, with a broken one outside it that turns
track.checkpoints.forEach(({ hue }, n) => {
  const paint = { color: dim(hue, 0.25), glowColor: hue, glow: evenGlow(hue, 0.15) }
  const gate = new Model()
  gate.torus(v(0, 0, 0), v(0, 0, 1), 8.3, 0.08, paint, 0, 1, 64)
  gate.write(`assets/models/gate${n}.glb`)
  const spinner = new Model()
  for (let i = 0; i < 6; i++) spinner.torus(v(0, 0, 0), v(0, 0, 1), 8.8, 0.13, paint, i / 6, i / 6 + 0.09, 64)
  spinner.write(`assets/models/spinner${n}.glb`)
})
const goalRing = new Model()
goalRing.torus(v(0, 0, 0), UP, 18, 0.16, { color: '#6b4a00', glowColor: '#ffc21a', glow: 0.13 }, 0, 1, 72)
for (let i = 0; i < 12; i++) goalRing.torus(v(0, 0, 0), UP, 19.2, 0.13, { color: '#6b1040', glowColor: '#ff2d95', glow: 0.17 }, i / 12, i / 12 + 0.05, 96)
goalRing.write('assets/models/goalring.glb')

buildScenery(course)
buildClips('assets/animations')

// ---------------------------------------------------------------- pictures for effects and the HUD
for (const [name, data] of Object.entries({
  meter: levelMeter(), dot: softDot(), star: star(), shockwave: shockwave(), vignette: vignette(), speed0: speedLines(1), speed1: speedLines(2), speed2: speedLines(3)
})) writeFileSync(`assets/ui/${name}.png`, data)

if (process.argv[2] !== 'models') buildAudio()
