// Real imported replay + real Ogg in browser; separate native model component check.
// All media bytes must be covered by the SHA-verified collector ranges.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { createServer } from 'node:http'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  baseDir = path.resolve('.cache/pcm-20261206'),
  audit = JSON.parse(await readFile(baseDir + '/native-check.json')),
  work = await mkdtemp(path.join(os.tmpdir(), 'catsystem2-browser-')),
  assets = new Map(),
  cases = []
const standing = JSON.parse(await readFile(baseDir + '/standing-cases.json'))
const h = createGalHandler({
  dataDir: audit.work,
  safeSegment: String,
  pathExists: async (p) => existsSync(p),
  getConfig: () => ({}),
})
const selectedGames = (process.env.GAL_NATIVE_VERIFY_GAMES || '').split(',').filter(Boolean)
for (const g of audit.report.filter((g) => !selectedGames.length || selectedGames.includes(g.game))) {
  const cfg = g.config,
    idx = await classicNativeIndex(g.root, {
      ...cfg.containers,
      nativeOptions: cfg.adapterOptions['catsystem2::cst'],
    }),
    manifest = JSON.parse(
      await readFile(baseDir + '/media/extracted/' + g.game + '/__catsystem2-media/index.json'),
    ),
    poseManifest = JSON.parse(
      await readFile(baseDir + '/standing/extracted/' + g.game + '/__catsystem2-media/index.json'),
    ),
    covered = new Set(
      [...manifest.files, ...poseManifest.files].map((f) => f.source + ':' + f.offset + ':' + f.bytes),
    )
  const evidence = (src) => {
    const native = idx.map.get(src.toLowerCase()) || idx.dynamic?.(src.toLowerCase())
    if (!native) return false
    if (src.includes('/Composites/')) {
      const parts = src.split('/').at(-1).slice(0, -4).split(','),
        componentNames = parts
          .slice(1)
          .flatMap((s, i) => (s === '0' ? [] : [parts[0] + '_' + '0'.repeat(i) + s + '.hg3']))
      return componentNames.every((n) => evidence(idx.context.media[n.toLowerCase()] || ''))
    }
    return covered.has(path.relative(g.root, native.file) + ':' + native.offset + ':' + native.size)
  }
  const add = async (src) => {
    if (!src || assets.has(g.game + '/' + src)) return
    assert.ok(evidence(src), 'Uncollected original media ' + g.game + '/' + src)
    const r = await h.getResource(g.itemId, src)
    assets.set(g.game + '/' + src, { body: await readFile(r.file), contentType: r.contentType })
  }
  const home = await h.getReaderContent(g.itemId, 'main', {}),
    special = home.node.items.find((n) => n.title === '特殊场景'),
    groups = await h.getReaderContent(g.itemId, 'main', { sectionId: special.node }),
    cards = await h.getReaderContent(g.itemId, 'main', { sectionId: groups.node.items[0].node }),
    card = cards.node.items[0],
    reader = await h.getReaderContent(g.itemId, 'main', { sectionId: card.node }),
    scene = reader.scene
  assert.ok(scene?.steps?.length && scene.stats.voices > 0)
  let target = -1
  for (let i = 0; i < scene.steps.length; i++) {
    const voice = scene.steps[i].commands.find((c) => c.op === 'voice' && evidence(c.src)),
      state = stateAt(scene, i),
      visual = state.overlays.filter((c) => c.src && !/bg_?(white|black)\b/i.test(c.src))
    if (voice && visual.length && visual.every((c) => evidence(c.src))) {
      target = i
      break
    }
  }
  assert.ok(target >= 0, 'A SHA-covered native CG and voice checkpoint in ' + g.game)
  const slice = {
    ...scene,
    steps: scene.steps.slice(0, target + 1).map((step) => ({
      ...step,
      commands: step.commands.filter(
        (c) => !['bgm', 'se', 'voice'].includes(c.op) || !c.src || evidence(c.src),
      ),
    })),
  }
  for (const step of slice.steps)
    for (const c of step.commands)
      if (c.src && ['overlay', 'voice', 'bgm', 'se'].includes(c.op)) await add(c.src)
  cases.push({
    game: g.game,
    id: g.game + '-replay',
    scene: slice,
    target,
    stage: idx.context.stage,
    voice: true,
  })
  const pose = standing.find((c) => c.game === g.game)
  for (const step of pose.scene.steps)
    for (const c of step.commands) {
      if (c.src) await add(c.src)
      for (const p of c.parts || []) await add(p.emote?.src || p.src)
    }
  cases.push(pose)
  console.log('Prepared real imported replay', g.game, 'step', target + 1)
}
const resourceServer = createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1'),
    key = u.pathname.split('/').at(-1) + '/' + u.searchParams.get('path'),
    asset = assets.get(key)
  if (!asset) missing.push(key)
  res.writeHead(asset ? 200 : 404, {
    'Content-Type': asset?.contentType || 'text/plain',
    'Access-Control-Allow-Origin': '*',
    'Content-Length': asset?.body.length || 0,
  })
  res.end(asset?.body)
})
const probe = net.createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const base = 'http://127.0.0.1:' + port,
  logs = [],
  errors = [],
  missing = [],
  server = spawn(process.execPath, ['web/server.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: work + '/server' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
server.stdout.on('data', (b) => logs.push(String(b)))
server.stderr.on('data', (b) => logs.push(String(b)))
let browser
await new Promise((r) => resourceServer.listen(0, '127.0.0.1', r))
const resourceBase = 'http://127.0.0.1:' + resourceServer.address().port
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
    args: [
      '--autoplay-policy=no-user-gesture-required',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('crash', () => console.log('CRASH renderer'))
  await page.route('**/vendor/{FreeMoteDriver,emoteplayer}.js', async (route) =>
    route.fulfill({
      body: await readFile(
        '/tmp/gal-emote-vendor/' + new URL(route.request().url()).pathname.split('/').at(-1),
      ),
      contentType: 'text/javascript',
    }),
  )
  await page.addInitScript(() => {
    window.nativeAudios = []
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      if (!window.nativeAudios.includes(this)) window.nativeAudios.push(this)
      return play.apply(this, args)
    }
  })
  await page.goto(base)
  const samples = []
  for (const c of cases) {
    await page.evaluate(
      async ({ c, resourceBase }) => {
        window.player?.destroy()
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
            scene: c.scene,
            item: { itemId: c.game, config: { player: {} } },
          },
          startStep: c.target,
        })
      },
      { c, resourceBase },
    )
    if (c.model)
      await page.waitForFunction(
        () => {
          const canvas = document.querySelector('.gal-emote')
          if (!canvas) return false
          const b = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
          let n = 0
          for (let i = 3; i < b.length; i += 4000) if (b[i]) n++
          return n > 15
        },
        {},
        { timeout: 30000 },
      )
    else {
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')].some(
            (c) => Number(c.dataset.parts) > 0,
          ),
        {},
        { timeout: 15000 },
      )
      await page.click('.gal-replay-btn')
      await page.waitForFunction(
        () => window.nativeAudios.some((a) => a.tagName === 'AUDIO' && a.currentTime > 0.1 && !a.paused),
        {},
        { timeout: 12000 },
      )
    }
    await page.waitForTimeout(400)
    const shot = await page.locator('.gal-stage').screenshot(),
      stats = await sharp(shot).stats(),
      brightness = stats.channels.slice(0, 3).reduce((s, c) => s + c.mean, 0) / 3
    assert.ok(brightness > 12, c.id + ' must show an actual native image')
    if (c.model) {
      await page.locator('.gal-emote').evaluate((el) => (el.style.visibility = 'hidden'))
      const without = await page.locator('.gal-stage').screenshot(),
        a = await sharp(shot).removeAlpha().raw().toBuffer(),
        b = await sharp(without).removeAlpha().raw().toBuffer()
      let visible = 0
      for (let i = 0; i < a.length; i += 3)
        if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30)
          visible++
      assert.ok(
        visible > 2000,
        c.id + ' model must be visible above its native background, not only painted into a hidden canvas',
      )
      await page.locator('.gal-emote').evaluate((el) => (el.style.visibility = 'visible'))
    }
    await writeFile(work + '/' + c.id + '.png', shot)
    samples.push({ id: c.id, step: c.target + 1, brightness })
    console.log('PASS actual browser', c.id, 'step', c.target + 1, 'brightness', brightness)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  await writeFile(work + '/report.json', JSON.stringify({ samples, errors, missing }, null, 2))
  console.log(
    'PASS selected real replay CG/voice states and source-selected native E-mote standing states. Artifacts:',
    work,
  )
} finally {
  await browser?.close()
  resourceServer.close()
  server.kill('SIGTERM')
  await writeFile(work + '/server.log', logs.join(''))
}
