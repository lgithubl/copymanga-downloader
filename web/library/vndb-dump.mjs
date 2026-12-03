// VNDB 整库 dump → 本地精简索引（给 vndb-v1 脚本用）。
//
// 数据来源：https://dl.vndb.org/dump/vndb-db-latest.tar.zst（每天更新，约 190MB，ODbL / DbCL 许可）。
// 包里是 PostgreSQL 导出的表，每张表一个 Tab 分隔的文本文件（db/<表名>，字段名在 db/<表名>.header）。
// 这里边下载、边解压（Node 自带 zstd）、边读 tar，只取下面这些表，在内存里汇总后写出几个索引文件
// （标题表 / 作品详情 / 标签定义，见 finish），原始包不落盘。
//
//   匹配用：vn_titles（各语言标题）、vn.alias（别名）、releases_titles + releases_vn（发行版标题）
//   标签用：vn（原语言、评分、时长）、releases（发售日）、releases_producers + producers（开发商）、
//          vn_seiyuu + staff_alias + chars_vns + chars_names（声优和角色）、tags + tags_vn（标签投票）
//
// 标签按网站的规则从原始投票汇总（实测和 API 对比，813 个标签：剧透等级只有 1 个不同，评分差 0.01～0.06，
// 跨过 2.0 阈值导致取舍不同的 2 个）：
//   评分 = 未被忽略（ignore）的投票的平均；平均 <= 0 的不算这部作品的标签
//   剧透 = 填了剧透等级的投票取平均，> 1.3 → 2，> 0.4 → 1，否则 0；一票都没填用标签自己的默认值（defaultspoil）
//   lie  = 填了 lie 的投票里，认为是 lie 的过半
//
// 字段值的约定（dump 的写法）：\N = NULL；releases.released 是 YYYYMMDD 整数，未知部分是 99（99999999 = 未定）；
// vn.c_rating 是 10～100 的分数 × 10；vn.c_length 是平均游玩分钟数。

import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { once } from 'node:events'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import zlib from 'node:zlib'

export const VNDB_INDEX_VERSION = 3   // 3：作品详情加了封面编号（img）

const TABLES = new Set([
  'db/vn', 'db/vn_titles', 'db/releases', 'db/releases_vn', 'db/releases_titles', 'db/releases_producers', 'db/producers',
  'db/vn_seiyuu', 'db/staff_alias', 'db/chars_vns', 'db/chars_names', 'db/tags', 'db/tags_vn',
])
const ROLE_RANK = { main: 0, primary: 1, side: 2, appears: 3 }
export const VNDB_ROLES = ['main', 'primary', 'side', 'appears']

// 标题规范化：生成索引和匹配时用的是这同一个函数（两边对不上就匹配不到）。
// NFKC（全角 → 半角，「－」和「-」一样）、小写，再去掉所有空白和标点 / 符号：
// 文件夹名常写成「サクラノ刻 -櫻の森の下を歩む-」，VNDB 里是「サクラノ刻－櫻の森の下を歩む－」，只差空格和横线。
// 全是标点的标题（去完是空的）退回只合并空白
export function normalizeVndbTitle(value) {
  const base = String(value || '').normalize('NFKC').toLowerCase()
  const stripped = base.replace(/[\s\p{P}\p{S}]+/gu, '')
  return stripped || base.replace(/\s+/g, ' ').trim()
}
const NULL = '\\N'

// COPY 格式的转义：\\ \t \n \r
function unescapeCopy(value) {
  if (value === NULL) return null
  return value.indexOf('\\') < 0 ? value : value.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c))
}

// 极简 tar 读取（ustar）：按 512 字节块解析头，想要的文件按行回调，其余跳过。
// onLine(name, line)；整个 tar 读完时返回读到的文件名列表
export async function readTarLines(stream, wanted, onLine) {
  const seen = []
  let buffer = Buffer.alloc(0)
  let state = 'header'
  let name = ''
  let remaining = 0
  let padding = 0
  let partial = ''
  const take = (n) => { const out = buffer.subarray(0, n); buffer = buffer.subarray(n); return out }
  for await (const chunk of stream) {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk
    for (;;) {
      if (state === 'header') {
        if (buffer.length < 512) break
        const header = take(512)
        if (header.every((b) => b === 0)) continue   // 结尾的空块
        const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
        const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '')
        name = prefix ? `${prefix}/${rawName}` : rawName
        const sizeText = header.subarray(124, 136).toString('ascii').replace(/\0.*$/s, '').trim()
        remaining = parseInt(sizeText || '0', 8) || 0
        padding = (512 - (remaining % 512)) % 512
        partial = ''
        state = 'body'
        seen.push(name)
        continue
      }
      if (state === 'body') {
        if (remaining > 0) {
          if (!buffer.length) break
          const piece = take(Math.min(remaining, buffer.length))
          remaining -= piece.length
          if (wanted.has(name)) {
            const text = partial + piece.toString('utf8')
            const lines = text.split('\n')
            partial = lines.pop()
            for (const line of lines) onLine(name, line)
          }
          if (remaining > 0) break
        }
        if (wanted.has(name) && partial) { onLine(name, partial); partial = '' }
        state = 'pad'
      }
      if (state === 'pad') {
        if (buffer.length < padding) { padding -= buffer.length; buffer = Buffer.alloc(0); break }
        take(padding)
        state = 'header'
      }
    }
  }
  return seen
}

// 把各表的行汇总成索引。返回 { index, stats }
export function createIndexBuilder() {
  const vns = new Map()          // vid -> { titles:Set, olang, rating, votes, length, released, dev:Set(pid), va:[] }
  const vnOf = (vid) => {
    let entry = vns.get(vid)
    if (!entry) { entry = { titles: new Set(), langTitles: [], olang: '', image: '', rating: 0, votes: 0, length: 0, released: 0, firstAny: 0, devs: new Set(), va: [] }; vns.set(vid, entry) }
    return entry
  }
  const releaseVns = new Map()   // rid -> [{ vid, trial }]
  const releaseDates = new Map() // rid -> YYYYMMDD
  const releaseTitles = []       // [rid, title, latin]
  const releaseDevs = []         // [rid, pid]
  const producers = new Map()    // pid -> { name, latin }
  const staff = new Map()        // aid -> { name, latin }
  const charRole = new Map()     // `${cid}|${vid}` -> rank
  const charNames = new Map()    // cid -> [{ lang, name, latin }]
  const seiyuu = []              // [vid, cid, aid]
  const tags = new Map()         // gid -> { name, cat, def }
  // tags_vn 汇总（190 万行投票）：键 = vid 数字 * 100000 + tag 数字 → 行号；6 列分别存在紧凑的整数数组里，
  // 不给每个「作品 + 标签」建小数组（那样光这一项就要上百 MB）
  const agg = new Map()          // key -> row
  const COLS = 6                 // sum, n, spSum, spN, lieYes, lieN
  let aggData = new Int32Array(1 << 20)
  let aggRows = 0
  const aggRow = (key) => {
    let row = agg.get(key)
    if (row === undefined) {
      row = aggRows++
      if ((row + 1) * COLS > aggData.length) { const next = new Int32Array(aggData.length * 2); next.set(aggData); aggData = next }
      agg.set(key, row)
    }
    return row * COLS
  }
  const counts = {}

  function onLine(file, line) {
    if (!line) return
    counts[file] = (counts[file] || 0) + 1
    const c = line.split('\t')
    switch (file) {
      case 'db/vn': {
        // id image c_image olang c_votecount c_rating c_average c_length c_lengthnum length devstatus alias description
        const v = vnOf(c[0])
        v.olang = c[3]
        // 封面编号（cv79666）：c_image 是网站和 API 实际显示的那张（实测 API 的 image.id 和它一致），
        // image 是作品条目上自己设的、可能是旧的；没有封面是 \N
        v.image = /^cv\d+$/.test(c[2]) ? c[2] : /^cv\d+$/.test(c[1]) ? c[1] : ''
        v.votes = Number(c[4]) || 0
        v.rating = c[5] === NULL ? 0 : Number(c[5]) || 0
        v.length = c[7] === NULL ? 0 : Number(c[7]) || 0
        const alias = unescapeCopy(c[11]) || ''
        for (const a of alias.split('\n')) if (a.trim()) v.titles.add(a.trim())
        break
      }
      case 'db/vn_titles': {   // id lang official title latin
        const v = vnOf(c[0])
        const title = unescapeCopy(c[3])
        const latin = unescapeCopy(c[4])
        if (title) v.titles.add(title)
        if (latin) v.titles.add(latin)
        if (title) v.langTitles.push([c[1], title])   // 主标题在 finish 里按原语言挑（读到这里时 vn 表可能还没读到，不知道原语言）
        break
      }
      case 'db/releases_vn': {   // id vid rtype
        const list = releaseVns.get(c[0]) || []
        list.push({ vid: c[1], trial: c[2] === 'trial' })
        releaseVns.set(c[0], list)
        break
      }
      case 'db/releases':   // id gtin olang released ...
        releaseDates.set(c[0], Number(c[3]) || 0)
        break
      case 'db/releases_titles':   // id lang mtl title latin
        releaseTitles.push([c[0], unescapeCopy(c[3]), unescapeCopy(c[4])])
        break
      case 'db/releases_producers':   // id pid developer publisher
        if (c[2] === 't') releaseDevs.push([c[0], c[1]])
        break
      case 'db/producers':   // id type lang name latin alias description
        producers.set(c[0], { name: unescapeCopy(c[3]) || '', latin: unescapeCopy(c[4]) || '' })
        break
      case 'db/staff_alias':   // id aid name latin
        staff.set(c[1], { name: unescapeCopy(c[2]) || '', latin: unescapeCopy(c[3]) || '' })
        break
      case 'db/chars_vns': {   // id vid rid role spoil
        const key = `${c[0]}|${c[1]}`
        const rank = ROLE_RANK[c[3]] ?? 3
        if (!charRole.has(key) || rank < charRole.get(key)) charRole.set(key, rank)
        break
      }
      case 'db/chars_names': {   // id lang name latin
        const list = charNames.get(c[0]) || []
        list.push({ lang: c[1], name: unescapeCopy(c[2]) || '', latin: unescapeCopy(c[3]) || '' })
        charNames.set(c[0], list)
        break
      }
      case 'db/vn_seiyuu':   // id cid aid note
        seiyuu.push([c[0], c[1], c[2]])
        break
      case 'db/tags':   // id cat defaultspoil searchable applicable name alias description
        tags.set(c[0], { name: unescapeCopy(c[5]) || c[0], cat: c[1], def: Number(c[2]) || 0 })
        break
      case 'db/tags_vn': {   // date tag vid uid vote spoiler ignore lie notes
        if (c[6] === 't') break
        const at = aggRow(Number(c[2].slice(1)) * 100000 + Number(c[1].slice(1)))
        aggData[at] += Number(c[4]) || 0
        aggData[at + 1] += 1
        if (c[5] !== NULL) { aggData[at + 2] += Number(c[5]) || 0; aggData[at + 3] += 1 }
        if (c[7] !== NULL) { aggData[at + 5] += 1; if (c[7] === 't') aggData[at + 4] += 1 }
        break
      }
      default:
    }
  }

  // 汇总并写出三个文件（逐行写，不在内存里拼整份 JSON）：
  //   titles.tsv     规范化标题 \t 作品编号（同一标题多部作品各占一行）
  //   vns.jsonl      每部作品一行 JSON（详情），vns.offsets.json 记每行的字节位置，用到哪部才读哪行
  //   tags.json      标签定义 { g147: [名称, 分类] }
  async function finish(outDir) {
    // 发行版：标题挂到作品上；发售日取非体验版里最早的（都没有才用体验版的）
    for (const [rid, title, latin] of releaseTitles) {
      for (const { vid } of releaseVns.get(rid) || []) {
        const v = vns.get(vid)
        if (!v) continue
        if (title) v.titles.add(title)
        if (latin) v.titles.add(latin)
      }
    }
    releaseTitles.length = 0
    for (const [rid, list] of releaseVns) {
      const date = releaseDates.get(rid) || 0
      if (!date || date >= 99999999) continue
      for (const { vid, trial } of list) {
        const v = vns.get(vid)
        if (!v) continue
        if (!trial && (!v.released || date < v.released)) v.released = date
        if (!v.firstAny || date < v.firstAny) v.firstAny = date
      }
    }
    for (const [rid, pid] of releaseDevs) for (const { vid } of releaseVns.get(rid) || []) vns.get(vid)?.devs.add(pid)
    releaseVns.clear()
    releaseDates.clear()
    // 声优：角色名优先取和作品原语言一致的那条
    for (const [vid, cid, aid] of seiyuu) {
      const v = vns.get(vid)
      if (!v) continue
      const st = staff.get(aid)
      const names = charNames.get(cid) || []
      const own = names.find((n) => n.lang === v.olang) || names[0]
      const rank = charRole.has(`${cid}|${vid}`) ? charRole.get(`${cid}|${vid}`) : 3
      if (st) v.va.push([st.name, st.latin, own?.name || '', own?.latin || '', rank])
    }
    charNames.clear()
    charRole.clear()
    const vnTags = new Map()
    for (const [key, row] of agg) {
      const a = aggData.subarray(row * COLS, row * COLS + COLS)
      const rating = a[0] / a[1]
      if (!(rating > 0)) continue
      const vid = `v${Math.floor(key / 100000)}`
      const gid = `g${key % 100000}`
      const def = tags.get(gid)?.def ?? 0
      const spAvg = a[3] ? a[2] / a[3] : null
      const spoiler = spAvg === null ? def : spAvg > 1.3 ? 2 : spAvg > 0.4 ? 1 : 0
      const lie = a[5] > 0 && a[4] > a[5] / 2 ? 1 : 0
      const list = vnTags.get(vid) || []
      list.push([Number(gid.slice(1)), Math.round(rating * 100), spoiler, lie])
      vnTags.set(vid, list)
    }
    agg.clear()
    aggData = new Int32Array(0)

    await mkdir(outDir, { recursive: true })
    const tagList = {}
    for (const [gid, t] of tags) tagList[gid] = [t.name, t.cat]
    await writeFile(path.join(outDir, 'tags.json'), JSON.stringify(tagList))
    const titlesOut = createWriteStream(path.join(outDir, 'titles.tsv'))
    const vnsOut = createWriteStream(path.join(outDir, 'vns.jsonl'))
    const offsets = {}
    let offset = 0
    let titleCount = 0
    const write = (stream, text) => (stream.write(text) ? null : once(stream, 'drain'))
    for (const [vid, v] of vns) {
      const keys = new Set()
      for (const title of v.titles) { const key = normalizeVndbTitle(title); if (key) keys.add(key) }
      titleCount += keys.size
      if (keys.size) { const wait = write(titlesOut, [...keys].map((key) => `${key}\t${vid}\n`).join('')); if (wait) await wait }
      const line = `${JSON.stringify({
        m: (v.langTitles.find(([lang]) => lang === v.olang) || v.langTitles[0] || [])[1] || '',
        o: v.olang,
        img: v.image,
        r: v.rating,
        n: v.votes,
        l: v.length,
        d: v.released || v.firstAny || 0,
        dev: [...v.devs].map((pid) => producers.get(pid)).filter(Boolean).map((p) => [p.name, p.latin]),
        va: v.va,
        tg: vnTags.get(vid) || [],
      })}\n`
      const bytes = Buffer.byteLength(line)
      offsets[vid] = [offset, bytes]
      offset += bytes
      const wait = write(vnsOut, line)
      if (wait) await wait
    }
    await Promise.all([new Promise((resolve, reject) => titlesOut.end((error) => (error ? reject(error) : resolve()))), new Promise((resolve, reject) => vnsOut.end((error) => (error ? reject(error) : resolve())))])
    await writeFile(path.join(outDir, 'vns.offsets.json'), JSON.stringify(offsets))
    return { vns: vns.size, titles: titleCount, tags: tags.size, tagVotes: counts['db/tags_vn'] || 0 }
  }

  return { onLine, finish }
}

// 缓存目录：current/ 是正在用的索引，刷新时写到 build-<pid>/，写完再整个换上去（脚本不会读到半截的文件）
export function vndbDumpPaths(dir) {
  return { dir, current: path.join(dir, 'current'), meta: path.join(dir, 'current', 'meta.json') }
}

export async function readVndbDumpStatus(dir, url) {
  const { current, meta } = vndbDumpPaths(dir)
  const status = { dir, url, exists: false, size: 0, mtime: '', source: '', dumpTimestamp: '', vns: 0, titles: 0, builtAt: '' }
  try {
    Object.assign(status, JSON.parse(await readFile(meta, 'utf8')))
    let size = 0
    for (const name of ['titles.tsv', 'vns.jsonl', 'vns.offsets.json', 'tags.json']) size += (await stat(path.join(current, name))).size
    Object.assign(status, { exists: true, size, mtime: (await stat(meta)).mtime.toISOString() })
  } catch {
    return { ...status, exists: false }
  }
  return status
}

// 下载并生成索引。onProgress({ phase, bytes, total })。
// 服务端的「最新」地址会重定向到带日期的文件（vndb-db-2026-12-02.tar.zst）：和上次用的是同一个文件就不重新下载
export async function refreshVndbDump({ dir, url, fetchImpl = fetch, onProgress = () => {}, force = false }) {
  if (typeof zlib.createZstdDecompress !== 'function') throw new Error(`当前 Node ${process.version} 不支持 zstd 解压（需要 22.15 以上）`)
  const before = await readVndbDumpStatus(dir, url)
  onProgress({ phase: 'connect', bytes: 0, total: 0 })
  // 「最新」地址是 307 重定向到带日期的文件（实测 dl.vndb.org）：先只看重定向指向哪个文件，
  // 和上次用的是同一个就直接返回，不碰文件本体（不然还是会开始下载 190MB 再中断）
  let target = url
  for (let hop = 0; hop < 5; hop++) {
    const head = await fetchImpl(target, { method: 'HEAD', redirect: 'manual' })
    const location = head.status >= 300 && head.status < 400 ? head.headers.get('location') : ''
    if (!location) { await head.body?.cancel?.().catch(() => {}); break }
    await head.body?.cancel?.().catch(() => {})
    target = new URL(location, target).href
  }
  const source = path.basename(new URL(target).pathname)
  if (!force && before.exists && before.source && before.source === source && before.version === VNDB_INDEX_VERSION) {
    return { ...before, changed: false, message: `已是最新（${source}），没有重新下载` }
  }
  const res = await fetchImpl(target, { redirect: 'follow' })
  if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length')) || 0
  let bytes = 0
  const counted = Readable.fromWeb(res.body).on('data', (chunk) => {
    bytes += chunk.length
    onProgress({ phase: 'download', bytes, total })
  })
  const builder = createIndexBuilder()
  let timestamp = ''
  const files = await readTarLines(counted.pipe(zlib.createZstdDecompress()), new Set([...TABLES, 'TIMESTAMP']), (name, line) => {
    if (name === 'TIMESTAMP') { timestamp ||= line.trim(); return }
    builder.onLine(name, line)
  })
  const missing = [...TABLES].filter((name) => !files.includes(name))
  if (missing.length) throw new Error(`dump 里缺少表：${missing.join(', ')}（VNDB 改了 dump 结构？）`)
  onProgress({ phase: 'build', bytes, total })
  const paths = vndbDumpPaths(dir)
  const buildDir = path.join(dir, `build-${process.pid}`)
  await rm(buildDir, { recursive: true, force: true })
  const stats = await builder.finish(buildDir)
  if (!stats.vns) throw new Error('dump 里没有任何作品')
  const meta = { version: VNDB_INDEX_VERSION, source, dumpTimestamp: timestamp, builtAt: new Date().toISOString(), ...stats }
  await writeFile(path.join(buildDir, 'meta.json'), JSON.stringify(meta, null, 2))
  // 换上新索引：旧的先挪开再删，中间任何一步失败都不会留下半截的 current/
  const old = path.join(dir, `old-${process.pid}`)
  await rename(paths.current, old).catch(() => {})
  await rename(buildDir, paths.current)
  await rm(old, { recursive: true, force: true })
  return { ...(await readVndbDumpStatus(dir, url)), changed: true, message: `已更新：${stats.vns} 部作品，${stats.titles} 个标题（${source}）` }
}

// —— 预构建索引（GitHub release）——
// 官方 dump 约 185MB、从 dl.vndb.org 下得很慢；GitHub Actions 每天把它生成成索引、打包（tar.gz，十几 MB）发到 release，
// 服务端刷新时直接下这个包。包和一个说明文件（同名 .json：版本、来源 dump、作品数、sha256）放在一起，先下说明文件判断要不要下包。
// 文件名里带索引版本（vndb-index-v3.tar.gz）：索引格式改了，旧版服务端不会误用新格式的包
export const VNDB_INDEX_FILES = ['titles.tsv', 'vns.jsonl', 'vns.offsets.json', 'tags.json', 'meta.json']

export function vndbIndexPackageName(version = VNDB_INDEX_VERSION) {
  return `vndb-index-v${version}`
}

// 地址里的 {version} 换成当前索引版本；.tar.gz 对应的说明文件是同名 .json
export function vndbIndexUrls(template) {
  const pkg = String(template || '').replace(/\{version\}/g, String(VNDB_INDEX_VERSION))
  return { pkg, meta: pkg.replace(/\.tar\.gz$/, '.json') }
}

// 解 tar（ustar / GNU tar 都行）：只把名单里的文件写到 outDir（名字去掉开头的 ./，不允许带目录），其余跳过
export async function extractTarFiles(stream, outDir, allowed) {
  const wanted = new Set(allowed)
  const written = []
  let buffer = Buffer.alloc(0)
  let state = 'header'
  let remaining = 0
  let padding = 0
  let out = null
  const take = (n) => { const piece = buffer.subarray(0, n); buffer = buffer.subarray(n); return piece }
  await mkdir(outDir, { recursive: true })
  for await (const chunk of stream) {
    buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk
    for (;;) {
      if (state === 'header') {
        if (buffer.length < 512) break
        const header = take(512)
        if (header.every((b) => b === 0)) continue
        const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '').replace(/^\.\//, '')
        const type = String.fromCharCode(header[156] || 48)
        remaining = parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/s, '').trim() || '0', 8) || 0
        padding = (512 - (remaining % 512)) % 512
        out = (type === '0' || type === '\0') && wanted.has(name) ? createWriteStream(path.join(outDir, name)) : null
        if (out) written.push(name)
        state = 'body'
        continue
      }
      if (state === 'body') {
        if (remaining > 0) {
          if (!buffer.length) break
          const piece = take(Math.min(remaining, buffer.length))
          remaining -= piece.length
          if (out && !out.write(piece)) await once(out, 'drain')
          if (remaining > 0) break
        }
        if (out) { await new Promise((resolve, reject) => out.end((error) => (error ? reject(error) : resolve()))); out = null }
        state = 'pad'
      }
      if (state === 'pad') {
        if (buffer.length < padding) { padding -= buffer.length; buffer = Buffer.alloc(0); break }
        take(padding)
        state = 'header'
      }
    }
  }
  return written
}

// 服务端刷新：下预构建索引。和本地一样（版本 + 来源 dump 都相同）就不下载
export async function refreshVndbIndexFromRelease({ dir, indexUrl, fetchImpl = fetch, onProgress = () => {}, force = false }) {
  const { pkg, meta: metaUrl } = vndbIndexUrls(indexUrl)
  const before = await readVndbDumpStatus(dir, pkg)
  onProgress({ phase: 'connect', bytes: 0, total: 0 })
  const metaRes = await fetchImpl(metaUrl, { redirect: 'follow' })
  if (metaRes.status === 404) throw new Error(`release 上还没有 ${path.basename(metaUrl)}（VNDB 索引 workflow 还没跑过？也可以把配置里的预构建索引地址清空，改用官方 dump）`)
  if (!metaRes.ok) throw new Error(`下载索引说明失败：HTTP ${metaRes.status}（${metaUrl}）`)
  const remote = await metaRes.json()
  if (remote.version !== VNDB_INDEX_VERSION) throw new Error(`预构建索引是第 ${remote.version} 版，服务端要第 ${VNDB_INDEX_VERSION} 版（等 workflow 用新代码重新生成，或改用官方 dump）`)
  if (!force && before.exists && before.version === VNDB_INDEX_VERSION && before.source === remote.source && before.dumpTimestamp === remote.dumpTimestamp) {
    return { ...before, changed: false, message: `已是最新（${remote.source}，生成于 ${String(remote.builtAt || '').slice(0, 10)}），没有重新下载` }
  }
  const paths = vndbDumpPaths(dir)
  const buildDir = path.join(dir, `build-${process.pid}`)
  // 清理要在开始读响应之前做完：下面一挂上 data 监听，流就开始流动，中间再 await 会丢数据
  await rm(buildDir, { recursive: true, force: true })
  const res = await fetchImpl(pkg, { redirect: 'follow' })
  if (!res.ok) throw new Error(`下载预构建索引失败：HTTP ${res.status}（${pkg}）`)
  const total = Number(res.headers.get('content-length')) || Number(remote.size) || 0
  let bytes = 0
  const hash = createHash('sha256')
  const counted = Readable.fromWeb(res.body).on('data', (chunk) => {
    bytes += chunk.length
    hash.update(chunk)
    onProgress({ phase: 'download', bytes, total })
  })
  try {
    const written = await extractTarFiles(counted.pipe(zlib.createGunzip()), buildDir, VNDB_INDEX_FILES)
    const digest = hash.digest('hex')
    if (remote.sha256 && digest !== remote.sha256) throw new Error('预构建索引的校验和对不上（下载不完整，或者 workflow 正在更新：稍后再刷新）')
    const missing = VNDB_INDEX_FILES.filter((name) => !written.includes(name))
    if (missing.length) throw new Error(`预构建索引里缺少文件：${missing.join(', ')}`)
    const meta = JSON.parse(await readFile(path.join(buildDir, 'meta.json'), 'utf8'))
    if (meta.version !== VNDB_INDEX_VERSION) throw new Error(`预构建索引包里是第 ${meta.version} 版，服务端要第 ${VNDB_INDEX_VERSION} 版`)
    await writeFile(path.join(buildDir, 'meta.json'), JSON.stringify({ ...meta, origin: 'release', downloadedAt: new Date().toISOString() }, null, 2))
  } catch (error) {
    await rm(buildDir, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  onProgress({ phase: 'build', bytes, total })
  const old = path.join(dir, `old-${process.pid}`)
  await rename(paths.current, old).catch(() => {})
  await rename(buildDir, paths.current)
  await rm(old, { recursive: true, force: true })
  const after = await readVndbDumpStatus(dir, pkg)
  return { ...after, changed: true, message: `已更新（预构建索引，${(bytes / 1048576).toFixed(1)} MB）：${after.vns} 部作品，来源 ${remote.source}` }
}

// 给 workflow 用：从官方 dump 生成索引并打包。返回 { package, meta } 两个文件的路径
export async function buildVndbIndexPackage({ url, outDir, workDir, fetchImpl = fetch, onProgress = () => {}, tarImpl }) {
  await refreshVndbDump({ dir: workDir, url, fetchImpl, onProgress, force: true })
  const current = vndbDumpPaths(workDir).current
  await mkdir(outDir, { recursive: true })
  const name = vndbIndexPackageName()
  const pkgFile = path.join(outDir, `${name}.tar.gz`)
  await tarImpl(pkgFile, current, VNDB_INDEX_FILES)
  const meta = JSON.parse(await readFile(path.join(current, 'meta.json'), 'utf8'))
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(pkgFile)) hash.update(chunk)
  const info = await stat(pkgFile)
  const metaFile = path.join(outDir, `${name}.json`)
  await writeFile(metaFile, JSON.stringify({ ...meta, package: `${name}.tar.gz`, size: info.size, sha256: hash.digest('hex') }, null, 2))
  return { package: pkgFile, meta: metaFile }
}

// 测试 / 调试用：从本地的 .tar.zst 生成索引
export async function buildVndbIndexFromFile(file, dir) {
  const fakeFetch = async () => {
    const info = await stat(file)
    return new Response(Readable.toWeb(createReadStream(file)), { status: 200, headers: { 'content-length': String(info.size) } })
  }
  return refreshVndbDump({ dir, url: `file://${file}`, fetchImpl: fakeFetch, force: true })
}

export async function removeVndbDump(dir) {
  await rm(dir, { recursive: true, force: true })
}

// —— 运行时读取（服务端进程里常驻，给 vndb-v1 脚本用）——
// 标题表载入成 Map（规范化标题 → 作品编号列表）；作品详情按 offsets 从 vns.jsonl 里按需读一行，不整份载入。
// 换了新索引（meta 的 builtAt 变了）下次调用自动重新载入。
export function createVndbIndexReader(getDir, { idleMs = 10 * 60 * 1000 } = {}) {
  let loaded = null   // { builtAt, titles: Map, offsets, tags, file }
  let idleTimer = null
  // 标题表载入后占几十 MB：一段时间没人用就释放，下次用时再载入
  const touch = () => {
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => { loaded = null }, idleMs)
    idleTimer.unref?.()
  }
  async function load() {
    touch()
    const { current, meta } = vndbDumpPaths(getDir())
    let info
    try { info = JSON.parse(await readFile(meta, 'utf8')) } catch { throw new Error('VNDB 数据还没下载：先到「合并」页点「刷新 VNDB dump」') }
    if (loaded && loaded.builtAt === info.builtAt && loaded.dir === current) return loaded
    const titles = new Map()
    for (const line of (await readFile(path.join(current, 'titles.tsv'), 'utf8')).split('\n')) {
      const tab = line.lastIndexOf('\t')
      if (tab <= 0) continue
      const key = line.slice(0, tab)
      const vid = line.slice(tab + 1)
      const list = titles.get(key)
      if (list) { if (!list.includes(vid)) list.push(vid) } else titles.set(key, [vid])
    }
    loaded = {
      dir: current,
      builtAt: info.builtAt,
      meta: info,
      titles,
      offsets: JSON.parse(await readFile(path.join(current, 'vns.offsets.json'), 'utf8')),
      tags: JSON.parse(await readFile(path.join(current, 'tags.json'), 'utf8')),
      file: path.join(current, 'vns.jsonl'),
    }
    return loaded
  }
  return {
    async meta() { return (await load()).meta },
    // 标题（已经过脚本自己的清洗）→ 匹配到的作品编号（去重，保持顺序）
    async match(titles) {
      const index = await load()
      const out = []
      for (const title of titles) for (const vid of index.titles.get(normalizeVndbTitle(title)) || []) if (!out.includes(vid)) out.push(vid)
      return out
    },
    async details(vid) {
      const index = await load()
      const at = index.offsets[vid]
      if (!at) return null
      const handle = await open(index.file, 'r')
      try {
        const buffer = Buffer.alloc(at[1])
        await handle.read(buffer, 0, at[1], at[0])
        return JSON.parse(buffer.toString('utf8'))
      } finally {
        await handle.close()
      }
    },
    async tags() { return (await load()).tags },
    // VNDB 封面的本地缓存目录（vndb-v1 下载、Gal 读封面都用它）：和索引的 current/ 分开，刷新 dump 不会清掉
    coverDir() { return path.join(getDir(), 'covers') },
    roles: VNDB_ROLES,
  }
}

