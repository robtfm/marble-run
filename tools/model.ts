// Builds a triangle soup, one primitive per material, and writes it as a .glb with its textures inside.
import { writeFileSync } from 'fs'
import { add, cross, dot, mad, mul, norm, sub, UP, V, v } from '../src/sim/vec'

export type Paint = {
  color: string
  /** Glow, 0 to 1. The engine draws a glTF's glow at five times its value, so 0.2 is already full brightness. */
  glow?: number
  glowColor?: string
  alpha?: number
  rough?: number
  metal?: number
  /** names of images given to write() */
  baseImage?: string
  glowImage?: string
  /** take the alpha of baseImage */
  cutout?: boolean
}
type UV = [number, number]
type Part = { paint: Paint; positions: number[]; normals: number[]; uvs: number[] }
export const linear = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2)

export class Model {
  private parts = new Map<string, Part>()
  tri(paint: Paint, p: [V, V, V], n: [V, V, V], uv: [UV, UV, UV] = [[0, 0], [0, 0], [0, 0]]) {
    const key = JSON.stringify(paint)
    let part = this.parts.get(key)
    if (!part) this.parts.set(key, (part = { paint, positions: [], normals: [], uvs: [] }))
    // explorers show a glTF's -x as the scene's +x. The mirror swaps the winding, so the corners swap too: with the
    // scene's normal from cross(b - a, c - a), a, b, c mirrored is clockwise and a, c, b counter-clockwise
    for (const i of [0, 2, 1]) {
      part.positions.push(-p[i].x, p[i].y, p[i].z)
      part.normals.push(-n[i].x, n[i].y, n[i].z)
      part.uvs.push(uv[i][0], uv[i][1])
    }
  }
  /** A flat quad, corners in order round it, facing `normal`. */
  quad(paint: Paint, q: [V, V, V, V], normal: V, uv: [UV, UV, UV, UV] = [[0, 1], [1, 1], [1, 0], [0, 0]]) {
    const flip = dot(cross(sub(q[1], q[0]), sub(q[2], q[0])), normal) < 0
    for (const [a, b, c] of flip ? [[0, 2, 1], [0, 3, 2]] : [[0, 1, 2], [0, 2, 3]]) {
      this.tri(paint, [q[a], q[b], q[c]], [normal, normal, normal], [uv[a], uv[b], uv[c]])
    }
  }
  /** An upright box standing on `foot`; `unit` metres of wall to one repeat of the texture. */
  box(sides: Paint, top: Paint, foot: V, size: V, unit = 16, shift = 0) {
    const [x, z] = [size.x / 2, size.z / 2], h = size.y
    for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = v(ax, 0, az), side = v(-az, 0, ax), out = Math.abs(ax) * x + Math.abs(az) * z, half = Math.abs(ax) * z + Math.abs(az) * x
      const at = (s: number, y: number) => add(add(foot, mul(n, out)), add(mul(side, s * half), v(0, y, 0)))
      const w = (2 * half) / unit, t = h / unit
      this.quad(sides, [at(-1, 0), at(1, 0), at(1, h), at(-1, h)], n, [[shift, 0], [shift + w, 0], [shift + w, -t], [shift, -t]])
    }
    const at = (i: number, j: number) => add(foot, v(i * x, h, j * z))
    this.quad(top, [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], UP)
  }
  /** Smooth-shaded grid: `at` returns a point and its normal. */
  grid(nu: number, nv: number, at: (u: number, w: number) => [V, V], paint: Paint | ((u: number, w: number) => Paint)) {
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const corner: UV[] = [[i / nu, j / nv], [(i + 1) / nu, j / nv], [(i + 1) / nu, (j + 1) / nv], [i / nu, (j + 1) / nv]]
      const q = corner.map(([u, w]) => at(u, w))
      const colour = typeof paint === 'function' ? paint((i + 0.5) / nu, (j + 0.5) / nv) : paint
      for (let [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
        const face = cross(sub(q[b][0], q[a][0]), sub(q[c][0], q[a][0]))
        if (dot(face, face) < 1e-14) continue
        if (dot(face, q[a][1]) < 0) [b, c] = [c, b]
        this.tri(colour, [q[a][0], q[b][0], q[c][0]], [q[a][1], q[b][1], q[c][1]], [corner[a], corner[b], corner[c]])
      }
    }
  }
  /** `from`..`to` in turns draws only part of the ring. */
  torus(centre: V, axis: V, radius: number, thick: number, paint: Paint, from = 0, to = 1, segments = 48) {
    const side = norm(Math.abs(axis.y) > 0.9 ? cross(axis, v(1, 0, 0)) : cross(UP, axis)), top = cross(axis, side)
    this.grid(Math.max(2, Math.round(segments * (to - from))), 8, (u, w) => {
      const a = (from + u * (to - from)) * 2 * Math.PI, b = w * 2 * Math.PI
      const out = add(mul(side, Math.cos(a)), mul(top, Math.sin(a)))
      const n = add(mul(out, Math.cos(b)), mul(axis, Math.sin(b)))
      return [mad(mad(centre, out, radius), n, thick), n]
    }, paint)
  }
  sphere(centre: V, radius: number, paint: Paint, nu = 32, nv = 16) {
    this.grid(nu, nv, (u, w) => {
      const a = u * 2 * Math.PI, b = w * Math.PI
      const n = v(Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a))
      return [mad(centre, n, radius), n]
    }, paint)
  }
  /** Two pyramids, base to base. */
  crystal(paint: Paint, centre: V, radius: number, height: number, turn: number) {
    const ring = [0, 1, 2, 3, 4].map((i) => add(centre, v(radius * Math.cos(turn + (i * 2 * Math.PI) / 5), 0, radius * Math.sin(turn + (i * 2 * Math.PI) / 5))))
    for (const tip of [height, -height * 0.7]) ring.forEach((a, i) => {
      let [p, q, r] = [a, ring[(i + 1) % 5], add(centre, v(0, tip, 0))]
      let n = norm(cross(sub(q, p), sub(r, p)))
      if (dot(n, sub(p, centre)) < 0) { [p, q] = [q, p]; n = mul(n, -1) }
      this.tri(paint, [p, q, r], [n, n, n])
    })
  }

  write(path: string, images: Record<string, Buffer> = {}) {
    const parts = [...this.parts.values()]
    const bufferViews: object[] = [], accessors: object[] = [], chunks: Buffer[] = []
    let offset = 0, triangles = 0
    const view = (data: Buffer, target?: number) => {
      const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)])
      bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length, ...(target ? { target } : {}) })
      chunks.push(padded)
      offset += padded.length
      return bufferViews.length - 1
    }
    const push = (data: number[], size: 2 | 3, bounds = false) => {
      const range = (pick: (...n: number[]) => number) => [0, 1, 2].map((k) => {
        let m = data[k]
        for (let i = k; i < data.length; i += 3) m = pick(m, data[i])
        return Math.fround(m)
      })
      accessors.push({
        bufferView: view(Buffer.from(new Float32Array(data).buffer), 34962), componentType: 5126, count: data.length / size,
        type: size === 3 ? 'VEC3' : 'VEC2', ...(bounds ? { min: range(Math.min), max: range(Math.max) } : {})
      })
      return accessors.length - 1
    }
    const used = [...new Set(parts.flatMap(({ paint }) => [paint.baseImage, paint.glowImage]).filter((n): n is string => !!n))]
    const primitives = parts.map(({ paint, positions, normals, uvs }, material) => {
      triangles += positions.length / 9
      const textured = paint.baseImage || paint.glowImage
      return {
        attributes: { POSITION: push(positions, 3, true), NORMAL: push(normals, 3), ...(textured ? { TEXCOORD_0: push(uvs, 2) } : {}) },
        material
      }
    })
    const texture = (name?: string) => (name ? { index: used.indexOf(name) } : undefined)
    const materials = parts.map(({ paint }) => ({
      pbrMetallicRoughness: {
        baseColorFactor: [...linear(paint.color), paint.alpha ?? 1], metallicFactor: paint.metal ?? 0, roughnessFactor: paint.rough ?? 0.5,
        ...(paint.baseImage ? { baseColorTexture: texture(paint.baseImage) } : {})
      },
      ...(paint.glow ? { emissiveFactor: linear(paint.glowColor ?? paint.color).map((c) => Math.min(1, c * paint.glow!)) } : {}),
      ...(paint.glowImage ? { emissiveTexture: texture(paint.glowImage) } : {}),
      ...(paint.alpha !== undefined || paint.cutout ? { alphaMode: 'BLEND' } : {}),
      doubleSided: paint.alpha === undefined || !!paint.cutout
    }))
    const imageViews = used.map((name) => {
      if (!images[name]) throw new Error(`no image ${name}`)
      return { bufferView: view(images[name]), mimeType: 'image/png', name }
    })
    const json = Buffer.from(JSON.stringify({
      asset: { version: '2.0', generator: 'marble-run' }, scene: 0, scenes: [{ nodes: [0] }],
      nodes: [{ mesh: 0, name: 'model' }], meshes: [{ primitives, name: 'model' }], materials, accessors, bufferViews,
      ...(used.length ? {
        images: imageViews, textures: used.map((_, source) => ({ source, sampler: 0 })),
        samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]
      } : {}),
      buffers: [{ byteLength: offset }]
    }))
    const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)])
    const head = (length: number, type: number) => {
      const b = Buffer.alloc(8)
      b.writeUInt32LE(length, 0); b.writeUInt32LE(type, 4)
      return b
    }
    const file = Buffer.alloc(12)
    file.write('glTF', 0); file.writeUInt32LE(2, 4); file.writeUInt32LE(28 + text.length + offset, 8)
    writeFileSync(path, Buffer.concat([file, head(text.length, 0x4e4f534a), text, head(offset, 0x004e4942), ...chunks]))
    console.log(path.padEnd(34), `${triangles} triangles, ${parts.length} materials, ${((28 + text.length + offset) / 1024).toFixed(0)} KB`)
  }
}
