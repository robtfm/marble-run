// Draws the textures. Every pattern is one repeat (0..1 both ways) and gives two greys: `base`, how light the surface
// is, and `glow`, how much it shines. The model tints both with a section's colour.
import { PNG } from 'pngjs'
import { Pattern } from '../src/sim/surfaces'

type Shade = { base: number; glow: number }
export const hash = (x: number, y: number, k = 0) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453
  return s - Math.floor(s)
}
const mod = (a: number, n: number) => ((a % n) + n) % n
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
/** 1 on a line `half` wide, with a soft edge and a halo round it: `d` is the distance to its middle. */
const neon = (d: number, half: number, halo = 0.35) => {
  const edge = clamp01((half * 1.6 - Math.abs(d)) / (half * 0.6))
  return Math.max(edge, halo * Math.exp(-Math.abs(d) / (half * 4)))
}
/** Distance to the nearest whole multiple of `step`. */
const grid = (x: number, step: number) => Math.abs(mod(x + step / 2, step) - step / 2)

/** Value noise that repeats every `n` cells. */
const noise = (x: number, y: number, n: number, k = 0) => {
  const [i, j] = [Math.floor(x * n), Math.floor(y * n)], [u, w] = [x * n - i, y * n - j].map((t) => t * t * (3 - 2 * t))
  const h = (a: number, b: number) => hash(mod(a, n), mod(b, n), k)
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - w) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * w
}

const PATTERNS: Record<Pattern, (x: number, y: number) => Shade> = {
  solid: () => ({ base: 0.8, glow: 1 }),
  // two-tone plates with lit seams and rivets
  panel: (x, y) => {
    const [i, j] = [Math.floor(x * 2), Math.floor(y * 2)], light = (i + j) & 1
    const [u, w] = [mod(x, 0.5), mod(y, 0.5)]
    const seam = Math.min(grid(x, 0.5), grid(y, 0.5))
    const inner = Math.abs(Math.max(Math.abs(u - 0.25), Math.abs(w - 0.25)) - 0.19)
    const rivet = Math.hypot(Math.abs(u - 0.25) - 0.15, Math.abs(w - 0.25) - 0.15)
    const scuff = 0.9 + 0.2 * noise(x, y, 24)
    const base = (light ? 0.62 : 0.24) * scuff - 0.12 * clamp01((0.008 - inner) / 0.004)
    return { base, glow: neon(seam, 0.006) + (light ? 0.5 * neon(rivet, 0.007, 0.2) : 0) }
  },
  circuit: (x, y) => {
    const n = 8, [i, j] = [Math.floor(x * n), Math.floor(y * n)], [u, w] = [x * n - i - 0.5, y * n - j - 0.5]
    // each cell links two of its sides, so the traces wander on into the next one
    const turn = hash(i, j) > 0.5 ? 1 : -1
    const d = Math.min(Math.abs(Math.hypot(u - 0.5, w - 0.5 * turn) - 0.5), Math.abs(Math.hypot(u + 0.5, w + 0.5 * turn) - 0.5))
    const pad = hash(i, j, 3) > 0.8 ? neon(Math.max(0, Math.hypot(u, w) - 0.12), 0.03) : 0
    const light = (Math.floor(x * 2) + Math.floor(y * 2)) & 1
    return { base: light ? 0.7 : 0.26, glow: Math.max(neon(d, 0.028, 0.25) * 0.42, pad * 0.7) }
  },
  hex: (x, y) => {
    // 6 across and 6 rows: close enough to regular, and it repeats
    const n = 6, gy = y * n, row = Math.floor(gy)
    let best = 9, second = 9, id = [0, 0]
    for (let r = row - 1; r <= row + 1; r++) for (let q = -1; q <= n; q++) {
      const cx = (q + 0.5 + (mod(r, 2) ? 0.5 : 0)) / n, d = Math.hypot((x - cx) * n, gy - r - 0.5)
      if (d < best) { second = best; best = d; id = [mod(q, n), mod(r, n)] } else if (d < second) second = d
    }
    const edge = (second - best) / 2, h = hash(id[0], id[1], 5)
    return { base: 0.2 + 0.45 * h, glow: neon(edge, 0.035) * 0.8 + (h > 0.86 ? 0.35 * clamp01(edge * 4) : 0) }
  },
  // dark lane for the moving chevrons (chevron texture) to run on
  chevron: (x, y) => {
    const v = mod(y * 4 - Math.abs(mod(x * 2, 1) - 0.5) * 2, 1)
    return { base: v < 0.5 ? 0.3 : 0.15, glow: v < 0.5 ? 0.12 : 0.02 }
  },
  crystal: (x, y) => {
    const n = 5
    let best = 9, second = 9, id = 0
    const [i, j] = [Math.floor(x * n), Math.floor(y * n)]
    for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
      const [p, q] = [mod(a, n), mod(b, n)], d = Math.hypot(x * n - a - hash(p, q, 7), y * n - b - hash(p, q, 8))
      if (d < best) { second = best; best = d; id = hash(p, q, 9) } else if (d < second) second = d
    }
    return { base: 0.5 + 0.4 * id, glow: neon((second - best) / 2, 0.018, 0.5) * 0.7 }
  },
  slime: (x, y) => {
    const n = noise(x, y, 5) * 0.6 + noise(x, y, 11, 2) * 0.4
    return { base: 0.25 + 0.3 * n, glow: Math.max(neon(n - 0.55, 0.02, 0.5) * 0.9, clamp01((n - 0.62) * 5) * 0.6) }
  },
  spiral: (x, y) => {
    const d = mod(x + y, 0.5), light = d < 0.25
    return { base: light ? 0.55 : 0.2, glow: Math.max(neon(grid(x + y, 0.5), 0.012), 0.3 * neon(grid(x - y, 1), 0.008)) }
  },
  target: (x, y) => {
    const r = Math.hypot(x - 0.5, y - 0.5), box = 0.5 - Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5))
    return { base: mod(r * 8, 1) < 0.5 ? 0.6 : 0.25, glow: Math.max(r < 0.47 ? neon(grid(r, 0.125), 0.012) : 0, neon(box - 0.015, 0.012)) }
  },
  burst: (x, y) => {
    const light = (Math.floor(x * 2) + Math.floor(y * 2)) & 1
    return { base: light ? 0.65 : 0.25, glow: Math.max(neon(grid(x, 0.5), 0.01), neon(grid(y, 0.5), 0.01) * 0.6) }
  },
  wave: (x, y) => {
    const d = y + 0.07 * Math.sin(x * 4 * Math.PI)
    return { base: mod(d * 4, 1) < 0.5 ? 0.6 : 0.24, glow: neon(grid(d, 0.25), 0.008) * 0.9 }
  }
}

export function png(width: number, height: number, at: (x: number, y: number) => number[]): Buffer {
  const image = new PNG({ width, height })
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
    const [r, g, b, a = 1] = at((i + 0.5) / width, (j + 0.5) / height)
    image.data.set([r, g, b, a].map((c) => Math.round(clamp01(c) * 255)), (j * width + i) * 4)
  }
  return PNG.sync.write(image)
}

/** Averages 2x2 samples, so thin lines do not crawl. */
function smooth(size: number, pick: (x: number, y: number) => number): Buffer {
  const o = 0.25 / size
  return png(size, size, (x, y) => {
    const v = (pick(x - o, y - o) + pick(x + o, y - o) + pick(x - o, y + o) + pick(x + o, y + o)) / 4
    return [v, v, v]
  })
}

const FLOOR = 0.2 // of the base shows without any light on it, so the track is never lost in the dark
export const patternTextures = (pattern: Pattern) => ({
  base: smooth(512, (x, y) => PATTERNS[pattern](x, y).base),
  glow: smooth(512, (x, y) => { const s = PATTERNS[pattern](x, y); return s.glow + s.base * FLOOR })
})

/** Chevrons on nothing, for the lights that run along the boosters. */
export const chevronLights = () => png(256, 256, (x, y) => {
  const v = mod(y * 2 + Math.abs(mod(x * 2, 1) - 0.5) * 2, 1)
  const a = clamp01((0.17 - Math.abs(v - 0.25)) * 14)
  return [1, 1, 1, a]
})

/** Lit windows, 16 by 16 to a repeat, in a mix of two colours and warm white. */
export const windows = (seed: number, one: number[], two: number[]) => png(512, 512, (x, y) => {
  const n = 16, [i, j] = [Math.floor(x * n), Math.floor(y * n)], [u, w] = [x * n - i, y * n - j]
  const h = hash(i, j, seed), row = hash(0, j, seed + 5) > 0.82
  if (u < 0.18 || u > 0.82 || w < 0.25 || w > 0.8 || (h < 0.62 && !row)) return [0.01, 0.012, 0.03]
  const pick = hash(i, j, seed + 1), power = 0.35 + 0.65 * hash(i, j, seed + 2)
  return (row ? one : pick < 0.5 ? one : pick < 0.8 ? two : [1, 0.75, 0.45]).map((c) => c * power)
})

/** The floor of the city: a grid of lit streets. */
export const streets = () => png(512, 512, (x, y) => {
  const big = Math.max(neon(grid(x, 1), 0.012, 0.5), neon(grid(y, 1), 0.012, 0.5))
  const small = 0.22 * Math.max(neon(grid(x, 0.25), 0.004, 0.2), neon(grid(y, 0.25), 0.004, 0.2))
  return [Math.max(big * 0.95, small * 0.3) + 0.012, small * 0.8 + big * 0.12 + 0.012, Math.max(big * 0.85, small) + 0.04]
})

export const sunset = () => png(16, 256, (_, y) => {
  // top to bottom: yellow, orange, pink, violet
  const stops = [[1, 0.86, 0.2], [1, 0.5, 0.12], [1, 0.12, 0.42], [0.55, 0.05, 0.75]]
  const t = y * 3, i = Math.min(2, Math.floor(t))
  return stops[i].map((c, k) => c + (stops[i + 1][k] - c) * (t - i))
})

// ---------------------------------------------------------------- effects and HUD
/** Lit slots, blue at the bottom through violet to hot pink at the top. */
export const levelMeter = () => png(64, 512, (x, y) => {
  const slot = mod(y * 14, 1), on = slot > 0.16 && slot < 0.84 && x > 0.08 && x < 0.92
  const t = 1 - y, hue = t < 0.5 ? [0.1 + t, 0.75 - 1.1 * t, 1] : [0.6 + 0.8 * (t - 0.5), 0.2 - 0.2 * (t - 0.5), 1 - 1.1 * (t - 0.5)]
  return on ? hue : [0.01, 0.01, 0.03]
})
export const softDot = () => png(64, 64, (x, y) => {
  const r = Math.hypot(x - 0.5, y - 0.5) * 2
  return [1, 1, 1, clamp01(1 - r) ** 2]
})
export const star = () => png(64, 64, (x, y) => {
  const [u, w] = [Math.abs(x - 0.5) * 2, Math.abs(y - 0.5) * 2]
  return [1, 1, 1, clamp01(Math.max(0, 1 - Math.hypot(u, w)) ** 3 + 0.9 * Math.exp(-(u * w) * 180) * clamp01(1 - Math.max(u, w)) ** 1.5)]
})
export const shockwave = () => png(256, 256, (x, y) => {
  const r = Math.hypot(x - 0.5, y - 0.5) * 2
  return [1, 1, 1, r > 1 ? 0 : Math.max(neon(r - 0.88, 0.025, 0.5), 0.25 * clamp01((r - 0.5) / 0.4) * clamp01((0.9 - r) * 20))]
})
/** Streaks from the middle of the screen outwards, clear in the centre. */
export const speedLines = (seed: number) => png(640, 360, (x, y) => {
  const [u, w] = [(x - 0.5) * 2, (y - 0.5) * 2], r = Math.hypot(u, w), a = (Math.atan2(w, u) / Math.PI + 1) * 90
  const k = Math.floor(a), h = hash(k, seed), from = 0.72 + 0.5 * hash(k, seed, 1)
  const wedge = clamp01(1 - Math.abs(a - k - 0.5) * 2 * (1.2 + 1.5 / Math.max(0.2, r)))
  return [1, 1, 1, h < 0.55 ? 0 : wedge * clamp01((r - from) * 2.5) * (0.4 + 0.6 * h)]
})
export const vignette = () => png(320, 180, (x, y) => {
  const r = Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5)) * 2, c = Math.hypot(x - 0.5, y - 0.5) * 1.42
  return [1, 1, 1, clamp01((Math.max(r * 0.92, c) - 0.62) / 0.38) ** 2]
})
