// What each surface does to the ball, and the pattern it is drawn with (tools/textures.ts).
export type Surface = {
  /** share of the steering acceleration that reaches the ball */
  grip: number
  /** rolling drag, 1/s */
  drag: number
  /** m/s² along the track while on it, up to BOOST_SPEED */
  boost?: number
  /** m/s off the surface, whatever speed the ball arrives at */
  launch?: number
  pattern: Pattern
  /** see-through, to the camera as well */
  clear?: boolean
  /** stops the ball, but is not drawn */
  hidden?: boolean
  /** drawn in this colour instead of its section's */
  hue?: string
}
export type Pattern = 'panel' | 'circuit' | 'hex' | 'chevron' | 'crystal' | 'slime' | 'spiral' | 'target' | 'burst' | 'wave' | 'solid'
export const SURFACES = {
  road: { grip: 1, drag: 0.04, pattern: 'panel' },
  start: { grip: 1, drag: 0.04, pattern: 'circuit' },
  line: { grip: 1, drag: 0.04, pattern: 'solid', hue: '#22ff9d' },
  checkpoint: { grip: 1, drag: 0.14, pattern: 'circuit' },
  pipe: { grip: 1, drag: 0.016, pattern: 'hex' },
  loop: { grip: 1, drag: 0.008, pattern: 'hex' },
  bumps: { grip: 1, drag: 0.04, pattern: 'wave' },
  ice: { grip: 0.3, drag: 0, pattern: 'crystal' },
  mud: { grip: 0.7, drag: 1.6, pattern: 'slime', hue: '#7dff2b' },
  boost: { grip: 1, drag: 0, boost: 45, pattern: 'chevron', hue: '#ff9500' },
  bounce: { grip: 1, drag: 0, launch: 17, pattern: 'target', hue: '#ff3df2' },
  bowl: { grip: 1, drag: 0.22, pattern: 'spiral' },
  glass: { grip: 1, drag: 0.04, pattern: 'hex', clear: true },
  field: { grip: 1, drag: 0.04, pattern: 'solid', clear: true, hidden: true },
  goal: { grip: 1, drag: 2, pattern: 'burst', hue: '#ffc21a' }
} satisfies Record<string, Surface>
export type SurfaceName = keyof typeof SURFACES
export const surface = (name: SurfaceName): Surface => SURFACES[name]

/** Metres of track to one repeat of a pattern. */
export const TILE = 5.4
