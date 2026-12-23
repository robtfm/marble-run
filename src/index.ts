import { engine, InputAction, inputSystem, PointerEventType } from '@dcl/sdk/ecs'
import { buildCourse, outside, START_YAW } from './sim/course'
import { Ball, BallEvent } from './sim/ball'
import { TriangleWorld } from './sim/world'
import { Tilt } from './sim/tilt'
import { add, cross, dist, dot, len, mul, norm, rotate, sub, UP, V, v, yawDir } from './sim/vec'
import { avatarPlaced, followBall, initAvatar, movementTime, placeAvatar } from './avatar'
import { dent, initBalls, updateBall } from './balls'
import * as fx from './fx'
import { initCamera, resetCamera, setChase, steeringYaw, updateCamera, viewTilt } from './camera'
import { initProps, kickBumper, kickGate, resetCoins, takeCoins, updateProps } from './props'
import { initSound, motionSound, play, toggleMusic } from './sound'
import { initUi } from './ui'
import { initBoard, initStartSign, updateBoard } from './board'
import { initLeaderboard, reportFinish, reportStart, serveLeaderboard } from './leaderboard'
import { COIN_SECONDS, FALL_SECONDS, finalTime } from './sim/score'
import { isServer } from '@dcl/sdk/network'
import { flash, run, splash, tickHud } from './run'

const CHECKPOINT_REACH = 8
const GOAL_REACH = 12
const COMBO_TIME = 1.6 // s between coins that still count as one run of them
const COMBO_NOTES = [0, 2, 4, 7, 9, 12, 14, 16, 19] // semitones up, so a run of coins climbs a scale
const UNSUPPORTED_AFTER = 5 // s with no AvatarMovementInfo

const course = buildCourse()
const { track, start, goal } = course
const world = new TriangleWorld(track.tris)
const tilt = new Tilt(track.path, world)
const sections = track.checkpoints
const ball = new Ball(sections[0].p, world, track)
let courseTime = 0
let waited = 0
let boostHeld = false
let combo = 0
let rolling = v(0, 0, 0) // velocity before this tick's impacts
let party = 0 // s of fireworks left
let nextFirework = 0
let shots = 0
let startedAt = 0 // ms

export function main() {
  if (isServer()) {
    void serveLeaderboard(track.coins.length)
    return
  }
  initProps(course)
  initAvatar()
  initBalls()
  initCamera(tilt)
  initSound()
  fx.initFx()
  initUi(sections, track.coins.length)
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
  tilt.reset()
  fx.respawned(p, sections[run.section].hue)
  placeAvatar(p, yaw)
}

/** Back to the checkpoint, at a price once the clock runs. */
function fall() {
  if (run.running) {
    run.falls++
    run.sinceFall = 0
    splash(`+${FALL_SECONDS}s`, '', '#ff4a5e', 1.1)
  }
  flash('#ff2040', 0.7)
  respawn()
}

function restart() {
  run.section = 0
  run.time = 0
  run.running = run.finished = run.practice = false
  run.coins = run.falls = 0
  resetCoins()
  respawn()
  run.result = undefined
  party = 0
  splash('MARBLE RUN', 'the clock starts at the line', '#ff2d95', 4)
}

function goToSection(index: number) {
  if (index <= 0) return restart()
  run.section = Math.min(index, sections.length - 1)
  run.practice = true
  run.finished = false
  respawn()
  announce()
}

const announce = () => {
  const { name, hue } = sections[run.section]
  splash(name.toUpperCase(), `${run.section + 1} of ${sections.length}`, hue)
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
  tickHud(dt)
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
  if (pressed(InputAction.IA_ACTION_6)) toggleMusic()
  if (pressed(InputAction.IA_SECONDARY)) {
    if (run.finished) restart()
    else fall()
  }

  courseTime += time.advance
  updateProps(course, courseTime, dt)
  updateParty(dt)
  if (!avatarPlaced(dt)) {
    updateBall(ball, dt)
    updateCamera(ball, world, dt)
    fx.updateFx(ball, sections[run.section].hue, dt)
    return
  }

  const steer = readSteer()
  // real time, not the simulation's: that one stops while the tab is hidden, and the server times the run too
  if (run.running) run.time = (Date.now() - startedAt) / 1000

  rolling = ball.velocity
  if (time.advance > 0) {
    const view = viewTilt()
    ball.advance(time.advance, courseTime, { steer: rotate(view, steer), up: rotate(view, UP), jump: inputSystem.isPressed(InputAction.IA_JUMP) })
  }
  tilt.update(ball, steer, time.advance)
  followBall(ball, time.advance, time.step, steer, tilt.lean, tilt.loop > 0.6)
  updateBall(ball, time.advance)
  updateCamera(ball, world, time.advance, run.finished && len(steer) === 0)
  fx.updateFx(ball, sections[run.section].hue, time.advance)

  run.speed = len(ball.velocity)
  run.boosting = ball.boosting
  playEvents(ball.events.splice(0))
  motionSound(run.speed, ball.airTime < 0.1, time.advance)
  progress()
}

function playEvents(events: BallEvent[]) {
  if (ball.boosting && !boostHeld) {
    play('boost', 0.7)
    fx.boostStart(ball)
  }
  boostHeld = ball.boosting
  // the simulation takes several steps per tick: one of each kind is enough
  const loudest = new Map<BallEvent['kind'], number>()
  for (const { kind, strength } of events) loudest.set(kind, Math.max(strength, loudest.get(kind) ?? 0))
  // the way the velocity changed is the way the ball was pushed
  const change = sub(ball.velocity, rolling)
  const normal = ball.contact?.normal ?? (len(change) > 1 ? norm(change) : UP)
  loudest.forEach((strength, kind) => {
    play(kind, strength, kind === 'hit' ? 1.25 - 0.5 * strength : 1)
    if (kind === 'hit') {
      fx.impact(ball, normal, strength, sections[run.section].hue)
      dent(normal, 0.25 + 0.75 * strength)
    } else if (kind === 'bounce') {
      fx.bounce(ball)
      dent(UP, 1)
    } else if (kind === 'bumper') {
      fx.bump(ball, normal)
      kickBumper(ball.position)
      dent(normal, 0.8)
    } else if (kind === 'jump') dent(UP, -0.5)
  })
}

/** Fireworks over the goal for a while after it is reached. */
function updateParty(dt: number) {
  if (party <= 0) return
  party -= dt
  if ((nextFirework -= dt) > 0) return
  nextFirework = 0.28 + 0.3 * Math.random()
  fx.firework(add(goal, v((Math.random() - 0.5) * 26, 13 + 9 * Math.random(), (Math.random() - 0.5) * 26)), shots++)
  play('firework', 0.35, 0.8 + 0.5 * Math.random())
}

function progress() {
  for (const at of takeCoins(ball.position)) {
    combo = run.sinceCoin < COMBO_TIME ? combo + 1 : 1
    run.coins++
    run.sinceCoin = 0
    fx.coinTaken(at, combo, COIN_SECONDS)
    play('coin', 0.6, 2 ** (COMBO_NOTES[Math.min(combo, COMBO_NOTES.length) - 1] / 12))
  }
  if (run.finished) {
    // rolled out of the bowl after the finish: back into it, for nothing
    if (ball.position.y < goal.y - 4 || outside(ball.position)) {
      const p = add(goal, v(0, 2, 0))
      ball.place(p)
      placeAvatar(p, steeringYaw())
    }
    return
  }

  if (!run.running && !run.practice && dot(sub(ball.position, start), yawDir(START_YAW)) > 0) {
    run.running = true
    startedAt = Date.now()
    reportStart()
    play('checkpoint', 0.6)
    splash('GO!', '', '#22ff9d', 1)
    flash('#22ff9d', 0.5)
  }

  // two ahead, so that flying over one checkpoint does not strand the run
  for (const next of [run.section + 1, run.section + 2]) {
    if (next < sections.length && dist(ball.position, sections[next].p) < CHECKPOINT_REACH) {
      run.section = next
      announce()
      kickGate(next)
      fx.gatePassed(sections[next].p, sections[next].hue)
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

function finish() {
  run.running = false
  run.finished = true
  play('goal')
  flash('#ffc21a', 0.8)
  party = 14
  if (run.practice) return
  const result = { clock: run.time, coins: run.coins, falls: run.falls }
  const time = finalTime(result)
  if (run.best === undefined || time < run.best) run.best = time
  run.result = { ...result, place: reportFinish(result) ? 'saving...' : 'leaderboard offline, not saved' }
}

/** The server's answer to a finished run. */
function showRank(rank: number, record: boolean) {
  if (!run.result) return
  run.result.place = rank === 0 ? 'not counted: the server timed it differently' : record ? `NEW BEST: number ${rank}` : `your best is still number ${rank}`
}
