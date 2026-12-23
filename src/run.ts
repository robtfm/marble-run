// The state of a run: where the ball is on the course, the clock and the coins. The HUD reads it, index.ts moves it on.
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
  chase: true,
  /** the client does not run AvatarMovement */
  unsupported: false,
  message: '',
  messageTime: 0
}
export function say(message: string, seconds = 2.5) {
  run.message = message
  run.messageTime = seconds
}
