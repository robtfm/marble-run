// What each surface does to the ball, and the two colours of its checkerboard.
export type Surface = {
  /** share of the steering acceleration that reaches the ball */
  grip: number
  /** rolling drag, 1/s */
  drag: number
  /** m/s² along the track while on it, up to BOOST_SPEED */
  boost?: number
  /** m/s off the surface, whatever speed the ball arrives at */
  launch?: number
  colors: [string, string]
  glow?: number
}
export const SURFACES = {
  road: { grip: 1, drag: 0.04, colors: ['#3d7bff', '#eaf2ff'] },
  start: { grip: 1, drag: 0.04, colors: ['#ffffff', '#30343f'] },
  line: { grip: 1, drag: 0.04, colors: ['#22ff9d', '#22ff9d'], glow: 1 },
  checkpoint: { grip: 1, drag: 0.14, colors: ['#22c98b', '#d6fff0'] },
  pipe: { grip: 1, drag: 0.016, colors: ['#8b4dff', '#e6d9ff'] },
  loop: { grip: 1, drag: 0.008, colors: ['#ff4d8d', '#ffe0ec'] },
  bumps: { grip: 1, drag: 0.04, colors: ['#ff9a3d', '#fff0df'] },
  ice: { grip: 0.3, drag: 0, colors: ['#a5ecff', '#f4fdff'] },
  mud: { grip: 0.7, drag: 1.6, colors: ['#6b4a2f', '#7f5a3a'] },
  boost: { grip: 1, drag: 0, boost: 45, colors: ['#ffe600', '#ff7a00'], glow: 1.6 },
  bounce: { grip: 1, drag: 0, launch: 17, colors: ['#ff3df2', '#ffd1fb'], glow: 0.5 },
  bowl: { grip: 1, drag: 0.22, colors: ['#1fb6c9', '#d8fbff'] },
  goal: { grip: 1, drag: 0.9, colors: ['#ffc82e', '#fff6d9'] },
  rail: { grip: 0, drag: 0, colors: ['#ffffff', '#ffffff'], glow: 1.2 }
} satisfies Record<string, Surface>
export type SurfaceName = keyof typeof SURFACES
export const surface = (name: SurfaceName): Surface => SURFACES[name]
