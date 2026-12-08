// Real Liquid/WASABI imported checkpoints and original resources in the production player.
// Requires local collection under .cache/liquid-wasabi-20261208/runtime/media-check.json.
import assert from 'node:assert/strict'
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
const require = createRequire(import.meta.url),
  { chromium } = require(process.env.PLAYWRIGHT_PATH || '@playwright/test'),
  sharp = createRequire(new URL('../../web/package.json', import.meta.url))('sharp'),
  baseDir = path.resolve('.cache/liquid-wasabi-20261208/runtime'),
  audit = JSON.parse(await readFile(process.env.LIQUID_WASABI_MEDIA_AUDIT || baseDir + '/media-check.json')),
  work = await mkdtemp(path.join(baseDir, 'browser-')),
  assets = new Map(),
  errors = [],
  missing = [],
  logs = [],
  samples = []
for (const c of audit)
  for (const a of c.assets)
    assets.set(c.gid + '/' + a.src, { body: await readFile(a.file), contentType: a.contentType })
const media = createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1'),
    key = u.pathname.split('/').at(-1) + '/' + u.searchParams.get('path'),
    a = assets.get(key)
  if (!a) missing.push(key)
  res.writeHead(a ? 200 : 404, {
    'Content-Type': a?.contentType || 'text/plain',
    'Content-Length': a?.body.length || 0,
    'Access-Control-Allow-Origin': '*',
  })
  res.end(a?.body)
})
await new Promise((r) => media.listen(0, '127.0.0.1', r))
const probe = createServer()
await new Promise((r) => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise((r) => probe.close(r))
const server = spawn(process.execPath, ['web/server.mjs'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DATA_DIR: work + '/server' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
server.stdout.on('data', (b) => logs.push(String(b)))
server.stderr.on('data', (b) => logs.push(String(b)))
let browser
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch('http://127.0.0.1:' + port + '/health')).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 100))
  }
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH,
    args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console',m=>{if(['warning','error'].includes(m.type()))console.log('browser',m.type(),m.text().slice(0,400))})
  await page.addInitScript(() => {
    window.nativeAudios = []
    const original = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function (...args) {
      window.nativeAudios.push(this)
      return original.apply(this, args)
    }
  })
  await page.goto('http://127.0.0.1:' + port)
  for (const c of audit) {
    await page.evaluate(
      async ({ c, resourceBase }) => {
        window.player?.destroy()
        window.nativeAudios = []
        document.body.replaceChildren()
        const host = document.createElement('div')
        host.style.cssText = 'width:1280px;height:900px'
        document.body.append(host)
        const { createGalPlayer } = await import('/gal-player.js')
        window.player = createGalPlayer({
          container: host,
          reader: {
            node: {},
            resourceBase,
            scene: { format: 'gal-scene/1', adapter: c.gid<'g04'?'yuris::ystb':'silky::mes', ...c.scene },
            item: { itemId: c.id, config: { player: {} } },
          },
          startStep: c.target,
        })
      },
      { c, resourceBase: 'http://127.0.0.1:' + media.address().port + '/native/' + c.gid },
    )
    await page.waitForTimeout(1200)
    await page.waitForTimeout(300)
    if(!c.visualOnly){
    await page.click('.gal-replay-btn')
    await page.waitForFunction(
      () => window.nativeAudios.some((a) => a.currentTime > 0.1),
      {},
      { timeout: 30000 },
    )
    }
    if(c.expectVideo)await page.waitForFunction(()=>window.nativeAudios.some(v=>v.tagName==='VIDEO'&&v.currentTime>0.1&&v.videoWidth>0),{},{timeout:15000})
    if(c.scene.stats?.emote?.resolved){
      await page.waitForFunction(()=>{const c=document.querySelector('.gal-emote');if(!c)return false;const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let k=3;k<d.length;k+=4000)if(d[k])n++;return n>50},{},{timeout:20000})
    }
    const pixels = await page.locator('.gal-stage').screenshot(),
      stats = await sharp(pixels).stats()
    assert.ok(
      stats.channels.some((c) => c.stdev > 10),
      c.id + ' real rendered pixels',
    )
    await writeFile(work + '/' + c.gid + '.png', pixels)
    samples.push({ id: c.gid, step: c.target, voicePlayed: !c.visualOnly })
    console.log('PASS real Liquid/WASABI browser', c.gid, c.visualOnly?'visual checkpoint':'image and voice')
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(missing, [])
  await writeFile(baseDir + '/browser-check.json', JSON.stringify({ work, samples, errors, missing }, null, 2))
  console.log('PASS real Liquid/WASABI player:', work)
} finally {
  await browser?.close()
  media.close()
  server.kill('SIGTERM')
  await writeFile(work + '/server.log', logs.join(''))
}
