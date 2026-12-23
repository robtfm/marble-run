// Looks at the scene in a headless Chrome: node tools/client.mjs <driver.mjs> <out dir> <script> [profile dir] [page]
// driver.mjs is bevy-explorer's local-harness/web-driver; the scene server must be running on port 8000. The script is
// steps joined by commas: "2" taps a key, "W+" and "W-" hold and release one, "500" waits, "@name" takes a picture.
import { mkdirSync, writeFileSync } from 'fs'
const [driverPath, out, script, profile, page = 'https://dcl.dev/play/'] = process.argv.slice(2)
const { launch } = await import(driverPath)
mkdirSync(out, { recursive: true })
const d = await launch({
  url: `${page}?realm=http://localhost:8000&position=0,0&guest=1`, profile, windowSize: [1280, 760],
  args: ['--enable-unsafe-webgpu', '--mute-audio', '--disable-features=LocalNetworkAccessChecks']
})
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const code = (k) => (/^\d$/.test(k) ? `Digit${k}` : k === '_' ? 'Space' : `Key${k}`)
try {
  await d.ready({ timeout: 90000 })
  for (let i = 0; i < 20; i++) {
    try { if (/"inWorld": ?true/.test(String(await d.console('/world_state', { timeout: 8000 })))) break } catch {}
    await wait(700)
  }
  for (const step of script.split(',')) {
    if (step[0] === '@') {
      const s = await d.screenshot()
      writeFileSync(`${out}/${step.slice(1)}.png`, Buffer.isBuffer(s) ? s : Buffer.from(s.data ?? s, 'base64'))
      console.log(step.slice(1), String(await d.console('/player_position')))
    } else if (/^\d\d+$/.test(step)) await wait(Number(step))
    else if (/[+-]$/.test(step)) await d.console(`/press_key ${code(step[0])} --state ${step[1] === '+' ? 'down' : 'up'}`)
    else if (step[0] === '/') console.log(step, String(await d.console(step)).slice(0, 1500))
    else await d.console(`/press_key ${code(step)}`)
  }
} catch (e) { console.log('ERROR', e.message.slice(0, 300)) }
writeFileSync(`${out}/console.txt`, d.consoleMessages().map((m) => m.text).join('\n'))
await d.close()
