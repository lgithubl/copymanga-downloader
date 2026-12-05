// Real captured ANM frames / archive videos through the native lazy readers
// and the production browser renderer. No game source is changed.
import assert from 'node:assert/strict'
import { readFile, mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { galAdapter } from '../../web/library/gal/adapters/index.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  fixture = path.resolve(process.env.GAL_OMEGA_FIXTURE || '.cache/omega-native-20261206/fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'omega-animation-')),
  assets = new Map(),
  cases = [],
  errors = []
const ast = await classicNativeIndex(path.join(fixture, 'g02'), { format: 'ast', dir: 'arc' }),
  adapter = galAdapter('ast::adv'),
  context = adapter.prepare({ texts: { 'arc/native.json': JSON.stringify(ast.context) }, options: {} }),
  source = ast.scripts.find((s) => s.data.id === 'adv/anime/＠秋奈ak0703-01.adv'),
  scene = adapter.parse(JSON.stringify(source.data), context),
  animation = scene.steps
    .flatMap((s) => s.commands)
    .find((c) => c.animation?.key === 'adv/anime/anime/ak0703-01-2/p1.anm')
assert.ok(animation, 'native scene emits the collected CG animation')
assert.equal(animation.animation.frames.length, 56)
assert.equal(animation.animation.loop, false, 'one-shot ANM does not invent a loop')
for (const frame of animation.animation.frames) {
  const hit = ast.map.get(frame.src.toLowerCase())
  assets.set(frame.src, { body: await hit.readNative(), contentType: 'image/png' })
}
cases.push({ id: 'ast-cg', command: animation })
const media = JSON.parse(await readFile('.cache/omega-native-20261206/dynamic-media.json'))
if (process.env.GAL_OMEGA_CG_VIDEOS)
  media.videos = [
    { game: 'g04', name: '画像/movie/kot05/sp1.6/メガネなし/kot4cow目2口5_1.6.ogv' },
    { game: 'g09', name: '画像/movie/t17@/speedup/t17-16sumb.ogv' },
    { game: 'g10', name: '画像/movie/y04_02_2/1.8倍速/yuki07_noon_cow眉2目2口5_speed1.8mb.ogv' },
  ]
for (const v of media.videos) {
  const index = await classicNativeIndex(path.join(fixture, v.game), { format: 'qlie', dir: 'arc' }),
    src = index.context.media[v.name.toLowerCase()]
  assert.ok(src, v.name + ' native resource registered')
  const hit = index.map.get(src.toLowerCase()),
    body = await hit.readNative()
  assets.set(src, { body, contentType: 'video/mp4' })
  cases.push({
    id: v.game + '-video',
    command: {
      op: 'overlay',
      slot: 'native-video',
      src,
      video: true,
      loop: true,
      stage: index.context.stage,
      fit: 'contain',
      cg: true,
    },
  })
  console.log('PASS native video conversion', v.game, body.length)
}
const probe = net.createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const base = 'http://127.0.0.1:' + port,
  server = spawn(process.execPath, ['web/server.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: path.join(work, 'server') },
    stdio: 'ignore',
  })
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
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(
    (u) => u.pathname === '/omega-animation',
    async (route) => {
      const src = new URL(route.request().url()).searchParams.get('path'),
        a = assets.get(src)
      assert.ok(a, 'uncollected browser request ' + src)
      await route.fulfill({ status: 200, body: a.body, contentType: a.contentType })
    },
  )
  await page.goto(base)
  for (const c of cases) {
    await page.evaluate(
      async ({ c, base }) => {
        window.player?.destroy()
        document.body.replaceChildren()
        const host = document.createElement('div')
        host.style.cssText = 'width:1280px;height:850px'
        document.body.append(host)
        const { createGalPlayer } = await import('/gal-player.js')
        window.player = createGalPlayer({
          container: host,
          reader: {
            node: {},
            resourceBase: base + '/omega-animation',
            scene: {
              steps: [
                {
                  index: 0,
                  commands: [c.command, { op: 'text', segments: [{ text: 'Native animation playback verification' }] }],
                },
              ],
              stats: {},
            },
          },
        })
      },
      { c, base },
    )
    if (c.id === 'ast-cg') {
      await page.waitForFunction(
        () => Number(document.querySelector('canvas[data-animation-frame]')?.dataset.animationFrame) > 0,
      )
      const a = await page.locator('canvas[data-animation-frame]').getAttribute('data-animation-frame')
      await page.waitForTimeout(400)
      const b = await page.locator('canvas[data-animation-frame]').getAttribute('data-animation-frame')
      assert.notEqual(a, b, 'real ANM advances across frames')
    } else {
      await page.waitForFunction(() =>
        [...document.querySelectorAll('canvas')].some((c) => Number(c.dataset.parts) > 0),
      )
      // Video elements are renderer-owned and detached; verify visible canvas
      // pixels change while playback advances, not just loadedmetadata.
    }
    await page.waitForTimeout(250)
    const pixels = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')].map((c) => {
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
          let n = 0,
            h = 0
          for (let p = 0; p < d.length; p += 4) {
            if (d[p + 3]) n++
            h = (Math.imul(h, 31) + d[p] + d[p + 1] * 3 + d[p + 2] * 7) >>> 0
          }
          return { n, h }
        }),
      )
    const before = await pixels()
    await page.waitForTimeout(350)
    const after = await pixels()
    assert.ok(
      after.some((p) => p.n > 10000),
      c.id + ' visible pixels',
    )
    assert.notDeepEqual(before, after, c.id + ' moving native pixels')
    await page.screenshot({ path: path.join(work, c.id + '.png') })
    console.log('PASS real browser moving pixels', c.id)
  }
  assert.deepEqual(errors, [])
  await writeFile(path.join(work, 'report.json'), JSON.stringify({ cases: cases.map((c) => c.id), errors }, null, 2))
  console.log('PASS native CG animation browser playback; artifacts ' + work)
} finally {
  await browser?.close()
  server.kill('SIGTERM')
}
