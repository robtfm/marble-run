// Draws the course to PNG with a small software rasteriser, to look at it without a client.
// tools/run.sh tools/render.ts <out dir>
import { writeFileSync, mkdirSync } from 'fs'
import { PNG } from 'pngjs'
import { buildCourse } from '../src/sim/course'
import { cornerNormals } from '../src/sim/world'
import { surface, TILE } from '../src/sim/surfaces'
import { barEnds, platformAt } from '../src/sim/ball'
import { Tri } from '../src/sim/track'
import { add, cross, dot, len, mad, mul, norm, sub, UP, V, v, yawDir } from '../src/sim/vec'

const out = process.argv[2]
mkdirSync(out, { recursive: true })
const { track, goal } = buildCourse()
const W = 960, H = 600
type Face = { p: V[]; n: V[]; rgb: number[]; glow: number }
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
const faces: Face[] = []
const put = (tris: Tri[]) => {
  const normals = cornerNormals(tris)
  tris.forEach((t, i) => {
    // a plain checkerboard in the section's colour: the textures are not drawn here
    const [x, y] = [0, 1].map((k) => Math.floor(((t.uv[0][k] + t.uv[1][k] + t.uv[2][k]) / 3 / TILE) * 2))
    faces.push({ p: [t.a, t.b, t.c], n: normals[i], rgb: hex(surface(t.surface).hue ?? t.hue).map((c) => ((x + y) & 1 ? c : c * 0.45)), glow: 0 })
  })
}
put(track.tris)
const box = (c: V, r: V, u: V, f: V, rgb: number[]) => {
  for (const [a, b, n] of [[r, u, f], [u, f, r], [f, r, u]]) for (const s of [1, -1]) {
    const o = mad(c, n, s)
    const q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => mad(mad(o, a, i), b, j))
    const nn = Array(3).fill(norm(mul(n, s)))
    faces.push({ p: [q[0], q[1], q[2]], n: nn, rgb, glow: 0 }, { p: [q[0], q[2], q[3]], n: nn, rgb, glow: 0 })
  }
}
for (const c of track.coins) box(c, v(0.4, 0, 0), v(0, 0.4, 0), v(0, 0, 0.4), [255, 200, 0])
for (const b of track.bumpers) box(add(b.p, v(0, b.height / 2, 0)), v(1, 0, 0), v(0, b.height / 2, 0), v(0, 0, 1), [255, 40, 90])
for (const b of track.bars) {
  const [a, e] = barEnds(b, 0), d = norm(sub(e, a))
  box(b.pivot, mul(d, b.length), v(0, 0.35, 0), mul(cross(d, UP), 0.35), [255, 60, 40])
}
for (const p of track.platforms) box(platformAt(p, 0), mul(cross(UP, yawDir(p.yaw)), p.half.x), v(0, p.half.y, 0), mul(yawDir(p.yaw), p.half.z), [40, 220, 160])

const sun = norm(v(0.4, 1, -0.3))
function shot(name: string, eye: V, at: V, fov = 60) {
  const f = norm(sub(at, eye)), r = norm(cross(UP, f)), u = cross(f, r), k = H / 2 / Math.tan((fov * Math.PI) / 360)
  const png = new PNG({ width: W, height: H }), depth = new Float64Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const s = Math.floor(i / W) / H
    png.data.set([120 + 90 * s, 170 + 60 * s, 240, 255], i * 4)
  }
  for (const face of faces) {
    const q = face.p.map((p) => { const d = sub(p, eye); return { x: dot(d, r), y: dot(d, u), z: dot(d, f) } })
    if (q.some((p) => p.z < 0.3)) continue
    const s = q.map((p) => [W / 2 + (p.x / p.z) * k, H / 2 - (p.y / p.z) * k, 1 / p.z])
    const area = (s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1])
    if (Math.abs(area) < 1e-6) continue
    const [x0, x1] = [Math.max(0, Math.floor(Math.min(s[0][0], s[1][0], s[2][0]))), Math.min(W - 1, Math.ceil(Math.max(s[0][0], s[1][0], s[2][0])))]
    const [y0, y1] = [Math.max(0, Math.floor(Math.min(s[0][1], s[1][1], s[2][1]))), Math.min(H - 1, Math.ceil(Math.max(s[0][1], s[1][1], s[2][1])))]
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const b = ((x - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (y - s[0][1])) / area
      const c = ((s[1][0] - s[0][0]) * (y - s[0][1]) - (x - s[0][0]) * (s[1][1] - s[0][1])) / area
      const a = 1 - b - c
      if (a < 0 || b < 0 || c < 0) continue
      const z = a * s[0][2] + b * s[1][2] + c * s[2][2]
      if (z <= depth[y * W + x]) continue
      depth[y * W + x] = z
      let n = norm(add(add(mul(face.n[0], a), mul(face.n[1], b)), mul(face.n[2], c)))
      const view = add(add(mul(f, 1), mul(r, (x - W / 2) / k)), mul(u, (H / 2 - y) / k))
      if (dot(n, view) > 0) n = mul(n, -1)
      const light = face.glow > 1 ? 1 : 0.42 + 0.58 * Math.max(0, dot(n, sun))
      png.data.set(face.rgb.map((c) => Math.min(255, c * light)), (y * W + x) * 4)
    }
  }
  writeFileSync(`${out}/${name}.png`, PNG.sync.write(png))
}
shot('00-overview', v(-70, 190, -60), v(80, 50, 105), 58)
shot('00-overview-back', v(230, 170, 270), v(80, 50, 105), 58)
track.checkpoints.forEach((c, i) => {
  const f = yawDir(c.yaw)
  shot(`${String(i + 1).padStart(2, '0')}-${c.name.toLowerCase().replace(/ /g, '-')}`, add(mad(c.p, f, -8), v(0, 6, 0)), mad(c.p, f, 12))
})
shot('15-goal', add(goal, v(0, 16, 40)), goal)
shot('16-plughole-above', add(track.checkpoints[9].p, v(24, 34, -26)), add(track.checkpoints[9].p, v(0, 8, 0)))
