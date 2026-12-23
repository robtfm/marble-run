import ReactEcs, { Label, ReactEcsRenderer, UiEntity, UiTransformProps } from '@dcl/sdk/react-ecs'
import { Color3, Color4 } from '@dcl/sdk/math'
import { run } from './run'
import { board } from './leaderboard'
import { COIN_SECONDS, FALL_SECONDS, finalTime } from './sim/score'
import { clamp } from './sim/vec'

export type Section = { name: string; hue: string }
const hex = (hue: string, a = 1) => { const c = Color3.fromHexString(hue); return Color4.create(c.r, c.g, c.b, a) }
const INK = Color4.create(0.02, 0.025, 0.08, 0.78)
const WHITE = Color4.create(0.92, 0.95, 1, 1)
const FAINT = Color4.create(0.6, 0.68, 0.9, 0.85)
const CYAN = '#00e5ff', PINK = '#ff2d95', GOLD = '#ffd23d', RED = '#ff4a5e'

export const clock = (t: number) => {
  const tenths = Math.floor(t * 10)
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`
}

/** A dark panel with a neon edge. */
const Panel = (props: { hue: string; transform: UiTransformProps; children?: ReactEcs.JSX.ReactNode; key?: string }) => (
  <UiEntity
    uiTransform={{ borderRadius: 14, borderWidth: 2, borderColor: hex(props.hue, 0.75), flexDirection: 'column', alignItems: 'center', ...props.transform }}
    uiBackground={{ color: INK }}
  >
    {props.children}
  </UiEntity>
)
const Text = (props: { value: string; size: number; color?: Color4; width?: number; align?: 'middle-left' | 'middle-center' | 'middle-right'; mono?: boolean; key?: string }) => (
  <Label
    value={props.value} fontSize={props.size} color={props.color ?? WHITE} textAlign={props.align ?? 'middle-center'} font={props.mono ? 'monospace' : 'sans-serif'}
    uiTransform={{ height: Math.round(props.size * 1.3), ...(props.width ? { width: props.width } : {}) }}
  />
)

// ---------------------------------------------------------------- the whole screen: speed lines and flashes
let frame = 0
const Overlay = () => {
  frame++
  const rush = clamp((run.speed - 21) / 15, 0, 1) * (run.chase ? 1 : 0.6)
  const { hue, power } = run.flash
  const full: UiTransformProps = { positionType: 'absolute', position: { top: 0, left: 0 }, width: '100%', height: '100%' }
  return (
    <UiEntity uiTransform={full}>
      {/* the edges are always a little darker, and take the colour of a flash */}
      <UiEntity uiTransform={full} uiBackground={{ textureMode: 'stretch', texture: { src: 'assets/ui/vignette.png' }, color: power > 0.02 ? hex(hue, Math.min(0.8, power)) : Color4.create(0.01, 0, 0.05, 0.55) }} />
      <UiEntity uiTransform={{ ...full, display: rush > 0.03 ? 'flex' : 'none' }} uiBackground={{ textureMode: 'stretch', texture: { src: `assets/ui/speed${(frame >> 2) % 3}.png` }, color: Color4.create(0.8, 0.93, 1, rush * 0.42) }} />
    </UiEntity>
  )
}

// ---------------------------------------------------------------- top: clock, score, progress
const Chip = (props: { value: string; hue: string; since: number; key?: string }) => {
  const jump = clamp(1 - props.since / 0.3, 0, 1)
  return (
    <UiEntity
      uiTransform={{ height: 28, padding: { left: 12, right: 12 }, margin: { left: 5, right: 5 }, borderRadius: 14, borderWidth: 1 + jump, borderColor: hex(props.hue, 0.5 + 0.5 * jump), alignItems: 'center', justifyContent: 'center' }}
      uiBackground={{ color: hex(props.hue, 0.1 + 0.45 * jump) }}
    >
      <Text value={props.value} size={Math.round(15 + 4 * jump)} color={hex(props.hue)} />
    </UiEntity>
  )
}
const Top = (sections: Section[], coins: number) => {
  const here = sections[run.section]
  return (
    <Panel hue={here.hue} transform={{ margin: { top: 14 }, padding: { left: 22, right: 22, top: 4, bottom: 10 } }}>
      <Text value={run.practice ? 'PRACTICE' : clock(run.time)} size={run.practice ? 34 : 44} mono color={run.running || run.practice ? WHITE : FAINT} width={260} />
      <UiEntity uiTransform={{ flexDirection: 'row', margin: { top: 2, bottom: 8 } }}>
        <Chip value={`${run.coins}/${coins} coins  -${run.coins * COIN_SECONDS}s`} hue={GOLD} since={run.sinceCoin} />
        <Chip value={`${run.falls} falls  +${run.falls * FALL_SECONDS}s`} hue={run.falls ? RED : '#8fa3cc'} since={run.sinceFall} />
      </UiEntity>
      <UiEntity uiTransform={{ flexDirection: 'row' }}>
        {sections.map((s, i) => (
          <UiEntity
            key={s.name}
            uiTransform={{ width: i === run.section ? 30 : 16, height: 6, margin: { left: 2, right: 2 }, borderRadius: 3 }}
            uiBackground={{ color: i <= run.section ? hex(s.hue, i === run.section ? 1 : 0.6) : Color4.create(1, 1, 1, 0.12) }}
          />
        ))}
      </UiEntity>
      <Text value={`${run.section + 1}  ${here.name.toUpperCase()}`} size={14} color={hex(here.hue)} />
    </Panel>
  )
}

// ---------------------------------------------------------------- bottom right: speed
const NOTCHES = 18
const Speed = () => {
  const kmh = Math.round(run.speed * 3.6), lit = Math.round(clamp(run.speed / 38, 0, 1) * NOTCHES)
  const hue = run.boosting ? '#ff9500' : CYAN
  return (
    <Panel hue={hue} transform={{ positionType: 'absolute', position: { right: 20, bottom: 52 }, padding: { left: 14, right: 14, top: 4, bottom: 10 } }}>
      <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'flex-end' }}>
        <Text value={String(kmh)} size={42} mono width={100} align="middle-right" color={run.boosting ? hex('#ffb84d') : WHITE} />
        <Text value="km/h" size={15} color={FAINT} width={48} />
      </UiEntity>
      <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'flex-end', height: 24 }}>
        {Array.from({ length: NOTCHES }, (_, i) => (
          <UiEntity
            key={String(i)} uiTransform={{ width: 6, height: 7 + i, margin: { right: 2 }, borderRadius: 2 }}
            uiBackground={{ color: i < lit ? hex(i < 9 ? CYAN : i < 14 ? '#b45cff' : PINK) : Color4.create(1, 1, 1, 0.1) }}
          />
        ))}
      </UiEntity>
    </Panel>
  )
}

// ---------------------------------------------------------------- middle: big words
const Splash = () => {
  const s = run.splash!
  const come = clamp(s.time / 0.14, 0, 1), go = clamp((s.length - s.time) / 0.35, 0, 1), a = come * go
  const wide = 420 * come * (0.4 + 0.6 * go)
  const bar = <UiEntity uiTransform={{ width: Math.round(wide), height: 3, borderRadius: 2 }} uiBackground={{ color: hex(s.hue, a) }} />
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: '27%' }, width: '100%', flexDirection: 'column', alignItems: 'center' }}>
      <UiEntity uiTransform={{ flexDirection: 'column', alignItems: 'center', padding: { left: 40, right: 40 } }} uiBackground={{ color: Color4.create(0.02, 0.02, 0.08, 0.55 * a) }}>
        {bar}
        <Text value={s.title} size={Math.round(54 + 26 * (1 - come))} color={hex(s.hue, a)} />
        {s.sub !== '' && <Text value={s.sub} size={20} color={Color4.create(1, 1, 1, 0.9 * a)} />}
        {bar}
      </UiEntity>
    </UiEntity>
  )
}

// ---------------------------------------------------------------- the end
const Row = (props: { name: string; value: string; color?: Color4; size?: number; key?: string }) => (
  <UiEntity uiTransform={{ flexDirection: 'row', justifyContent: 'space-between', width: 330 }}>
    <Text value={props.name} size={props.size ?? 18} color={FAINT} align="middle-left" width={190} />
    <Text value={props.value} size={props.size ?? 18} color={props.color} align="middle-right" width={140} mono />
  </UiEntity>
)
const Rule = () => <UiEntity uiTransform={{ width: 330, height: 1, margin: { top: 8, bottom: 8 } }} uiBackground={{ color: hex(CYAN, 0.4) }} />
const Results = () => {
  const r = run.result
  return (
    <UiEntity uiTransform={{ positionType: 'absolute', position: { top: 120, right: 24 } }}>
      <Panel hue={GOLD} transform={{ padding: { left: 30, right: 30, top: 14, bottom: 14 } }}>
        <Text value="GOAL!" size={46} color={hex(GOLD)} />
        {r ? (
          <UiEntity uiTransform={{ flexDirection: 'column', alignItems: 'center' }}>
            <Row name="clock" value={clock(r.clock)} />
            <Row name={`${r.coins} coins`} value={`-${r.coins * COIN_SECONDS}.0`} color={hex(GOLD)} />
            <Row name={`${r.falls} falls`} value={`+${r.falls * FALL_SECONDS}.0`} color={hex(r.falls ? RED : '#22ff9d')} />
            <Rule />
            <Row name="FINAL" value={clock(finalTime(r))} color={hex(CYAN)} size={30} />
            <Text value={r.place} size={16} color={hex(PINK)} />
          </UiEntity>
        ) : <Text value="practice run" size={18} color={FAINT} />}
        {board.entries.length > 0 && <Rule />}
        {board.entries.slice(0, 5).map((e, i) => (
          <UiEntity key={e.address} uiTransform={{ flexDirection: 'row', width: 330 }}>
            <Text value={String(i + 1)} size={16} color={hex(i ? CYAN : GOLD)} width={24} align="middle-left" />
            <Text value={e.name.slice(0, 15)} size={16} width={138} align="middle-left" />
            <Text value={`${e.coins}c ${e.falls}f`} size={14} color={FAINT} width={72} align="middle-right" />
            <Text value={clock(finalTime(e))} size={16} width={96} align="middle-right" mono />
          </UiEntity>
        ))}
        <Rule />
        <Text value={run.practice ? 'F  play from the start' : 'F  play again'} size={18} color={WHITE} />
      </Panel>
    </UiEntity>
  )
}

// ---------------------------------------------------------------- keys, until the run is under way
const Key = (props: { name: string; what: string; key?: string }) => (
  <UiEntity uiTransform={{ flexDirection: 'row', alignItems: 'center', margin: { left: 7, right: 7 } }}>
    <UiEntity uiTransform={{ height: 24, padding: { left: 8, right: 8 }, borderRadius: 6, borderWidth: 1, borderColor: hex(CYAN, 0.7), alignItems: 'center', justifyContent: 'center', margin: { right: 6 } }} uiBackground={{ color: hex(CYAN, 0.12) }}>
      <Text value={props.name} size={13} color={hex(CYAN)} />
    </UiEntity>
    <Text value={props.what} size={14} color={WHITE} />
  </UiEntity>
)
const KEYS: [string, string][] = [['WASD', 'roll'], ['SPACE', 'hop'], ['F', `checkpoint +${FALL_SECONDS}s`], ['1', 'camera'], ['2 / 3', 'skip'], ['4', 'music']]
const Keys = () => (
  <UiEntity uiTransform={{ positionType: 'absolute', position: { bottom: 14 }, width: '100%', justifyContent: 'center' }}>
    <UiEntity uiTransform={{ flexDirection: 'row', padding: { left: 10, right: 10, top: 6, bottom: 6 }, borderRadius: 10 }} uiBackground={{ color: INK }}>
      {KEYS.map(([name, what]) => <Key key={name} name={name} what={what} />)}
    </UiEntity>
  </UiEntity>
)

const Hud = (sections: Section[], coins: number) => () => (
  <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', flexDirection: 'column', alignItems: 'center' }}>
    <Overlay />
    {Top(sections, coins)}
    <Speed />
    {run.splash && !run.finished && <Splash />}
    {run.finished && <Results />}
    {(run.practice || run.finished || run.time < 7) && <Keys />}
    {run.unsupported && (
      <Panel hue={RED} transform={{ margin: { top: 120 }, padding: 24 }}>
        <Text value="This Explorer does not let a scene drive the avatar (AvatarMovement)," size={20} />
        <Text value="so Marble Run cannot be played in it." size={20} />
      </Panel>
    )}
  </UiEntity>
)

export function initUi(sections: Section[], coins: number) {
  ReactEcsRenderer.setUiRenderer(Hud(sections, coins))
}
