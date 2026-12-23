// What a run is worth. The scene, the leaderboard's server and the test bot all use this.
export const COIN_SECONDS = 1
export const FALL_SECONDS = 10

export type Result = { clock: number; coins: number; falls: number }

/** The time that counts, in seconds: coins take time off, falls put it on. Never below 0. */
export const finalTime = ({ clock, coins, falls }: Result) => Math.max(0, clock - coins * COIN_SECONDS + falls * FALL_SECONDS)
