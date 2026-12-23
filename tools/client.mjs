// Plays the scene in a headless Chrome: node tools/client.mjs <driver.mjs> <out dir>
// driver.mjs is bevy-explorer's local-harness/web-driver; the scene server must be running on port 8000
import { writeFileSync, mkdirSync } from 'fs'
const [driverPath, out] = process.argv.slice(2)
const { launch } = await import(driverPath)
mkdirSync(out, { recursive: true })
const url = 'https://dcl.dev/play/?realm=http://localhost:8000&position=0,0&guest=1'
const d = await launch({ url, args: ['--enable-unsafe-webgpu', '--mute-audio', '--disable-features=LocalNetworkAccessChecks'], windowSize: [1280, 760] })
const seen = new Set(), log = []
const drain = () => { for (const m of d.consoleMessages()) { const k = JSON.stringify(m); if (!seen.has(k)) { seen.add(k); log.push(m.text ?? k) } } }
const poll = setInterval(drain, 1000)
const shot = async (n) => { try { const s = await d.screenshot(); writeFileSync(`${out}/${n}.png`, Buffer.isBuffer(s) ? s : Buffer.from(s.data ?? s, 'base64')); console.log('shot', n) } catch (e) { console.log('shot failed', e.message) } }
const run = async (line) => { try { console.log('>', line, '=>', String(await d.console(line, { timeout: 15000 })).slice(0, 500)) } catch (e) { console.log('>', line, 'ERR', e.message.slice(0, 200)) } }
try {
  await d.ready({ timeout: 90000 })
  console.log('ready')
  const until = Date.now() + 100000
  while (Date.now() < until) {
    let s = ''
    try { s = String(await d.console('/world_state', { timeout: 8000 })) } catch (e) { s = e.message }
    if (/"?inWorld"?: ?true/.test(s)) { console.log(s.slice(0, 600)); break }
    await new Promise((r) => setTimeout(r, 3000))
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  await wait(2500)
  const where = async () => String(await d.console('/player_position')).replace(/[()]/g, '').split(',').map(Number)
  // hold W for `ms`, sampling the position, with a screenshot at `at`
  const roll = async (name, ms, at) => {
    const from = Date.now(), track = []
    await d.console('/press_key KeyW --state down')
    let pic
    while (Date.now() - from < ms) {
      if (!pic && Date.now() - from > at) pic = shot(name)
      track.push([(Date.now() - from) / 1000, ...(await where())]); await wait(60)
    }
    await d.console('/press_key KeyW --state up'); await pic
    console.log(name, track.filter((_, i) => i % Math.ceil(track.length / 18) === 0).map((s) => s.map((x) => x.toFixed(1)).join(',')).join('  '))
  }
  for (const [n, name, ms, at] of [[1, '3-halfpipe', 7500, 3700], [2, '4-loop', 4200, 2250], [1, '5-jump', 7000, 2300]]) {
    for (let i = 0; i < n; i++) { await run('/press_key Digit2'); await wait(150) }
    await wait(700)
    await roll(name, ms, at)
  }
  await run('/press_key Digit1'); await wait(1200); await shot('9-own-camera')
} catch (e) { console.log('ERROR', e.message); await shot('error') }
clearInterval(poll); drain()
writeFileSync(`${out}/console.txt`, log.join('\n'))
await d.close()
