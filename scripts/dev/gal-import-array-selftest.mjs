#!/usr/bin/env node
// 「Gal 导入」方案：配置写成数组一次导入多个游戏 + 默认脚本（gal-layout、vndb-v1）的自测
//   - 数组：每个游戏一项，各用自己的 rootDir / adapters / config；某一项目录不存在只记进报告，其余照常
//   - 对象：和以前一样（一个游戏；目录不存在直接报错）
//   - 默认脚本：页面勾了以页面为准；没勾时数组的每个游戏用自己那一项的 defaultMetadataActions
//   - 配置保存：数组原样保存（每项补默认值）；存的脚本列表等于旧默认（只有 gal-layout）时升级成新默认
//   node scripts/dev/gal-import-array-selftest.mjs
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
let pass = 0
let fail = 0
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  <-- ${detail}`}`) }
const J = JSON.stringify
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const work = await mkdtemp(path.join(os.tmpdir(), 'gal-array-'))
const dataDir = path.join(work, 'data')
const gameA = path.join(work, 'games', '游戏A')
const gameB = path.join(work, 'games', '游戏B')
const gameC = path.join(work, 'games', '游戏C')
for (const dir of [dataDir, gameA, gameB, gameC]) await mkdir(dir, { recursive: true })
const port = 8178
const base = `http://127.0.0.1:${port}`
try { await fetch(`${base}/health`); console.error(`端口 ${port} 已被占用`); process.exit(2) } catch { /* 空闲 */ }
// 元数据脚本目录指向一个空目录：这里只看导入时给每个条目排了哪些脚本，不真的跑
const server = spawn(process.execPath, ['web/server.mjs'], { cwd: root, env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1', TAG_SCRIPTS_DIR: path.join(work, 'no-scripts') }, stdio: ['ignore', 'ignore', 'pipe'] })
let serverErr = ''
server.stderr.on('data', (d) => { serverErr += d })
for (let i = 0; i < 100; i++) { try { await fetch(`${base}/health`); break } catch { await sleep(200) } }
const api = async (p, init = {}) => { const r = await fetch(base + p, init); const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) } } catch { return { status: r.status, body: t } } }
const postJson = (p, v) => api(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J(v) })
const importGal = (profileOptions, extra = {}) => {
  const form = new FormData()
  form.set('importProfile', 'gal-import')
  if (profileOptions !== undefined) form.set('profileOptions', typeof profileOptions === 'string' ? profileOptions : J(profileOptions))
  for (const [k, v] of Object.entries(extra)) form.set(k, v)
  return api('/api/library/items?type=gal', { method: 'POST', body: form })
}
const jobsFor = async (itemId) => ((await api('/api/tag-jobs?page=1&limit=200')).body.items || []).filter((job) => job.itemId === itemId)

try {
  // ---- 配置默认值 / 保存 ----
  const cfg0 = (await api('/api/config')).body
  check('默认配置：Gal 导入默认跑 gal-layout、vndb-v1（先后顺序）', J(cfg0.mediaImportProfiles['gal-import'].defaultMetadataActions) === J(['gal-layout', 'vndb-v1']), J(cfg0.mediaImportProfiles['gal-import']))
  const old = await postJson('/api/config', { mediaImportProfiles: { ...cfg0.mediaImportProfiles, 'gal-import': { rootDir: gameA, defaultMetadataActions: ['gal-layout'] } } })
  check('存过的旧默认（只有 gal-layout）自动升级成新默认', J(old.body.mediaImportProfiles['gal-import'].defaultMetadataActions) === J(['gal-layout', 'vndb-v1']), J(old.body.mediaImportProfiles['gal-import']))
  const custom = await postJson('/api/config', { mediaImportProfiles: { ...cfg0.mediaImportProfiles, 'gal-import': { rootDir: gameA, defaultMetadataActions: ['vndb-v1'] } } })
  check('自己改过的脚本列表不动', J(custom.body.mediaImportProfiles['gal-import'].defaultMetadataActions) === J(['vndb-v1']))
  const savedArray = await postJson('/api/config', { mediaImportProfiles: { ...cfg0.mediaImportProfiles, 'gal-import': [{ rootDir: gameA }, { rootDir: gameB, adapters: ['yuris::ystb'], defaultMetadataActions: ['gal-layout'] }, 'bad'] } })
  const sa = savedArray.body.mediaImportProfiles['gal-import']
  check('数组配置原样保存：每项补默认值、旧默认照样升级、不是对象的项丢掉', Array.isArray(sa) && sa.length === 2 && sa[0].rootDir === gameA && J(sa[0].adapters) === J(['uviewer-csv']) && J(sa[1].adapters) === J(['yuris::ystb']) && J(sa[1].defaultMetadataActions) === J(['gal-layout', 'vndb-v1']), J(sa))

  // ---- 对象：一个游戏，和以前一样 ----
  const single = await importGal({ rootDir: gameA, adapters: ['uviewer-csv'] }, { metadataActionIds: 'gal-layout' })
  check('对象配置：导入一个游戏', single.status === 201 && single.body.items?.length === 1 && single.body.report?.imported === 1, J(single.body).slice(0, 300))
  check('返回结果里不带内部用的 actionIdsByItem', single.body && !('actionIdsByItem' in single.body))
  const missing = await importGal({ rootDir: path.join(work, 'nope') })
  check('对象配置：目录不存在 → 直接报错（和以前一样）', missing.status >= 400 && /不存在/.test(J(missing.body)), J(missing))

  // ---- 数组：多个游戏，各用自己的配置 ----
  const arr = await importGal([
    { rootDir: gameB, adapters: ['yuris::ystb'], config: { game: { id: 'demo-b', title: '游戏B 正式名' } } },
    { rootDir: path.join(work, 'nope'), adapters: ['bishop::bsx'] },
    { rootDir: gameC, adapters: ['bishop::bsx'], defaultMetadataActions: ['vndb-v1'] },
  ])
  const items = arr.body.items || []
  const byRoot = (dir) => items.find((item) => item.source?.path?.endsWith(path.basename(dir)))
  check('数组配置：存在的两个游戏都导入了，各自一个条目', arr.status === 201 && items.length === 2 && byRoot(gameB) && byRoot(gameC), J(arr.body).slice(0, 400))
  check('每个游戏用自己的 adapters 和 config（游戏 B 的标题取 config.game.title）', J(byRoot(gameB)?.adapters) === J(['yuris::ystb']) && byRoot(gameB)?.title === '游戏B 正式名' && J(byRoot(gameC)?.adapters) === J(['bishop::bsx']), J(items.map((i) => [i.title, i.adapters])))
  const r = arr.body.report
  check('报告：新建 2；不存在的那一项记进 errors（标明第几项），不影响其它', r?.imported === 2 && r.errors?.length === 1 && /第 2 项/.test(r.errors[0].dir) && r.entries?.length === 3, J(r))
  await sleep(500)
  const jobsB = await jobsFor(byRoot(gameB).itemId)
  const jobsC = await jobsFor(byRoot(gameC).itemId)
  check('页面没勾脚本：每个游戏用自己那一项的 defaultMetadataActions（B 用默认，C 只要 vndb-v1）', J(jobsB[0]?.scriptIds) === J(['gal-layout', 'vndb-v1']) && J(jobsC[0]?.scriptIds) === J(['vndb-v1']), J([jobsB.map((j) => j.scriptIds), jobsC.map((j) => j.scriptIds)]))
  const picked = await importGal([{ rootDir: gameB, adapters: ['yuris::ystb'] }, { rootDir: gameC, adapters: ['bishop::bsx'], defaultMetadataActions: ['vndb-v1'] }], { metadataActionIds: 'gal-layout' })
  await sleep(500)
  const latest = async (dir) => (await jobsFor(byRoot(dir).itemId)).map((j) => J(j.scriptIds))
  check('页面勾了脚本：所有游戏都以页面为准（再导入一次 = 原地更新）', picked.body.report?.updated === 2 && (await latest(gameB)).includes(J(['gal-layout'])) && (await latest(gameC)).includes(J(['gal-layout'])), J([picked.body.report, await latest(gameB), await latest(gameC)]))
  const emptyArr = await importGal([])
  check('空数组：报错', emptyArr.status >= 400 && /空数组/.test(J(emptyArr.body)), J(emptyArr))
  const badItem = await importGal([{ rootDir: gameB }, 5])
  check('数组里有不是对象的项：报错并指出第几项', badItem.status >= 400 && /第 2 项/.test(J(badItem.body)), J(badItem))
  // 请求里不带配置：用已保存的（这里保存的是数组）
  const viaSaved = await importGal(undefined)
  check('请求里不带配置：用已保存的数组配置（游戏 A、B）', viaSaved.status === 201 && (viaSaved.body.items || []).length === 2, J(viaSaved.body).slice(0, 300))
} finally {
  server.kill()
  await rm(work, { recursive: true, force: true }).catch(() => {})
  if (fail && serverErr) console.log(serverErr.slice(-2000))
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
