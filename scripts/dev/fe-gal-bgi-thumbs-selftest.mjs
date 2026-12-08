// Production card component, actual reader payloads and decoded original thumbnails.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(import.meta.url), { chromium } = require(process.env.PLAYWRIGHT_PATH || '@playwright/test')
const base = '.cache/sprite-20261208', rows = JSON.parse(await readFile(base + '/thumbnail-check.json')), assets = new Map(), errors = [], missing = [], samples = []
for (const r of rows) for (const image of r.images) assets.set(r.itemId + '/' + image.path, image)
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost')
    if (u.pathname.endsWith('/resource')) {
      const gid = u.pathname.split('/').at(-2), key = gid + '/' + u.searchParams.get('path'), image = assets.get(key)
      if (!image) { missing.push(key); res.writeHead(404); res.end(); return }
      res.writeHead(200, { 'Content-Type': image.contentType }); res.end(await readFile(image.file)); return
    }
    if (u.pathname.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}'); return }
    if (u.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><link rel="stylesheet" href="/style.css"><main id="host"></main>'); return }
    const file = path.resolve('web/static', '.' + u.pathname)
    if (!file.startsWith(path.resolve('web/static') + path.sep)) throw Error('path')
    res.writeHead(200, { 'Content-Type': file.endsWith('.css') ? 'text/css' : 'text/javascript' }); res.end(await readFile(file))
  } catch (e) { res.writeHead(500); res.end(e.message) }
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
let browser
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('http://127.0.0.1:' + server.address().port)
  for (const row of rows) for (const mode of ['groups', 'cards']) {
    await page.evaluate(async ({ reader, itemId }) => {
      window.browserView?.destroy?.()
      const host = document.querySelector('#host'); host.replaceChildren()
      const { createGalBrowser } = await import('/gal-browse.js')
      window.browserView = createGalBrowser({ container: host, reader: { ...reader, resourceBase: '/api/library/items/gal/' + itemId + '/resource' } })
      for (const img of host.querySelectorAll('.gal-card-thumb img')) img.loading = 'eager'
    }, { reader: row[mode], itemId: row.itemId })
    const images = page.locator('.gal-card-thumb img')
    assert.ok(await images.count() > 0, row.gid + mode + ': real cards contain image elements')
    await page.waitForFunction(() => [...document.querySelectorAll('.gal-card-thumb img')].every(img => img.complete && img.naturalWidth > 0), {}, { timeout: 20000 })
    samples.push({ gid: row.gid, mode, loaded: await images.count() })
    await page.screenshot({ path: base + '/thumbnails-' + row.gid + '-' + mode + '.png' })
  }
  assert.deepEqual(missing, [])
  assert.deepEqual(errors, [])
  await writeFile(base + '/thumbnail-browser-check.json', JSON.stringify({ samples, missing, errors }, null, 2))
  console.log('PASS production BGI browser role/scene cards', JSON.stringify(samples))
} finally { await browser?.close(); await new Promise(r => server.close(r)) }
