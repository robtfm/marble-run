// The leaderboard. The scene also runs on a server: it checks each result, keeps every player's best in the scene's
// storage and sends the list to the players. Clients take messages from the server only (the SDK drops the rest).
import { Schemas } from '@dcl/sdk/ecs'
import { registerMessages } from '@dcl/sdk/network'
import { getPlayer } from '@dcl/sdk/players'
import { Storage } from '@dcl/sdk/server'
import { finalTime, Result } from './sim/score'

const KEEP = 100
const SHOWN = 10
// Times are only comparable on the same course and rules: change the number to start a new board.
const KEY = 'leaderboard-1'
const FASTEST = 40 // s; the course is over 1300 m long, so nobody does it quicker
const CLOCK_SLACK = 3 // s between the player's timing and the server's own, for messages on their way

const Entry = Schemas.Map({
  address: Schemas.String, name: Schemas.String, clock: Schemas.Number, coins: Schemas.Int, falls: Schemas.Int
})
export type Entry = Result & { address: string; name: string }
const room = registerMessages({
  hello: Schemas.Map({}),
  start: Schemas.Map({}),
  finish: Schemas.Map({ clock: Schemas.Number, coins: Schemas.Int, falls: Schemas.Int }),
  board: Schemas.Map({ entries: Schemas.Array(Entry) }),
  // rank 0: the result was not accepted
  ranked: Schemas.Map({ rank: Schemas.Int, record: Schemas.Boolean })
})

// ---------------------------------------------------------------- client

export const board = { entries: [] as readonly Entry[], online: false }

export function initLeaderboard(changed: () => void, ranked: (rank: number, record: boolean) => void) {
  room.onMessage('board', ({ entries }) => {
    board.entries = entries
    board.online = true
    changed()
  })
  room.onMessage('ranked', ({ rank, record }) => ranked(rank, record))
  room.onReady((ready) => {
    if (ready) void room.send('hello', {})
    else board.online = false
  })
}
export const reportStart = () => { if (board.online) void room.send('start', {}) }
/** False when there is no server to send the result to. */
export function reportFinish(result: Result): boolean {
  if (board.online) void room.send('finish', result)
  return board.online
}

// ---------------------------------------------------------------- server

export async function serveLeaderboard(totalCoins: number) {
  const started = new Map<string, number>()
  let entries: Entry[] = []
  const loaded = Storage.get<Entry[]>(KEY).then((saved) => {
    entries = saved ?? []
    console.log(`leaderboard: ${entries.length} saved`)
  })
  let saving = Promise.resolve()
  const send = (to?: string[]) => room.send('board', { entries: entries.slice(0, SHOWN) }, to && { to })

  room.onMessage('hello', async (_, context) => {
    if (!context) return
    await loaded
    void send([context.from])
  })
  room.onMessage('start', (_, context) => { if (context) started.set(context.from.toLowerCase(), Date.now()) })
  room.onMessage('finish', async ({ clock, coins, falls }, context) => {
    if (!context) return
    await loaded
    const address = context.from.toLowerCase()
    const begun = started.get(address)
    started.delete(address)
    const result = { clock, coins, falls }
    const elapsed = begun === undefined ? 0 : (Date.now() - begun) / 1000
    const plausible = Number.isFinite(clock) && clock >= FASTEST && Math.abs(clock - elapsed) <= CLOCK_SLACK && coins >= 0 && coins <= totalCoins && falls >= 0
    if (!plausible) {
      console.log(`leaderboard: refused ${address}`, JSON.stringify(result), `server timed ${elapsed.toFixed(1)} s`)
      void room.send('ranked', { rank: 0, record: false }, { to: [context.from] })
      return
    }
    const best = entries.find((e) => e.address === address)
    const record = !best || finalTime(result) < finalTime(best)
    if (record) {
      const name = getPlayer({ userId: address })?.name || `${address.slice(0, 6)}...${address.slice(-4)}`
      entries = [...entries.filter((e) => e !== best), { address, name, ...result }]
        .sort((a, b) => finalTime(a) - finalTime(b)).slice(0, KEEP)
      const saved = entries
      // one write at a time, so an older list never lands on a newer one
      saving = saving.then(async () => {
        if (!(await Storage.set(KEY, saved))) console.error('leaderboard: not saved')
      }).catch((e) => console.error('leaderboard: not saved', e))
      void send()
    }
    console.log(`leaderboard: ${address} ${finalTime(result).toFixed(1)} s`, JSON.stringify(result))
    void room.send('ranked', { rank: entries.findIndex((e) => e.address === address) + 1, record }, { to: [context.from] })
  })
}
