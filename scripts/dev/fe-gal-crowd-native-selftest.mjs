// CROWD / ANIM in a real browser: imported fixture → reader scene → player renders the native background / CG and
// the E-mote portrait (FreeMote runtime from web/static/vendor), and the native voice decodes and plays.
//   GAL_CROWD_FIXTURE=<make-crowd-fixture.mjs output, with the 4.83 media round> PLAYWRIGHT_PATH=… CHROME_PATH=… node scripts/dev/fe-gal-crowd-native-selftest.mjs
// Only the scene prefix up to the checked step is given to the player (the fixture holds just those resources).
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile, mkdtemp, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import net from 'node:net'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { generateTags } from '../tag-scripts/gal-layout/main.js'
import { stateAt } from '../../web/static/gal-engine.js'

const fixture = process.env.GAL_CROWD_FIXTURE
if (!fixture || !existsSync(fixture) || !existsSync('web/static/vendor/emoteplayer.js')) { console.log('SKIP 需要 GAL_CROWD_FIXTURE 和 web/static/vendor/（scripts/fetch-emote-runtime.sh）'); process.exit(0) }
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test')
const work = await mkdtemp(path.join(os.tmpdir(), 'crowd-browser-')), assets = new Map(), cases = [], errors = [], missing = []
const base = path.join(fixture, '[G]', 'ANIM')
// [game dir prefix, category, card title prefix, what the checked step must show]
const plan = [
  ['壁の向こうの妻の嬌声', '回想', '回想０１', 'emote'],
  ['きつ×みこ', '回想', '回想０１', 'cg'],
  ['きつ×みこ', '剧情', '001-010', 'emote'],
]
const handlers = new Map()
for (const [prefix, category, title, want] of plan) {
  const game = (await readdir(base)).find((n) => n.startsWith(prefix)), root = path.join(base, game)
  if (!handlers.has(game)) {
    const h = createGalHandler({ dataDir: path.join(work, 'data-' + handlers.size), safeSegment: String, pathExists: async (p) => existsSync(p), getConfig: () => ({ mediaImportProfiles: { 'gal-import': { rootDir: root } } }) })
    const item = (await h.importFromSource({ sourcePath: root, options: { adapters: ['crowd::sce'], config: { game: { id: 'crowd::game', title: game } } } })).items[0]
    const layout = await generateTags({ item, script: { version: 'crowd-browser', options: {} } })
    layout.itemPatch.gal.config.thumbRender.enabled = false
    await h.patchItemMetadata(item.itemId, layout.itemPatch)
    handlers.set(game, { h, item })
  }
  const { h, item } = handlers.get(game)
  const home = await h.getReaderContent(item.itemId, 'main'), group = home.node.items.find((c) => c.title === category)
  assert.ok(group, category)
  let listing = await h.getReaderContent(item.itemId, 'main', { sectionId: group.node }), card
  const search = async (node) => {
    for (let page = 1; page <= node.node.pageCount; page++) {
      const l = page > 1 ? await h.getReaderContent(item.itemId, 'main', { sectionId: node.node.viewBase + '#' + page }) : node
      for (const c of l.node.items) {
        if (c.type === 'script' && c.title.startsWith(title)) return c
        if (c.type !== 'script' && (category !== '剧情' || title.startsWith(c.title))) { const hit = await search(await h.getReaderContent(item.itemId, 'main', { sectionId: c.node })); if (hit) return hit }
      }
    }
    return null
  }
  card = await search(listing)
  assert.ok(card, title)
  const scene = (await h.getReaderContent(item.itemId, 'main', { sectionId: card.node })).scene
  const shows = (i) => (want === 'emote' ? stateAt(scene, i).stands.some((x) => x.parts?.some((p) => p.emote)) : stateAt(scene, i).bg)
  const voiced = scene.steps.findIndex((s, i) => s.commands.some((c) => c.op === 'voice') && shows(i))
  const target = voiced >= 0 ? voiced : scene.steps.findIndex((s, i) => s.commands.some((c) => c.op === 'text') && shows(i))
  assert.ok(target >= 0, 'checked step for ' + title)
  const wanted = [...new Set(scene.steps.slice(0, target + 1).flatMap((s) => s.commands).flatMap((c) => [c.src, ...(c.srcs || []), ...(c.parts || []).map((p) => p.emote?.src)]).filter((s) => typeof s === 'string' && s && !/^(?:https?:|data:)/.test(s)))]
  const key = game + '|' + title
  for (const src of wanted) {
    let resource
    try { resource = await h.getResource(item.itemId, src) } catch { missing.push(key + ':' + src); continue }
    assets.set(key + '/' + src, { body: await readFile(resource.file), contentType: resource.contentType })
  }
  const voice = scene.steps[target].commands.find((c) => c.op === 'voice')?.src
  cases.push({ key, game, title, want, scene, target, voice, wanted })
  console.log('PASS reader scene', game.slice(0, 12), title, 'step', target, 'resources', wanted.length)
}
assert.deepEqual(missing.filter((m) => !/\/bgm\//.test(m)), [], 'resources of the checked prefix are in the fixture')
const probe = net.createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const host = 'http://127.0.0.1:' + port, server = spawn(process.execPath, ['web/server.mjs'], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: path.join(work, 'server') }, stdio: 'ignore' })
let browser
const report = []
try {
  for (let n = 0; n < 100; n++) { try { if ((await fetch(host + '/health')).ok) break } catch {} await new Promise((r) => setTimeout(r, 100)) }
  browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'], executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route((u) => u.pathname.startsWith('/crowd-resource/'), async (route) => {
    const u = new URL(route.request().url()), key = decodeURIComponent(u.pathname.split('/').at(-1)) + '/' + u.searchParams.get('path'), asset = assets.get(key)
    if (!asset) missing.push(key)
    await route.fulfill({ status: asset ? 200 : 404, body: asset?.body || 'UNCOLLECTED', contentType: asset?.contentType })
  })
  await page.goto(host)
  for (const c of cases) {
    await page.evaluate(async ({ c, host }) => {
      window.player?.destroy()
      document.body.replaceChildren()
      const box = document.createElement('div')
      box.style.cssText = 'width:1280px;height:850px'
      document.body.append(box)
      const { createGalPlayer } = await import('/gal-player.js')
      window.player = createGalPlayer({ container: box, reader: { node: {}, resourceBase: host + '/crowd-resource/' + encodeURIComponent(c.key), scene: { ...c.scene, steps: c.scene.steps.slice(0, c.target + 1) } }, startStep: c.target })
    }, { c, host })
    const opaque = (sel) => page.evaluate((s) => { let n = 0; for (const cv of document.querySelectorAll(s)) { const g = cv.getContext('2d'); if (!g) continue; const d = g.getImageData(0, 0, cv.width, cv.height).data; for (let k = 3; k < d.length; k += 400) if (d[k]) n++ } return n }, sel)
    let bg = 0, emote = 0
    for (let i = 0; i < 60; i++) {
      bg = await page.evaluate(() => { const img = [...document.querySelectorAll('img, canvas')].filter((e) => !e.classList.contains('gal-emote')); return img.reduce((n, e) => n + (e.naturalWidth || e.width || 0) * ((e.naturalHeight || e.height || 0) > 0 ? 1 : 0), 0) })
      emote = c.want === 'emote' ? await opaque('.gal-emote') : 0
      if (bg > 0 && (c.want !== 'emote' || emote > 50)) break
      await new Promise((r) => setTimeout(r, 250))
    }
    if (c.want === 'emote') assert.ok(emote > 50, c.title + ' E-mote canvas has opaque pixels: ' + emote)
    const shot = path.join(work, c.title + '-' + c.game.slice(0, 6) + '.png')
    await page.screenshot({ path: shot })
    const duration = c.voice ? await page.evaluate(({ c, host }) => new Promise((resolve, reject) => {
      const a = new Audio(), timer = setTimeout(() => reject(Error('voice timeout')), 10000)
      a.oncanplay = async () => { a.oncanplay = null; try { await a.play(); setTimeout(() => { const ok = a.currentTime > 0; a.pause(); clearTimeout(timer); ok ? resolve(a.duration) : reject(Error('voice did not advance')) }, 300) } catch (e) { clearTimeout(timer); reject(e) } }
      a.onerror = () => reject(Error('voice decode'))
      a.src = host + '/crowd-resource/' + encodeURIComponent(c.key) + '?path=' + encodeURIComponent(c.voice)
      a.load()
    }), { c, host }) : 0
    if (c.voice) assert.ok(duration > 0)
    report.push({ title: c.title, game: c.game, step: c.target, emote, voiceSeconds: duration, screenshot: shot })
    console.log('PASS browser', c.game.slice(0, 12), c.title, 'emote px', emote, 'voice', duration?.toFixed?.(2), shot)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing.filter((m) => !/\/bgm\//.test(m)), [])
  await writeFile(path.join(work, 'report.json'), JSON.stringify(report, null, 2))
} finally {
  await browser?.close()
  server.kill()
}
console.log('PASS CROWD browser playback; artifacts', work)
