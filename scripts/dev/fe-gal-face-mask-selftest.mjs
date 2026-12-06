import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { encodePng } from '../../web/library/gal/bgi.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  errors = [],
  png = encodePng(100, 10, 4, Buffer.from(Array.from({ length: 1000 }, () => [255, 0, 0, 255]).flat())),
  server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://localhost')
      if (u.pathname === '/') {
        res.end('<!doctype html><body>')
        return
      }
      if (u.pathname === '/image') {
        res.setHeader('Content-Type', 'image/png')
        res.end(png)
        return
      }
      if (!/^\/[\w.-]+\.js$/.test(u.pathname)) {
        res.writeHead(404)
        res.end()
        return
      }
      res.setHeader('Content-Type', 'text/javascript')
      res.end(await readFile('web/static' + u.pathname))
    } catch {
      res.writeHead(404)
      res.end()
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
  const pixels = await page.evaluate(async () => {
    const { createOverlayLayer } = await import('/gal-stand.js'),
      layer = createOverlayLayer({ parent: document.body, url: () => '/image', animated: false }),
      stage = [100, 10]
    await layer.set([
      { slot: 'back', rect: [0, 0, 100, 10], color: '#0000ff', stage, z: 0 },
      { slot: 'face', src: 'red', stage, fadeRight: [40, 60], z: 1 },
    ])
    const c = layer.canvas,
      x = c.getContext('2d'),
      result = [0.2, 0.5, 0.8].map((f) => [
        ...x.getImageData(Math.round(c.width * f), Math.round(c.height / 2), 1, 1).data,
      ])
    layer.destroy()
    return result
  })
  assert.deepEqual(pixels[0], [255, 0, 0, 255])
  assert.deepEqual(pixels[2], [0, 0, 255, 255])
  assert.ok(pixels[1][0] > 80 && pixels[1][2] > 80)
  assert.equal(pixels[1][3], 255)
  assert.deepEqual(errors, [])
  console.log('PASS FACE gradient uses native source coordinates and preserves unrelated blue background pixels')
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
}
