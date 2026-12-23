# Marble Run

A Monkey Ball / Marble Madness course for Decentraland: 14 sections, 71 coins, about two minutes a run.
The clock starts when the ball crosses the start line. Each coin takes 1 s off the time, each fall or trip back to a checkpoint adds 10 s.

It needs an Explorer that lets a scene write `AvatarMovement` (bevy-explorer, web or desktop). Others get a message.

## Run

    npm run build && npm run start -- --no-client --port 8000

then open <https://decentraland.org/play/?realm=http://localhost:8000&position=0,0>. It also runs on dcl.dev/play, but
without the leaderboard: that client cannot join a local scene's room.

WASD roll, Space hop, F back to checkpoint, 1 chase camera / own camera, 2 and 3 next and previous section (practice),
4 music.

## How it works

- `src/sim/` has no SDK import. `ball.ts` turns the keys into acceleration and rolls the ball on the track's triangles
  (`world.ts`), 240 steps a second. Most feel settings are the constants at the top of `ball.ts`.
- `src/avatar.ts` sends the velocity that keeps the avatar in the ball. The course has no engine colliders.
- `src/sim/course.ts` is the course, piece by piece; `surfaces.ts` is what each surface does.
- `npm run assets` draws everything: the course model comes from that same course, so run it after changing the track or its
  colours. `npm run assets -- models` skips the sounds and the music, which need `lame`.
  - `tools/textures.ts` draws the patterns, `tools/scenery.ts` the city (it keeps clear of the track by itself),
    `tools/audio.ts` the sounds and the music.
  - `tools/poses.ts` makes the clips of the avatar curled up, bracing and balancing, on the skeleton in `Idle.glb`.
  - The engine draws a glTF's glow at five times its value, so keep `glow` near 0.2.
- `src/fx.ts` has the effects, `src/camera.ts` the field of view and the shake,
  `src/sim/tilt.ts` how the view goes round the loop and leans into the bends (`LOOP` and `BANK` there soften it), `src/props.ts` the moving scenery,
  `src/ui.tsx` the HUD.

`WORKAROUNDS.md` lists the code that is here only until an engine fix lands.

## Leaderboard

The scene also runs on a server (`authoritativeMultiplayer` in `scene.json`), which `start` runs too. `src/leaderboard.ts`
is both sides. The player's scene reports the start and the finish; the server times the run itself, refuses a time more
than 3 s from its own, works out the final time and keeps each player's best. It cannot check the coins and the falls.
Change `KEY` there to start a new board, for example after changing the course.

The SDK is pinned to a build of `experimental-bevy-auth-server`: it has both the server and `AvatarMovement`.

## Check a change to the course

    npm run bot -- 25 all          # plays the whole course 25 times and lists where it falls
    npm run bot -- 25 all 60 40    # the same at 60 fps, never braking
    npm run coins                  # tries to take every coin, about a minute
    tools/run.sh tools/plan.ts     # bounds, and stretches that pass too close
    tools/run.sh tools/render.ts .tools/shots   # plain pictures of it, without a client
