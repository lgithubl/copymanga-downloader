// Real FaultSA D210A_H display regression. Full SHA-covered native visual inputs only.
// GAL_CIEL_COLD=1 delays video HTTP by 4s; combine GAL_CIEL_SEQUENTIAL=1 for normal Next.
// GAL_CIEL_VIDEO_FAIL=1 tests failure fallback; GAL_CIEL_NO_POSTER=1 tests legacy movie commands.
// GAL_CIEL_ROOT / GAL_CIEL_SCENE / GAL_CIEL_STEPS select another SHA-covered real scene.
// Deliberately uncollected dialogue audio is aborted: this test verifies presentation only.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { stateAt, activePath } from '../../web/static/gal-engine.js'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  fixture = path.resolve(process.env.GAL_CIEL_FIXTURE || '.cache/faultsa-20261206/fixture'),
  evidence = path.resolve(
    process.env.GAL_CIEL_EVIDENCE || '.cache/gal-bugs-20261206/complete-media/combined/extracted',
  ),
  work = await mkdtemp(path.join(os.tmpdir(), 'ciel-browser-')),
  assets = new Map(),
  cases = [],
  errors = [],
  missing = []
const sceneName = process.env.GAL_CIEL_SCENE || 'D210A_H',
  root = path.resolve(process.env.GAL_CIEL_ROOT || path.join(fixture, 'FaultSA')),
  h = createGalHandler({
    dataDir: path.join(work, 'data'),
    safeSegment: String,
    pathExists: async (p) => existsSync(p),
    getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
  }),
  item = (
    await h.importFromSource({
      sourcePath: root,
      options: { adapters: ['ciel::txt'], config: { game: { id: 'ciel::custom', title: 'FaultSA' } } },
    })
  ).items[0],
  layout = await generateTags({ item, script: { version: 'ciel-browser', options: {} } })
layout.itemPatch.gal.config.thumbRender.enabled = false
layout.itemPatch.gal.config.adapterOptions['ciel::txt'].initialVariables = { g_anime_skip: 0 }
await h.patchItemMetadata(item.itemId, layout.itemPatch)
const cfg = layout.itemPatch.gal.config,
  index = await classicNativeIndex(root, {
    ...cfg.containers,
    nativeOptions: cfg.adapterOptions['ciel::txt'],
    encoding: 'shift_jis',
  }),
  capture = JSON.parse(await readFile(path.join(evidence, 'g01/__fault/index.json')))
const home = await h.getReaderContent(item.itemId, 'main'),
  group = home.node.items.find((c) => c.title === '特殊场景'),
  cards = (await h.getReaderContent(item.itemId, 'main', { sectionId: group.node })).node.items,
  card = cards.find((c) => c.title.toLowerCase().startsWith(sceneName.toLowerCase() + '.txt'))
assert.ok(card)
const scene = (await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })).scene
if (process.env.GAL_CIEL_NO_POSTER === '1')
  for (const step of scene.steps)
    step.commands = step.commands.map((c) => {
      const { poster, ...rest } = c
      return rest
    })
const targets = process.env.GAL_CIEL_STEPS
  ? JSON.parse(process.env.GAL_CIEL_STEPS)
  : process.env.GAL_CIEL_COLD === '1' || process.env.GAL_CIEL_VIDEO_FAIL === '1'
    ? [167]
    : process.env.GAL_CIEL_NO_POSTER === '1'
      ? [167, 182]
      : [0, 11, 24, 156, 161, 167, 182, 209, 225, 237, 261]
const wanted = [
  ...new Set(
    scene.steps
      .flatMap((s) => s.commands)
      .flatMap((c) => [c.src, c.poster, ...(c.srcs || [])])
      .filter((s) => /\.(?:png|mp4)$/i.test(s || '')),
  ),
]
for (const src of wanted) {
  const native = index.map.get(src.toLowerCase())
  assert.ok(native, src)
  const source = path.relative(root, native.file).replaceAll('\\', '/'),
    ranges = capture.ranges.filter((r) => r.source === source).sort((a, b) => a.offset - b.offset)
  let end = native.offset
  for (const r of ranges) if (r.offset <= end) end = Math.max(end, r.offset + r.size)
  assert.ok(end >= native.offset + native.size, 'Uncollected visual ' + src)
  const resource = await h.getResource(item.itemId, src),
    body = await readFile(resource.file)
  assets.set(sceneName + '/' + src, { body, contentType: resource.contentType })
}
for (const target of targets) {
  const path = activePath(scene),
    at = path.indexOf(target)
  if (process.env.GAL_CIEL_SEQUENTIAL === '1')
    assert.ok(at >= 0, 'Sequential target is outside the selected branch: ' + target)
  cases.push({
    game: sceneName,
    id: 'step-' + (target + 1),
    scene,
    target,
    previous: path[Math.max(0, at - 1)] || 0,
    wanted,
    voice: null,
  })
}
console.log('Covered real visuals', sceneName, wanted.length)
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
  for (let n = 0; n < 100; n++) {
    try {
      if ((await fetch(base + '/health')).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  browser = await chromium.launch({
    headless: true,
    args: ['--autoplay-policy=no-user-gesture-required'],
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(
    (u) => u.pathname.startsWith('/ciel-resource/'),
    async (route) => {
      const u = new URL(route.request().url()),
        key = u.pathname.split('/').at(-1) + '/' + u.searchParams.get('path'),
        asset = assets.get(key)
      if (!asset) {
        if (/\.(?:ogg|wav)$/i.test(u.searchParams.get('path') || '')) {
          await route.abort()
          return
        }
        missing.push(key)
      }
      if (process.env.GAL_CIEL_COLD === '1' && /\.mp4$/i.test(u.searchParams.get('path') || ''))
        await new Promise((r) => setTimeout(r, 4000))
      if (process.env.GAL_CIEL_VIDEO_FAIL === '1' && /\.mp4$/i.test(u.searchParams.get('path') || '')) {
        await route.fulfill({ status: 503, body: 'Intentional media failure' })
        return
      }
      await route.fulfill({
        status: asset ? 200 : 404,
        body: asset?.body || 'UNCOLLECTED',
        contentType: asset?.contentType,
      })
    },
  )
  await page.goto(base)
  for (const c of cases) {
    await page.evaluate(
      async ({ c, base, sequential }) => {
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
            resourceBase: base + '/ciel-resource/' + c.game,
            scene: {
              ...c.scene,
              // The collection is partial: keep the real prefix/state but do
              // not preload future assets that were deliberately not collected.
              steps: c.scene.steps.slice(0, c.target + 1),
            },
          },
          startStep: sequential ? c.previous : c.target,
        })
      },
      { c, base, sequential: process.env.GAL_CIEL_SEQUENTIAL === '1' },
    )
    if (process.env.GAL_CIEL_SEQUENTIAL === '1' && c.target > 0) {
      await page.waitForTimeout(300)
      await page.evaluate(() => window.player.next())
      assert.equal(await page.evaluate(() => window.player.index), c.target)
    }
    if (process.env.GAL_CIEL_COLD === '1') {
      await page.waitForTimeout(600)
      const shot = await page.locator('.gal-stage').screenshot(),
        stats = await sharp(shot).stats(),
        mean = stats.channels.slice(0, 3).reduce((n, c) => n + c.mean, 0) / 3
      console.log('Cold video pending brightness', mean)
      assert.ok(mean > 30, 'Native static fallback must remain visible while video loads')
    }
    const expected = stateAt(c.scene, c.target)
    if (expected.movie && process.env.GAL_CIEL_VIDEO_FAIL === '1') {
      await page.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => v.error))
      const shot = await page.locator('.gal-stage').screenshot(),
        st = await sharp(shot).stats()
      assert.ok(
        st.channels.slice(0, 3).reduce((n, c) => n + c.mean, 0) / 3 > 30,
        'Static CG survives video failure',
      )
      console.log('PASS native fallback visible after failed video')
      continue
    }
    if (expected.movie) {
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('video')].some(
            (v) => !v.hidden && v.currentTime > 0.1 && v.videoWidth === 1024,
          ),
        {},
        { timeout: 15000 },
      )
    } else
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')].some(
            (c) => Number(c.dataset.parts) > 0,
          ),
        {},
        { timeout: 10000 },
      )
    await page.waitForTimeout(400)
    const pixels = await page.locator('.gal-stage').screenshot()
    const st = await sharp(pixels).stats()
    const brightness = st.channels.slice(0, 3).reduce((n, c) => n + c.mean, 0) / 3
    console.log('Visible brightness', c.target + 1, brightness, expected.movie ? 'movie' : 'image')
    assert.ok(brightness > 30, 'Black frame at ' + (c.target + 1))
    await writeFile(path.join(work, c.id + '.png'), pixels)
    console.log('PASS actual visual', c.id)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  await writeFile(
    path.join(work, 'report.json'),
    JSON.stringify(
      {
        cases: cases.map((c) => ({ game: c.game, id: c.id, target: c.target, wanted: c.wanted })),
        errors,
        missing,
      },
      null,
      2,
    ),
  )
  console.log('PASS actual native browser presentations; artifacts ' + work)
} finally {
  await browser?.close()
  server.kill('SIGTERM')
}
