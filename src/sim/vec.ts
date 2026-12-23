// Plain vector and quaternion maths with no SDK import, so the same code runs in the scene and in the node tools.
export type V = { x: number; y: number; z: number }
export type Q = { x: number; y: number; z: number; w: number }
export const v = (x: number, y: number, z: number): V => ({ x, y, z })
export const UP: V = v(0, 1, 0)
export const add = (a: V, b: V): V => v(a.x + b.x, a.y + b.y, a.z + b.z)
export const sub = (a: V, b: V): V => v(a.x - b.x, a.y - b.y, a.z - b.z)
export const mul = (a: V, s: number): V => v(a.x * s, a.y * s, a.z * s)
/** a + b * s */
export const mad = (a: V, b: V, s: number): V => v(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s)
export const dot = (a: V, b: V) => a.x * b.x + a.y * b.y + a.z * b.z
export const cross = (a: V, b: V): V => v(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x)
export const len = (a: V) => Math.sqrt(dot(a, a))
export const norm = (a: V): V => {
  const l = len(a)
  return l > 1e-9 ? mul(a, 1 / l) : v(0, 0, 0)
}
export const dist = (a: V, b: V) => len(sub(a, b))
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
export const smooth = (t: number) => {
  t = clamp(t, 0, 1)
  return t * t * (3 - 2 * t)
}
export const RAD = Math.PI / 180
/** Horizontal forward for a yaw in radians: 0 faces +z, positive turns towards +x. */
export const yawDir = (yaw: number): V => v(Math.sin(yaw), 0, Math.cos(yaw))
/** Shortest signed angle, radians. */
export const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI))

export const qAxis = (axis: V, angle: number): Q => {
  const s = Math.sin(angle / 2)
  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) }
}
export const qMul = (a: Q, b: Q): Q => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
})
export const qNorm = (q: Q): Q => {
  const l = Math.hypot(q.x, q.y, q.z, q.w)
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l }
}
/** Rotates `q` by the angular velocity `w` (rad/s) over `h` seconds. */
export const qSpin = (q: Q, w: V, h: number): Q => {
  const rate = len(w)
  return rate * h < 1e-6 ? q : qNorm(qMul(qAxis(mul(w, 1 / rate), rate * h), q))
}
export const qInv = (q: Q): Q => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w })
/** The shortest turn that takes unit vector `a` to `b`. */
export const qBetween = (a: V, b: V): Q => {
  const d = dot(a, b)
  if (d < -0.9999999) return qAxis(norm(Math.abs(a.x) < 0.9 ? cross(a, v(1, 0, 0)) : cross(a, UP)), Math.PI)
  const c = cross(a, b)
  return qNorm({ ...c, w: 1 + d })
}
/** The rotation that turns +z to `forward` and +y to `up`, unit vectors square to each other. */
export const qLook = (forward: V, up: V): Q => {
  const q = qBetween(v(0, 0, 1), forward), now = rotate(q, UP)
  return qMul(qAxis(forward, Math.atan2(dot(cross(now, up), forward), dot(now, up))), q)
}
export const LEVEL: Q = { x: 0, y: 0, z: 0, w: 1 }
export const rotate = (q: Q, p: V): V => {
  const { x, y, z } = qMul(qMul(q, { ...p, w: 0 }), qInv(q))
  return v(x, y, z)
}
/** From `a` towards `b` by the share `t`, the short way round. */
export const qSlerp = (a: Q, b: Q, t: number): Q => {
  const d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w, s = d < 0 ? -1 : 1
  const angle = Math.acos(Math.min(1, Math.abs(d)))
  const [i, j] = angle < 1e-4 ? [1 - t, t * s] : [Math.sin((1 - t) * angle) / Math.sin(angle), (Math.sin(t * angle) / Math.sin(angle)) * s]
  return qNorm({ x: a.x * i + b.x * j, y: a.y * i + b.y * j, z: a.z * i + b.z * j, w: a.w * i + b.w * j })
}
