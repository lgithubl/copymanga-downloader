import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { encodePng } from '../../web/library/gal/bgi.mjs'
import { nekoMotion } from '../../web/library/gal/nekosdk-animation.mjs'
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test')
const png = encodePng(100, 100, 4, Buffer.from(Array.from({ length: 10000 }, () => [255, 0, 0, 255]).flat()))
const server = createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost')
    if (u.pathname === '/') {
      res.setHeader('Content-Type', 'text/html')
      res.end('<link rel="stylesheet" href="/style.css"><div id="host" style="width:1000px;height:800px"></div>')
      return
    }
    if (u.pathname === '/image') {
      res.setHeader('Content-Type', 'image/png')
      res.end(png)
      return
    }
    if (!/^\/[\w-]+\.(js|css)$/.test(u.pathname)) {
      res.writeHead(404)
      res.end()
      return
    }
    res.setHeader('Content-Type', u.pathname.endsWith('.css') ? 'text/css' : 'text/javascript')
    res.end(await readFile('web/static' + u.pathname))
  } catch (error) {
    res.writeHead(500)
    res.end(error.message)
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
let browser
try {
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  const context = await browser.newContext()
  const page = await context.newPage(),
    errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('http://127.0.0.1:' + server.address().port)
  const cycle = nekoMotion(
    'relative_pos_x,-10,0,200,liner\nrelative_pos_x,10,200,200,liner',
    {},
    { key: 'neko:fixture', loop: true },
  ).cycle
  await page.evaluate(async (cycle) => {
    const { createGalPlayer } = await import('/gal-player.js')
    window.mount = (key, kind = 'neko') => {
      window.player?.destroy()
      const host = document.querySelector('#host')
      host.replaceChildren()
      const scene = {
        adapter: kind === 'neko' ? 'nekosdk::advscript2' : 'other',
        steps: [
          {
            commands: [
              {
                op: 'overlay',
                slot: 'cg',
                src: 'test',
                stage: [320, 240],
                fit: 'none',
                cycle: kind === 'neko' ? cycle : null,
              },
              { op: 'text', segments: [{ text: 'Shake settings' }] },
            ],
          },
        ],
      }
      window.player = createGalPlayer({
        container: host,
        reader: { scene, node: { markers: [] }, resourceBase: '/image' },
        viewKey: key,
      })
    }
    mount('A')
  }, cycle)
  await page.waitForFunction(() => Number(document.querySelector('canvas.gal-overlay')?.dataset.parts) > 0)
  await page.locator('.gal-cfg').click()
  assert.ok(await page.locator('.gal-neko-shake-enabled').isChecked())
  for (const [selector, value] of [
    ['.gal-neko-shake-frequency', '25'],
    ['.gal-neko-shake-amplitude', '30'],
  ])
    await page.locator(selector).evaluate((e, v) => {
      e.value = v
      e.dispatchEvent(new Event('input', { bubbles: true }))
    }, value)
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('copymanga.gal.view.A')).nekoShake), {
    enabled: true,
    frequency: 25,
    amplitude: 30,
  })
  await page.locator('.gal-neko-shake-enabled').uncheck()
  await page.waitForTimeout(100)
  const frame = await page.evaluate(() => document.querySelector('canvas.gal-overlay').toDataURL())
  await page.waitForTimeout(250)
  assert.equal(await page.evaluate(() => document.querySelector('canvas.gal-overlay').toDataURL()), frame)
  await page.locator('.gal-neko-shake-enabled').check()
  await page.waitForTimeout(120)
  assert.notEqual(await page.evaluate(() => document.querySelector('canvas.gal-overlay').toDataURL()), frame)
  await page.locator('.gal-neko-shake-enabled').uncheck()
  await page.evaluate(() => mount('A'))
  assert.equal(await page.locator('.gal-neko-shake-enabled').isChecked(), false)
  assert.equal(await page.locator('.gal-neko-shake-frequency').inputValue(), '25')
  assert.equal(await page.locator('.gal-neko-shake-amplitude').inputValue(), '30')
  await page.evaluate(() => mount('B'))
  assert.equal(await page.locator('.gal-neko-shake-enabled').isChecked(), true)
  assert.equal(await page.locator('.gal-neko-shake-frequency').inputValue(), '100')
  // Global factors multiply local factors without rewriting either game's preferences.
  for (const [selector,value] of [['.gal-neko-shake-global-frequency','50'],['.gal-neko-shake-global-amplitude','40']]) {
    await page.locator(selector).evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))},value)
  }
  assert.match(await page.locator('.gal-neko-shake-effective').textContent(),/频率 50% \/ 幅度 40%/)
  await page.evaluate(()=>mount('A'))
  await page.locator('.gal-cfg').click()
  await page.locator('.gal-neko-shake-enabled').check()
  assert.match(await page.locator('.gal-neko-shake-effective').textContent(),/频率 12.5% \/ 幅度 12%/)
  assert.equal(await page.locator('.gal-neko-shake-frequency').inputValue(),'25')
  const otherTab=await page.context().newPage()
  await otherTab.goto('http://127.0.0.1:'+server.address().port)
  await otherTab.evaluate(()=>localStorage.setItem('copymanga.gal.nekoShake.global',JSON.stringify({enabled:false,frequency:50,amplitude:40})))
  await page.waitForFunction(()=>!document.querySelector('.gal-neko-shake-global-enabled').checked)
  assert.equal(await page.locator('.gal-neko-shake-effective').textContent(),'已关闭')
  assert.ok(await page.locator('.gal-neko-shake-frequency').isDisabled())
  await page.waitForTimeout(100)
  const stopped=await page.evaluate(()=>document.querySelector('canvas.gal-overlay').toDataURL())
  await page.waitForTimeout(250)
  assert.equal(await page.evaluate(()=>document.querySelector('canvas.gal-overlay').toDataURL()),stopped)
  await page.evaluate(()=>mount('B'))
  assert.equal(await page.locator('.gal-neko-shake-global-enabled').isChecked(),false)
  assert.equal(await page.locator('.gal-neko-shake-enabled').isChecked(),true)
  assert.equal(await page.locator('.gal-neko-shake-effective').textContent(),'已关闭')
  await otherTab.evaluate(()=>localStorage.setItem('copymanga.gal.nekoShake.global',JSON.stringify({enabled:true,frequency:50,amplitude:40})))
  await page.waitForFunction(()=>document.querySelector('.gal-neko-shake-global-enabled').checked)
  assert.match(await page.locator('.gal-neko-shake-effective').textContent(),/频率 50% \/ 幅度 40%/)
  await otherTab.close()
  await page.evaluate(() => mount('A', 'other'))
  assert.equal(
    await page.locator('.gal-neko-shake-enabled').evaluate((e) => e.closest('.gal-set-section').hidden),
    true,
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS player UI shake toggle freezes/resumes pixels, percentages persist per game, global factors multiply local values, cross-tab global off freezes all games, other adapters hide controls',
  )
} finally {
  await browser?.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
}
