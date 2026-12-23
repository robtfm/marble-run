import { AssetLoad, AudioSource, engine, Entity, Transform } from '@dcl/sdk/ecs'
import { clamp } from './sim/vec'
import { run } from './run'

const NAMES = ['boost', 'bounce', 'bumper', 'hit', 'jump', 'coin', 'checkpoint', 'fall', 'goal', 'firework'] as const
type Name = (typeof NAMES)[number]
const VOICES = 3 // of each sound, so that a coin does not cut off the one before it
const MUSIC_VOLUME = 0.32
const LOOPS = { roll: 'assets/sounds/roll.wav', wind: 'assets/sounds/wind.wav', music: 'assets/sounds/music.wav' }
const url = (name: Name) => `assets/sounds/${name}.mp3`
const players = {} as Record<Name, Entity[]>
const loops = {} as Record<keyof typeof LOOPS, Entity>
let rollVolume = 0
let windVolume = 0

export function initSound() {
  AssetLoad.create(engine.addEntity(), { assets: [...NAMES.map(url), ...Object.values(LOOPS)] })
  const speaker = () => {
    const entity = engine.addEntity()
    Transform.create(entity, { parent: engine.PlayerEntity })
    return entity
  }
  for (const name of NAMES) players[name] = Array.from({ length: VOICES }, speaker)
  for (const name of Object.keys(LOOPS) as (keyof typeof LOOPS)[]) {
    loops[name] = speaker()
    AudioSource.create(loops[name], { audioClipUrl: LOOPS[name], playing: true, loop: true, volume: name === 'music' ? MUSIC_VOLUME : 0, global: true })
  }
}

export function play(name: Name, volume = 1, pitch = 1) {
  const voice = players[name].shift()!
  players[name].push(voice)
  AudioSource.createOrReplace(voice, { audioClipUrl: url(name), playing: true, loop: false, volume, pitch, currentTime: 0, global: true })
}

export function toggleMusic() {
  run.music = !run.music
  AudioSource.getMutable(loops.music).volume = run.music ? MUSIC_VOLUME : 0
}

/** Changes a loop only when it can be heard, not every tick. currentTime stays unset, so it plays on where it is. */
function tune(entity: Entity, volume: number, pitch: number) {
  const now = AudioSource.get(entity)
  if (Math.abs((now.volume ?? 0) - volume) < 0.01 && Math.abs((now.pitch ?? 1) - pitch) < 0.02) return
  const source = AudioSource.getMutable(entity)
  source.volume = volume
  source.pitch = pitch
}

export function motionSound(speed: number, touching: boolean, dt: number) {
  const target = touching ? clamp(speed / 25, 0, 1) * 0.7 : 0
  // fades out slowly enough to carry over a hop, so bumps do not chop it up
  rollVolume += (target - rollVolume) * (1 - Math.exp(-(target > rollVolume ? 14 : 4) * dt))
  tune(loops.roll, rollVolume, 0.7 + clamp(speed / 30, 0, 1) * 0.8)
  windVolume += (clamp((speed - 10) / 26, 0, 1) ** 1.3 * 0.75 - windVolume) * (1 - Math.exp(-5 * dt))
  tune(loops.wind, windVolume, 0.8 + clamp(speed / 36, 0, 1) * 0.7)
}
