#!/usr/bin/env node
// VNDB 标签脚本（vndb-v1）+ dump 索引的自测，全程不连外网：
//   - 造一个结构和真实 dump 一样的小 .tar.zst（db/<表> + .header + TIMESTAMP），起一个模拟下载服务器
//     （latest 地址重定向到带日期的文件名，和 dl.vndb.org 一样）和一个模拟的 Kana API
//   - 索引：标题规范化（全角 / 空格 / 标点）、别名和发行版标题也能匹配、发售日取非体验版最早的、未知日期的写法、
//     标签按投票汇总（忽略票、剧透默认值、lie 过半）、声优和角色名取原文
//   - 服务端：刷新是后台任务、已是最新不重新下载、状态接口
//   - 脚本：匹配成功 / 失败 / 多个候选、编号和状态标签互斥、作品键、fields、白名单映射（编号 / 英文名）、
//     剧透 / 评分 / 分类过滤、source=api（请求字段、缓存、429 重试）、dryRun、默认只对 Gal 启用
//
//   node scripts/dev/vndb-selftest.mjs        需要 Node 22.15+（zstd）
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { normalizeVndbTitle, createVndbIndexReader } = await import(path.join(root, 'web/library/vndb-dump.mjs'))
let pass = 0
let fail = 0
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `  <-- ${detail}`}`) }
const J = JSON.stringify
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
if (typeof zlib.zstdCompressSync !== 'function') { console.error(`需要 Node 22.15+（当前 ${process.version}）`); process.exit(2) }

// ================= 造 dump =================
// tar（ustar）：每个文件 512 字节头 + 内容补齐到 512 的倍数，结尾两个空块
function tarFile(name, content) {
  const body = Buffer.from(content, 'utf8')
  const header = Buffer.alloc(512)
  header.write(name, 0, 100, 'utf8')
  header.write('0000644\0', 100); header.write('0000000\0', 108); header.write('0000000\0', 116)
  header.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124)
  header.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136)
  header.write('        ', 148); header.write('0', 156); header.write('ustar\0', 257); header.write('00', 263)
  let sum = 0
  for (const b of header) sum += b
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
  return Buffer.concat([header, body, Buffer.alloc((512 - (body.length % 512)) % 512)])
}
const T = (rows) => rows.map((r) => r.join('\t')).join('\n') + '\n'
const N = '\\N'
const tables = {
  // id image c_image olang c_votecount c_rating c_average c_length c_lengthnum length devstatus alias description
  vn: [
    ['v1', 'cv100', 'cv12345', 'ja', '1155', '870', '870', '2948', '127', '5', '0', '甲本\\n别名甲', '说明'],
    ['v2', N, N, 'ja', '10', '650', '650', '500', '3', '2', '0', '', ''],
    ['v3', N, N, 'ja', '0', N, N, N, '0', '0', '0', '', ''],
    ['v4', N, N, 'ja', '0', N, N, N, '0', '0', '0', '', ''],
  ],
  vn_titles: [   // id lang official title latin
    ['v1', 'ja', 't', 'テスト刻－森の下を歩む－', 'Test Toki -Mori no Shita-'],
    ['v1', 'zh-Hans', 'f', '测试之刻', N],
    ['v2', 'ja', 't', '短い話', 'Mijikai Hanashi'],
    ['v3', 'ja', 't', '同名作品', N],
    ['v4', 'ja', 't', '同名作品', N],
  ],
  releases: [   // id gtin olang released ...（后面的列这里不用）
    ['r1', '0', 'ja', '20210910'], ['r2', '0', 'ja', '20230224'], ['r3', '0', 'ja', '20240101'], ['r4', '0', 'ja', '20150399'], ['r5', '0', 'ja', '99999999'],
  ],
  releases_vn: [['r1', 'v1', 'trial'], ['r2', 'v1', 'complete'], ['r3', 'v1', 'complete'], ['r4', 'v2', 'complete'], ['r5', 'v3', 'complete']],
  releases_titles: [['r3', 'ja', 'f', 'テスト刻 完全版', N]],
  releases_producers: [['r2', 'p1', 't', 't'], ['r3', 'p1', 't', 'f'], ['r3', 'p2', 'f', 't'], ['r4', 'p3', 't', 't']],
  producers: [['p1', 'co', 'ja', '枕', 'Makura', '', ''], ['p2', 'co', 'ja', '発売元', 'Hatsubaimoto', '', ''], ['p3', 'co', 'en', 'Western', N, '', '']],
  vn_seiyuu: [['v1', 'c1', '11', ''], ['v1', 'c2', '12', ''], ['v1', 'c3', '13', '']],
  staff_alias: [['s1', '11', '手塚 りょうこ', 'Tezuka Ryouko'], ['s2', '12', '猫村 ゆき', 'Nekomura Yuki'], ['s3', '13', 'Side Voice', N]],
  chars_vns: [['c1', 'v1', 'r2', 'main', '0'], ['c2', 'v1', 'r2', 'side', '0'], ['c2', 'v1', 'r3', 'primary', '0'], ['c3', 'v1', 'r2', 'side', '0']],
  chars_names: [['c1', 'ja', '鳥谷 静流', 'Toritani Shizuru'], ['c2', 'en', 'Rina EN', N], ['c2', 'ja', '氷川 里奈', 'Hikawa Rina'], ['c3', 'ja', '脇役', N]],
  // id cat defaultspoil searchable applicable name alias description
  tags: [['g147', 'cont', '0', 't', 't', 'Drama', '', ''], ['g97', 'cont', '0', 't', 't', 'Girl x Girl Romance', '', ''], ['g2202', 'cont', '1', 't', 't', 'Only One Bad Ending', '', ''], ['g32', 'tech', '0', 't', 't', 'ADV', '', ''], ['g500', 'ero', '0', 't', 't', 'Sex', '', ''], ['g600', 'cont', '0', 't', 't', 'Liar Tag', '', ''], ['g700', 'cont', '0', 't', 't', 'Negative', '', ''], ['g800', 'cont', '0', 't', 't', 'Low Rated', '', '']],
  // date tag vid uid vote spoiler ignore lie notes
  tags_vn: [
    ['2020-01-01', 'g147', 'v1', 'u1', '3', '0', 'f', N, ''], ['2020-01-01', 'g147', 'v1', 'u2', '3', N, 'f', N, ''], ['2020-01-01', 'g147', 'v1', 'u3', '-3', '0', 't', N, ''],
    ['2020-01-01', 'g97', 'v1', 'u1', '2', '0', 'f', N, ''], ['2020-01-01', 'g97', 'v1', 'u2', '3', '1', 'f', N, ''],
    ['2020-01-01', 'g2202', 'v1', 'u1', '2', N, 'f', N, ''],
    ['2020-01-01', 'g32', 'v1', 'u1', '3', '0', 'f', N, ''],
    ['2020-01-01', 'g500', 'v1', 'u1', '3', '0', 'f', N, ''],
    ['2020-01-01', 'g600', 'v1', 'u1', '3', '0', 'f', 't', ''], ['2020-01-01', 'g600', 'v1', 'u2', '3', '0', 'f', 't', ''], ['2020-01-01', 'g600', 'v1', 'u3', '3', '0', 'f', 'f', ''],
    ['2020-01-01', 'g700', 'v1', 'u1', '-2', '0', 'f', N, ''],
    ['2020-01-01', 'g800', 'v1', 'u1', '1', '0', 'f', N, ''],
  ],
}
const headers = { vn: 'id image c_image olang c_votecount c_rating c_average c_length c_lengthnum length devstatus alias description', vn_titles: 'id lang official title latin', releases: 'id gtin olang released', releases_vn: 'id vid rtype', releases_titles: 'id lang mtl title latin', releases_producers: 'id pid developer publisher', producers: 'id type lang name latin alias description', vn_seiyuu: 'id cid aid note', staff_alias: 'id aid name latin', chars_vns: 'id vid rid role spoil', chars_names: 'id lang name latin', tags: 'id cat defaultspoil searchable applicable name alias description', tags_vn: 'date tag vid uid vote spoiler ignore lie notes' }
const parts = [tarFile('TIMESTAMP', '2026-12-02 08:00:27+00\n')]
for (const [name, rows] of Object.entries(tables)) {
  parts.push(tarFile(`db/${name}.header`, headers[name].replace(/ /g, '\t') + '\n'))
  parts.push(tarFile(`db/${name}`, T(rows)))
}
parts.push(tarFile('db/unused_table', 'x\ty\n'), Buffer.alloc(1024))
const DUMP = zlib.zstdCompressSync(Buffer.concat(parts))

// ================= 模拟下载服务器 + 模拟 API =================
let dumpName = 'vndb-db-2026-12-02.tar.zst'
let downloads = 0
const apiCalls = []
let apiFail429 = 0
let coverDownloads = 0
let coverFail = false
// 用服务端依赖里的 sharp 造一张真 JPEG（卡片封面接口会解码图片）
const sharp = createRequire(path.join(root, 'web', 'package.json'))('sharp')
const COVER_JPG = await sharp({ create: { width: 40, height: 60, channels: 3, background: { r: 200, g: 80, b: 80 } } }).jpeg().toBuffer()
const releaseFiles = new Map()   // 模拟 GitHub release：路径 -> 内容
const mock = http.createServer(async (req, res) => {
  if (req.url.startsWith('/release/')) {
    const body = releaseFiles.get(req.url)
    if (!body) { res.writeHead(404); res.end('not found'); return }
    res.writeHead(200, { 'content-length': body.length }); res.end(body); return
  }
  if (req.url === '/cv/45/12345.jpg') {
    if (coverFail) { res.writeHead(500); res.end('boom'); return }
    coverDownloads++
    res.writeHead(200, { 'content-type': 'image/jpeg' }); res.end(COVER_JPG); return
  }
  if (req.url === '/dump/vndb-db-latest.tar.zst') { res.writeHead(302, { location: `/dump/${dumpName}` }); res.end(); return }
  if (req.url.startsWith('/dump/vndb-db-')) {
    res.writeHead(200, { 'content-length': DUMP.length })
    if (req.method === 'HEAD') { res.end(); return }   // 只探测文件名，不算下载
    downloads++
    res.end(DUMP)
    return
  }
  if (req.url === '/kana/vn' && req.method === 'POST') {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    apiCalls.push({ t: Date.now(), body })
    if (apiFail429 > 0) { apiFail429--; res.writeHead(429, { 'retry-after': '0' }); res.end('throttled'); return }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(J({ more: false, results: [{
      id: 'v1', title: 'Test Toki', alttitle: 'テスト刻－森の下を歩む－', olang: 'ja', released: '2023-02-24', length_minutes: 2948, rating: 87, votecount: 1155,
      developers: [{ name: 'Makura', original: '枕' }, { name: 'NoOriginal', original: null }],
      tags: [{ id: 'g147', name: 'Drama', category: 'cont', rating: 3, spoiler: 0, lie: false }, { id: 'g97', name: 'Girl x Girl Romance', category: 'cont', rating: 1.5, spoiler: 0, lie: false }],
      va: [{ staff: { name: 'Tezuka Ryouko', original: '手塚 りょうこ' }, character: { name: 'Toritani Shizuru', original: '鳥谷 静流', vns: [{ id: 'v1', role: 'main' }] } }],
    }] }))
    return
  }
  res.writeHead(404); res.end()
})
await new Promise((r) => mock.listen(0, '127.0.0.1', r))
const MOCK = `http://127.0.0.1:${mock.address().port}`

// ================= 纯函数 =================
check('规范化：全角横线 / 空格 / 大小写 / 标点都不影响', normalizeVndbTitle('サクラノ刻－櫻の森の下を歩む－') === normalizeVndbTitle('サクラノ刻 -櫻の森の下を歩む-') && normalizeVndbTitle('Sakura no Toki: ABC!') === normalizeVndbTitle('sakura no toki abc'))
check('规范化：全是标点的标题不会变成空串', normalizeVndbTitle('!?') !== '')

// ================= 服务端 =================
const work = await mkdtemp(path.join(os.tmpdir(), 'vndb-selftest-'))
const dataDir = path.join(work, 'data')
await mkdir(dataDir, { recursive: true })
const port = 8177
const base = `http://127.0.0.1:${port}`
try { await fetch(`${base}/health`); console.error(`端口 ${port} 已被占用`); process.exit(2) } catch { /* 空闲 */ }
const server = spawn(process.execPath, ['web/server.mjs'], { cwd: root, env: { ...process.env, DATA_DIR: dataDir, PORT: String(port), HOST: '127.0.0.1', TAG_SCRIPTS_DIR: path.join(root, 'scripts', 'tag-scripts') }, stdio: ['ignore', 'ignore', 'pipe'] })
let serverErr = ''
server.stderr.on('data', (d) => { serverErr += d })
for (let i = 0; i < 100; i++) { try { await fetch(`${base}/health`); break } catch { await sleep(200) } }
const api = async (p, init = {}) => { const r = await fetch(base + p, init); const t = await r.text(); try { return { status: r.status, body: JSON.parse(t) } } catch { return { status: r.status, body: t } } }
const postJson = (p, v) => api(p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: J(v) })
const waitDump = async () => { for (let i = 0; i < 150; i++) { const s = (await api('/api/vndb/dump')).body; if (s.job?.status !== 'running') return s; await sleep(200) } return null }

try {
  // 先测「从官方 dump 自己生成」：清空预构建索引地址
  await postJson('/api/config', { vndbDumpUrl: `${MOCK}/dump/vndb-db-latest.tar.zst`, vndbIndexUrl: '' })
  const before = (await api('/api/vndb/dump')).body
  check('dump 状态：还没下载', before.exists === false && !before.job, J(before))
  const started = await postJson('/api/vndb/dump/refresh', {})
  check('刷新：立刻返回（202），任务在后台跑', started.status === 202 && ['running', 'done'].includes(started.body.job?.status), J(started))
  const done = await waitDump()
  check('刷新完成：4 部作品，来源是重定向后带日期的文件名，带 dump 时间戳', done?.job?.status === 'done' && done.exists && done.vns === 4 && done.source === 'vndb-db-2026-12-02.tar.zst' && /2026-12-02/.test(done.dumpTimestamp), J(done))
  await postJson('/api/vndb/dump/refresh', {})
  const again = await waitDump()
  check('再刷新：服务端还是同一个文件 → 不重新下载', again?.job?.status === 'done' && /已是最新/.test(again.job.message) && downloads === 1, J([again?.job, downloads]))
  dumpName = 'vndb-db-2026-12-03.tar.zst'
  await postJson('/api/vndb/dump/refresh', {})
  const newer = await waitDump()
  check('服务端换了新文件 → 重新下载', newer?.job?.status === 'done' && newer.source === dumpName && downloads === 2, J([newer?.job, downloads]))

  // ---- 预构建索引（GitHub release）----
  {
    const { readFile: rf } = await import('node:fs/promises')
    const { execFile } = await import('node:child_process')
    const out = path.join(work, 'release-out')
    // 必须异步：模拟下载服务器跑在本进程里，同步执行会卡住事件循环、打包脚本拿不到响应
    await new Promise((resolve, reject) => execFile(process.execPath, [path.join(root, 'scripts/build-vndb-index.mjs'), out, `${MOCK}/dump/vndb-db-latest.tar.zst`], (error, stdout, stderr) => (error ? reject(new Error(`${error.message}\n${stderr}`)) : resolve(stdout))))
    const meta = JSON.parse(await rf(path.join(out, 'vndb-index-v3.json'), 'utf8'))
    check('打包脚本：生成 vndb-index-v3.tar.gz + 说明文件（版本、来源、作品数、sha256）', meta.version === 3 && meta.vns === 4 && meta.source === dumpName && /^[0-9a-f]{64}$/.test(meta.sha256) && meta.package === 'vndb-index-v3.tar.gz', J(meta))
    const pkgBody = await rf(path.join(out, 'vndb-index-v3.tar.gz'))
    releaseFiles.set('/release/vndb-index-v3.tar.gz', pkgBody)
    releaseFiles.set('/release/vndb-index-v3.json', Buffer.from(J(meta)))
    const officialDownloads = downloads
    await postJson('/api/config', { vndbIndexUrl: `${MOCK}/release/vndb-index-v{version}.tar.gz` })
    // 本地已经有同一个官方 dump 生成的索引（上面测的），来源一样会判断成「已是最新」：这里强制刷新，测下载流程
    await postJson('/api/vndb/dump/refresh', { force: true })
    let st = await waitDump()
    check('刷新走预构建索引：下载包、校验、换上，不碰官方 dump', st?.job?.status === 'done' && /预构建索引/.test(st.job.message) && st.origin === 'release' && st.vns === 4 && st.mode === 'release' && downloads === officialDownloads, J([st?.job, st?.origin, downloads]))
    await postJson('/api/vndb/dump/refresh', {})
    st = await waitDump()
    check('再刷新：说明文件里的来源没变 → 不下载包（官方 dump 生成的和预构建的来源一样也算最新）', st?.job?.status === 'done' && /已是最新/.test(st.job.message), J(st?.job))
    releaseFiles.set('/release/vndb-index-v3.json', Buffer.from(J({ ...meta, dumpTimestamp: 'newer', sha256: '0'.repeat(64) })))
    await postJson('/api/vndb/dump/refresh', {})
    st = await waitDump()
    check('包和说明文件的校验和对不上：失败，旧索引保留', st?.job?.status === 'failed' && /校验和/.test(st.job.message) && st.exists && st.vns === 4, J([st?.job, st?.exists]))
    releaseFiles.set('/release/vndb-index-v3.json', Buffer.from(J({ ...meta, version: 2 })))
    await postJson('/api/vndb/dump/refresh', {})
    st = await waitDump()
    check('预构建索引版本和服务端要的不一致：失败并说明', st?.job?.status === 'failed' && /第 2 版.*第 3 版/.test(st.job.message), J(st?.job))
    releaseFiles.clear()
    await postJson('/api/vndb/dump/refresh', {})
    st = await waitDump()
    check('release 上还没有：失败，提示可以清空地址改用官方 dump', st?.job?.status === 'failed' && /还没有.*官方 dump/.test(st.job.message), J(st?.job))
    releaseFiles.set('/release/vndb-index-v3.tar.gz', pkgBody)
    releaseFiles.set('/release/vndb-index-v3.json', Buffer.from(J(meta)))
  }

  // ---- 索引内容（直接用读取器读服务端生成的文件）----
  const reader = createVndbIndexReader(() => path.join(dataDir, 'cache', 'vndb'))
  check('索引：日文原名、带空格半角横线的写法、罗马音、中文名、别名、发行版标题都能匹配到 v1', J(await reader.match(['テスト刻－森の下を歩む－'])) === '["v1"]' && J(await reader.match(['テスト刻 -森の下を歩む-'])) === '["v1"]' && J(await reader.match(['test toki: mori no shita'])) === '["v1"]' && J(await reader.match(['测试之刻'])) === '["v1"]' && J(await reader.match(['别名甲'])) === '["v1"]' && J(await reader.match(['テスト刻 完全版'])) === '["v1"]')
  check('索引：同名的两部作品都返回', J(await reader.match(['同名作品'])) === '["v3","v4"]')
  const v1 = await reader.details('v1')
  check('索引：主标题取原语言的；评分 / 票数 / 时长照抄', v1.m === 'テスト刻－森の下を歩む－' && v1.r === 870 && v1.n === 1155 && v1.l === 2948, J(v1))
  check('索引：发售日取非体验版里最早的（体验版 2021 不算）', v1.d === 20230224, J(v1.d))
  check('索引：开发商只取 developer=t 的（发行商不算），原文 + 罗马音', J(v1.dev) === J([['枕', 'Makura']]), J(v1.dev))
  const tg = Object.fromEntries(v1.tg.map(([num, rating, spoiler, lie]) => [`g${num}`, { rating, spoiler, lie }]))
  check('标签汇总：被忽略的票不算（g147 = 3.0）；没填剧透的票不拉低平均', tg.g147?.rating === 300 && tg.g147.spoiler === 0, J(tg.g147))
  check('标签汇总：剧透平均 0.5 → 1', tg.g97?.spoiler === 1 && tg.g97.rating === 250, J(tg.g97))
  check('标签汇总：一票都没填剧透 → 用标签默认值（g2202 默认 1）', tg.g2202?.spoiler === 1, J(tg.g2202))
  check('标签汇总：lie 过半 → lie；平均 <= 0 的不算这部作品的标签', tg.g600?.lie === 1 && !tg.g700, J([tg.g600, tg.g700]))
  check('声优：角色名取原语言（ja）那条；一个角色在不同发行版里身份不同，取最主要的', v1.va.some((v) => v[0] === '猫村 ゆき' && v[2] === '氷川 里奈' && v[4] === 1) && v1.va.some((v) => v[0] === '手塚 りょうこ' && v[2] === '鳥谷 静流' && v[4] === 0), J(v1.va))
  check('发售日：只知道年月（日是 99）照存；未定（99999999）不存', (await reader.details('v2')).d === 20150399 && (await reader.details('v3')).d === 0)

  // ---- 脚本（在媒体条目上跑：默认只对 Gal 开，媒体要在配置里打开）----
  const form = new FormData()
  form.set('collectionTitle', '[枕] テスト刻 -森の下を歩む- (DL版)')
  form.append('file', new Blob([Buffer.alloc(1024)]), 'a.mp4')
  const item = (await api('/api/library/items?type=media', { method: 'POST', body: form })).body
  const SCRIPT = 'vndb-v1'
  const setScript = (options) => postJson(`/api/tag-scripts/${SCRIPT}/config`, { options })
  const runJob = async (itemId, force = true) => {
    const created = await postJson(`/api/library/items/media/${encodeURIComponent(itemId)}/tag-scripts`, { actionIds: [SCRIPT], force })
    const jobId = created.body?.job?.id
    for (let i = 0; i < 300; i++) {
      const job = (await api(`/api/tag-jobs/${jobId}`)).body
      if (['completed', 'failed'].includes(job.status)) return job.results?.[0] || job
      await sleep(200)
    }
    return { error: '超时' }
  }
  const tagsOf = async (itemId) => (await api(`/api/library/items/media/${encodeURIComponent(itemId)}`)).body
  let r = await runJob(item.itemId)
  check('默认只对 Gal 启用：媒体条目跳过', r.status === 'skipped' && /byType\.media/.test(r.message), J(r))
  const MAP = { g147: '剧情', 'girl x girl romance': '百合', g500: '色情', g32: '技术', g600: '谎言', g2202: '剧透', g800: '低分' }
  await setScript({ byType: { media: { scriptEnabled: true } }, tags: { map: MAP } })
  r = await runJob(item.itemId)
  let it = await tagsOf(item.itemId)
  const has = (t) => it.tags.includes(t)
  check('匹配成功：编号标签 + 状态标签 + 作品键 vndb:v1', r.status === 'completed' && has('VNDB: v1') && has('VNDB匹配: 成功') && it.workKey === 'vndb:v1', J([r, it.tags, it.workKey]))
  check('fields：社团 / 发售日期（完整日期）/ 时长分档 / 评分分档', has('社团: 枕') && has('发售日期: 2023-02-24') && has('时长: 长') && has('VNDB评分: 80+') && !has('社团: 発売元'), J(it.tags))
  check('声优 / 声优角色：只取主要角色（main、primary），用原文，分隔符是全角＃', has('声优: 手塚 りょうこ') && has('声优: 猫村 ゆき') && !has('声优: Side Voice') && has('声优角色: 手塚 りょうこ＃鳥谷 静流') && has('声优角色: 猫村 ゆき＃氷川 里奈'), J(it.tags))
  check('白名单：编号和英文名（不分大小写）都能映射；评分 2.5 + 剧透 1 的 g97 被剧透过滤挡掉', has('剧情') && !has('百合'), J(it.tags))
  check('白名单：技术类（默认不取）、lie、剧透、评分低于 2 的都不生成；色情类默认取', has('色情') && !has('技术') && !has('谎言') && !has('剧透') && !has('低分'), J(it.tags))
  await setScript({ byType: { media: { scriptEnabled: true } }, tags: { map: MAP, maxSpoiler: 1, categories: ['cont', 'ero', 'tech'] }, fields: { rating: null, olang: { tag: '原语言' }, voiceByChar: { format: '{voice}/{char}', max: 1 } } })
  r = await runJob(item.itemId, false)
  it = await tagsOf(item.itemId)
  check('改配置（不带 force 也重跑）：允许剧透 1 → g97、g2202 出来；加上技术类；关掉评分；打开原语言', r.status === 'completed' && has('百合') && has('剧透') && has('技术') && !it.tags.some((t) => t.startsWith('VNDB评分')) && has('原语言: ja'), J([r.status, it.tags]))
  check('声优角色：分隔符和数量上限按配置（max 1 → 只留主角那一条）', it.tags.filter((t) => t.startsWith('声优角色')).length === 1 && has('声优角色: 手塚 りょうこ/鳥谷 静流'), J(it.tags))

  // removeSpaces：打开后声优 / 声优角色（两个名字）去掉日文之间的空格，旧的带空格标签被替换；关掉恢复原样
  await setScript({ byType: { media: { scriptEnabled: true } }, fields: { voice: { removeSpaces: true }, voiceByChar: { removeSpaces: true } } })
  r = await runJob(item.itemId, false)
  it = await tagsOf(item.itemId)
  check('removeSpaces 打开（不带 force 也重跑）：声优、声优角色的两个名字都去掉空格，带空格的旧标签不留', r.status === 'completed' && has('声优: 手塚りょうこ') && has('声优角色: 手塚りょうこ＃鳥谷静流') && has('声优: 猫村ゆき') && !it.tags.some((t) => /^声优(角色)?: .*\S \S/.test(t)), J(it.tags.filter((t) => /^声优/.test(t))))
  await setScript({ byType: { media: { scriptEnabled: true } } })
  r = await runJob(item.itemId, false)
  it = await tagsOf(item.itemId)
  check('removeSpaces 关掉（默认）：恢复带空格的原样，不会两份并存', has('声优: 手塚 りょうこ') && has('声优角色: 手塚 りょうこ＃鳥谷 静流') && !has('声优: 手塚りょうこ'), J(it.tags.filter((t) => /^声优/.test(t))))

  // 失败 / 多个候选：编号标签被收回，状态互斥换值
  const rename = (title) => postJson(`/api/library/items/media/${encodeURIComponent(item.itemId)}/metadata`, { title })
  const f2 = new FormData(); f2.set('collectionTitle', '同名作品'); f2.append('file', new Blob([Buffer.alloc(1024)]), 'b.mp4')
  const multi = (await api('/api/library/items?type=media', { method: 'POST', body: f2 })).body
  r = await runJob(multi.itemId)
  const m = await tagsOf(multi.itemId)
  check('多个候选：只写状态标签，日志列出候选', m.tags.includes('VNDB匹配: 多个候选') && !m.tags.some((t) => t.startsWith('VNDB: ')) && (r.logs || []).some((l) => /v3/.test(l) && /v4/.test(l)), J([m.tags, r.logs]))
  const f3 = new FormData(); f3.set('collectionTitle', '完全找不到的标题'); f3.append('file', new Blob([Buffer.alloc(1024)]), 'c.mp4')
  const none = (await api('/api/library/items?type=media', { method: 'POST', body: f3 })).body
  await runJob(none.itemId)
  check('匹配失败：VNDB匹配: 失败', (await tagsOf(none.itemId)).tags.includes('VNDB匹配: 失败'))

  // ---- 手动指定编号：VNDBF: v… ----
  {
    await setScript({ byType: { media: { scriptEnabled: true } } })
    const setTags = async (itemId, add, remove = []) => {
      const current = (await tagsOf(itemId)).tags.filter((t) => !remove.some((re) => re.test(t)))
      await postJson(`/api/library/items/media/${encodeURIComponent(itemId)}/tags`, { tags: [...current, ...add] })
    }
    const VNDBF = /^vndbf/i
    await setTags(none.itemId, ['VNDBF: v1'])
    let fr = await runJob(none.itemId)
    let ft = await tagsOf(none.itemId)
    check('VNDBF: v1：标题对不上也直接用 v1，状态「手动指定」，其它标签照常生成，写作品键', fr.status === 'completed' && ft.tags.includes('VNDB: v1') && ft.tags.includes('VNDB匹配: 手动指定') && ft.tags.includes('社团: 枕') && ft.workKey === 'vndb:v1' && ft.tags.includes('VNDBF: v1') && (fr.logs || []).some((l) => /手动指定.*不按标题匹配/.test(l)), J([fr.status, ft.tags, ft.workKey]))
    await setTags(none.itemId, ['vndbf：V2'])
    fr = await runJob(none.itemId)
    ft = await tagsOf(none.itemId)
    check('多个不同的 VNDBF（大小写 / 全角冒号也认）：状态「指定冲突」，不猜，编号和数据标签都收回', ft.tags.includes('VNDB匹配: 指定冲突') && !ft.tags.some((t) => /^VNDB: /.test(t)) && !ft.tags.includes('社团: 枕') && (fr.logs || []).some((l) => /v1、v2|v2、v1/.test(l)), J([ft.tags, fr.logs]))
    await setTags(none.itemId, ['VNDBF: 20431'], [VNDBF])
    fr = await runJob(none.itemId)
    ft = await tagsOf(none.itemId)
    check('VNDBF 不带 v（或写网址）：不认，日志说写法不对，回到按标题匹配', ft.tags.includes('VNDB匹配: 失败') && (fr.logs || []).some((l) => /写法不对/.test(l)), J([ft.tags, fr.logs]))
    await setTags(none.itemId, ['VNDBF: v999'], [VNDBF])
    fr = await runJob(none.itemId)
    ft = await tagsOf(none.itemId)
    check('指定的编号本地索引里没有（dump 模式）：写编号和「手动指定」，日志提示刷新或改 auto', ft.tags.includes('VNDB: v999') && ft.tags.includes('VNDB匹配: 手动指定') && (fr.logs || []).some((l) => /本地 VNDB 索引里没有 v999/.test(l)), J([ft.tags, fr.logs]))
    apiCalls.length = 0
    await setScript({ byType: { media: { scriptEnabled: true } }, source: 'auto', api: { baseUrl: `${MOCK}/kana`, minIntervalMs: 200, jitterMs: 0 } })
    fr = await runJob(none.itemId)
    check('source=auto：本地没有的编号去 API 查', apiCalls.length === 1 && J(apiCalls[0].body.filters) === J(['id', '=', 'v999']), J(apiCalls.map((c) => c.body.filters)))
    await setScript({ byType: { media: { scriptEnabled: true } } })
    await setTags(none.itemId, [], [VNDBF])
    fr = await runJob(none.itemId)
    ft = await tagsOf(none.itemId)
    check('删掉 VNDBF 再跑：回到按标题匹配（这个标题匹配不到）', ft.tags.includes('VNDB匹配: 失败') && !ft.tags.some((t) => /^VNDB: /.test(t)), J(ft.tags))
    // 手动打了 VNDB: v2（不是 VNDBF），标题匹配到 v1：日志提醒
    await setTags(item.itemId, ['VNDB: v2'])
    fr = await runJob(item.itemId)
    check('条目上手动打了别的 VNDB: v…：日志提醒它会挡住这次的编号，要指定请用 VNDBF', (fr.logs || []).some((l) => /已有 VNDB: v2.*VNDBF/.test(l)), J(fr.logs))
    await setTags(item.itemId, [], [/^VNDB: v2$/])
  }

  // dryRun：不写
  await setScript({ byType: { media: { scriptEnabled: true } }, dryRun: true })
  r = await runJob(none.itemId, false)
  check('dryRun：日志里写会产出什么', r.status === 'completed' && (r.logs || []).length > 0, J(r))

  // source = api：请求字段、缓存、429 重试
  const f4 = new FormData(); f4.set('collectionTitle', 'テスト刻－森の下を歩む－'); f4.append('file', new Blob([Buffer.alloc(1024)]), 'd.mp4')
  const viaApi = (await api('/api/library/items?type=media', { method: 'POST', body: f4 })).body
  apiCalls.length = 0
  apiFail429 = 1
  await setScript({ byType: { media: { scriptEnabled: true } }, source: 'api', api: { baseUrl: `${MOCK}/kana`, minIntervalMs: 200, jitterMs: 0 }, tags: { map: { g147: '剧情', g97: '百合' } } })
  r = await runJob(viaApi.itemId)
  it = await tagsOf(viaApi.itemId)
  check('source=api：按编号查（filters id = v1），字段里带标签 / 开发商 / 声优', apiCalls.length === 2 && J(apiCalls[1].body.filters) === J(['id', '=', 'v1']) && /tags\{/.test(apiCalls[1].body.fields) && /va\{/.test(apiCalls[1].body.fields), J(apiCalls.map((c) => c.body)))
  // 间隔按模拟服务器收到请求的时间量：脚本在发第一个请求之前就记了时间，第一个请求的网络耗时会算进去，所以留点余量
  check('source=api：429 后按 Retry-After 重试成功；两次请求间隔约 minIntervalMs', r.status === 'completed' && apiCalls[1].t - apiCalls[0].t >= 150, J([r.status, apiCalls.map((c) => c.t)]))
  check('source=api：开发商有原文用原文、没有用英文；评分 1.5 的标签被挡掉', it.tags.includes('社团: 枕') && it.tags.includes('社团: NoOriginal') && it.tags.includes('剧情') && !it.tags.includes('百合') && it.tags.includes('声优角色: 手塚 りょうこ＃鳥谷 静流'), J(it.tags))
  apiCalls.length = 0
  await runJob(viaApi.itemId)
  check('source=api：第二次跑命中本地缓存，不再请求', apiCalls.length === 0, J(apiCalls.length))
  void rename

  // ================= 封面（只对 Gal 条目）=================
  {
    const covers = path.join(dataDir, 'cache', 'vndb', 'covers')
    const v1Detail = await reader.details('v1')
    check('索引：封面编号取 c_image（网站 / API 显示的那张），不是 image', v1Detail.img === 'cv12345', J(v1Detail.img))
    const { vndbCoverUrl } = await import(path.join(root, 'scripts/tag-scripts/vndb-v1/main.js'))
    check('封面地址：编号末两位做目录（cv79666 → cv/66/79666.jpg，cv7 → cv/07/7.jpg）', vndbCoverUrl('https://t.vndb.org', 'cv79666') === 'https://t.vndb.org/cv/66/79666.jpg' && vndbCoverUrl('https://t.vndb.org/', 'cv7') === 'https://t.vndb.org/cv/07/7.jpg')
    const galDir = path.join(work, 'games', 'テスト刻 -森の下を歩む-')
    await mkdir(galDir, { recursive: true })
    const gform = new FormData()
    gform.set('importProfile', 'gal-import')
    gform.set('profileOptions', J({ rootDir: galDir }))
    gform.set('metadataActionIds', 'vndb-v1')   // 导入后自动跑 vndb-v1（不跑 gal-layout，下面单独测）
    await setScript({ cover: { enabled: true, baseUrl: MOCK } })
    const gal = (await api('/api/library/items?type=gal', { method: 'POST', body: gform })).body.items?.[0]
    const galRun = async (scriptId, force = true) => {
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
    // 导入时自动排的那次 vndb-v1：等它跑完
    let autoJob = null
    for (let i = 0; i < 150 && !autoJob; i++) {
      autoJob = ((await api('/api/tag-jobs?page=1&limit=50')).body.items || []).find((job) => job.itemId === gal.itemId && ['completed', 'failed'].includes(job.status)) || null
      if (!autoJob) await sleep(200)
    }
    let gi = await galItem()
    const autoLogs = autoJob?.results?.[0]?.logs || (await api(`/api/tag-jobs/${autoJob?.id}`)).body?.results?.[0]?.logs || []
    check('打开封面开关：导入后自动跑的 vndb-v1 下载 VNDB 封面到缓存，Gal 条目封面换成 vndb:cv12345', autoJob?.status === 'completed' && gi.config?.cover === 'vndb:cv12345' && coverDownloads === 1 && autoLogs.some((l) => /下载封面 cv12345/.test(l)), J([autoJob?.status, gi.config?.cover, coverDownloads, autoLogs]))
    let gr
    const thumb = await fetch(base + gi.cover)
    const thumbBody = Buffer.from(await thumb.arrayBuffer())
    check('卡片封面接口返回缓存里的这张图', thumb.status === 200 && /image\//.test(thumb.headers.get('content-type') || '') && thumbBody.length > 0, `${thumb.status} ${thumb.headers.get('content-type')}`)
    gr = await galRun(SCRIPT)
    check('再跑：缓存已有，不重新下载，日志写明', coverDownloads === 1 && (gr.logs || []).some((l) => /已在缓存，不重新下载/.test(l)), J([coverDownloads, gr.logs]))
    await rm(path.join(covers, 'cv12345.jpg'))
    gr = await galRun(SCRIPT)
    check('删掉缓存文件再跑：重新下载', coverDownloads === 2 && (gr.logs || []).some((l) => /下载封面 cv12345/.test(l)), J([coverDownloads, gr.logs]))
    // gal-layout 重跑：保留 VNDB 封面
    const layout = await galRun('gal-layout')
    gi = await galItem()
    check('gal-layout 重跑：保留 vndb: 封面，不换回目录里的图', layout.status === 'completed' && gi.config?.cover === 'vndb:cv12345' && (layout.logs || []).some((l) => /保留 VNDB 封面/.test(l)), J([layout.status, gi.config?.cover, (layout.logs || []).filter((l) => /封面/.test(l))]))
    // 下载失败：不让任务失败，保持原来的封面
    await rm(path.join(covers, 'cv12345.jpg'))
    coverFail = true
    gr = await galRun(SCRIPT)
    gi = await galItem()
    check('下载失败：任务照常完成，日志写原因，封面不动', gr.status === 'completed' && gi.config?.cover === 'vndb:cv12345' && (gr.logs || []).some((l) => /下载封面失败.*500/.test(l)), J([gr.status, gr.logs]))
    coverFail = false
    // 关掉开关：不下载
    await setScript({ cover: { enabled: false, baseUrl: MOCK } })
    const before = coverDownloads
    gr = await galRun(SCRIPT)
    check('关掉开关：不下载、不碰封面', coverDownloads === before && !(gr.logs || []).some((l) => /封面/.test(l)), J(gr.logs))
    // 媒体条目打开开关：提示只支持 Gal
    await setScript({ byType: { media: { scriptEnabled: true } }, cover: { enabled: true, baseUrl: MOCK } })
    r = await runJob(viaApi.itemId)
    check('媒体条目：日志提示只有 Gal 支持替换封面', (r.logs || []).some((l) => /只有 Gal 条目支持/.test(l)), J(r.logs))
  }
} finally {
  server.kill()
  mock.close()
  await rm(work, { recursive: true, force: true }).catch(() => {})
  if (fail && serverErr) console.log(serverErr.slice(-2000))
}
console.log(`\n${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
