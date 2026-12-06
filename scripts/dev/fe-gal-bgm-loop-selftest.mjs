// Real browser audio playback: explicit native loop regions and legacy whole-file loops.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test')
const rate = 16000,
  samples = rate * 2,
  wav = Buffer.alloc(44 + samples * 2)
wav.write('RIFF')
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(rate, 24)
wav.writeUInt32LE(rate * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(samples * 2, 40)
for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(Math.sin((i * Math.PI * 880) / rate) * 3000), 44 + i * 2)
const errors = [],
  server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost')
      if (url.pathname === '/') {
        res.setHeader('Content-Type', 'text/html')
        res.end('<!doctype html><body>')
        return
      }
      if (url.pathname === '/tone.wav') {
        res.setHeader('Content-Type', 'audio/wav')
        res.end(wav)
        return
      }
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204)
        res.end()
        return
      }
      if (!/^\/[\w.-]+\.(?:js|css)$/.test(url.pathname)) throw Error('route')
      res.setHeader('Content-Type', url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css')
      res.end(await readFile('web/static' + url.pathname))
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
    args: ['--autoplay-policy=no-user-gesture-required'],
  })
  const page = await browser.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('http://127.0.0.1:' + server.address().port)
  await page.evaluate(async () => {
    const Native = window.Audio
    window.audios = []
    window.times = []
    window.Audio = function (src) {
      const a = new Native(src)
      audios.push(a)
      a.addEventListener('timeupdate', () => times.push(a.currentTime))
      return a
    }
    window.Audio.prototype = Native.prototype
    const { createGalPlayer } = await import('/gal-player.js')
    window.openPlayer = (loopRegion) => {
      window.player?.destroy()
      document.body.replaceChildren()
      const host = document.createElement('div')
      document.body.append(host)
      window.player = createGalPlayer({
        container: host,
        reader: {
          resourceBase: location.origin + '/tone.wav',
          node: { markers: [] },
          scene: {
            format: 'gal-scene/1',
            steps: [
              {
                index: 0,
                commands: [
                  { op: 'bgm', src: 'tone', ...(loopRegion ? { loopRegion } : {}) },
                  { op: 'text', segments: [{ text: 'audio test' }] },
                ],
              },
            ],
          },
        },
      })
    }
    openPlayer([0.15, 0.35])
  })
  await page.waitForFunction(() => audios.some((a) => !a.paused && a.currentTime > 0))
  await page.waitForTimeout(1800)
  const result = await page.evaluate(() => ({ times, loop: audios.at(-1).loop, paused: audios.at(-1).paused }))
  assert.equal(result.loop, false)
  assert.equal(result.paused, false)
  assert.ok(result.times.filter((t, i) => i && t < result.times[i - 1] - 0.05).length >= 2, JSON.stringify(result))
  await page.evaluate(() => openPlayer(null))
  await page.waitForFunction(() => audios.at(-1).loop && !audios.at(-1).paused)
  await page.evaluate(() => player.destroy())
  assert.ok(await page.evaluate(() => audios.every((a) => a.paused)))
  assert.deepEqual(errors, [])
  console.log('PASS real browser BGM interval repeats, legacy whole-file looping, replacement and destroy cleanup')
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
}
