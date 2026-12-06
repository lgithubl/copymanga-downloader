// Optional verification against locally collected, original scene states.
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import net from 'node:net'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { virtualEntry } from '../../web/library/gal/containers.mjs'
import { stateAt } from '../../web/static/gal-engine.js'
const fixtureFile = process.env.GAL_NATIVE_FIXTURES
if (!fixtureFile) {
  console.log('SKIP original-media browser verification: set GAL_NATIVE_FIXTURES to a local fixture manifest')
  process.exit(0)
}
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  work = path.resolve(process.env.GAL_NATIVE_BROWSER_OUT || '.cache/gal-native-browser')
await fs.mkdir(work, { recursive: true })
const fixtures = JSON.parse(await fs.readFile(fixtureFile)),
  errors = [],
  misses = [],
  logs = [],
  results = []
const probe = net.createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const base = 'http://127.0.0.1:' + port,
  server = spawn(process.execPath, ['web/server.mjs'], {
    env: { ...process.env, DATA_DIR: work + '/server', HOST: '127.0.0.1', PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
server.stdout.on('data', (b) => logs.push(String(b)))
server.stderr.on('data', (b) => logs.push(String(b)))
let browser
try {
  let ready = false
  for (let i = 0; i < 150; i++) {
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
    args: ['--autoplay-policy=no-user-gesture-required'],
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.route(
    (u) => u.pathname.startsWith('/native-fixture/'),
    async (route) => {
      const u = new URL(route.request().url()),
        name = u.pathname.split('/').at(-1),
        rel = u.searchParams.get('path'),
        f = fixtures.find((f) => f.name === name)
      try {
        const e = await virtualEntry({
          mediaDir: f.source,
          config: f.config,
          rels: f.config.resourceRoots.map((r) => r + '/' + rel),
        })
        assert.ok(e, 'Resource ' + rel)
        const b = await e.read()
        await route.fulfill({ status: 200, contentType: rel.endsWith('.ogg') ? 'audio/ogg' : 'image/png', body: b })
      } catch (e) {
        misses.push({ name, rel, error: e.message })
        await route.fulfill({ status: 404, body: e.message })
      }
    },
  )
  await page.addInitScript(() => {
    const Native = window.Audio
    window.__played = []
    window.Audio = function (src) {
      const a = new Native(src)
      a.addEventListener('playing', () => window.__played.push(a.src))
      return a
    }
    window.Audio.prototype = Native.prototype
  })
  await page.goto(base)
  await page.waitForLoadState('networkidle')
  for (const f of fixtures) {
    await page.evaluate(
      async ({ reader }) => {
        window.__player?.destroy()
        window.__played = []
        document.body.replaceChildren()
        const host = document.createElement('div')
        host.style.cssText = 'width:1200px;height:800px'
        document.body.append(host)
        const { createGalPlayer } = await import('/gal-player.js')
        window.__player = createGalPlayer({ container: host, reader, startStep: 0 })
      },
      { reader: { resourceBase: base + '/native-fixture/' + f.name, node: { markers: [] }, scene: f.scene } },
    )
    await page.waitForFunction(() => document.querySelector('.gal-text')?.textContent?.length > 0)
    if (!f.portraitOnly) await page.waitForFunction(() => window.__played.length > 0, null, { timeout: 20000 })
    // Dialogue is committed before asynchronous images finish loading. A large
    // screenshot of the text box alone is not proof that a CG was rendered.
    const expectedParts = stateAt(f.scene, 0).overlays.filter(
      (p) => p.src && p.visible !== false && (p.alpha === undefined || p.alpha > 0),
    ).length
    if (expectedParts)
      await page.waitForFunction(
        (expected) =>
          [...document.querySelectorAll('canvas.gal-overlay')].reduce((n, c) => n + Number(c.dataset.parts || 0), 0) ===
          expected,
        expectedParts,
        { timeout: 30000 },
      )
    if (stateAt(f.scene, 0).bg?.src) {
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.gal-bg')].some((e) => e.style.backgroundImage.includes('url(')),
      )
      await page.evaluate(async () => {
        const urls = [...document.querySelectorAll('.gal-bg')].flatMap((e) =>
          [...e.style.backgroundImage.matchAll(/url\(["']?(.*?)["']?\)/g)].map((m) => m[1]),
        )
        if (!urls.length) throw Error('Expected original CG background')
        for (const src of urls) {
          const image = new Image()
          image.src = src
          await image.decode()
          if (!image.naturalWidth || !image.naturalHeight) throw Error('Original CG has no decoded pixels')
        }
      })
    }
    // A layer may have decoded before its native entrance fade has completed.
    await page.waitForTimeout(350)
    if (f.advanceOverlayPan) {
      await page.evaluate(() => { window.__player.next(); if (window.__player.index === 0) window.__player.next() })
      await page.waitForFunction(() => window.__player.index === 1)
      const pixels = () => page.evaluate(() => {
        const canvas = document.querySelector('canvas.gal-overlay'), ctx = canvas.getContext('2d'),
          data = ctx.getImageData(0,0,canvas.width,canvas.height).data
        let checksum = 0, topVisible = 0
        for (let y=20;y<300;y+=20) for(let x=20;x<1900;x+=20) {
          const p=(y*canvas.width+x)*4
          checksum=(Math.imul(checksum,31)+data[p]+data[p+1]+data[p+2])>>>0
          if(data[p+3]>250)topVisible++
        }
        return {checksum,topVisible}
      })
      await page.waitForTimeout(400)
      const middle = await pixels()
      await page.screenshot({ path: work + '/' + f.name + '-moving.png' })
      await page.waitForTimeout(4000)
      const end = await pixels()
      assert.notEqual(middle.checksum,end.checksum,'Tall original CG pixels must move over time')
      assert.ok(end.topVisible>1200,'Panning must reveal offscreen image pixels rather than a black canvas edge')
      console.log('Verified interpolated native CG pan', f.name, {middle,end})
    }
    const info = await page.evaluate(() => ({
      text: document.querySelector('.gal-text')?.textContent,
      parts: [...document.querySelectorAll('canvas.gal-overlay')].map((c) => Number(c.dataset.parts || 0)),
      played: window.__played,
      image: [...document.querySelectorAll('.gal-stage img')].map((i) => ({
        src: i.src,
        w: i.naturalWidth,
        h: i.naturalHeight,
      })),
    }))
    const bytes = await page.screenshot({ path: work + '/' + f.name + '.png' })
    assert.ok(bytes.length > 30000, 'Actual original image pixels must be present')
    if (!f.portraitOnly) assert.ok(info.played.length)
    results.push({ name: f.name, script: f.originalScript, step: f.originalStep, ...info })
    console.log(f.portraitOnly ? 'Rendered original images' : 'Rendered images and playing audio', f.name, info.parts)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(misses, [])
  await fs.writeFile(work + '/verification.json', JSON.stringify({ results, errors, misses }, null, 2))
  console.log('PASS original-media browser verification (' + results.length + ' scene states). ' + work)
} finally {
  await browser?.close()
  server.kill('SIGTERM')
  await fs.writeFile(work + '/server.log', logs.join(''))
}
