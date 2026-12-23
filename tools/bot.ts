// A simple player: aims at the path ahead with some sloppiness. Shows whether each stretch can be finished, and where
// the ball goes wrong. tools/run.sh tools/bot.ts [runs] [section] [fps] [pace]
// Section "all" plays the course in one go, so each stretch starts at the speed the last one ended with; pace 40 never
// brakes.
import { buildCourse, outside } from '../src/sim/course'
import { Ball, COIN_REACH } from '../src/sim/ball'
import { finalTime } from '../src/sim/score'
import { TriangleWorld } from '../src/sim/world'
import { dist, len, mul, norm, sub, V, v } from '../src/sim/vec'

const [runs, only, fps] = [Number(process.argv[2] ?? 20), process.argv[3], Number(process.argv[4] ?? 60)]
const course = buildCourse()
const { track } = course
const started = performance.now()
const world = new TriangleWorld(track.tris)
console.log(`collision grid built in ${(performance.now() - started).toFixed(0)} ms`)
const rng = (seed: number) => () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
const f = (p: V) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`

const fixedPace = process.argv[5] ? Number(process.argv[5]) : undefined
const whole = only === 'all'
const sections = track.checkpoints
type Tally = { won: number; tries: number; times: number[]; top: number; fails: string[] }
const tally: Tally[] = sections.map(() => ({ won: 0, tries: 0, times: [], top: 0, fails: [] }))
const totals: number[] = []
const scores: { clock: number; coins: number; falls: number }[] = []

function play(seed: number, first: number, last: number) {
  const random = rng(seed * 7919 + 13)
  const pace = fixedPace ?? 12 + 7 * random()
  const ball = new Ball(sections[first].p, world, track)
  let t = random() * 20
  const start = t
  let wobble = v(0, 0, 0)
  let falls = 0
  const coins = new Set(track.coins)
  for (let index = first; index <= last; ) {
    const c = sections[index], next = sections[index + 1], score = tally[index]
    let at = c.path, stuck = 0
    const began = t
    score.tries++
    for (;;) {
      t += 1 / fps
      let best = 1e9
      for (let i = Math.max(0, at - 4); i < Math.min(track.path.length, at + 25); i++) {
        const d = dist(track.path[i].p, ball.position)
        if (d < best) { best = d; at = i }
      }
      const speed = len(ball.velocity)
      const target = at >= track.path.length - 2 ? course.goal : track.path[Math.min(track.path.length - 1, at + Math.round(3 + speed * 0.35))].p
      if (random() < 2 / fps) wobble = v((random() - 0.5) * 0.5, 0, (random() - 0.5) * 0.5)
      // steer the velocity towards the aim, as a player correcting drift does; on walls just keep going
      const to = sub(target, ball.position)
      // even a hasty player slows down for the beam; pace 40 does not
      const aim = c.name === 'Beam' && pace < 40 ? Math.min(pace, 9) : pace
      const want = mul(norm(v(to.x, 0, to.z)), aim)
      const push = v(want.x - ball.velocity.x, 0, want.z - ball.velocity.z)
      const { up, forward } = track.path[at]
      let steer = up.y < 0.7 && Math.abs(forward.y) > 0.3 ? norm(v(forward.x, 0, forward.z)) : mul(push, 1 / Math.max(4, len(push)))
      steer = v(steer.x + wobble.x, 0, steer.z + wobble.z)
      if (len(steer) > 1) steer = norm(steer)
      ball.advance(1 / fps, t, { steer, jump: false })
      ball.events.length = 0
      coins.forEach((p) => { if (dist(p, ball.position) < COIN_REACH) coins.delete(p) })
      score.top = Math.max(score.top, len(ball.velocity))
      stuck = speed < 0.5 ? stuck + 1 / fps : 0
      const reached = next ? dist(ball.position, next.p) < 8
        : Math.hypot(ball.position.x - course.goal.x, ball.position.z - course.goal.z) < 12 && ball.position.y < course.goal.y + 3
      if (reached) {
        score.won++
        score.times.push(t - began)
        index++
        break
      }
      const lost = ball.position.y < c.killY || outside(ball.position)
      if (lost || t - began > 45 || stuck > 6) {
        score.fails.push(`${lost ? 'fell' : 'stuck'}@${at - c.path}(${f(track.path[at].p)})`)
        if (!whole || ++falls > 40) return
        ball.place(c.p)
        break
      }
    }
  }
  totals.push(t - start)
  scores.push({ clock: t - start, coins: track.coins.length - coins.size, falls })
}
for (let run = 0; run < runs; run++) {
  if (whole) play(run, 0, sections.length - 1)
  else sections.forEach((c, i) => { if (!only || c.name.toLowerCase().startsWith(only.toLowerCase())) play(run, i, i) })
}
const mean = (list: number[]) => (list.reduce((a, b) => a + b, 0) / Math.max(1, list.length)).toFixed(1)
sections.forEach((c, i) => {
  const s = tally[i]
  if (s.tries) console.log(c.name.padEnd(13), `${s.won}/${s.tries}`.padEnd(8), `mean ${mean(s.times)} s`, `top ${s.top.toFixed(0)} m/s`, s.fails.slice(0, 4).join(' '))
})
if (whole) console.log(`finished ${totals.length}/${runs} runs, mean ${mean(totals)} s, fastest ${Math.min(...totals).toFixed(1)} s`)
if (whole) {
  const finals = scores.map(finalTime)
  console.log(`mean ${mean(scores.map((s) => s.coins))} coins, ${mean(scores.map((s) => s.falls))} falls; final time mean ${mean(finals)} s, best ${Math.min(...finals).toFixed(1)} s`)
}
