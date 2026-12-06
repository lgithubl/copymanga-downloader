// Import/layout/catalog/reader + actual canvas and browser voice playback.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  fixture = path.resolve(process.env.GAL_SAS5_FIXTURE || '.cache/erondo-20261206/fixtures'),
  work = await mkdtemp(path.join(os.tmpdir(), 'sas5-browser-')),
  assets = new Map(),
  cases = [],
  errors = [],
  missing = []
for (const gid of ['g01', 'g02', 'g03']) {
  const root = path.join(fixture, gid),
    h = createGalHandler({
      dataDir: path.join(work, gid),
      safeSegment: String,
      pathExists: async (p) => existsSync(p),
      getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }),
    }),
    item = (
      await h.importFromSource({
        sourcePath: root,
        options: { adapters: ['sas5::sec5'], config: { game: { id: 'sas5::test', title: gid } } },
      })
    ).items[0],
    layout = await generateTags({ item, script: { version: 'sas5-browser', options: {} } })
  layout.itemPatch.gal.config.thumbRender.enabled = false
  layout.itemPatch.gal.config.pageSize = 2
  await h.patchItemMetadata(item.itemId, layout.itemPatch)
  const home = await h.getReaderContent(item.itemId, 'main'),
    group = home.node.items.find((i) => i.title === '剧情'),
    list = await h.getReaderContent(item.itemId, 'main', { sectionId: group.node }),
    reader = await h.getReaderContent(item.itemId, 'main', { sectionId: list.node.items[0].node }),
    scene = reader.scene,
    target = scene.steps.findIndex((s) => s.commands.some((c) => c.op === 'voice'))
  console.log('SELECTED', gid, list.node.items[0].title, list.node.items[0].node)
  assert.ok(target >= 0)
  const prefix = scene.steps.slice(0, target + 1),
    wanted = [
      ...new Set(
        prefix
          .flatMap((s) => s.commands)
          .flatMap((c) => [c.src, ...(c.srcs || [])])
          .filter(Boolean),
      ),
    ]
  for (const src of wanted) {
    const r = await h.getResource(item.itemId, src)
    assets.set(gid + '/' + src, { body: await readFile(r.file), contentType: r.contentType })
  }
  const voice = prefix.at(-1).commands.find((c) => c.op === 'voice').src
  cases.push({ gid, scene: { ...scene, steps: prefix }, target, voice, wanted })
  console.log('PASS actual reader/resource prefix', gid, target, wanted.length)
}
const probe = net.createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const base = 'http://127.0.0.1:' + port,
  server = spawn(process.execPath, ['web/server.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: work + '/server' },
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
    args: ['--autoplay-policy=no-user-gesture-required'],
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(
    (u) => u.pathname.startsWith('/sas5-resource/'),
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
          reader: { node: {}, resourceBase: base + '/sas5-resource/' + c.gid, scene: c.scene },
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
    const expected = c.scene.steps[c.target].commands
      .filter((x) => x.op === 'text')
      .flatMap((x) => x.segments || [])
      .map((x) => x.text || '')
      .join('')
      .slice(0, 8)
    assert.ok(expected)
    await page.waitForFunction(
      (expected) => document.querySelector('.gal-text')?.textContent.includes(expected),
      expected,
    )
    await page.waitForTimeout(500)
    const pixels = await page.evaluate(() => {
      let n = 0
      for (const c of document.querySelectorAll('canvas.gal-overlay-under,canvas.gal-overlay')) {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        for (let i = 3; i < d.length; i += 4) if (d[i]) n++
      }
      return n
    })
    assert.ok(pixels > 50000)
    const duration = await page.evaluate(
      ({ c, base }) =>
        new Promise((resolve, reject) => {
          const a = new Audio(),
            timer = setTimeout(() => reject(Error('Voice timeout')), 10000)
          a.oncanplay = async () => {
            a.oncanplay = null
            try {
              await a.play()
              setTimeout(() => {
                const ok = a.currentTime > 0
                a.pause()
                clearTimeout(timer)
                ok ? resolve(a.duration) : reject(Error('Voice did not advance'))
              }, 250)
            } catch (e) {
              clearTimeout(timer)
              reject(e)
            }
          }
          a.onerror = () => reject(Error('Voice decode'))
          a.src = base + '/sas5-resource/' + c.gid + '?path=' + encodeURIComponent(c.voice)
          a.load()
        }),
      { c, base },
    )
    assert.ok(duration > 0)
    await page.screenshot({ path: path.join(work, c.gid + '.png') })
    console.log('PASS browser pixels/voice', c.gid, pixels, duration)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  await writeFile(
    path.join(work, 'report.json'),
    JSON.stringify(
      { cases: cases.map(({ gid, target, wanted }) => ({ gid, target, wanted })), errors, missing },
      null,
      2,
    ),
  )
  console.log('Artifacts:', work)
} finally {
  await browser?.close()
  server.kill('SIGTERM')
}
