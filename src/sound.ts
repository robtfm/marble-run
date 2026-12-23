import { AssetLoad, AudioSource, engine, Entity, Transform } from '@dcl/sdk/ecs'
import { clamp } from './sim/vec'

const NAMES = ['boost', 'bounce', 'bumper', 'hit', 'jump', 'coin', 'checkpoint', 'fall', 'goal'] as const
type Name = (typeof NAMES)[number]
const VOICES = 3 // of each sound, so that a coin does not cut off the one before it
const ROLL = 'assets/sounds/roll.wav'
const url = (name: Name) => `assets/sounds/${name}.mp3`
const players = {} as Record<Name, Entity[]>
let roll: Entity
let rollVolume = 0

export function initSound() {
  AssetLoad.create(engine.addEntity(), { assets: [...NAMES.map(url), ROLL] })
  for (const name of NAMES) {
    players[name] = Array.from({ length: VOICES }, () => {
      const voice = engine.addEntity()
      Transform.create(voice, { parent: engine.PlayerEntity })
      return voice
    })
  }
  roll = engine.addEntity()
  Transform.create(roll, { parent: engine.PlayerEntity })
  AudioSource.create(roll, { audioClipUrl: ROLL, playing: true, loop: true, volume: 0, global: true })
}

export function play(name: Name, volume = 1) {
  const voice = players[name].shift()!
  players[name].push(voice)
  AudioSource.createOrReplace(voice, { audioClipUrl: url(name), playing: true, loop: false, volume, currentTime: 0, global: true })
}

export function rollSound(speed: number, touching: boolean, dt: number) {
  const target = touching ? clamp(speed / 25, 0, 1) * 0.7 : 0
  // fades out slowly enough to carry over a hop, so bumps do not chop it up
  rollVolume += (target - rollVolume) * (1 - Math.exp(-(target > rollVolume ? 14 : 4) * dt))
  const pitch = 0.7 + clamp(speed / 30, 0, 1) * 0.8
  const now = AudioSource.get(roll)
  // only on an audible change, not every tick
  if (Math.abs((now.volume ?? 0) - rollVolume) < 0.01 && Math.abs((now.pitch ?? 1) - pitch) < 0.02) return
  // currentTime stays unset, so the loop plays on where it is
  const source = AudioSource.getMutable(roll)
  source.volume = rollVolume
  source.pitch = pitch
}
