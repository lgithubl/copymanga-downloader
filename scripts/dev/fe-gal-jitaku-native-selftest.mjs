// Actual import/reader/resource paths and browser canvases, using captured bytes.
// No uncollected sparse data may be substituted with generated artwork/audio.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import net from 'node:net'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { stateAt } from '../../web/static/gal-engine.js'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  fixture = path.resolve(process.env.GAL_JITAKU_FIXTURE || '.cache/gal-jitaku-two-20261205/native-fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'jitaku-browser-')),
  cases = [],
  assets = new Map(),
  errors = [],
  missing = [],
  logs = []
for (const [game, adapter, ids] of [
  ['honey', 'noncolor::script', ['Bh1_01', 'A1_01']],
  ['reaero', 'kag::ks', ['a01_03h_a', 'a01_14']],
]) {
  const root = path.join(fixture, game),
    h = createGalHandler({
      dataDir: path.join(work, game),
      safeSegment: String,
      pathExists: async (p) => existsSync(p),
      getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
    }),
    item = (
      await h.importFromSource({
        sourcePath: root,
        options: {
          adapters: [adapter],
          config: { game: { id: adapter.split('::')[0] + '::custom', title: 'User title ' + game } },
        },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'test', options: {} } })
  await h.patchItemMetadata(item.itemId, layout.itemPatch)
  const home = await h.getReaderContent(item.itemId, 'main'),
    folder = home.node.items.find((x) => x.title === '剧情')
  assert.ok(folder)
  const specialFolder = home.node.items.find((x) => x.title === '特殊场景')
  assert.ok(specialFolder)
  const specialGroups = await h.getReaderContent(item.itemId, 'main', { sectionId: specialFolder.node })
  assert.ok(specialGroups.node.items.length)
  const specialCards = await h.getReaderContent(item.itemId, 'main', { sectionId: specialGroups.node.items[0].node })
  assert.ok(specialCards.node.items.length)
  const replay = await h.getReaderContent(item.itemId, 'main', { sectionId: specialCards.node.items[0].node })
  assert.ok(replay.scene.steps.length > 10, 'Native replay must be reachable through special folder')
  const listing = await h.getReaderContent(item.itemId, 'main', { sectionId: folder.node }),
    cards = [...listing.node.items]
  for (let page = 2; page <= listing.node.pageCount; page++)
    cards.push(
      ...(await h.getReaderContent(item.itemId, 'main', { sectionId: folder.node.replace(/#\d+$/, '') + '#' + page }))
        .node.items,
    )
  for (const id of ids) {
    const card = cards.find((x) => x.title === id)
    assert.ok(card, game + ' ' + id + ' must be reachable in the imported list')
    const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node }),
      scene = reader.scene
    assert.ok(scene.steps.length > 30)
    const target =
        id === 'A1_01'
          ? scene.steps.findIndex((s) => s.commands.some((c) => c.op === 'stand'))
          : id === 'a01_03h_a'
            ? scene.steps.findIndex((s) => s.commands.some((c) => c.op === 'overlay' && c.src))
            : id === 'a01_14'
              ? 2
              : 1,
      state = stateAt(scene, target),
      wanted = [
        state.bg?.src,
        ...state.overlays.map((s) => s.src),
        ...state.stands.flatMap((s) => s.parts.map((p) => p.src)),
      ].filter(Boolean)
    assert.ok(wanted.length, game + ' visible original resources')
    if (id === 'A1_01') assert.equal(state.stands[0].parts[0].x, 0, 'Omitted ST x defaults to native screen center')
    for (const src of wanted) {
      const resource = await h.getResource(item.itemId, src)
      assets.set(game + '/' + src, { body: await readFile(resource.file), contentType: resource.contentType })
    }
    cases.push({ game, id, scene, target, wanted })
  }
  const audio = game === 'honey' ? 'arc/res/vo/001/S001_Bh1_0001.ogg' : 'arc/res/彩愛/ayame02_1046.ogg',
    r = await h.getResource(item.itemId, audio)
  assets.set(game + '/' + audio, { body: await readFile(r.file), contentType: r.contentType })
  cases.find((c) => c.game === game).audio = audio
  if (game === 'reaero') {
    const src = 'arc/res/image/hmov/ayame_02_待機_快感こらえ.mpg.mp4',
      r = await h.getResource(item.itemId, src)
    assets.set(game + '/' + src, { body: await readFile(r.file), contentType: r.contentType })
    cases.push({ game, id: 'native-video', src })
  }
}
const probe = net.createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const base = 'http://127.0.0.1:' + port,
  server = spawn(process.execPath, ['web/server.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: path.join(work, 'server-data') },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
server.stdout.on('data', (b) => logs.push(String(b)))
server.stderr.on('data', (b) => logs.push(String(b)))
let browser
try {
  let ready = false
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base + '/health')).ok) {
        ready = true
        break
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  assert.ok(ready, logs.join(''))
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(
    (u) => u.pathname.startsWith('/native-resource/'),
    async (route) => {
      const url = new URL(route.request().url()),
        game = url.pathname.split('/').at(-1),
        a = assets.get(game + '/' + url.searchParams.get('path'))
      if (!a) missing.push(game + '/' + url.searchParams.get('path'))
      await route.fulfill({ status: a ? 200 : 404, body: a?.body || 'NOT COLLECTED', contentType: a?.contentType })
    },
  )
  await page.goto(base)
  for (const c of cases.filter((c) => c.scene)) {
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
            resourceBase: base + '/native-resource/' + c.game,
            scene: {
              ...c.scene,
              steps: c.scene.steps.map((s) => ({
                ...s,
                commands: s.commands.filter(
                  (c) =>
                    ![
                      'voice',
                      'voiceStop',
                      'bgm',
                      'bgmStop',
                      'se',
                      'seStop',
                      'bgvoice',
                      'bgvoiceOff',
                      'bgse',
                      'bgseStop',
                    ].includes(c.op),
                ),
              })),
            },
          },
          startStep: c.target,
        })
      },
      { c, base },
    )
    if (c.id === 'a01_14') {
      await page.waitForFunction(() => Number(document.querySelector('canvas.gal-stand')?.dataset.parts) > 2)
      const clipped = await page.evaluate(() => {
        const c = document.querySelector('canvas.gal-stand'),
          d = c.getContext('2d').getImageData(0, 0, c.width, 1).data
        for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true
        return false
      })
      assert.equal(clipped, false, 'Native portrait origin must not crop the top of the head')
    } else if (c.id === 'A1_01')
      await page.waitForFunction(() => Number(document.querySelector('canvas.gal-stand')?.dataset.parts) > 0)
    else if (c.game === 'honey')
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.gal-bg')].some(
          (e) => getComputedStyle(e).backgroundImage.includes('EV_001_21_0A') && getComputedStyle(e).opacity === '1',
        ),
      )
    else
      await page.waitForFunction(() => {
        const c = document.querySelector('canvas.gal-overlay-under')
        return c && Number(c.dataset.parts) >= 2
      })
    await page.waitForTimeout(150)
    await page.screenshot({ path: path.join(work, c.game + '-' + c.id + '.png') })
    if (c.audio) {
      const seconds = await page.evaluate(
        ({ base, c }) =>
          new Promise((resolve, reject) => {
            const a = new Audio()
            a.onloadedmetadata = () => resolve(a.duration)
            a.onerror = () => reject(Error('Original voice failed'))
            a.src = base + '/native-resource/' + c.game + '?path=' + encodeURIComponent(c.audio)
            a.load()
          }),
        { base, c },
      )
      assert.ok(seconds > 0)
      console.log('PASS original imported voice metadata', c.game, seconds)
    }
  }
  const video = cases.find((c) => c.id === 'native-video')
  await page.evaluate(
    async ({ base, video }) => {
      window.player?.destroy()
      document.body.replaceChildren()
      const host = document.createElement('div')
      host.style.cssText = 'width:1280px;height:720px'
      document.body.append(host)
      const old = document.createElement.bind(document)
      window.videoElements = []
      document.createElement = (...args) => {
        const node = old(...args)
        if (args[0] === 'video') videoElements.push(node)
        return node
      }
      const { createOverlayLayer } = await import('/gal-stand.js')
      window.clip = createOverlayLayer({
        parent: host,
        url: (p) => base + '/native-resource/' + video.game + '?path=' + encodeURIComponent(p),
      })
      await clip.set([{ slot: 'native', src: video.src, video: true, loop: true, fit: 'contain', stage: [1280, 720] }])
    },
    { base, video },
  )
  await page.waitForFunction(() => videoElements[0]?.currentTime > 0.15)
  const first = await page.locator('canvas.gal-overlay').screenshot()
  await page.waitForTimeout(350)
  const second = await page.locator('canvas.gal-overlay').screenshot()
  assert.notDeepEqual(first, second, 'Original dynamic CG must change rendered pixels')
  await writeFile(path.join(work, 'native-movie-frame.png'), second)
  const time = await page.evaluate(() => {
    clip.setPaused(true)
    return videoElements[0].currentTime
  })
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(() => videoElements[0].currentTime), time)
  await page.evaluate(() => clip.destroy())
  assert.ok(await page.evaluate(() => videoElements[0].paused))
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  console.log(
    'PASS actual native reader imports, CG composition, portrait parts, original voices and animated video pixels; artifacts:',
    work,
  )
} finally {
  await browser?.close()
  server.kill('SIGTERM')
  await writeFile(path.join(work, 'server.log'), logs.join(''))
}
