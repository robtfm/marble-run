// The state of a run: where the ball is on the course, the clock and the coins. The HUD reads it, index.ts moves it on.
import type { Result } from './sim/score'

export type Splash = { title: string; sub: string; hue: string; time: number; length: number }
export const run = {
  /** index of the section the ball respawns in */
  section: 0,
  /** seconds since the start line, before coins and falls count */
  time: 0,
  running: false,
  finished: false,
  /** sections were skipped, so the time does not count */
  practice: false,
  /** best final time since joining */
  best: undefined as number | undefined,
  coins: 0,
  /** falls, and goes back to a checkpoint with F, since the run began */
  falls: 0,
  speed: 0,
  boosting: false,
  chase: true,
  music: true,
  /** the client does not run AvatarMovement */
  unsupported: false,
  /** the big words across the screen */
  splash: undefined as Splash | undefined,
  /** a wash of colour round the edges, fading */
  flash: { hue: '#ffffff', power: 0 },
  /** seconds since a coin or a fall changed the score, for the chips to jump */
  sinceCoin: 9,
  sinceFall: 9,
  /** the last finished run, and what the server said of it */
  result: undefined as (Result & { place: string }) | undefined
}
export function splash(title: string, sub = '', hue = '#00e5ff', length = 1.8) {
  run.splash = { title, sub, hue, time: 0, length }
}
export function flash(hue: string, power: number) {
  if (power >= run.flash.power) run.flash = { hue, power }
}
export function tickHud(dt: number) {
  run.sinceCoin += dt
  run.sinceFall += dt
  run.flash.power *= Math.exp(-3.5 * dt)
  if (run.splash && (run.splash.time += dt) > run.splash.length) run.splash = undefined
}
