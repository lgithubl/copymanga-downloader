import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { stateAt } from '../../web/static/gal-engine.js'
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  fixture = path.resolve(process.env.GAL_OMEGA_FIXTURE || '.cache/omega-native-20261206/fixture'),
  work = await mkdtemp(path.join(os.tmpdir(), 'omega-browser-')),
  assets = new Map(),
  cases = [],
  errors = [],
  missing = []
for (const [game, adapter, id] of [
  ['g02', 'ast::adv', '＠秋奈ak0704'],
  ['g03', 'ast::adv', '＠秋奈0628-01'],
  ['g07', 'qlie::scene', 'w00_op_01'],
  ['g01', 'fvp::hcb', 'fn_802471'],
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
          config: { game: { id: adapter.split('::')[0] + '::custom', title: 'Chosen ' + game } },
        },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'omega-test', options: {} } })
  await h.patchItemMetadata(item.itemId, layout.itemPatch)
  const home = await h.getReaderContent(item.itemId, 'main'),
    story = home.node.items.find((x) => x.title === '剧情'),
    listing = await h.getReaderContent(item.itemId, 'main', { sectionId: story.node })
  const native = JSON.parse(await readFile(path.join(root, 'arc/native.json'))),
    expectedTitle = native.scenes.find((s) => s.id === id)?.title || id
  let cards = [...listing.node.items]
  for (
    let page = 2;
    page <= listing.node.pageCount && !cards.some((c) => c.title.toLowerCase() === expectedTitle.toLowerCase());
    page++
  )
    cards.push(
      ...(await h.getReaderContent(item.itemId, 'main', { sectionId: story.node.replace(/#\d+$/, '') + '#' + page }))
        .node.items,
    )
  const card = cards.find((x) => x.title.toLowerCase() === expectedTitle.toLowerCase())
  assert.ok(card, game + ' imported scene ' + id)
  const reader = await h.getReaderContent(item.itemId, 'main', { sectionId: card.node }),
    scene = reader.scene
  assert.ok(scene.steps.length > 10)
  let selected
  for (let target = 0; target < Math.min(30, scene.steps.length); target++) {
    const state = stateAt(scene, target),
      wanted = [state.bg?.src, ...state.overlays.map((s) => s.src)].filter(Boolean)
    if (!wanted.length) continue
    try {
      const got = []
      for (const src of wanted) {
        const r = await h.getResource(item.itemId, src),
          body = await readFile(r.file)
        assert.ok(body.length)
        if (r.contentType?.startsWith('image/')) await sharp(body).raw().toBuffer()
        got.push([game + '/' + src, { body, contentType: r.contentType }])
      }
      for (const [k, v] of got) assets.set(k, v)
      selected = { game, id, scene, target, wanted }
      break
    } catch {}
  }
  assert.ok(selected, game + ' complete captured presentation')
  cases.push(selected)
  const voice = scene.steps.flatMap((s) => s.commands).find((c) => c.op === 'voice' && c.src)
  if (voice) {
    const r = await h.getResource(item.itemId, voice.src)
    assets.set(game + '/' + voice.src, { body: await readFile(r.file), contentType: r.contentType })
    selected.voice = voice.src
  }
  console.log('PASS imported scene/resources', game, selected.target, selected.wanted)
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
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(
    (u) => u.pathname.startsWith('/omega-resource/'),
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
            resourceBase: base + '/omega-resource/' + c.game,
            scene: {
              ...c.scene,
              // The collection is partial: keep the real prefix/state but do
              // not preload future assets that were deliberately not collected.
              steps: c.scene.steps.slice(0, c.target + 1).map((s) => ({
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
    await page.waitForFunction(() =>
      [...document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')].some(
        (c) => Number(c.dataset.parts) > 0,
      ),
    )
    await page.waitForTimeout(300)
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
            a.onloadedmetadata = () => resolve(a.duration)
            a.onerror = () => reject(Error('Native voice decode'))
            a.src = base + '/omega-resource/' + c.game + '?path=' + encodeURIComponent(c.voice)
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
