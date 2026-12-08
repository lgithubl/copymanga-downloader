// Run gal-common-catalog-views-selftest.mjs first to create the small ExHIBIT fixture.
import assert from 'node:assert/strict'
import { readFile, mkdtemp, cp, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import path from 'node:path'
import { createGalHandler } from '../../web/library/types/gal.mjs'
const { root, config } = JSON.parse(await readFile('.cache/common-catalog-views-fixture.json'))
const work = await mkdtemp(path.resolve('.cache/common-catalog-browser-')), dataDir = work + '/data', second = work + '/second'
await cp(root, second, { recursive: true })
const h = createGalHandler({ dataDir, safeSegment: String, pathExists: async p => existsSync(p), getConfig: () => ({}) })
const ids = []
for (const sourcePath of [root, second]) {
  const item = (await h.importFromSource({ sourcePath, options: { adapters: ['exhibit::rld'], config } })).items[0]
  ids.push(item.itemId)
}
const probe = createServer()
await new Promise(r => probe.listen(0, '127.0.0.1', r))
const port = probe.address().port
await new Promise(r => probe.close(r))
const base = 'http://127.0.0.1:' + port, logs = [], errors = [], writes = []
const server = spawn(process.execPath, ['web/server.mjs'], { env: { ...process.env, DATA_DIR: dataDir, HOST: '127.0.0.1', PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] })
server.stdout.on('data', b => logs.push(String(b))); server.stderr.on('data', b => logs.push(String(b)))
let browser
try {
  let ready = false
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/health')).ok) { ready = true; break } } catch {} await new Promise(r => setTimeout(r, 100)) }
  assert.ok(ready, logs.join(''))
  const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || '@playwright/test')
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', req => { if (!['GET', 'HEAD'].includes(req.method()) && !/\/reading-progress|\/progress|\/history$/.test(req.url())) writes.push(req.method() + ' ' + req.url()) })
  const open = async id => { await page.goto('about:blank'); await page.goto(base + '/#/media/gal/' + id + '/main'); await page.waitForLoadState('networkidle'); await page.waitForSelector('.gal-card-title'); if (!await page.locator('.gal-browse-more-menu').isVisible()) await page.locator('.gal-browse-more-btn').click(); await page.waitForSelector('.gal-browse-more-menu:not([hidden])', { timeout: 5000 }) }
  const box = () => page.locator('.gal-view-rule[data-view="ss"]')
  await open(ids[0])
  assert.equal(await box().locator('input').inputValue(), '')
  assert.match(await box().innerText(), /未启用/)
  assert.equal(await page.locator('.gal-card-title').filter({ hasText: '特殊场景（匹配）' }).count(), 0)
  await box().locator('input').fill('^100')
  await box().getByRole('button', { name: '应用', exact: true }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.gal-card.is-script')].length === 2)
  assert.equal(new URL(page.url()).hash.includes('catalog-view-ss'), true, 'apply opens the matched folder')
  await open(ids[1])
  assert.equal(await box().locator('input').inputValue(), '', 'another game remains off')
  assert.match(await box().innerText(), /未启用/)
  await open(ids[0])
  assert.equal(await box().locator('input').inputValue(), '^100', 'rule survives reload for its own game')
  assert.match(await box().innerText(), /命中 2 个/)
  await box().locator('input').fill('')
  await box().getByRole('button', { name: '应用', exact: true }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.gal-card-title')].some(x => x.textContent === '剧情'))
  if (!await page.locator('.gal-browse-more-menu').isVisible()) await page.locator('.gal-browse-more-btn').click()
  assert.match(await box().innerText(), /未启用/)
  assert.equal(await page.locator('.gal-card-title').filter({ hasText: '特殊场景（匹配）' }).count(), 0, 'clear hides the extra folder')
  await box().locator('input').fill('2001_H')
  await box().getByRole('button', { name: '应用', exact: true }).click()
  await page.waitForFunction(() => document.querySelectorAll('.gal-card.is-script').length === 1)
  if (!await page.locator('.gal-browse-more-menu').isVisible()) await page.locator('.gal-browse-more-btn').click()
  await box().getByRole('button', { name: /恢复默认/ }).click()
  await page.waitForFunction(() => [...document.querySelectorAll('.gal-card-title')].some(x => x.textContent === '剧情'))
  assert.equal((await page.evaluate(id => JSON.parse(localStorage.getItem('copymanga.gal.view.' + id) || '{}'), ids[0])).viewRules, undefined)
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [], 'matching only changes browser-local rules, not server metadata')
  await page.screenshot({ path: work + '/disabled.png' })
  await writeFile(work + '/result.json', JSON.stringify({ ids, errors, writes, passed: true }, null, 2))
  console.log('PASS actual ExHIBIT browser default-off / apply / reload / game isolation / clear / reset:', work)
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0]
  if (page) { await page.screenshot({ path: work + '/failure.png' }); await writeFile(work + '/failure.html', await page.content()); console.error('FAILURE ARTIFACTS', work, page.url(), JSON.stringify(errors)) }
  throw error
} finally { await browser?.close(); server.kill() }
