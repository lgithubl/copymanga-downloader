#!/usr/bin/env node
// RJ 脚本支持 Gal + 标签统一映射（scriptTagMap）的自测，不连外网（DLsite 数据走脚本自己的缓存，cacheOnly）：
//   - 媒体条目：新旧两版 rj-dlsite-v1 在同样的输入上产出完全一样（除了 DL脚本 版本标签）—— 原有行为不变
//   - 从路径找编号：只在标题 / 章节文件名都没有时才找；nearest / all；没配置 pathFields 不找
//   - Gal：默认跳过；打开后从上层目录取到编号，DLsite 信息（dlsite / productId）能存下，字段映射的系列规则能用
//   - scriptTagMap：drop / values / prefix / rules、顺序、去重、互斥组跟着改名、改映射会重跑并替换旧名字、
//     手动改标签按改名后的组认、不配置不改
//   node scripts/dev/rj-gal-tagmap-selftest.mjs
import { execFileSync, spawn } from 'node:child_process'
import http from 'node:http'
import { createRequire } from 'node:module'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { compileTagMap, mapTags, mapTagGroups, resolveScriptOptions } = await import(path.join(root, 'web/library/script-options.mjs'))
const rjNew = await import(path.join(root, 'scripts/tag-scripts/rj-dlsite-v1/main.js'))
let pass = 0
let fail = 0
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  <-- ${detail}`}`) }
const J = JSON.stringify
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const work = await mkdtemp(path.join(os.tmpdir(), 'rj-gal-'))

// ---- DLsite 缓存（脚本 cacheOnly 时只读缓存，不请求）----
const detail = (productId, extra = {}) => ({
  productId, site: 'maniax', status: 'found', title: `作品${productId}`, circle: '枕', cover: '', workType: 'ゲーム', age: '全年齢',
  genres: ['学園もの', '巨乳'], creators: ['作者甲'], voiceActors: ['声优甲'], series: [], releaseDate: '2023-02-24',
  fetchedAt: new Date().toISOString(), cacheVersion: 2, ...extra,
})
async function seedCache(dir, ids) {
  await mkdir(dir, { recursive: true })
  for (const id of ids) await writeFile(path.join(dir, `${id}.json`), J(detail(id)))
}

// ================= 纯函数 =================
{
  const m = compileTagMap({ drop: ['DL站点'], values: { DL标签: { '学園もの': '校园', 'ゴミ': '' } }, prefix: { DL社团: '社团', DL标签: '', DL发售日: '发售日期' }, rules: [{ match: '^DL年龄: 全年齢$', replace: '年龄: 全年龄' }, { match: '(' }] })
  const out = mapTags(['DL站点: maniax', 'DL社团: 枕', 'dl社团：枕', 'DL标签: 学園もの', 'DL标签: ゴミ', 'DL标签: 巨乳', 'DL年龄: 全年齢', 'DL发售日: 2023-02-24', '无前缀', '社团: 枕'], m)
  check('映射：drop 丢前缀 / values 换值（"" = 丢掉）/ prefix 改名（"" = 去掉前缀）/ rules 正则；大小写和全角冒号都认；映射后重复的去掉', J(out) === J(['社团: 枕', '校园', '巨乳', '年龄: 全年龄', '发售日期: 2023-02-24', '无前缀']), J(out))
  check('映射：无效的正则忽略并报出来', m.errors.length === 1 && /无效/.test(m.errors[0]))
  check('互斥组跟着改名：丢掉的、去掉前缀的不再是组', J(mapTagGroups(['DL站点', 'DL发售日', 'DL标签', 'DL年龄'], m)) === J(['发售日期', 'DL年龄']))
  const g = compileTagMap({ rules: [{ match: '\\s+', replace: '', flags: 'g' }, { match: 'a', replace: 'b' }] })
  check('rules：flags 带 g 时一个标签里的所有匹配都换；不带只换第一处', J(mapTags(['声优: 手塚 りょ う こ', 'aaa'], g)) === J(['声优:手塚りょうこ', 'baa']), J(mapTags(['声优: 手塚 りょ う こ', 'aaa'], g)))
  check('不配置映射：原样', J(mapTags(['DL社团: 枕'], compileTagMap(null))) === J(['DL社团: 枕']))
  const r = resolveScriptOptions({ defaultOptions: { a: 1 }, userOptions: { byType: { gal: { scriptTagMap: { prefix: { x: 'y' } } } } }, type: 'gal' })
  check('scriptTagMap 归服务端：不传给脚本，单独返回；可以放在 byType 里', !('scriptTagMap' in r.options) && r.tagMap?.prefix?.x === 'y' && !resolveScriptOptions({ userOptions: { byType: { gal: { scriptTagMap: {} } } }, type: 'media' }).tagMap)
  const near = { pathFields: ['source.path'], pathStrategy: 'nearest' }
  check('路径找编号 nearest：/xxx/xx/RJ01234567/游戏 → RJ01234567；多层取离作品最近的', rjNew.productIdsFromPaths({ source: { path: '/xxx/xx/RJ01234567/游戏' } }, near).ids[0] === 'RJ01234567' && J(rjNew.productIdsFromPaths({ source: { path: '/合集/RJ111111 系列/RJ222222 续作/game' } }, near).ids) === J(['RJ222222']))
  check('路径找编号 all：整条路径里的都要；没配置 pathFields 不找', J(rjNew.productIdsFromPaths({ source: { path: '/合集/RJ111111/RJ222222/game' } }, { ...near, pathStrategy: 'all' }).ids) === J(['RJ111111', 'RJ222222']) && rjNew.productIdsFromPaths({ source: { path: '/RJ444444/x' } }, {}).ids.length === 0)
}

// ================= 媒体条目：新旧两版产出一样 =================
{
  const oldFile = path.join(work, 'rj-old.mjs')
  // 对比基准：这次改动之前提交的版本（b3b7a11 时的 rj-dlsite-v1）
  await writeFile(oldFile, execFileSync('git', ['show', 'b3b7a11:scripts/tag-scripts/rj-dlsite-v1/main.js'], { cwd: root }))
  const rjOld = await import(oldFile)
  const oldManifest = JSON.parse(execFileSync('git', ['show', 'b3b7a11:scripts/tag-scripts/rj-dlsite-v1/manifest.json'], { cwd: root }).toString())
  const newManifest = JSON.parse(execFileSync('git', ['show', 'HEAD:scripts/tag-scripts/rj-dlsite-v1/manifest.json'], { cwd: root }).toString().length ? (await import('node:fs')).readFileSync(path.join(root, 'scripts/tag-scripts/rj-dlsite-v1/manifest.json'), 'utf8') : '{}')
  const cacheDir = path.join(work, 'media-cache')
  await seedCache(cacheDir, ['RJ01000001', 'RJ01000002', 'RJ01000003'])
  const cases = [
    { title: '[社团] RJ01000001 作品', units: [] },
    { title: '合集', units: [{ unitId: 'u1', fileName: 'RJ01000002/01.mp3', title: '01' }] },
    { title: 'RJ01000001 与 RJ01000003', units: [] },
    { title: '没有编号', units: [], origin: { sourcePath: '/input/RJ01000002/作品' } },
  ]
  let same = 0
  const diffs = []
  for (const c of cases) {
    const item = { title: c.title, productId: '', origin: c.origin }
    const run = (mod, manifest) => mod.generateTags({ item, units: c.units, cacheDir, type: 'media', selectedUnitIds: [], script: { version: 'x', options: { ...resolveScriptOptions({ defaultOptions: manifest.options, userOptions: { cacheOnly: true }, type: 'media' }).options } } })
    const a = await run(rjOld, oldManifest)
    const b = await run(rjNew, newManifest)
    const strip = (o) => J({ ...o, logs: undefined, itemTags: o.itemTags.filter((t) => !/^DL脚本/.test(t)) })
    if (strip(a) === strip(b)) same++
    else diffs.push({ title: c.title, old: a.itemTags, new: b.itemTags })
  }
  check('媒体条目：新旧两版产出完全一样（标签、itemPatch；含「媒体条目不看 origin 路径」）', same === cases.length, J(diffs))
  check('媒体条目实际拿到的配置和改动前一样（新选项只在 byType.gal 下）', J(resolveScriptOptions({ defaultOptions: oldManifest.options, type: 'media' }).options) === J((({ newPageParse, ...rest }) => (newPageParse?.enabled === false ? rest : { newPageParse, ...rest }))(resolveScriptOptions({ defaultOptions: newManifest.options, type: 'media' }).options)))
  // 1.2.1 新增的 newPageParse 默认关：媒体条目拿到的必须是 { enabled: false }
  check('newPageParse 默认关闭（media / gal 都是）', ['media', 'gal'].every((type) => resolveScriptOptions({ defaultOptions: newManifest.options, type }).options.newPageParse?.enabled === false))
}

// ================= 服务端：Gal =================
// 模拟 DLsite 的图片服务器（封面）
const sharp = createRequire(path.join(root, 'web', 'package.json'))('sharp')
const COVER = await sharp({ create: { width: 30, height: 40, channels: 3, background: { r: 10, g: 120, b: 200 } } }).jpeg().toBuffer()
let coverHits = 0
let coverFail = false
const img = http.createServer((req, res) => {
  if (coverFail) { res.writeHead(503); res.end(); return }
  coverHits++
  res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(COVER)
})
await new Promise((r) => img.listen(0, '127.0.0.1', r))
const COVER_URL = `http://127.0.0.1:${img.address().port}/modpub/images2/work/doujin/RJ01235000/RJ01234567_img_main.jpg`
const dataDir = path.join(work, 'data')
await mkdir(dataDir, { recursive: true })
const port = 8179
const base = `http://127.0.0.1:${port}`
try { await fetch(`${base}/health`); console.error(`端口 ${port} 已被占用`); process.exit(2) } catch { /* 空闲 */ }
const server = spawn(process.execPath, ['web/server.mjs'], { cwd: root, env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1', TAG_SCRIPTS_DIR: path.join(root, 'scripts', 'tag-scripts') }, stdio: ['ignore', 'ignore', 'pipe'] })
let serverErr = ''
server.stderr.on('data', (d) => { serverErr += d })
for (let i = 0; i < 100; i++) { try { await fetch(`${base}/health`); break } catch { await sleep(200) } }
const api = async (p, init = {}) => { const r = await fetch(base + p, init); const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) } } catch { return { status: r.status, body: t } } }
const postJson = (p, v) => api(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J(v) })
try {
  const RJ = 'RJ01234567'
  await seedCache(path.join(dataDir, 'cache', 'library', 'tag-script-cache', 'rj-dlsite-v1'), [RJ, 'RJ02222222'])
  await writeFile(path.join(dataDir, 'cache', 'library', 'tag-script-cache', 'rj-dlsite-v1', `${RJ}.json`), J(detail(RJ, { cover: COVER_URL })))
  const gameDir = path.join(work, 'games', RJ, '游戏本体')
  await mkdir(gameDir, { recursive: true })
  const form = new FormData()
  form.set('importProfile', 'gal-import')
  form.set('profileOptions', J({ rootDir: gameDir }))
  form.set('metadataActionIds', 'none-placeholder')
  const gal = (await api('/api/library/items?type=gal', { method: 'POST', body: form })).body.items[0]
  const run = async (scriptId, force = true) => {
    const created = await postJson(`/api/library/items/gal/${encodeURIComponent(gal.itemId)}/tag-scripts`, { actionIds: [scriptId], force })
    const jobId = created.body?.job?.id
    for (let i = 0; i < 300; i++) {
      const job = (await api(`/api/tag-jobs/${jobId}`)).body
      if (['completed', 'failed'].includes(job.status)) return job.results?.[0] || job
      await sleep(200)
    }
    return { error: '超时' }
  }
  const galItem = async () => (await api(`/api/library/items/gal/${encodeURIComponent(gal.itemId)}`)).body
  const setRj = (options) => postJson('/api/tag-scripts/rj-dlsite-v1/config', { options: { cacheOnly: true, ...options } })
  await setRj({})
  let r = await run('rj-dlsite-v1')
  check('Gal 默认跳过 rj-dlsite-v1（byType.gal.scriptEnabled: false）', r.status === 'skipped' && /byType\.gal/.test(r.message), J(r))
  await setRj({ byType: { gal: { scriptEnabled: true } } })
  r = await run('rj-dlsite-v1')
  let it = await galItem()
  check('打开后：从上层目录（…/RJ01234567/游戏本体）取到编号，日志写明来源', r.status === 'completed' && it.tags.includes(`DLID: ${RJ}`) && (r.logs || []).some((l) => /从路径 source\.path 的「RJ01234567」找到/.test(l)), J([r.status, it.tags, r.logs?.[0]]))
  check('Gal 条目存下了 DLsite 信息（dlsite / productId），发布时间按发售日', it.dlsite?.productId === RJ && it.dlsite?.circle === '枕' && it.productId === RJ && String(it.publishedAt).startsWith('2023-02-24'), J([it.dlsite, it.productId, it.publishedAt]))
  const sr = await run('rj-series-v1')
  it = await galItem()
  check('字段映射的「系列」规则在 Gal 上能用（读到存下的 dlsite）', sr.status === 'completed' && it.tags.includes(`系列: ${RJ}`), J([sr, it.tags]))

  // ---- scriptTagMap ----
  const MAP = { drop: ['DL站点', 'DL脚本'], values: { DL标签: { '学園もの': '校园' } }, prefix: { DL社团: '社团', DL标签: '', DL发售日: '发售日期' } }
  await setRj({ byType: { gal: { scriptEnabled: true, scriptTagMap: MAP } } })
  r = await run('rj-dlsite-v1', false)
  it = await galItem()
  const has = (t) => it.tags.includes(t)
  check('配了映射（不带 force 也重跑）：社团 / 发售日期 / 去掉前缀的标签按新名字写入', r.status === 'completed' && has('社团: 枕') && has('发售日期: 2023-02-24') && has('校园') && has('巨乳'), J([r.status, it.tags]))
  check('映射后旧名字的标签都被替换掉；drop 的不写', !it.tags.some((t) => /^(DL社团|DL发售日|DL标签|DL站点|DL脚本)\s*:/.test(t)), J(it.tags))
  // 互斥组跟着改名：发售日变了，旧的「发售日期」被替换而不是并存
  await writeFile(path.join(dataDir, 'cache', 'library', 'tag-script-cache', 'rj-dlsite-v1', `${RJ}.json`), J(detail(RJ, { releaseDate: '2024-01-01', cover: COVER_URL })))
  r = await run('rj-dlsite-v1')
  it = await galItem()
  check('互斥组跟着改名：发售日换了，「发售日期」只留新值', it.tags.filter((t) => t.startsWith('发售日期')).length === 1 && it.tags.includes('发售日期: 2024-01-01'), J(it.tags))
  // 手动改标签：按改名后的组（发售日期）记成手动指定，脚本再跑不覆盖
  await postJson(`/api/library/items/gal/${encodeURIComponent(gal.itemId)}/tags`, { tags: [...it.tags.filter((t) => !t.startsWith('发售日期')), '发售日期: 2000-01-01'] })
  r = await run('rj-dlsite-v1')
  it = await galItem()
  check('手动改「发售日期」：按改名后的互斥组认成手动指定，脚本重跑不覆盖', it.tags.includes('发售日期: 2000-01-01') && !it.tags.includes('发售日期: 2024-01-01'), J(it.tags))
  const eff = (await api('/api/tag-scripts/rj-dlsite-v1/effective-options?type=gal')).body
  check('查看生效配置：显示 Gal 的标签映射，脚本拿到的配置里没有它', eff.tagMap?.prefix?.DL社团 === '社团' && !('scriptTagMap' in eff.options), J(eff.tagMap))
  // 去掉映射：回到原来的名字
  await setRj({ byType: { gal: { scriptEnabled: true } } })
  r = await run('rj-dlsite-v1', false)
  it = await galItem()
  // ---- 封面（cover.enabled，默认关）----
  const coverDir = path.join(dataDir, 'cache', 'external-covers', 'dlsite')
  check('封面开关默认关：没下载、Gal 封面没动', coverHits === 0 && !String((await galItem()).config?.cover || '').startsWith('dlsite:'), J([coverHits, (await galItem()).config?.cover]))
  await setRj({ cacheOnly: false, byType: { gal: { scriptEnabled: true, cover: { enabled: true } } } })
  r = await run('rj-dlsite-v1')
  it = await galItem()
  check('打开封面：下载 DLsite 封面到缓存，Gal 封面换成 dlsite:RJ01234567', r.status === 'completed' && it.config?.cover === `dlsite:${RJ}` && coverHits === 1 && (r.logs || []).some((l) => /下载封面 RJ01234567/.test(l)), J([r.status, it.config?.cover, coverHits, r.logs?.filter((l) => /封面/.test(l))]))
  const thumb = await fetch(base + it.cover)
  check('卡片封面接口返回缓存里的这张图', thumb.status === 200 && /image\//.test(thumb.headers.get('content-type') || ''), `${thumb.status}`)
  r = await run('rj-dlsite-v1')
  check('再跑：缓存已有，不重新下载', coverHits === 1 && (r.logs || []).some((l) => /已在缓存，不重新下载/.test(l)), J(r.logs?.filter((l) => /封面/.test(l))))
  const layout = await run('gal-layout')
  check('gal-layout 重跑：保留 dlsite: 封面', (await galItem()).config?.cover === `dlsite:${RJ}` && (layout.logs || []).some((l) => /保留 DLsite 封面/.test(l)), J([(await galItem()).config?.cover, (layout.logs || []).filter((l) => /封面/.test(l))]))
  await rm(path.join(coverDir, `${RJ}.jpg`))
  coverFail = true
  r = await run('rj-dlsite-v1')
  check('下载失败：任务照常完成，日志写原因，封面不动', r.status === 'completed' && (await galItem()).config?.cover === `dlsite:${RJ}` && (r.logs || []).some((l) => /下载失败/.test(l)), J(r.logs?.filter((l) => /封面/.test(l))))
  coverFail = false
  await setRj({ byType: { gal: { scriptEnabled: true } } })

  check('去掉映射再跑：回到 DL社团 / DL标签 这些原名字', has === has && it.tags.includes('DL社团: 枕') && it.tags.includes('DL标签: 学園もの') && !it.tags.includes('社团: 枕'), J(it.tags))
} finally {
  server.kill()
  img.close()
  await rm(work, { recursive: true, force: true }).catch(() => {})
  if (fail && serverErr) console.log(serverErr.slice(-2000))
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
