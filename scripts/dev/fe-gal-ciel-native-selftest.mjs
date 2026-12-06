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
import { stateAt } from '../../web/static/gal-engine.js'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  fixture = path.resolve(process.env.GAL_CIEL_FIXTURE || '.cache/faultsa-20261206/fixture'),
  evidence = path.resolve(process.env.GAL_CIEL_EVIDENCE || '.cache/faultsa-20261206/playback/extracted'),
  work = await mkdtemp(path.join(os.tmpdir(), 'ciel-browser-')),
  assets = new Map(),
  cases = [],
  errors = [],
  missing = []
const root = path.join(fixture, 'FaultSA'),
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
layout.itemPatch.gal.config.adapterOptions['ciel::txt'].initialVariables = { g_anime_skip: 1 }
await h.patchItemMetadata(item.itemId, layout.itemPatch)
const cfg = layout.itemPatch.gal.config,
  index = await classicNativeIndex(root, {
    ...cfg.containers,
    nativeOptions: cfg.adapterOptions['ciel::txt'],
    encoding: 'shift_jis',
  }),
  capture = JSON.parse(await readFile(path.join(evidence, 'g01/__fault/index.json')))
for (const [game, category, match] of [
  ['ordinary', '剧情', 'FS_A01'],
  ['movie', '动态 CG', 'M_CGH25'],
]) {
  const home = await h.getReaderContent(item.itemId, 'main'),
    group = home.node.items.find((c) => c.title === category)
  assert.ok(group)
  let listing = await h.getReaderContent(item.itemId, 'main', { sectionId: group.node }),
    card
  for (let page = 1; page <= listing.node.pageCount; page++) {
    if (page > 1)
      listing = await h.getReaderContent(item.itemId, 'main', { sectionId: listing.node.viewBase + '#' + page })
    assert.ok(
      listing.node.items.every((c) => c.type === 'script'),
      'flat category pages contain only scenes',
    )
    card = listing.node.items.find((c) => c.title.toLowerCase().startsWith(match.toLowerCase() + '.txt'))
    if (card) break
  }
  assert.ok(card)
  const scene = (await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })).scene,
    target = scene.steps.findIndex((s) => s.commands.some((c) => c.op === (game === 'movie' ? 'movie' : 'voice')))
  assert.ok(target >= 0)
  const wanted = [
    ...new Set(
      scene.steps
        .slice(0, target + 1)
        .flatMap((s) => s.commands)
        .flatMap((c) => [c.src, c.poster, ...(c.srcs || [])])
        .filter((src) => src?.startsWith('arc/')),
    ),
  ]
  if (game === 'movie') {
    const thumb = index.context.movies.find((r) => r.title.startsWith(match + '.txt')).thumbnail
    assert.ok(thumb)
    wanted.push(thumb)
  }
  for (const src of wanted) {
    const native = index.map.get(src.toLowerCase())
    assert.ok(native, src)
    const source = path.relative(root, native.file).replaceAll('\\', '/'),
      ranges = capture.ranges.filter((r) => r.source === source).sort((a, b) => a.offset - b.offset)
    let end = native.offset
    for (const r of ranges) {
      if (r.offset > end) continue
      end = Math.max(end, r.offset + r.size)
    }
    assert.ok(end >= native.offset + native.size, 'Uncollected source range ' + source + ' ' + src)
    const resource = await h.getResource(item.itemId, src),
      body = await readFile(resource.file)
    assert.ok(body.length)
    if (src.endsWith('.png')) await sharp(body).raw().toBuffer()
    assets.set(game + '/' + src, { body, contentType: resource.contentType })
  }
  const voice = scene.steps[target].commands.find((c) => c.op === 'voice')?.src
  cases.push({ game, id: match, scene, target, wanted, voice })
  console.log('PASS imported reader/covered ranges', game, target, wanted.length)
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
      if (!asset) missing.push(key)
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
            resourceBase: base + '/ciel-resource/' + c.game,
            scene: {
              ...c.scene,
              // The collection is partial: keep the real prefix/state but do
              // not preload future assets that were deliberately not collected.
              steps: c.scene.steps.slice(0, c.target + 1),
            },
          },
          startStep: c.target,
        })
      },
      { c, base },
    )
    if (c.game === 'movie') {
      await page.waitForFunction(() =>
        [...document.querySelectorAll('video')].some((v) => v.currentTime > 0.1 && v.videoWidth === 1024),
      )
      console.log('PASS actual dynamic CG video playback')
      continue
    }
    await page.waitForFunction(() =>
      [...document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')].some(
        (c) => Number(c.dataset.parts) >= 4,
      ),
    )
    await page.waitForTimeout(300)
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')].some(
          (c) => Number(c.dataset.animationFrame) > 0,
        ),
      {},
      { timeout: 8000 },
    )
    const pixels = await page.evaluate(() => {
      let n = 0
      for (const canvas of document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')) {
        const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
        for (let p = 3; p < d.length; p += 4) if (d[p] > 0) n++
      }
      return n
    })
    assert.ok(pixels > 10000, c.game + ' visible pixels inside viewport')
    await page.screenshot({ path: path.join(work, c.game + '.png') })
    if (c.voice) {
      const duration = await page.evaluate(
        ({ c, base }) =>
          new Promise((resolve, reject) => {
            const a = new Audio()
            const timer = setTimeout(() => reject(Error('Native voice playback timeout')), 10000)
            a.oncanplay = async () => {
              a.oncanplay = null
              try {
                await a.play()
                setTimeout(() => {
                  const played = a.currentTime > 0
                  a.pause()
                  clearTimeout(timer)
                  if (played) resolve(a.duration)
                  else reject(Error('Native voice did not advance'))
                }, 250)
              } catch (error) {
                clearTimeout(timer)
                reject(error)
              }
            }
            a.onerror = () => reject(Error('Native voice decode'))
            a.src = base + '/ciel-resource/' + c.game + '?path=' + encodeURIComponent(c.voice)
            a.load()
          }),
        { c, base },
      )
      assert.ok(duration > 0)
    }
    console.log('PASS browser rendered/voice', c.game, pixels)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  await writeFile(
    path.join(work, 'report.json'),
    JSON.stringify(
      { cases: cases.map((c) => ({ game: c.game, id: c.id, target: c.target, wanted: c.wanted })), errors, missing },
      null,
      2,
    ),
  )
  console.log('PASS actual native browser presentations; artifacts ' + work)
} finally {
  await browser?.close()
  server.kill('SIGTERM')
}
