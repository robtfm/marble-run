# Engine workarounds

Code that is here only because of how bevy-explorer behaves today. Each place is marked `WORKAROUND(name)`, so
`grep -rn "WORKAROUND(" src` finds them all. Remove one when its engine change is in the clients people play with, not
only merged, then delete its section here.

## foreign-pose

- **Where:** `src/balls.ts`, `updateOthers`.
- **Problem:** another player's `Transform` holds the last packet. The avatar is drawn gliding between packets, and a scene
  has no direct way to read that pose. Rings rolled from the packets turn in jumps.
- **Workaround:** an `AvatarAttach` anchor with a continuous `RQT_NONE` raycast. The result's `globalOrigin` and `direction`
  are the pose the anchor was drawn with.
- **Closed by:** a way for scenes to read the drawn pose. Open question, nothing in flight:
  [dcl-one#4445](https://github.com/decentraland/dcl-one/issues/4445).
- **To remove:** read the drawn position and yaw from what the engine offers and drop the `Raycast`. The `AvatarAttach`
  anchor stays, it carries the ball.
- **Check:** with two players, watch one roll by: the rings turn evenly and do not twitch when it steers.

## camera-anchor

- **Where:** `src/camera.ts`, `initCamera` and the end of `updateCamera`.
- **Problem:** the engine places a scene camera before it moves the avatar's children, so a camera parented to the player
  hangs from last frame's avatar and is thrown sideways whenever the avatar turns.
- **Workaround:** the camera is not parented; its position is written in scene space.
- **Costs:** when a scene reply is a frame late the ball moves on and the camera does not: jumps of up to about 0.9 m in a
  simulation with 10% late replies, against 0.25 m with a parented camera and the engine fixed.
- **Closed by:** [dcl-one#5495](https://github.com/decentraland/dcl-one/pull/5495) (open).
- **To remove:** give the camera's `Transform` `parent: engine.PlayerEntity`, and write its pose relative to the avatar with
  the avatar's own turn and lean taken out: rotate `eye - feet` and the rotation by `qInv(avatarRotation())`. `cameraPosition()`
  returns the scene-space `eye`, so it needs that kept separately.
- **Check:** tap left and right at speed: the view must not jump sideways.

## position-report

- **Where:** `src/avatar.ts`, `REPORT_STEP` in `followBall`.
- **Problem:** the engine sends a scene the player's position only once it has moved more than 1 cm. Correcting against the
  old report every tick overshoots, and a still avatar bobs about 13 mm for everyone.
- **Workaround:** errors within that 1 cm are left alone.
- **Closed by:** a smaller threshold in `scene_runner/src/lib.rs`. Being worked on, no PR yet (2026-12-23).
- **To remove:** drop `REPORT_STEP` and `real`, and correct the whole error again.
- **Check:** stand still on the start pad, with a second player watching: neither sees the ball bob.
