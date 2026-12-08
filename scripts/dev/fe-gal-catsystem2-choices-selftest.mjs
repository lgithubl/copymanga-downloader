// Actual imported replay, native source-range coverage, real CG/Ogg and player choices.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import path from 'node:path'
import { createGalHandler } from '../../web/library/types/gal.mjs'
import { classicNativeIndex } from '../../web/library/gal/classic-native.mjs'
import { activePath } from '../../web/static/gal-engine.js'
const require = createRequire(import.meta.url), { chromium } = require(process.env.PLAYWRIGHT_PATH || '@playwright/test')
const sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp')
const base = '.cache/catsystem2-fselect-20261209', audit = JSON.parse(await readFile('.cache/pcm-20261206/native-check.json'))
const game = audit.report.find(g => g.game === 'g06'), cfg = game.config
const h = createGalHandler({ dataDir: audit.work, safeSegment: String, pathExists: async p => existsSync(p), getConfig: () => ({}) })
const reader = await h.getReaderContent(game.itemId, 'main', { sectionId: 's:replay_22.catsystem2' })
const choice = reader.scene.steps.flatMap(s => s.commands).find(c => c.op === 'choice')
assert.equal(choice.options.length, 2)
const manifest = JSON.parse(await readFile(base + '/media/extracted/g06/__catsystem2-media/index.json'))
const index = await classicNativeIndex(game.root, { ...cfg.containers, nativeOptions: cfg.adapterOptions['catsystem2::cst'] })
const assets = new Map(), missing = [], errors = [], samples = []
for (const evidence of manifest.files) {
  const asset = index.map.get(evidence.entry.toLowerCase())
  assert.ok(asset)
  assert.equal(path.relative(game.root, asset.file), evidence.source)
  assert.equal(asset.offset, evidence.offset); assert.equal(asset.size, evidence.bytes)
  const result = await h.getResource(game.itemId, evidence.entry), body = await readFile(result.file)
  if (result.contentType.startsWith('image/')) { const m = await sharp(body).metadata(); assert.ok(m.width && m.height) }
  else assert.equal(body.toString('ascii', 0, 4), 'OggS')
  assets.set(evidence.entry, { body, contentType: result.contentType })
}
const work = await mkdtemp(path.resolve(base, 'browser-'))
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost')
    if (u.pathname === '/resource') {
      const src = u.searchParams.get('path'), a = assets.get(src)
      if (!a) { missing.push(src); res.writeHead(404); res.end(); return }
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '')
      const start = range ? Number(range[1]) : 0, end = range?.[2] ? Math.min(Number(range[2]), a.body.length - 1) : a.body.length - 1
      const body = a.body.subarray(start, end + 1)
      res.writeHead(range ? 206 : 200, { 'Content-Type': a.contentType, 'Content-Length': body.length, 'Accept-Ranges': 'bytes', ...(range ? { 'Content-Range': `bytes ${start}-${end}/${a.body.length}` } : {}) })
      res.end(req.method === 'HEAD' ? undefined : body); return
    }
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><link rel="stylesheet" href="/style.css"><div id="host" style="width:1280px;height:900px"></div>'); return }
    const file = path.resolve('web/static', '.' + u.pathname)
    if (!file.startsWith(path.resolve('web/static') + path.sep)) throw Error('path')
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': file.endsWith('.css') ? 'text/css' : 'text/javascript' }); res.end(body)
  } catch (e) { errors.push(e.message); res.writeHead(500); res.end(e.message) }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
let browser
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH, args: ['--autoplay-policy=no-user-gesture-required'] })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(() => { window.nativeAudios = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function(...args) { if (!window.nativeAudios.includes(this)) window.nativeAudios.push(this); return play.apply(this, args) } })
  await page.goto('http://127.0.0.1:' + server.address().port)
  for (const value of [1, 2]) {
    const choices = { [choice.id]: value }, selectedPath = activePath(reader.scene, choices)
    const expectedMessages = value === 1 ? 405 : 402
    assert.equal(selectedPath.filter(i => reader.scene.steps[i].commands.some(c => c.op === 'text' && c.segments?.some(s => s.text))).length, expectedMessages)
    await page.evaluate(async reader => {
      window.player?.destroy(); window.nativeAudios = []
      const { createGalPlayer } = await import('/gal-player.js')
      window.player = createGalPlayer({ container: document.querySelector('#host'), reader: { ...reader, resourceBase: '/resource' }, startStep: 2 })
    }, reader)
    await page.waitForSelector('.gal-choice', { state: 'visible' })
    assert.equal(await page.locator('.gal-choice').count(), 2)
    await page.locator('.gal-choice[data-value="' + value + '"]').click()
    await page.waitForFunction(expected => window.player.total === expected, selectedPath.length)
    const advanceTo = async target => {
      for (let i = 0; i < 25 && await page.evaluate(() => window.player.index) !== target; i++) {
        await page.locator('.gal-next-btn').click()
        await page.waitForTimeout(100)
      }
      assert.equal(await page.evaluate(() => window.player.index), target)
    }
    const voiceStep = selectedPath[value === 1 ? 3 : 4]
    await advanceTo(voiceStep)
    await page.locator('.gal-replay-btn').click()
    const voiceName = value === 1 ? 'D_ruik1_07_03H_002' : 'D_ruik1_07_03H_005'
    await page.waitForFunction(name => window.nativeAudios.some(a => a.src.includes(name) && a.currentTime > 0.1 && !a.paused), voiceName)
    await advanceTo(selectedPath[6])
    await page.waitForFunction(() => [...document.querySelectorAll('.gal-stage img')].every(i => !i.src || i.complete && i.naturalWidth > 0))
    await page.waitForTimeout(250)
    const screenshot = await page.locator('.gal-stage').screenshot(), stat = await sharp(screenshot).stats()
    assert.ok(stat.channels.some(c => c.stdev > 5), 'original CG has visible detail')
    await writeFile(work + '/branch-' + value + '.png', screenshot)
    samples.push({ value, steps: selectedPath.length, messages: expectedMessages, voice: voiceName, chosen: await page.evaluate(() => window.player.choices) })
  }
  assert.deepEqual(missing, []); assert.deepEqual(errors, [])
  await writeFile(work + '/result.json', JSON.stringify({ samples, assets: assets.size, missing, errors }, null, 2))
  console.log('PASS actual replay_22 choices, 405/402-message routes, original CG and actual Ogg playback:', work)
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) await page.screenshot({ path: work + '/failure.png' })
  console.error('Browser artifacts:', work, JSON.stringify({ missing, errors }))
  throw error
} finally { await browser?.close(); await new Promise(r => server.close(r)) }
