import { engine, InputAction, inputSystem, PointerEventType } from '@dcl/sdk/ecs'
import { buildCourse, outside, START_YAW } from './sim/course'
import { Ball, BallEvent } from './sim/ball'
import { TriangleWorld } from './sim/world'
import { add, cross, dist, dot, len, mul, sub, UP, V, v, yawDir } from './sim/vec'
import { avatarPlaced, followBall, initAvatar, movementTime, placeAvatar } from './avatar'
import { initBalls, updateBall } from './balls'
import { initCamera, resetCamera, setChase, steeringYaw, updateCamera } from './camera'
import { initProps, resetCoins, takeCoins, updateProps } from './props'
import { initSound, play, rollSound } from './sound'
import { clock, initUi } from './ui'
import { initBoard, initStartSign, updateBoard } from './board'
import { initLeaderboard, reportFinish, reportStart, serveLeaderboard } from './leaderboard'
import { FALL_SECONDS, finalTime } from './sim/score'
import { isServer } from '@dcl/sdk/network'
import { run, say } from './run'

const CHECKPOINT_REACH = 8
const GOAL_REACH = 12
const UNSUPPORTED_AFTER = 5 // s with no AvatarMovementInfo

const course = buildCourse()
const { track, start, goal } = course
const world = new TriangleWorld(track.tris)
const sections = track.checkpoints
const ball = new Ball(sections[0].p, world, track)
let courseTime = 0
let waited = 0
let boostHeld = false
let startedAt = 0 // ms

export function main() {
  if (isServer()) {
    void serveLeaderboard(track.coins.length)
    return
  }
  initProps(course)
  initAvatar()
  initBalls()
  initCamera()
  initSound()
  initUi(sections.map((s) => s.name), track.coins.length)
  initStartSign(start)
  initBoard()
  initLeaderboard(updateBoard, showRank)
  restart()
  engine.addSystem(update)
}

function respawn() {
  const { p, yaw } = sections[run.section]
  ball.place(p)
  resetCamera(yaw)
  placeAvatar(p, yaw)
}

/** Back to the checkpoint, at a price once the clock runs. */
function fall() {
  if (run.running) {
    run.falls++
    if (!run.practice) say(`+${FALL_SECONDS} s`, 1.2)
  }
  respawn()
}

function restart() {
  run.section = 0
  run.time = 0
  run.running = run.finished = run.practice = false
  run.coins = run.falls = 0
  resetCoins()
  respawn()
  say('The clock starts at the line', 4)
}

function goToSection(index: number) {
  if (index <= 0) return restart()
  run.section = Math.min(index, sections.length - 1)
  run.practice = true
  run.finished = false
  respawn()
  say(sections[run.section].name)
}

const pressed = (action: InputAction) => inputSystem.isTriggered(action, PointerEventType.PET_DOWN)

function readSteer(): V {
  const forward = yawDir(steeringYaw())
  const right = cross(UP, forward)
  const axis = (plus: InputAction, minus: InputAction) => Number(inputSystem.isPressed(plus)) - Number(inputSystem.isPressed(minus))
  const steer = add(
    mul(forward, axis(InputAction.IA_FORWARD, InputAction.IA_BACKWARD)),
    mul(right, axis(InputAction.IA_RIGHT, InputAction.IA_LEFT))
  )
  return len(steer) > 1 ? mul(steer, 1 / len(steer)) : steer
}

function update(dt: number) {
  run.messageTime = Math.max(0, run.messageTime - dt)
  const time = movementTime()
  if (!time) {
    waited += dt
    run.unsupported = waited > UNSUPPORTED_AFTER
    return
  }
  run.unsupported = false

  if (pressed(InputAction.IA_ACTION_3)) setChase(!run.chase)
  if (pressed(InputAction.IA_ACTION_4)) goToSection(run.section + 1)
  if (pressed(InputAction.IA_ACTION_5)) goToSection(run.section - 1)
  if (pressed(InputAction.IA_SECONDARY)) {
    if (run.finished) restart()
    else fall()
  }

  courseTime += time.advance
  updateProps(course, courseTime)
  if (!avatarPlaced(dt)) {
    updateBall(ball)
    updateCamera(ball, world, dt)
    return
  }

  const steer = readSteer()
  // real time, not the simulation's: that one stops while the tab is hidden, and the server times the run too
  if (run.running) run.time = (Date.now() - startedAt) / 1000

  const from = ball.position
  if (time.advance > 0) ball.advance(time.advance, courseTime, { steer, jump: inputSystem.isPressed(InputAction.IA_JUMP) })
  followBall(ball, from, time.advance, time.step, steer)
  updateBall(ball)
  updateCamera(ball, world, time.advance)

  run.speed = len(ball.velocity)
  playEvents(ball.events.splice(0))
  rollSound(run.speed, ball.airTime < 0.1, time.advance)
  progress()
}

function playEvents(events: BallEvent[]) {
  if (ball.boosting && !boostHeld) play('boost', 0.7)
  boostHeld = ball.boosting
  // the simulation takes several steps per tick: one sound of each kind is enough
  const loudest = new Map<BallEvent['kind'], number>()
  for (const { kind, strength } of events) loudest.set(kind, Math.max(strength, loudest.get(kind) ?? 0))
  loudest.forEach((strength, kind) => play(kind, strength))
}

function progress() {
  const taken = takeCoins(ball.position)
  if (taken > 0) {
    run.coins += taken
    play('coin', 0.6)
  }
  if (run.finished) return

  if (!run.running && !run.practice && dot(sub(ball.position, start), yawDir(START_YAW)) > 0) {
    run.running = true
    startedAt = Date.now()
    reportStart()
    play('checkpoint', 0.6)
    say('Go!', 1)
  }

  // two ahead, so that flying over one checkpoint does not strand the run
  for (const next of [run.section + 1, run.section + 2]) {
    if (next < sections.length && dist(ball.position, sections[next].p) < CHECKPOINT_REACH) {
      run.section = next
      say(sections[next].name, 1.8)
      play('checkpoint', 0.6)
      break
    }
  }
  const toGoal = sub(ball.position, goal)
  if (run.section === sections.length - 1 && Math.hypot(toGoal.x, toGoal.z) < GOAL_REACH && toGoal.y < 3 && toGoal.y > 0) return finish()
  if (ball.position.y < sections[run.section].killY || outside(ball.position)) {
    play('fall', 0.7)
    fall()
  }
}

let summary = ''

function finish() {
  run.running = false
  run.finished = true
  play('goal')
  if (run.practice) return say('Goal!   F to play from the start', 600)
  const result = { clock: run.time, coins: run.coins, falls: run.falls }
  const time = finalTime(result)
  if (run.best === undefined || time < run.best) run.best = time
  summary = `Goal!  ${clock(time)}\n${clock(run.time)}  - ${run.coins} coins  + ${run.falls} falls x ${FALL_SECONDS} s\n`
  say(summary + (reportFinish(result) ? 'saving...' : 'leaderboard offline, not saved') + '\nF to play again', 600)
}

/** The server's answer to a finished run. */
function showRank(rank: number, record: boolean) {
  if (!run.finished) return
  const place = rank === 0 ? 'not counted: the server timed it differently' : record ? `your new best: number ${rank}` : `your best is still number ${rank}`
  say(`${summary}${place}\nF to play again`, 600)
}
