// Tries to take every coin. A few times a second it simulates a few dozen ways to steer from here and takes the best. It
// plays by the game's rules: coins stay taken after a respawn, and it may go back to the checkpoint (F) to try again.
// tools/run.sh tools/coins.ts [section] [seconds of computer time per section]. Without a section it plays them all,
// several at once.
import { execFile } from 'child_process'
import { buildCourse, outside } from '../src/sim/course'
import { Ball, COIN_REACH } from '../src/sim/ball'
import { TriangleWorld } from '../src/sim/world'
import { dist, len, mul, sub, V, v } from '../src/sim/vec'

const DT = 1 / 60
const THINK = 12 // ticks between decisions
const HORIZON = 84 // ticks looked ahead
const IDEAS = 36
const budget = Number(process.argv[3] ?? 40)

const { track, goal, bowl: plughole } = buildCourse()
const sections = track.checkpoints
const f = (p: V) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`

// a coin belongs to the stretch of track nearest to it
const coins = track.coins.map((p) => {
  let at = 0
  track.path.forEach((q, i) => { if (dist(q.p, p) < dist(track.path[at].p, p)) at = i })
  let section = 0
  sections.forEach((s, i) => { if (s.path <= at) section = i })
  // the ring in the bowl is nearer to the slide that runs underneath
  if (Math.hypot(p.x - plughole.x, p.z - plughole.z) < 12 && p.y > plughole.y - 5) section = sections.findIndex((s) => s.name === 'Plughole')
  return { p, at, section }
})

type Plan = { first: V; then: V; swap: number; jump: number }

function hunt(index: number) {
  const world = new TriangleWorld(track.tris)
  const c = sections[index], next = sections[index + 1]
  const mine = coins.map((_, i) => i).filter((i) => coins[i].section === index)
  const missing = new Set(mine)
  const bowl = c.name === 'Plughole'
  let seed = 101 + index
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
  const wall = performance.now()
  let clock = 0, tries = 0, bestTry = 0, done = false
  const lost = (p: V) => p.y < c.killY || outside(p)
  const arrived = (p: V) => next ? dist(p, next.p) < 8 : Math.hypot(p.x - goal.x, p.z - goal.z) < 12 && p.y < goal.y + 3 && p.y > goal.y
  const along = (p: V, from: number) => {
    let at = from
    for (let i = Math.max(0, from - 12); i < Math.min(track.path.length, from + 26); i++) {
      if (dist(track.path[i].p, p) < dist(track.path[at].p, p)) at = i
    }
    return at
  }

  while (!done && performance.now() - wall < budget * 1000) {
    tries++
    const ball = new Ball(c.p, world, track)
    const taste = random() // how much this attempt hurries
    let at = c.path, plan: Plan | null = null, got = 0, age = 0
    for (let tick = 0; tick < 60 * 45; tick++) {
      if (tick % THINK === 0) {
        const open = [...missing].filter((i) => bowl ? ball.position.y > coins[i].p.y - 5 : coins[i].at >= at - 5)
        // nothing more to get on this attempt: go back for the rest, or on if there is no rest
        if (missing.size > 0 && open.length === 0) break
        const aim = open.length === 0 ? null
          : open.reduce((a, b) => (bowl ? dist(coins[a].p, ball.position) <= dist(coins[b].p, ball.position) : coins[a].at <= coins[b].at) ? a : b)
        const judge = (idea: Plan): number => {
          const ghost: Ball = Object.assign(new Ball(ball.position, world, track), ball, { events: [] })
          let score = 0, near = 1e9, where = at
          const taken = new Set<number>()
          for (let k = 0; k < HORIZON; k++) {
            ghost.advance(DT, clock + (k + 1) * DT, { steer: k < idea.swap ? idea.first : idea.then, jump: k >= idea.jump && k < idea.jump + 6 })
            if (k % 3) continue
            for (const i of missing) {
              if (taken.has(i) || dist(coins[i].p, ghost.position) > COIN_REACH - 0.1) continue
              taken.add(i)
              score += 60 - k * 0.2
            }
            if (aim !== null && !taken.has(aim)) near = Math.min(near, dist(coins[aim].p, ghost.position))
            if (k % 12 === 0) where = along(ghost.position, where)
            if (lost(ghost.position)) return score - 80 + k * 0.2
            if (arrived(ghost.position)) {
              score += missing.size - taken.size > 0 ? -50 : 200 - k
              break
            }
          }
          if (aim === null) return score + (where - at)
          if (taken.has(aim)) return score + 20 + (where - at) * 0.05
          const far = bowl ? 0 : Math.max(0, coins[aim].at - where - 10)
          return score - near - far * 1.5 + (where - at) * taste * 0.6
        }
        const direction = (): V => {
          const a = random() * 2 * Math.PI, r = random() < 0.15 ? 0 : 1
          return v(Math.sin(a) * r, 0, Math.cos(a) * r)
        }
        const ideas: Plan[] = plan ? [{ ...plan, swap: plan.swap - THINK, jump: plan.jump - THINK }] : []
        const ahead = track.path[Math.min(track.path.length - 1, at + 8)].p
        const goals = aim !== null ? [coins[aim].p, ahead] : [ahead]
        for (const g of goals) {
          const d = sub(g, ball.position), l = Math.hypot(d.x, d.z) || 1
          const to = v(d.x / l, 0, d.z / l), back = mul(to, -1)
          ideas.push({ first: to, then: to, swap: 40, jump: 999 }, { first: to, then: back, swap: 30, jump: 999 }, { first: back, then: to, swap: 24, jump: 999 }, { first: to, then: to, swap: 40, jump: Math.floor(random() * 50) })
        }
        while (ideas.length < IDEAS) {
          ideas.push({ first: direction(), then: direction(), swap: 6 + Math.floor(random() * 50), jump: random() < 0.25 ? Math.floor(random() * 60) : 999 })
        }
        let best = -1e9
        for (const idea of ideas) {
          const score = judge(idea)
          if (score > best) { best = score; plan = idea }
        }
        age = 0
      }
      clock += DT
      ball.advance(DT, clock, { steer: age < plan!.swap ? plan!.first : plan!.then, jump: age >= plan!.jump && age < plan!.jump + 6 })
      ball.events.length = 0
      age++
      at = along(ball.position, at)
      for (const i of [...missing]) if (dist(coins[i].p, ball.position) < COIN_REACH) { missing.delete(i); got++ }
      if (lost(ball.position)) break
      if (arrived(ball.position)) {
        // through the checkpoint with coins left behind: there is no way back in the game, so that attempt does not count
        if (missing.size === 0) done = true
        break
      }
      if (performance.now() - wall > budget * 1000) break
    }
    bestTry = Math.max(bestTry, got)
  }
  return { name: c.name, coins: mine.length, taken: mine.length - missing.size, tries, bestTry, seconds: clock, done, left: [...missing].map((i) => `#${i}(${f(coins[i].p)})`) }
}

if (process.argv[2]) {
  const index = Number(process.argv[2])
  console.log(JSON.stringify(hunt(index)))
} else {
  const queue = sections.map((_, i) => i), results: ReturnType<typeof hunt>[] = []
  const worker = async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift()) {
      const n = i
      results[n] = await new Promise((resolve, reject) => execFile(process.execPath, [process.argv[1], String(n), String(budget)], (e, out) => (e ? reject(e) : resolve(JSON.parse(out)))))
    }
  }
  await Promise.all(Array.from({ length: 7 }, worker))
  for (const r of results) console.log(r.name.padEnd(13), `${r.taken}/${r.coins} coins`.padEnd(12), `best attempt ${r.bestTry}`.padEnd(16), `${r.tries} attempts`.padEnd(13), `${r.seconds.toFixed(0)} s`.padEnd(6), r.done ? 'through' : 'NOT through', r.left.join(' '))
  const sum = (pick: (r: (typeof results)[0]) => number) => results.reduce((a, r) => a + pick(r), 0)
  const s = sum((r) => r.seconds)
  console.log(`total ${sum((r) => r.taken)}/${sum((r) => r.coins)} coins, ${sum((r) => r.tries - 1)} retries, ${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')} on the clock`)
}
