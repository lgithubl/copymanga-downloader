// Deterministic canvas pixels: finite pan/zoom, diff replacement and pause.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { encodePng } from '../../web/library/gal/bgi.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test')
const bytes = encodePng(20, 20, 4, Buffer.from(Array.from({ length: 400 }, () => [255, 0, 0, 255]).flat())),
  errors = []
const server = createServer(async (req, res) => {
  try {
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html')
      return res.end('<body>')
    }
    if (req.url.startsWith('/image')) {
      res.setHeader('Content-Type', 'image/png')
      return res.end(bytes)
    }
    if (!/^\/[\w.-]+\.js$/.test(req.url)) return res.end()
    res.setHeader('Content-Type', 'text/javascript')
    res.end(await readFile('web/static' + req.url))
  } catch (e) {
    res.writeHead(500)
    res.end(String(e))
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
let browser
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const page = await browser.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('http://127.0.0.1:' + server.address().port)
  const result = await page.evaluate(async () => {
    window.clock = 0
    Object.defineProperty(performance, 'now', { value: () => clock })
    let id = 0
    const callbacks = new Map()
    window.requestAnimationFrame = (cb) => {
      callbacks.set(++id, cb)
      return id
    }
    window.cancelAnimationFrame = (id) => callbacks.delete(id)
    const tick = (t) => {
      clock = t
      const list = [...callbacks.values()]
      callbacks.clear()
      for (const fn of list) fn(t)
    }
    const { createOverlayLayer } = await import('/gal-stand.js')
    const layer = createOverlayLayer({ parent: document.body, url: (src) => '/image?' + src })
    const m = { key: 'native', from: [0, 0], to: [100, 0], fromScale: [1, 1], toScale: [2, 2], seconds: 1 }
    let spec = {
      slot: 'native',
      src: 'base',
      stage: [320, 240],
      fit: 'none',
      x: 100,
      y: 0,
      scaleX: 2,
      scaleY: 2,
      motion: m,
    }
    const bounds = () => {
      const b = layer.canvas.getContext('2d').getImageData(0, 540, 1920, 1).data
      let left = -1,
        right = -1
      for (let x = 0; x < 1920; x++)
        if (b[x * 4 + 3] > 200) {
          if (left < 0) left = x
          right = x
        }
      return { left, right, width: right - left + 1 }
    }
    await layer.set([spec], { live: true })
    const first = bounds()
    tick(500)
    const middle = bounds()
    spec = { ...spec, src: 'difference' }
    await layer.set([spec], { live: true })
    const replaced = bounds()
    tick(750)
    const beforePause = bounds()
    layer.setPaused(true)
    tick(2000)
    const paused = bounds(),
      pausedRaf = callbacks.size
    layer.setPaused(false)
    tick(2250)
    const end = bounds(),
      finishedRaf = callbacks.size
    clock = 3000
    const cycle = {
      key: 'shake',
      period: 0.4,
      loop: true,
      tracks: [
        { property: 'x', from: 0, to: -10, at: 0, seconds: 0.2 },
        { property: 'x', from: -10, to: 0, at: 0.2, seconds: 0.2 },
      ],
    }
    await layer.set([{ ...spec, motion: { ...m, key: 'combined' }, cycle }], { live: true, reset: true })
    tick(3500)
    const combined = bounds()
    clock = 4000
    await layer.set(
      [{ ...spec, alpha: 0, motion: { ...m, key: 'fade', from: [0, 0], to: [0, 0], fromAlpha: 1, toAlpha: 0 } }],
      { live: true },
    )
    const fadeStart = bounds()
    tick(4500)
    const alpha = Math.max(
      ...Array.from(layer.canvas.getContext('2d').getImageData(0, 540, 1920, 1).data).filter((_, i) => i % 4 === 3),
    )
    tick(5000)
    const invisible = Number(layer.canvas.dataset.parts),
      fadeRaf = callbacks.size
    clock = 6000
    const channel = (from, to) => ({ from, to, seconds: 1, ease: 0 })
    const depthMotion = {
      key: 'depth',
      projection: 'eris-depth',
      from: [0, 0],
      to: [25, 0],
      seconds: 1,
      channels: {
        x: channel(0, 50),
        y: channel(0, 0),
        depth: channel(200, 300),
        scaleX: channel(1, 1),
        scaleY: channel(1, 1),
        alpha: channel(1, 1),
      },
    }
    await layer.set([{ ...spec, alpha: 1, x: 25, scaleX: 0.5, scaleY: 0.5, motion: depthMotion }], {
      live: true,
      reset: true,
    })
    const depthFirst = bounds()
    tick(6500)
    const depthMiddle = bounds()
    layer.setPaused(true)
    tick(7000)
    const depthPaused = bounds()
    layer.setPaused(false)
    tick(7500)
    const depthEnd = bounds(),
      depthRaf = callbacks.size
    layer.destroy()
    return {
      depthFirst,
      depthMiddle,
      depthPaused,
      depthEnd,
      depthRaf,
      first,
      middle,
      replaced,
      beforePause,
      paused,
      pausedRaf,
      end,
      finishedRaf,
      combined,
      fadeStart,
      alpha,
      invisible,
      fadeRaf,
    }
  })
  assert.equal(result.first.width, 90)
  assert.ok(Math.abs(result.middle.width - 135) <= 1)
  assert.ok(
    Math.abs(result.middle.left - result.replaced.left) <= 1 &&
      Math.abs(result.middle.width - result.replaced.width) <= 1,
    'same motion survives source replacement within raster edge rounding',
  )
  assert.deepEqual(result.paused, result.beforePause)
  assert.equal(result.pausedRaf, 0)
  assert.equal(result.end.width, 180)
  assert.equal(result.finishedRaf, 0)
  assert.ok(
    Math.abs(result.combined.width - 135) <= 1,
    'cycle must retain interpolated zoom, not overwrite it with terminal zoom',
  )
  assert.ok(result.fadeStart.width > 0)
  assert.ok(result.alpha >= 120 && result.alpha <= 135)
  assert.equal(result.invisible, 0)
  assert.equal(result.fadeRaf, 0)
  assert.equal(result.depthFirst.width, 90)
  assert.ok(Math.abs(result.depthMiddle.width - 90 / Math.SQRT2) <= 1)
  assert.deepEqual(result.depthPaused, result.depthMiddle)
  assert.equal(result.depthEnd.width, 45)
  assert.equal(result.depthRaf, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS deterministic canvas pan/zoom pixels, same-clock diff, pause/resume, finite RAF stop, cycle composition and fade to zero',
    JSON.stringify(result),
  )
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
}
