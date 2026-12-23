import ReactEcs, { Label, ReactEcsRenderer, UiEntity } from '@dcl/sdk/react-ecs'
import { Color4 } from '@dcl/sdk/math'
import { run } from './run'
import { board } from './leaderboard'
import { COIN_SECONDS, FALL_SECONDS, finalTime } from './sim/score'

const PANEL = Color4.create(0.03, 0.06, 0.14, 0.7)
const GOLD = Color4.create(1, 0.8, 0.2, 1)

export const clock = (t: number) => {
  const tenths = Math.floor(t * 10)
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`
}

const Hud = (sections: string[], coins: number) => () => (
  <UiEntity uiTransform={{ width: '100%', height: '100%', positionType: 'absolute', flexDirection: 'column', alignItems: 'center' }}>
    <UiEntity
      uiTransform={{ margin: { top: 16 }, padding: { left: 24, right: 24, top: 6, bottom: 6 }, flexDirection: 'column', alignItems: 'center', borderRadius: 12 }}
      uiBackground={{ color: PANEL }}
    >
      <Label value={run.practice ? 'practice' : clock(run.time)} fontSize={34} color={Color4.White()} uiTransform={{ height: 40 }} />
      <Label
        value={`${run.section + 1}/${sections.length} ${sections[run.section]}    ${run.coins}/${coins} coins    ${Math.round(run.speed * 3.6)} km/h`}
        fontSize={16} color={GOLD} uiTransform={{ height: 22 }}
      />
      {!run.practice && run.coins + run.falls > 0 && (
        <Label
          value={`coins -${run.coins * COIN_SECONDS} s    falls +${run.falls * FALL_SECONDS} s`}
          fontSize={14} color={Color4.White()} uiTransform={{ height: 20 }}
        />
      )}
      {run.best !== undefined && <Label value={`best ${clock(run.best)}`} fontSize={14} color={Color4.White()} uiTransform={{ height: 20 }} />}
    </UiEntity>
    {(run.messageTime > 0 || run.unsupported) && (
      <UiEntity
        uiTransform={{ margin: { top: 90 }, padding: { left: 28, right: 28, top: 10, bottom: 10 }, borderRadius: 12 }}
        uiBackground={{ color: PANEL }}
      >
        <Label
          value={run.unsupported ? 'This Explorer does not let a scene drive the avatar (AvatarMovement),\nso Marble Run cannot be played in it.' : run.message}
          fontSize={26} color={Color4.White()} textAlign="middle-center"
        />
      </UiEntity>
    )}
    {run.finished && board.entries.length > 0 && (
      <UiEntity
        uiTransform={{ margin: { top: 12 }, padding: { left: 28, right: 28, top: 10, bottom: 10 }, borderRadius: 12, flexDirection: 'column' }}
        uiBackground={{ color: PANEL }}
      >
        {board.entries.slice(0, 5).map((e, i) => (
          <Label
            key={e.address} value={`${i + 1}   ${clock(finalTime(e))}   ${e.coins} coins   ${e.falls} falls   ${e.name.slice(0, 18)}`} fontSize={18}
            color={Color4.White()} textAlign="middle-left" uiTransform={{ height: 26 }}
          />
        ))}
      </UiEntity>
    )}
    <UiEntity
      uiTransform={{ positionType: 'absolute', position: { bottom: 16 }, padding: { left: 16, right: 16, top: 4, bottom: 4 }, borderRadius: 8 }}
      uiBackground={{ color: PANEL }}
    >
      <Label
        value="WASD roll   SPACE hop   F back to checkpoint (+10 s)   1 camera   2 next section   3 previous section"
        fontSize={14} color={Color4.White()} uiTransform={{ height: 22 }}
      />
    </UiEntity>
  </UiEntity>
)

export function initUi(sections: string[], coins: number) {
  ReactEcsRenderer.setUiRenderer(Hud(sections, coins))
}
