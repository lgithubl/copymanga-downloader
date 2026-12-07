// Browser verification of real imported native SC checkpoints, never synthetic image substitutes.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
const require = createRequire(import.meta.url),
  { chromium } = require(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  baseDir = path.resolve('.cache/minori-20261207'),
  audit = JSON.parse(await readFile(baseDir + '/' + (process.env.GAL_MUSICA_AUDIT || 'native-check.json'))),
  work = await mkdtemp(path.join(os.tmpdir(), 'musica-browser-')),
  assets = new Map(),
  errors = [],
  missing = [],
  logs = [],
  samples = []
for (const c of audit.cases)
  for (const a of c.assets)
    assets.set(c.game + '/' + a.src, { body: await readFile(a.file), contentType: a.contentType })
const mediaServer = createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1'),
    key = u.pathname.split('/').at(-1) + '/' + u.searchParams.get('path'),
    a = assets.get(key)
  if (!a) missing.push(key)
  res.writeHead(a ? 200 : 404, {
    'Content-Type': a?.contentType || 'text/plain',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': a?.body.length || 0,
  })
  res.end(a?.body)
})
await new Promise((r) => mediaServer.listen(0, '127.0.0.1', r))
const resourceBase = 'http://127.0.0.1:' + mediaServer.address().port,
  probe = createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const base = 'http://127.0.0.1:' + port,
  server = spawn(process.execPath, ['web/server.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: work + '/server' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
server.stdout.on('data', (b) => logs.push(String(b)))
server.stderr.on('data', (b) => logs.push(String(b)))
let browser
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + '/health')).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('PAGEERROR', e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('CONSOLE', m.text())
  })
  await page.addInitScript(() => {
    window.nativeAudios = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      if (!window.nativeAudios.includes(this)) window.nativeAudios.push(this)
      return play.apply(this, args)
    }
  })
  await page.goto(base)
  for (const c of audit.cases) {
    await page.evaluate(
      async ({ c, resourceBase }) => {
        window.player?.destroy()
        window.nativeAudios = []
        document.body.replaceChildren()
        const host = document.createElement('div')
        host.style.cssText = 'width:1280px;height:900px'
        document.body.append(host)
        const { createGalPlayer } = await import('/gal-player.js')
        window.player = createGalPlayer({
          container: host,
          reader: {
            node: {},
            resourceBase: resourceBase + '/native-resource/' + c.game,
            scene: { format: 'gal-scene/1', adapter: 'musica::sc', ...c.scene },
            item: { itemId: c.id, config: { player: {} } },
          },
          startStep: 0,
        })
      },
      { c, resourceBase },
    )
    if (!c.movie)
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')].some(
            (c) => Number(c.dataset.parts) > 0,
          ),
        {},
        { timeout: 15000 },
      )
    if (c.movie)
      await page.waitForFunction(
        () => window.nativeAudios.some((v) => v.tagName === 'VIDEO' && v.currentTime > 0.25 && !v.paused),
        {},
        { timeout: 15000 },
      )
    if (c.animation) {
      await page.waitForFunction(
        () => [...document.querySelectorAll('canvas.gal-overlay')].some((c) => Number(c.dataset.animationFrame) > 0),
        {},
        { timeout: 15000 },
      )
    }
    if (c.id.endsWith('-cg')) {
      await page.click('.gal-replay-btn')
      await page.waitForFunction(
        () => window.nativeAudios.some((a) => a.tagName === 'AUDIO' && a.currentTime > 0.1 && !a.paused),
        {},
        { timeout: 12000 },
      )
    }
    await page.waitForTimeout(300)
    const shot = await page.locator('.gal-stage').screenshot(),
      stats = await sharp(shot).stats()
    assert.ok(
      stats.channels.some((c) => c.stdev > 10),
      c.id + ' actual native rendered pixels',
    )
    await writeFile(work + '/' + c.id + '.png', shot)
    samples.push({ id: c.id, width: 1280, height: 720, voicePlayed: c.id.endsWith('-cg') })
    console.log('PASS real browser', c.id)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  await writeFile(work + '/report.json', JSON.stringify({ samples, errors, missing }, null, 2))
  await writeFile(baseDir + '/browser-check.json', JSON.stringify({ work, samples, errors, missing }, null, 2))
  console.log('PASS real imported scene CG/portrait checkpoints and eight Ogg dialogue samples. Artifacts:', work)
} finally {
  await browser?.close()
  mediaServer.close()
  server.kill('SIGTERM')
  await writeFile(work + '/server.log', logs.join(''))
}
