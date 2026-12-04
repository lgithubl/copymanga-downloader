// Original-sample integration: CATSYSTEM_SAMPLE_ROOT must be a local test copy
// with complete CSTX/configs and the opening's media. Generated arc/cache files
// remain in that copy. Does not install/download runtime code or delete files.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
if (!process.env.CATSYSTEM_SAMPLE_ROOT) {
  console.log('SKIP set CATSYSTEM_SAMPLE_ROOT to an original-sample test copy')
  process.exit(0)
}
const root = process.cwd(),
  work = await mkdtemp(path.join(os.tmpdir(), 'fe-catsystem-')),
  probe = net.createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const origin = 'http://127.0.0.1:' + port,
  logs = [],
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  server = spawn(process.execPath, ['web/server.mjs'], {
    env: {
      ...process.env,
      DATA_DIR: work + '/data',
      HOST: '127.0.0.1',
      PORT: String(port),
      TAG_SCRIPTS_DIR: root + '/scripts/tag-scripts',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
server.stdout.on('data', (b) => logs.push(String(b)))
server.stderr.on('data', (b) => logs.push(String(b)))
const api = async (p, init) => {
  const r = await fetch(origin + p, init)
  return r.json()
}
let browser
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(origin + '/health')).ok) break
    } catch {}
    await sleep(100)
  }
  const form = new FormData()
  form.set('title', 'CatSystem original sample')
  form.set('importProfile', 'gal-import')
  form.set('metadataActionIds', 'gal-layout')
  form.set(
    'profileOptions',
    JSON.stringify({
      rootDir: path.resolve(process.env.CATSYSTEM_SAMPLE_ROOT),
      adapters: ['catsystem::cstx'],
      defaultMetadataActions: ['gal-layout'],
      dryRun: false,
      config: { game: { id: 'catsystem::unravel', title: 'アンラベル・トリガー' } },
    }),
  )
  const imported = await api('/api/library/items?type=gal', { method: 'POST', body: form }),
    id = imported.items?.[0]?.itemId
  assert.ok(id, JSON.stringify(imported))
  const rd = (section) =>
    api('/api/library/items/gal/' + id + '/reader/main' + (section ? '?sectionId=' + encodeURIComponent(section) : ''))
  let home
  for (let i = 0; i < 60; i++) {
    home = await rd('')
    if (
      home.item?.config?.containers?.format === 'catsystem' &&
      home.node?.items?.find((n) => n.id === 'special')?.subtitle !== '0 项' &&
      home.node?.items?.length
    )
      break
    await sleep(1000)
  }
  assert.equal(home.item.config.containers.format, 'catsystem')
  assert.equal(home.item.title, 'アンラベル・トリガー')
  assert.ok(home.node.items.find((n) => n.id === 'special'))
  assert.ok(!home.node.problems?.some((p) => p.level === 'error'))
  const target = 's:11_01_01.catsystem',
    scene = (await rd(target)).scene
  assert.ok(scene.steps.length > 50)
  assert.ok(scene.stats.voices > 20)
  assert.ok(scene.stats.emote.resolved > 0)
  const cgPaths = ['a', 'b'].map((face) => 'arc/res/image/h/sop/hsop391.atx,1,x,' + face + '.png'),
    images = []
  for (const p of cgPaths) {
    const response = await fetch(origin + '/api/library/items/gal/' + id + '/resource?path=' + encodeURIComponent(p))
    assert.equal(response.status, 200)
    const data = Buffer.from(await response.arrayBuffer())
    assert.equal(data.toString('hex', 0, 8), '89504e470d0a1a0a')
    assert.equal(data.readUInt32BE(16), 2205)
    assert.equal(data.readUInt32BE(20), 1378)
    images.push(data)
  }
  assert.ok(
    !images[0].equals(images[1]),
    'different original CG expressions must have distinct decoded output/cache keys',
  )
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test')
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    args: [
      '--no-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }),
    errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(origin + '/#/media/gal/' + id + '/main?section=' + encodeURIComponent(target))
  await page.waitForSelector('.gal-player .gal-stage')
  await page.waitForFunction(
    () => {
      const c = document.querySelector('.gal-emote')
      if (!c) return false
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      for (let i = 3; i < d.length; i += 400) if (d[i]) return true
      return false
    },
    {},
    { timeout: 60000 },
  )
  await page.screenshot({ path: work + '/opening.png' })
  const voice = scene.steps.flatMap((s) => s.commands).find((c) => c.op === 'voice' && c.src).src
  const duration = await page.evaluate(
    async ({ id, voice }) => {
      const r = await fetch('/api/library/items/gal/' + id + '/resource?path=' + encodeURIComponent(voice))
      if (!r.ok) throw Error('voice ' + r.status)
      const ctx = new AudioContext(),
        b = await ctx.decodeAudioData(await r.arrayBuffer())
      await ctx.close()
      return b.duration
    },
    { id, voice },
  )
  assert.ok(duration > 1)
  await page.keyboard.press('ArrowRight')
  await sleep(500)
  await page.screenshot({ path: work + '/next-line.png' })
  await page.keyboard.press('ArrowLeft')
  await sleep(300)
  assert.deepEqual(errors, [])
  await writeFile(
    work + '/result.json',
    JSON.stringify({ id, steps: scene.steps.length, stats: scene.stats, duration, errors }),
  )
  console.log(
    'PASS original import → gal-layout → story/replay catalog → original voice decode → real E-mote pixels → advance/rewind. Artifacts: ' +
      work,
  )
} finally {
  await browser?.close()
  server.kill('SIGTERM')
  await writeFile(work + '/server.log', logs.join(''))
}
