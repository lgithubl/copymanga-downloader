// Gal 的「浏览节点」：一个 Gal 媒体（= 一个目录）里，用户从首页一层层点进去，最后到播放页。
// 前端不知道目录长什么样，只认节点：每个节点是 { id, kind, title, parent, breadcrumb, items… }，
// 选项自带下一个节点的 id；点了就用那个 id 再取一次（走通用的 reader?sectionId=<节点 id>）：
// 取到的是文本（kind=player）就按文本渲染，取到的是选项（kind=cards）就继续按选项渲染。
//
// 节点就是真实目录树（脚本根下的每个目录一个节点，目录里的脚本是叶子），层级、标签、头像、合并这些都由条目元数据里的
// config 决定（见 config.mjs）——引擎不内置任何游戏的目录知识。
//
// 节点 kind：
//   cards   卡片（目录卡片和脚本卡片混排：目录在前；每张卡片可带来源标记 badge、缩略图、一行摘要）
//   player  播放页（叶子，带规范场景）
//
// 节点 id（不透明字符串，前端原样传回）：
//   ''                          默认脚本根（首页）
//   d:<相对路径>[#页码]          目录                s:<相对路径>   脚本（播放页）
//   g:<编码后的分组键>:<相对路径>[#页码]   虚拟目录（config.groups：脚本名按正则分组，比如同一角色的几个脚本）
//   v:<编码后的目录 id>[#页码]            适配器给的「目录」（adapter.catalog：从数据文件里读出来的列表，比如活动 / 角色 / 他们的剧情）；有 catalog 时首页就是它
//   @<脚本根 id>|d:…  /  @<脚本根 id>|s:…  /  @<脚本根 id>|g:…   非默认的脚本根（比如另一种语言的文本）
// 列表节点（d: / g: / v: / 首页）的 id 还能带「视图参数」：`<基础 id>|q=<筛选词>&s=<排序>&n=<每页条数>[#页码]`（只写和默认不同的）。
//   q 筛选（名称 / 标题 / 编号，不分大小写的子串）；s 排序 default | name | name_desc；n 每页条数（25 / 50 / 100 / 200 / 500）。
//   参数在 id 里，所以刷新页面 / 分享链接 / 前端「返回上一层」都能原样还原（目录和脚本的名字里不会有 | 和 #，见 readEntries）。
//   脚本节点 s:… 不带视图参数（进度按它的 id 记）。
// 路径都相对「脚本根」。合并目录（config.merge）：列某个目录时，把它指定的几个子目录的内容合进同一个列表，
// 这几个子目录本身不再出现；脚本节点 id 仍是真实路径，所以进度/历史不受影响。
// 大目录靠翻页和按需读取：只列当前目录，读脚本头/内容只对当前页做，并按 mtime 缓存。
import { createHash } from 'node:crypto'
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { galAdapter, galAdapterIds, sniffGalAdapter } from './adapters/index.mjs'
import { pickDirCover } from './dir-cover.mjs'
import { expandTemplate, galConfigView, globToRegExp, normalizeGalConfig, parentRegExp } from './config.mjs'
import { buildGraphCatalog } from './graph.mjs'
import { containerReport, ensureContainers, invalidateContainers } from './containers.mjs'
import { contextStats, contextMetadata, invalidateContexts, expireContexts, loadAdapterContext } from './context.mjs'
import { safeRelPath } from './paths.mjs'
import { createThumbEngine, invalidateThumbCaches } from './thumbs.mjs'
import { buildScene, firstBackgroundSrc } from './scene.mjs'
import { AsyncLocalStorage } from 'node:async_hooks'
import {galCachePhase} from './cache-jobs.mjs'
import { collectFallbackImages } from './fallback-thumbs.mjs'
import { computeSceneMarkers as computeMarkers } from './markers.mjs'
import { compileSafeRegex } from './voice.mjs'
import { pickRenderSteps } from '../../static/gal-thumb-pick.js'
export const RENDER_THUMB_VERSION = 'r8'   // 渲染缩略图的版本：渲染逻辑变了就加一，服务器缓存跟着换
import { explainRejectedFile } from './diagnostics.mjs'
import { decodeTextFile } from '../text-decode.mjs'
import { collectVoices, compileVoiceRegex, filterVoices, parseVoiceTargets, pickRandom, shuffled, voiceCacheClear, voiceCacheGet, voiceCacheSet, voiceStats } from './voice.mjs'

// ---------- 跨请求缓存（进程内）----------
// 浏览每次请求都会新建一个 provider，所以会反复读的东西必须缓存在模块级：
//   · 脚本是不是这种格式（读 8KB 头嗅探）：按 文件 mtime+size 缓存——不缓存的话，一个目录里 1000 个脚本，每翻一页都要 1000 次 stat + open + read
//   · 目录里有什么（目录 / 通过嗅探的脚本）：按 目录 mtime 缓存（里面增删改名 mtime 就变）
//   · 脚本摘要（缩略图 / 台词摘要 / 是否带视频）：按 文件 mtime+size + 配置指纹缓存，另有 5 分钟 TTL（缩略图文件可能后来才生成）
//   · 目录卡片上的数量：按 目录 mtime 缓存
// 都是 LRU，有上限。
const CACHE_TTL_MS = 5 * 60 * 1000
const SCRIPT_INFO_TTL_MS = 30 * 60 * 1000   // 脚本摘要按文件 mtime + 大小缓存，TTL 只是为了缩略图文件后来出现 / 消失：放长一点，别让翻一页（100 个脚本重新解析）动不动就等
const sniffCache = new Map()
const entriesCache = new Map()
const scriptInfoCache = new Map()
const countCache = new Map()
const expressionCache = new Map()
// 刷新任务内部使缓存过期：preserveContexts 保留旧上下文供正在浏览的请求使用；清理这个媒体目录的派生缓存——适配器上下文（文件索引 + 名称表）、嗅探结果、目录列表、脚本摘要、数量
export function invalidateBrowseCaches(mediaDir, {preserveContexts = false} = {}) {
  invalidateContainers(mediaDir)   // 容器展开的单飞记录（下一次浏览按 stamp 重新检查容器有没有变）
  if (preserveContexts) expireContexts(mediaDir)
  let n = (preserveContexts ? 0 : invalidateContexts(mediaDir)) + invalidateThumbCaches(mediaDir)
  for (const map of [sniffCache, entriesCache, scriptInfoCache, countCache, expressionCache]) {
    for (const key of [...map.keys()]) if (String(key).startsWith(`${mediaDir}${path.sep}`) || String(key).startsWith(`${mediaDir}|`)) { map.delete(key); n += 1 }
  }
  n += voiceCacheClear(`${mediaDir}${path.sep}`)   // 随机语音的每脚本语音表（voice.mjs）
  return n
}
function cacheGet(map, key, ttl = 0) {
  const hit = map.get(key)
  if (hit === undefined) return undefined
  if (ttl && Date.now() - hit.at > ttl) { map.delete(key); return undefined }
  map.delete(key)
  map.set(key, hit)   // 最近用过 = 放到最后
  return hit.value
}
function cacheSet(map, key, value, max) {
  map.delete(key)
  map.set(key, { value, at: Date.now() })
  if (map.size > max) map.delete(map.keys().next().value)
}
// 并发上限地 map（读文件 / stat 这类 IO，一个个 await 太慢，全放出去又会占满线程池）
async function mapLimit(list, limit, fn) {
  const out = new Array(list.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (next < list.length) { const i = next++; out[i] = await fn(list[i], i) }
  })
  await Promise.all(workers)
  return out
}
const IO_CONCURRENCY = 16

// ---------- 列表视图（筛选 / 排序 / 每页条数）----------
export const GAL_PAGE_SIZES = [10, 25, 50, 100, 200, 500]
export const GAL_SORTS = [{ id: 'default', label: '默认（目录在前）' }, { id: 'name', label: '名称 ↑' }, { id: 'name_desc', label: '名称 ↓' }, { id: 'random', label: '随机' }]
export function parseGalView(optionText = '') {
  let params
  try { params = new URLSearchParams(optionText) } catch { params = new URLSearchParams() }
  const size = Math.floor(Number(params.get('n')))
  const sort = params.get('s') || 'default'
  return {
    q: String(params.get('q') || '').trim().slice(0, 100),
    sort: GAL_SORTS.some((entry) => entry.id === sort) ? sort : 'default',
    size: GAL_PAGE_SIZES.includes(size) ? size : 0,   // 0 = 用配置里的默认
    seed: /^\d{1,9}$/.test(params.get('r') || '') ? Number(params.get('r')) : 0,   // 随机排序的种子（同一个种子 = 同一个顺序，翻页稳定；前端点「重新随机」换一个）
  }
}
// 只写和默认不同的；没有就是空串
export function galViewSuffix(view = {}) {
  const params = new URLSearchParams()
  if (view.q) params.set('q', view.q)
  if (view.sort && view.sort !== 'default') params.set('s', view.sort)
  if (view.size) params.set('n', String(view.size))
  if (view.sort === 'random' && view.seed) params.set('r', String(view.seed))
  const text = params.toString()
  return text ? `|${text}` : ''
}

// 本地视图规则覆盖（请求参数 vr，浏览器本地存的）→ { <视图名>: { match, on, re } }；写坏的丢掉。服务端会拿它去匹配每个脚本名，所以长度 / 正则都要校验
export function normalizeViewOverrides(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out = {}
  for (const [as, v] of Object.entries(raw).slice(0, 6)) {
    if (!/^[\w.\-\u3040-\u30ff\u4e00-\u9fff]{1,40}$/.test(as) || !v || typeof v !== 'object') continue
    const on = ['name', 'path', 'marker'].includes(v.on) ? v.on : 'name'
    const match = typeof v.match === 'string' ? v.match.trim() : ''
    if (match.length > 200) continue   // 太长不要（不截断：截断后意思就变了）
    let re = null
    if (match) { try { re = compileSafeRegex(match, { flags: 'i', label: 'viewRules.match' }) } catch { re = null } if (!re) continue }
    out[as] = { match, on, re }
  }
  return Object.keys(out).length ? out : null
}

const naturalCompare = (a, b) => a.localeCompare(b, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' })
const extOf = (file) => path.extname(file).slice(1).toLowerCase()
const stemOf = (file) => path.basename(file, path.extname(file))
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
const hidden = (name) => name.startsWith('.')
const parentRel = (rel) => (rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')
const baseName = (rel) => rel.slice(rel.lastIndexOf('/') + 1)
export const MAX_SCRIPT_BYTES = 4 * 1024 * 1024

// 台词摘要：第一句有字的台词，去掉标记，截断
const excerptOf = (scene) => {
  for (const step of scene.steps) {
    for (const command of step.commands) {
      if (command.op !== 'text') continue
      const text = (command.segments || []).map((s) => s.text).join('').replace(/\s+/g, ' ').trim()
      if (text) return text.length > 40 ? `${text.slice(0, 40)}…` : text
    }
  }
  return ''
}

// mediaDir：媒体目录（绝对路径）。config：条目元数据里的 config（原样传，这里规整）。
// resolveAsset(rel) → 磁盘真实路径（找不到抛错）；用来确认缩略图存在。
// extraWarnings：调用方（handler）在 config 之外发现的、要报给管理员的丢弃项 [{ field, reason, snippet }]（比如不认识的适配器 id）
export function createBrowseProvider({ mediaDir, sourceFiles = [], assetDir = mediaDir, config: rawConfig, adapters, maxScriptBytes: defaultMaxScriptBytes = MAX_SCRIPT_BYTES, resolveAsset, warmAsset = null, storedSize = null, isEncodedAsset = () => false, extraWarnings = [] }) {
  const config = normalizeGalConfig(rawConfig)
  const configWarnings = []
  for (const w of [...config.warnings, ...(Array.isArray(extraWarnings) ? extraWarnings : [])]) if (!configWarnings.some((x) => x.field === w.field && x.reason === w.reason && x.snippet === w.snippet)) configWarnings.push(w)
  const maxScriptBytes = config.limits.scriptBytes ?? defaultMaxScriptBytes   // config.limits.scriptBytes 覆盖
  // 给每次 buildScene 的 meta：这个适配器自己的参数（没有 prepare 的适配器只能从这里拿到）+ 引擎配置的只读视图
  const configView = galConfigView(config)
  const sniffOptKey = createHash('sha1').update(JSON.stringify(config.adapterOptions)).digest('hex').slice(0, 12)   // sniff 规则可配（adapterOptions），缓存键要带上
  const metaFor = (adapterId, meta) => ({ ...meta, options: config.adapterOptions[adapterId] || {}, config: configView })
  const scriptExtensions = config.scriptExtensions
  const pageSize = config.pageSize
  const sets = config.scriptRoots
  const defaultSet = sets[0]
  const setById = (id) => sets.find((s) => s.id === id)
  const mergeRules = config.merge.map((rule) => ({ ...rule, test: parentRegExp(rule.parent) }))
  const groupRules = config.groups.map((rule) => ({ ...rule, test: parentRegExp(rule.parent), re: new RegExp(rule.pattern) }))
  // 虚拟目录（config.views）：<parent>/<as> 这个路径磁盘上没有，列它时把来源目录（dirs，没写 = parent 自己）里 stem 匹配 match 的脚本收进来
  // parent 可以是通配（* ?）：每个匹配的目录下各有一个这样的视图——规则（viewRules）按 parent 匹配，实例（把 parent / rel 换成真实目录）才交给后面的代码用
  const baseViewRules = config.views.map((rule) => ({ ...rule, on: rule.on || 'name', test: rule.parent ? parentRegExp(rule.parent) : /^$/, re: rule.match ? new RegExp(rule.match) : null }))
  // A shared, initially disabled rule also covers filesystem lists and adapters
  // whose catalog is absent for the current game. No filename guesses or scans.
  if (!baseViewRules.some(rule => rule.test.test(''))) {
    baseViewRules.push({ parent: '', as: 'ss', label: '特殊场景（匹配）', dirs: ['**'], on: 'name', match: '', re: null, test: /^$/, optional: true, exclusive: false, badges: {} })
  }
  // 本地覆盖（浏览器里「更多」的规则框，存在浏览器本地、随请求带来，不写服务端配置）：{ <视图名>: { match, on: 'name' | 'path' | 'marker' } }。
  // 请求级上下文（AsyncLocalStorage）：provider 里很多函数都用到视图规则，不用一路改签名；每个请求各用各的。
  const viewStore = new AsyncLocalStorage()
  const viewRulesNow = () => {
    const ov = viewStore.getStore()
    if (!ov) return baseViewRules
    return baseViewRules.map((rule) => (ov[rule.as] ? { ...rule, on: ov[rule.as].on, re: ov[rule.as].match ? ov[rule.as].re : null, local: true } : rule))
  }
  const viewOf = (rule, parent) => ({ ...rule, parent, rel: parent ? `${parent}/${rule.as}` : rule.as })
  const viewAt = (rel) => {
    const at = rel.lastIndexOf('/')
    const parent = at < 0 ? '' : rel.slice(0, at)
    const name = at < 0 ? rel : rel.slice(at + 1)
    const rule = viewRulesNow().find((r) => r.as === name && r.test.test(parent))
    return rule && (!rule.optional || rule.re) ? viewOf(rule, parent) : null
  }
  const viewsUnder = (dirRel) => viewRulesNow().filter((rule) => rule.test.test(dirRel)).map((rule) => viewOf(rule, dirRel))
  // 脚本（{ stem, rel }）归不归这个视图：on name = 脚本名、path = 相对路径（含目录）；marker 要读脚本摘要，走 viewTakesAsync（同步这里不认 = 不收）
  const viewTakes = (rule, script) => (rule.on === 'marker' ? false : !rule.re || rule.re.test(rule.on === 'path' ? script.rel : script.stem))
  async function viewTakesAsync(set, rule, script) {
    if (rule.optional && !rule.re) return false
    if (rule.on !== 'marker') return viewTakes(rule, script)
    const info = await scriptInfo(set, script.rel).catch(() => null)
    return Boolean(info?.viewMarkers?.length) && (!rule.re || info.viewMarkers.some((m) => rule.re.test(m.label)))
  }
  const filterViewScripts = async (set, rule, scripts, want = true) => {
    if (rule.on !== 'marker') return scripts.filter((script) => viewTakes(rule, script) === want)
    const rows = await mapLimit(scripts.slice(0, 600), 6, async (script) => ({ script, ok: await viewTakesAsync(set, rule, script) }))   // 内容型规则要读脚本摘要（有缓存）：最多看 600 个
    return rows.filter((row) => row.ok === want).map((row) => row.script)
  }
  // 独占视图（exclusive，来源是 parent 自己）收走的脚本：在 parent 的列表里不再出现，它的「父节点」是这个视图（内容型规则不支持独占：要读脚本，这里是同步的）
  const exclusiveViewOf = (dirRel, script) => viewsUnder(dirRel).find((rule) => rule.exclusive && !rule.dirs.length && rule.on !== 'marker' && viewTakes(rule, script)) || null
  const thumbEngine = createThumbEngine({ mediaDir, config, resolveAsset, materialize: warmAsset, storedSize, isEncodedFile: isEncodedAsset })   // 缩略图提取：模板（含通配）+ thumbSources，见 thumbs.mjs
  // 缓存键里要带的「配置指纹」：配置变了（脚本扩展名 / 隐藏目录 / 适配器 / 缩略图规则…）缓存就不能沿用
  const entriesCfgKey = `${config.scriptExtensions.join(',')}|${config.hiddenDirs.join(',')}|${(adapters || []).join(',')}|${maxScriptBytes}`
  const infoCfgKey = createHash('sha1').update(JSON.stringify([mediaDir, config.scriptThumbs, config.thumbSources, config.thumbFallback, config.thumbSkip, config.thumbRender, config.sceneMarkers, config.thumbsDirs, config.resourceRoots, config.stripPrefixes, config.scriptIndex, config.adapterOptions, config.rawIgnore, config.classify, config.resourceResolve, config.indexSkip, config.limits, adapters])).digest('hex').slice(0, 16)
  let namesCache = null

  const absOf = (set, rel) => path.join(mediaDir, ...(set.dir ? set.dir.split('/') : []), ...(rel ? rel.split('/') : []))
  const mergeRuleAt = (dirRel) => mergeRules.find((rule) => rule.test.test(dirRel)) || null
  const groupRuleAt = (dirRel) => groupRules.find((rule) => rule.test.test(dirRel)) || null
  const groupKeyOf = (rule, stem) => {
    const key = rule ? rule.re.exec(stem)?.[1] : ''
    return key && key.length <= 100 ? key : ''
  }
  // 脚本所在列表（合并后的父目录）的分组键；不在分组规则下 = ''
  const scriptGroupKey = (rel) => groupKeyOf(groupRuleAt(effectiveParentDir(rel)), stemOf(rel))
  // d 是不是某个合并规则里被合并掉的子目录（返回规则；不是返回 null）
  const mergedSourceRule = (dirRel) => {
    if (!dirRel) return null
    const rule = mergeRuleAt(parentRel(dirRel))
    return rule && rule.dirs.includes(baseName(dirRel)) ? rule : null
  }
  // 一个路径（目录或脚本）在界面上的「父节点目录」：在被合并掉的子目录里的，父节点是合并它们的那个目录
  const effectiveParentDir = (rel) => {
    const dir = parentRel(rel)
    const taken = scriptExtensions.includes(extOf(rel)) ? exclusiveViewOf(dir, { stem: stemOf(rel), rel }) : null
    if (taken) return taken.rel
    return mergedSourceRule(dir) ? parentRel(dir) : dir
  }

  // ---------- 节点 id ----------
  function parseNodeId(raw) {
    const textId = String(raw ?? '')
    const m = /^(.*?)(?:#(\d{1,6}))?$/s.exec(textId)
    let body = m[1]
    const page = Math.max(1, Number(m[2]) || 1)
    let set = defaultSet
    if (body.startsWith('@')) {
      const bar = body.indexOf('|')
      if (bar < 0) throw fail(`无效的节点：${textId.slice(0, 80)}`)
      set = setById(body.slice(1, bar))
      if (!set) throw fail('没有这个文本版本', 404)
      body = body.slice(bar + 1)
    }
    // 视图参数：基础 id 后面第一个 |（目录 / 脚本名里不会有 |）
    let view = parseGalView('')
    const optionsAt = body.indexOf('|')
    if (optionsAt >= 0) {
      view = parseGalView(body.slice(optionsAt + 1))
      body = body.slice(0, optionsAt)
    }
    if (!body) return { set, kind: 'dir', rel: '', page, view }
    const colon = body.indexOf(':')
    const tag = colon < 0 ? body : body.slice(0, colon)
    const arg = colon < 0 ? '' : body.slice(colon + 1)
    if (tag === 'v') {
      let id = ''
      try { id = decodeURIComponent(arg) } catch { /* 无效 */ }
      if (!id || id.length > 200) throw fail(`无效的节点：${textId.slice(0, 80)}`)
      return { set, kind: 'virtual', key: id, rel: '', page, view }
    }
    if (tag === 'g') {
      const split = arg.indexOf(':')
      let key = ''
      try { key = split < 0 ? '' : decodeURIComponent(arg.slice(0, split)) } catch { /* 无效 */ }
      const groupRel = split < 0 ? null : safeRelPath(arg.slice(split + 1))
      if (!key || groupRel === null) throw fail(`无效的节点：${textId.slice(0, 80)}`)
      return { set, kind: 'group', key, rel: groupRel, page, view }
    }
    if (tag !== 'd' && tag !== 's') throw fail(`无效的节点：${textId.slice(0, 80)}`)
    const rel = safeRelPath(arg)
    if (rel === null) throw fail('无效的路径', 400)
    return { set, kind: tag === 'd' ? 'dir' : 'script', rel, page: tag === 'd' ? page : 1, view }
  }
  // 场景里的跳转（goto：选项跳别的脚本；scene.next：看完接着播）按脚本名补上节点 id：同一个目录里找（和脚本列表同一份），名字忽略大小写、扩展名
  async function linkScene(set, rel, scene) {
    const wanted = []
    for (const step of scene.steps) for (const command of step.commands) if (command.op === 'goto' && typeof command.script === 'string') wanted.push(command)
    if(scene.nativeRead?.format==='crowd-read/1')wanted.push(...scene.nativeRead.targets)
    if (!wanted.length && !scene.next?.script) return
    const stemKey = (name) => String(name).replace(/\.[^.]+$/, '').toLowerCase()
    const add = (map, listed) => { for (const entry of listed?.allScripts || []) { for (const name of [entry.stem, baseName(entry.rel).replace(/\.[^.]+$/, '')]) { const key = String(name).toLowerCase(); if (!map.has(key)) map.set(key, entry.rel) } } }
    // 先在同一个脚本目录里找；找不到再在整个脚本根的各个子目录里找（BGI：脚本按名字引用，不管在哪个容器里；名字在根下重复时取第一个）
    const local = new Map()
    add(local, await listDir(set, effectiveParentDir(rel)).catch(() => null))
    let everywhere = null
    const nodeOf = async (name) => {
      let label = ''
      if (config.compatibility.artemis === 'sequential-table-v1') {
        const at = String(name).indexOf('::')
        if (at >= 0) { label = String(name).slice(at); name = String(name).slice(0, at) }
      }
      const key = stemKey(name)
      if (local.has(key)) return idOf(set, 'script', local.get(key)) + label
      if (!everywhere) {
        everywhere = new Map()
        const root = await listDir(set, '').catch(() => null)
        for (const entry of root?.all || []) if (entry.type === 'dir') add(everywhere, await listDir(set, entry.rel).catch(() => null))
      }
      return everywhere.has(key) ? idOf(set, 'script', everywhere.get(key)) + label : ''
    }
    for (const command of wanted) { const node = await nodeOf(command.script); if (node) command.node = node }
    if (scene.next?.script) { const node = await nodeOf(scene.next.script); if (node) scene.next.node = node }
  }

  const idOf = (set, _kind, rel) => `${set === defaultSet ? '' : `@${set.id}|`}s:${rel}`
  // 页码总是写出来（列表节点的 id 固定带 #页码），好和「回到第几页」对得上
  const dirNodeId = (set, rel, page, view = null) => {
    const options = galViewSuffix(view || {})
    if (!rel && set === defaultSet) return `${options}${page > 1 ? `#${page}` : ''}`
    return `${set === defaultSet ? '' : `@${set.id}|`}d:${rel}${options}${page > 1 ? `#${page}` : ''}`
  }

  const virtualNodeId = (id, page, view = null) => `v:${encodeURIComponent(id)}${galViewSuffix(view || {})}${page > 1 ? `#${page}` : ''}`
  const groupNodeId = (set, dirRel, key, page, view = null) => `${set === defaultSet ? '' : `@${set.id}|`}g:${encodeURIComponent(key)}:${dirRel}${galViewSuffix(view || {})}${page > 1 ? `#${page}` : ''}`

  // ---------- 列表视图：筛选 → 排序 → 分页 ----------
  // describe(entry) → { title, extra }：用来筛选（title + extra 里包含 q，不分大小写）和按名称排序（按 title 的自然序）。
  // 筛选 / 排序在整张列表（只有名字，便宜）上做，读脚本摘要 / 缩略图 / 数量只对当前页做。
  async function pageOfView(entries, view, page, describe) {
    const size = view.size || pageSize
    let list = entries
    if (view.q || view.sort === 'name' || view.sort === 'name_desc' || view.sort === 'random') {
      const described = await Promise.all(entries.map(async (entry) => ({ entry, ...(await describe(entry)) })))
      let rows = described
      if (view.q) {
        const needle = view.q.toLowerCase()
        rows = rows.filter((row) => `${row.title}\n${row.extra || ''}`.toLowerCase().includes(needle))
      }
      if (view.sort === 'name') rows = [...rows].sort((a, b) => naturalCompare(a.title, b.title))
      else if (view.sort === 'name_desc') rows = [...rows].sort((a, b) => naturalCompare(b.title, a.title))
      else if (view.sort === 'random') {   // 目录在前、各自内部随机；带种子的洗牌（mulberry32），同一个种子顺序不变
        const isDir = (row) => (row.entry.type ? row.entry.type !== 'script' : Boolean(row.entry.children))
        const shuffle = (list) => { const out = [...list]; let a = (view.seed || 1) >>> 0; const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] } return out }
        rows = [...shuffle(rows.filter(isDir)), ...shuffle(rows.filter((row) => !isDir(row)))]
      }
      list = rows.map((row) => row.entry)
    }
    const total = list.length
    const pageCount = Math.max(1, Math.ceil(total / size))
    const current = Math.min(page, pageCount)
    return { slice: list.slice((current - 1) * size, current * size), total, pageCount, current, size, unfiltered: entries.length }
  }
  // 节点上给前端的视图信息：当前筛选 / 排序 / 每页条数，和可选项；viewBase = 不带视图参数和页码的基础 id（前端拼新 id 用）
  const viewInfo = (view, paged, viewBase) => ({
    viewBase,
    view: { q: view.q, sort: view.sort, seed: view.seed || 0, size: paged.size, defaultSize: pageSize, sizes: GAL_PAGE_SIZES, sorts: GAL_SORTS, unfiltered: paged.unfiltered },
  })

  // ---------- 读目录 / 脚本 ----------
  async function readNames() {
    if (namesCache) return namesCache
    const merged = {}
    for (const file of [...config.namesFiles].reverse()) {   // 前面的文件优先
      try {
        const abs = path.join(mediaDir, ...file.split('/'))
        if ((await stat(abs)).size > 1024 * 1024) continue
        const data = JSON.parse(decodeTextFile(await readFile(abs)).text)
        if (data && typeof data === 'object' && !Array.isArray(data)) Object.assign(merged, data)
      } catch { /* 没有这个文件 */ }
    }
    namesCache = merged
    return merged
  }
  const viewLabels = Object.fromEntries(config.views.filter((rule) => rule.label).map((rule) => [rule.as, rule.label]))
  const labelOf = async (name) => config.labels[name] || viewLabels[name] || viewRulesNow().find(rule => rule.optional && rule.re && rule.as === name)?.label || String((await readNames())[name] || '') || name

  // 脚本索引：{ 脚本名 → { thumb, badge } }（config.scriptIndex；读一次目录，本次请求内缓存）
  const indexRules = config.scriptIndex.map((rule) => ({ ...rule, re: new RegExp(rule.pattern) }))
  let scriptIndexCache = null
  const resourceRelOf = (rel) => {
    for (const root of [...config.resourceRoots].filter(Boolean).sort((a, b) => b.length - a.length)) if (rel.startsWith(`${root}/`)) return rel.slice(root.length + 1)
    return rel
  }
  async function readScriptIndex() {
    if (scriptIndexCache) return scriptIndexCache
    const map = new Map()
    for (const rule of indexRules) {
      let names = []
      try { names = (await readdir(path.join(mediaDir, ...rule.dir.split('/')))).sort(naturalCompare) } catch { /* 没有这个目录 */ }
      for (const name of names) {
        const m = rule.re.exec(name)
        if (!m || hidden(name)) continue
        const key = rule.key.replace(/\{(\d)\}/g, (_, n) => m[Number(n)] ?? '')
        if (key && !map.has(key)) map.set(key, { thumb: resourceRelOf(`${rule.dir}/${name}`), badge: rule.badge })
      }
    }
    scriptIndexCache = map
    return map
  }

  // 适配器的 catalog：适配器从数据文件（名称表、缩略图目录…）里读出一棵「目录树」{ id, title, subtitle?, thumb?, badge?, children? | script? }，
  // 有它时首页和列表都由它给；脚本卡片点进去还是 s:<路径>（进度按路径记，和从哪个列表进来无关）。每次请求现取（上下文按文件变化失效），数据文件更新了列表跟着变。
  const catalogAdapter = (adapters || []).map((id) => { try { return galAdapter(id) } catch { return null } }).find((a) => typeof a?.catalog === 'function')
  const catalogViewsEnabled = Boolean(catalogAdapter?.catalogViews || config.nodes)
  let catalogCache
  let graphProblems = []
  // 节点图要用的几个能力：目录通配展开 / 列目录里的脚本（含「扩展名对但没人认」的文件）/ 名称 / 缩略图
  const graphHelpers = () => ({
    async expandGlob(glob) {
      const segments = glob === '.' || glob === '' ? [] : glob.split('/')
      let current = ['']
      let exists = true
      for (const segment of segments) {
        const next = []
        for (const dir of current) {
          if (segment.includes('*')) {
            const got = await readEntries(defaultSet, dir)
            if (!got) { exists = false; continue }
            const re = globToRegExp(segment)
            for (const entry of got.dirs) if (re.test(entry.name)) next.push(entry.rel)
          } else {
            const rel = dir ? `${dir}/${segment}` : segment
            const info = await stat(absOf(defaultSet, rel)).catch(() => null)
            if (info?.isDirectory()) next.push(rel)
            else if (!dir || current.length === 1) exists = Boolean(info) || exists
          }
        }
        current = next
      }
      return { dirs: [...new Set(current)].sort(naturalCompare), exists: exists || segments.length === 0 }
    },
    async listScripts(rel) {
      const got = await readEntries(defaultSet, safeRelPath(rel) ?? '')
      if (!got) return { scripts: [], rejected: [], exists: false }
      return { scripts: got.scripts.map((script) => ({ rel: script.rel, stem: script.stem })), rejected: got.rejected, exists: true }
    },
    labelOf,
    async thumbOf(template, vars) {
      const candidate = expandTemplate(template, vars)
      if (!candidate) return ''
      try { await resolveAsset(candidate); return candidate } catch { return '' }
    },
    async scriptThumb(stem) { return [...(await thumbEngine.forScript(stem)).values()][0] || '' },
  })
  async function getCatalog() {
    if (catalogCache !== undefined) return catalogCache
    catalogCache = null
    const ctx = catalogAdapter ? await contextOf(catalogAdapter.id) : null
    // 适配器给的脚本路径是相对媒体目录的；节点 id 里的路径相对脚本根（和目录浏览一致），不在脚本根下的丢掉
    const prefix = defaultSet.dir ? `${defaultSet.dir}/` : ''
    const localize = (node) => ({
      ...node,
      ...(node.children ? { children: node.children.map(localize).filter((c) => c.children || c.script) } : {}),
      ...(node.script !== undefined ? { script: node.script.startsWith(prefix) ? node.script.slice(prefix.length) : '' } : {}),
      ...(node.coverScript ? {coverScript:node.coverScript.startsWith(prefix)?node.coverScript.slice(prefix.length):''}:{}),
    })
    let raw = null
    graphProblems = []
    if (config.nodes) {
      // 节点图（config.nodes）优先于适配器的 catalog：首页和所有列表都由它给
      const adapterRaw = ctx ? catalogAdapter.catalog(ctx) : null
      const findAdapterNode = (id, list = adapterRaw?.children || []) => {
        for (const child of list) {
          if (child.id === id) return child
          const hit = child.children ? findAdapterNode(id, child.children) : null
          if (hit) return hit
        }
        return null
      }
      const built = await buildGraphCatalog({ nodes: config.nodes, prefix, adapterCatalog: adapterRaw ? { top: adapterRaw.children || [], find: findAdapterNode } : null, ...graphHelpers() })
      raw = built.tree
      graphProblems = built.problems
    } else raw = ctx ? catalogAdapter.catalog(ctx) : null
    const tree = raw ? localize(raw) : null
    if (tree?.children?.length) {
      const byId = new Map()
      const parentOfId = new Map()     // 目录 id → 父目录 id（顶层 = ''）
      const scriptParent = new Map()   // 脚本路径 → 第一个收了它的目录 id
      const scriptEntry = new Map()
      const walk = (node, nodeId) => {
        for (const child of node.children || []) {
          if (!child?.id) continue
          if (child.script) {
            if (!scriptParent.has(child.script)) { scriptParent.set(child.script, nodeId); scriptEntry.set(child.script, child) }
          } else if (!byId.has(child.id)) {
            byId.set(child.id, child)
            parentOfId.set(child.id, nodeId)
            walk(child, child.id)
          }
        }
      }
      walk(tree, '')
      // All catalogs use the same configurable virtual views as physical
      // script directories. Index canonical parents first: a view is another
      // entry point, never another progress ID or a replacement parent.
      if (catalogViewsEnabled) for (const rule of viewsUnder('')) {
        const id = 'catalog-view-' + rule.as
        if (byId.has(id)) continue
        const child = { id, title: rule.label || rule.as, children: [], catalogView: rule.as }
        tree.children.push(child); byId.set(id, child); parentOfId.set(id, '')
      }
      catalogCache = { tree, byId, parentOfId, scriptParent, scriptEntry }
    }
    return catalogCache
  }
  const catalogChildren = (catalog, id) => (id ? catalog.byId.get(id)?.children : catalog.tree.children) || []
  const catalogAncestors = (catalog, id) => {   // 从顶层到 id（含）
    const chain = []
    for (let cur = id; cur; cur = catalog.parentOfId.get(cur)) chain.unshift({ id: cur, title: catalog.byId.get(cur)?.title || cur })
    return chain
  }
  const catalogPageOf = (catalog, parentId, childId) => {
    const index = catalogChildren(catalog, parentId).findIndex((c) => c.id === childId)
    return Math.floor(Math.max(0, index) / pageSize) + 1
  }
  const catalogNodeRef = (parentId, page) => (parentId ? virtualNodeId(parentId, page) : dirNodeId(defaultSet, '', page))
  const catalogCrumbs = (catalog, id, tail) => [{ id: dirNodeId(defaultSet, '', 1), title: '首页' }, ...catalogAncestors(catalog, id).map((c) => ({ id: virtualNodeId(c.id, 1), title: c.title })), ...(tail ? [tail] : [])]
  const catalogItem = (child) => {const thumbs=[...new Set([child.thumb,...(Array.isArray(child.thumbs)?child.thumbs:[])].filter(p=>typeof p==='string'&&p))].slice(0,12),thumb=thumbs[0]||'';return (child.children
    ? { type: 'dir', id: child.id, title: child.title, subtitle: child.subtitle ?? `${child.children.length} 项`, thumb, thumbs,...(thumbs.length>1?{carousel:thumbs.length}:{}), ...(thumb ? {} : { thumbWhy: ['适配器目录（catalog）没有给缩略图'] }), badge: child.badge || '', node: virtualNodeId(child.id, 1) }
    : { type: 'script', id: child.script, title: child.title, subtitle: child.subtitle || '', thumb, thumbs,...(thumbs.length>1?{carousel:thumbs.length}:{}), ...(thumb ? {} : { thumbWhy: ['适配器目录（catalog）没有给缩略图'] }), badge: child.badge || '', node: idOf(defaultSet, 'script', child.script) })}

  // 适配器的目录（catalog）节点：适配器自己给了 thumb 就用它；没给的，目录卡片走 thumbSources / dirThumbs 规则（名字 = 卡片标题），
  // 脚本卡片走和文件系统列表同一套（scriptInfo：规则 → 兜底：脚本里的 CG / 立绘 / 背景，topUp），以前这两种卡片在 catalog 里一律没图。
  // 并发限制 6：每个脚本要解析一次（scriptInfo 按文件 mtime 缓存）；路径带 :: 的（一个文件装很多场景）不是真文件，跳过。
  // 目录卡片的取图名 = 适配器给的 key（没给用标题）：标题常常是显示名（角色名），文件按编号命名（misttrain：Bases/<底号>201.png）
  const scriptsOf = (node, depth, limit, out = []) => {if(node.coverScript){if(out.length<limit)out.push(node.coverScript);return out}for (const c of node.children || []) { if (out.length >= limit) break; if(c.coverScript)out.push(c.coverScript);else if (c.script) out.push(c.script); else if (depth > 1) scriptsOf(c, depth - 1, limit, out) } return out }
  // dirCover.scriptOrder：脚本名（不含扩展名）命中第 k 条正则的排在前面（k 小的先），没命中的跟在后面，同档保持原来的先后；写了它就在全部候选（最多 2000 个）里排好再截 scan 个
  const coverOrderRes = (config.dirCover.scriptOrder || []).map((source) => { try { return new RegExp(source, 'i') } catch { return null } }).filter(Boolean)
  const orderCoverScripts = (list) => {
    const rank = (rel) => { const stem = stemOf(rel); const i = coverOrderRes.findIndex((re) => re.test(stem)); return i < 0 ? coverOrderRes.length : i }
    return list.map((rel, k) => [rel, k]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0])
  }
  // dirCover.from = last：取最后 scan 个（从头收全再截尾；候选脚本最多看 2000 个）
  // leafScan：直接装着脚本的节点（TSK 的一本书 = 若干章）用这个数（0 = 跟着 scan）：from last + leafScan 1 = 只用最后一章的封面（和那一章的脚本卡片一样）
  const coverScriptsOf = (node, depth, scan) => {
    const leaf = config.dirCover.leafScan > 0 && node.children?.length && node.children.every((c) => c.script)
    const limit = leaf ? config.dirCover.leafScan : scan
    if (coverOrderRes.length) return orderCoverScripts(scriptsOf(node, depth, 2000)).slice(0, limit)
    return config.dirCover.from === 'last' ? scriptsOf(node, depth, 2000).slice(-limit) : scriptsOf(node, depth, limit)
  }
  const adapterHasSceneThumbs = (adapters?.length ? adapters : galAdapterIds()).some((id) => { try { return Boolean(galAdapter(id)?.sceneThumbs) } catch { return false } })
  const dirCoverActive = () => config.dirCover.enabled === true || (config.dirCover.enabled === 'auto' && adapterHasSceneThumbs)
  // 卡片上的渲染图：骨骼 / 立绘场景的一张（renderKey）+ 胶片场景每段胶片一张（filmRenders，Kamihime 的 harem 场景）；多张 = renders（轮播）
  const renderFieldsOf = (info) => (info.markers?.length ? { ...renderFieldsBase(info), markers: info.markers } : renderFieldsBase(info))   // markers = 场景跳转点（config.sceneMarkers）
  const renderFieldsBase = (info) => {
    const list = [...(info.renderKey ? [{ key: info.renderKey }] : []), ...(info.filmRenders || []), ...(info.innerRenders || [])].map(r => info.renderNode ? { ...r, node: info.renderNode } : r)
    const carousel = info.innerRenders?.length || (config.thumbRender.inner && info.filmRenders?.length > 1) ? { carousel: config.thumbRender.innerMax } : {}   // 悬停轮播的张数跟着 innerMax（默认悬停只轮 4 张）
    if (info.ruleCover && list.length) return { renders: list, ruleCover: true, ...carousel }   // 规则给的图（thumbnail.png 之类）仍是封面，渲染图排在它后面轮播
    return list.length ? { render: list[0], ...(list.length > 1 ? { renders: list } : {}), ...carousel } : {}
  }
  // 目录卡片的封面：候选脚本（里面前 scan 个，深度优先、最多 depth 层）的封面，按 config.dirCover 挑（dir-cover.mjs：prefer 档位 / skip / only / merge / max）
  async function dirCoverOfScripts(rels) {
    const dc = config.dirCover
    const cands = { render: [], image: [] }
    const seenImage = new Set()
    const seenKey = new Set()
    for (const [order, rel] of rels.entries()) {
      const info = await scriptInfo(defaultSet, rel)
      for (const r of [...(info.renderKey ? [{ key: info.renderKey }] : []), ...(info.filmRenders || [])]) if (!seenKey.has(r.key)) { seenKey.add(r.key); cands.render.push({ order, name: rel, render: { ...r, node: idOf(defaultSet, 'script', rel) } }) }
      for (const path of info.thumbs) if (!seenImage.has(path)) { seenImage.add(path); cands.image.push({ order, name: path, path }) }
    }
    const got = pickDirCover(cands, dc)
    return got.thumbs.length || got.renders.length ? got : null
  }
  const dirCoverOf = (node) => dirCoverOfScripts(coverScriptsOf(node, config.dirCover.depth, config.dirCover.scan))
  async function enrichCatalogItems(children, holder) {
    const out = new Array(children.length)
    let next = 0
    const work = async () => {
      while (next < children.length) {
        const i = next++
        const child = children[i]
        const item = catalogItem(child)
        out[i] = item
        // Native gallery covers must not suppress scene marker enrichment.
        if (item.thumb && !child.script) continue
        try {
          if (child.children) {
            const why = []
            const thumbs = [...(await thumbEngine.forDir({ name: String(child.key ?? child.title ?? ''), parentName: String(holder?.title || '') }, { why })).values()]
            if (thumbs.length) { const { thumbWhy, ...rest } = item; out[i] = { ...rest, thumb: thumbs[0], thumbs } } else {
              // 规则没给图：目录用它里面脚本的封面（config.dirCover：优先级 / 黑白名单 / 张数；默认 render > image，最多 6 张）
              const dc = dirCoverActive() ? await dirCoverOf(child) : null
              if (dc) { const { thumbWhy, ...rest } = item; out[i] = { ...rest, thumb: dc.thumbs[0] || '', thumbs: dc.thumbs, carousel: config.dirCover.max, ...(dc.renders.length ? { render: dc.renders[0], renders: dc.renders } : {}) } }
              else {if(!config.thumbRender.enabled&&adapterHasSceneThumbs)why.push('thumbRender.enabled=false：当前游戏已关闭骨架画面缩略图渲染');if(why.length)out[i] = { ...item, thumbWhy: [...(item.thumbWhy || []), ...why].slice(0, 6) }}
            }
          } else if (child.script) {
            let info = await scriptInfo(defaultSet, child.script)
            if (child.coverScript && child.coverScript !== child.script) {
              const cover = await scriptInfo(defaultSet, child.coverScript)
              if (cover.thumbs.length || cover.renderKey || cover.filmRenders?.length) info = { ...cover, markers: info.markers, renderNode: idOf(defaultSet, 'script', child.coverScript) }
            }
            if (info.thumbs.length || info.renderKey || info.filmRenders?.length || info.markers?.length) { const { thumbWhy, ...rest } = item; out[i] = { ...rest, thumb: item.thumb || info.thumb, thumbs: item.thumb ? item.thumbs : info.thumbs, ...renderFieldsOf(info) } } else if (info.thumbWhy?.length && !item.thumb) out[i] = { ...item, thumbWhy: [...(item.thumbWhy || []), ...info.thumbWhy].slice(0, 6) }
          }
        } catch { /* 取不到图就保持适配器给的样子（没有图） */ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(6, children.length) }, work))
    return out
  }

  async function catalogViewChildren(catalog, rule) {
    if (!rule || rule.optional && !rule.re) return []
    const hasNestedScripts = [...catalog.scriptEntry.keys()].some(script => script.split('::')[0].includes('/'))
    const candidates = [...catalog.scriptEntry.values()].filter(child => {
      const script = child.script.split('::')[0], dir = path.posix.dirname(script), parent = dir === '.' ? '' : dir
      return !rule.dirs.length ? !parent : rule.dirs.some(d => d === '**' || d === '*' && (parent && !parent.includes('/') || !hasNestedScripts && !parent) || d === parent)
    })
    const rows = await mapLimit(candidates, 6, async child => {
      const [file, ...scene] = child.script.split('::')
      const script = { rel: child.script, stem: child.viewName || stemOf(file) }
      // Keep existing file-name rules working; scene suffixes can also be
      // selected without collapsing distinct entries from the same file.
      return { child, ok: await viewTakesAsync(defaultSet, rule, script) || rule.on === 'name' && scene.length > 0 && viewTakes(rule, { ...script, stem: script.stem + '::' + scene.join('::') }) }
    })
    return rows.filter(row => row.ok).map(row => row.child)
  }
  async function catalogNode(catalog, id, page, view) {
    const holder = id ? catalog.byId.get(id) : catalog.tree
    if (!holder?.children) throw fail('目录不存在', 404)
    const currentRule = holder.catalogView ? viewsUnder('').find(rule => rule.as === holder.catalogView) : null
    const children = holder.catalogView ? await catalogViewChildren(catalog, currentRule) : holder.children.filter(child => {
      const rule = child.catalogView && viewsUnder('').find(rule => rule.as === child.catalogView)
      return !rule?.optional || Boolean(rule.re)
    })
    const exposedRules = catalogViewsEnabled
      ? viewsUnder('').filter(rule => !holder.catalogView || rule.as === holder.catalogView) : []
    const viewRulesList = await Promise.all(exposedRules.map(async rule => ({
      as: rule.as, label: rule.label || rule.as, match: rule.re?.source || '', on: rule.on, local: Boolean(rule.local),
      defaultMatch: baseViewRules.find(r => r.as === rule.as)?.re?.source || '',
      node: virtualNodeId('catalog-view-' + rule.as, 1),
      ...(rule.optional ? { optional: true, enabled: Boolean(rule.re) } : {}),
      count: currentRule?.as === rule.as ? children.length : (await catalogViewChildren(catalog, rule)).length,
    })))
    const paged = await pageOfView(children, view, page, (child) => ({ title: child.title, extra: `${child.subtitle || ''} ${child.script ? stemOf(child.script) : child.id}` }))
    const parentId = id ? catalog.parentOfId.get(id) : null
    const items = await enrichCatalogItems(paged.slice, holder)
    return {
      node: {
        id: id ? virtualNodeId(id, paged.current, view) : dirNodeId(defaultSet, '', paged.current, view),
        kind: 'cards',
        title: id ? holder.title : '首页',
        parent: id ? catalogNodeRef(parentId, catalogPageOf(catalog, parentId, id)) : null,
        breadcrumb: catalogCrumbs(catalog, id),
        sets: setChoices(defaultSet),
        thumbMode: config.thumbMode,
        thumbCover: config.thumbCover,
        thumbHover: config.thumbHover,
        pageSize: paged.size,
        page: paged.current,
        pageCount: paged.pageCount,
        total: paged.total,
        items,
        ...(viewRulesList.length ? { viewRules: viewRulesList } : {}),
        ...(holder.text ? { text: holder.text } : {}),
        ...(holder.related?.length ? { related: holder.related.map((rel) => ({ title: rel.title, node: virtualNodeId(rel.id, 1) })) } : {}),
        ...viewInfo(view, paged, id ? virtualNodeId(id, 1) : ''),
      },
    }
  }

  const contextErrors = new Map()
  const usedContextStats = new Map()
  const adapterContexts = new Map()   // 适配器 id → ctx（本次请求内）
  async function contextOf(adapterId) {
    if (!adapterId) return null
    if (!adapterContexts.has(adapterId)) {
      adapterContexts.set(adapterId, loadAdapterContext({ adapter: galAdapter(adapterId), mediaDir, config, sourceFiles, assetDir }).then(ctx => { const stats=contextMetadata(ctx); if(stats)usedContextStats.set(adapterId,stats); return ctx }).catch(error => { contextErrors.set(adapterId,String(error?.message||error));return null }))
    }
    return adapterContexts.get(adapterId)
  }

  // allowLarge：脚本路径带场景号（<文件>::<场景>，一个文件装很多场景的格式）时不受 maxScriptBytes 限制——只读 8KB 头嗅探
  async function scriptAdapterOf(abs, allowLarge = false) {
    let info
    try { info = await stat(abs) } catch { return '' }
    if (!info.isFile() || !info.size || (info.size > maxScriptBytes && !allowLarge) || !scriptExtensions.includes(extOf(abs))) return ''
    const key = `${abs}|${info.mtimeMs}|${info.size}|${(adapters || []).join(',')}|${allowLarge ? 'large' : ''}|${sniffOptKey}`
    const cached = cacheGet(sniffCache, key)
    if (cached !== undefined) return cached
    let id = ''
    const handle = await open(abs, 'r')
    try {
      const buffer = Buffer.alloc(Math.min(8192, info.size))
      await handle.read(buffer, 0, buffer.length, 0)
      id = sniffGalAdapter(decodeTextFile(buffer).text, adapters, config.adapterOptions)
    } finally { await handle.close() }
    cacheSet(sniffCache, key, id, 100000)
    return id
  }

  // 一个目录里直接有什么：目录 + 通过嗅探的脚本。按目录 mtime 缓存（见文件开头），嗅探并发读头
  async function readEntries(set, rel, origin = '') {
    const dirAbs = absOf(set, rel)
    let dirInfo
    try { dirInfo = await stat(dirAbs) } catch { return null }
    const cacheKey = `${dirAbs}|${dirInfo.mtimeMs}|${entriesCfgKey}`
    let base = cacheGet(entriesCache, cacheKey, CACHE_TTL_MS)
    if (!base) {
      let entries
      try { entries = await readdir(dirAbs, { withFileTypes: true }) } catch { return null }
      const dirs = []
      const files = []
      const names = new Set(entries.map((entry) => entry.name))
      // 只有编译产物（.rpyc / .xxxc）没有源文件的脚本：解析不了，也不会出现在列表里——记下来，列表页的问题里报
      const compiledOnly = entries.filter((entry) => entry.isFile() && /c$/i.test(entry.name) && extOf(entry.name) && scriptExtensions.includes(extOf(entry.name).slice(0, -1)) && !names.has(entry.name.slice(0, -1))).map((entry) => (rel ? `${rel}/${entry.name}` : entry.name))
      for (const entry of entries) {
        if (hidden(entry.name) || entry.name.includes('|') || entry.name.includes('#')) continue
        const childRel = rel ? `${rel}/${entry.name}` : entry.name
        if (entry.isDirectory()) {
          if (config.hiddenDirs.includes(entry.name)) continue
          dirs.push({ type: 'dir', name: entry.name, rel: childRel })
        } else if (entry.isFile() && scriptExtensions.includes(extOf(entry.name))) files.push({ name: entry.name, rel: childRel })
      }
      const sniffed = await mapLimit(files, IO_CONCURRENCY, async (file) => ((await scriptAdapterOf(absOf(set, file.rel))) ? file : null))
      const scripts = sniffed.filter(Boolean).map((file) => ({ type: 'script', name: file.name, stem: stemOf(file.name), rel: file.rel }))
      // 扩展名对、但没有适配器认得的文件：以前悄悄丢掉，规则对不上就永远发现不了；现在记下来，列表页的诊断里报
      const rejected = sniffed.map((file, i) => (file ? null : files[i].rel)).filter(Boolean)
      base = { dirs, scripts, rejected, compiledOnly }
      cacheSet(entriesCache, cacheKey, base, 3000)
    }
    return { dirs: base.dirs.map((entry) => ({ ...entry, origin })), scripts: base.scripts.map((entry) => ({ ...entry, origin })), rejected: base.rejected || [], compiledOnly: base.compiledOnly || [] }
  }


  // 视图的来源目录：dirs 里写的名字；'*' = parent 下的所有子目录（真实目录，不含虚拟的）——这样首页的「特殊场景」可以把每个 arc 目录里的都收进来；'**' = 所有层的子目录（最多 300 个）。没写 dirs = parent 自己
  async function expandViewDirs(set, view) {
    if (!view.dirs.length) return ['']
    const out = view.optional ? [''] : []
    const walk = async (rel, prefix, deep) => {
      const got = await readEntries(set, rel).catch(() => null)
      for (const sub of got?.dirs || []) {
        if (out.length >= 300) return
        const name = prefix ? `${prefix}/${sub.name}` : sub.name
        out.push(name)
        if (deep) await walk([view.parent, name].filter(Boolean).join('/'), name, true)
      }
    }
    for (const name of view.dirs) {
      if (name === '*') await walk(view.parent, '', false)
      else if (name === '**') await walk(view.parent, '', true)
      else if (!out.includes(name)) out.push(name)
    }
    return out
  }

  // 预热：播放器一取场景就在后台按出现顺序把图（bg / over / 立绘 / 叠加层）过一遍资源接口（容器里的会解码进缓存目录），2 个并发、最多 80 张；视频 / 声音不管。
  // 同一份资源 5 分钟内不重复做（缓存本身也是单飞的）。warmAsset 没给 = 不预热
  const warmedAt = new Map()
  function warmScene(scene) {
    if (!warmAsset) return
    const wanted = []
    const seen = new Set()
    const add = (src) => { if (typeof src === 'string' && src && !seen.has(src)) { seen.add(src); wanted.push(src) } }
    for (const step of scene?.steps || []) {
      for (const command of step.commands || []) {
        if (command.op === 'bg') { add(command.src); add(command.over) }
        else if (command.op === 'stand') { for (const part of command.parts || []) add(part?.src) }
        else if (command.op === 'overlay') add(command.src)
        else if (command.op === 'movie') { add(command.poster); for (const src of (command.srcs || []).slice(0, 2)) add(src) }   // 视频（ogv → mp4 要服务端 ffmpeg 转，第一次要几百毫秒）也提前转好
      }
      if (wanted.length >= 80) break
    }
    const now = Date.now()
    const todo = wanted.slice(0, 80).filter((src) => !(warmedAt.get(src) > now - 300000))
    for (const src of todo) warmedAt.set(src, now)
    if (warmedAt.size > 20000) warmedAt.clear()
    let at = 0
    const worker = async () => { while (at < todo.length) { const src = todo[at++]; try { await warmAsset(src) } catch { /* 缺图 / 取不出来：播放时再报 */ } } }
    void Promise.all([worker(), worker()]).catch(() => {})
  }

  // 「更多」里的规则框要显示的：这个目录下的虚拟目录（和这个目录自己，如果它就是虚拟目录）当前生效的规则、默认规则、命中的脚本数
  async function viewRulesInfo(set, rel) {
    const out = []
    const seen = new Set()
    for (const rule of [...viewsUnder(rel), ...(viewAt(rel) ? [viewAt(rel)] : [])]) {
      if (seen.has(rule.as)) continue
      seen.add(rule.as)
      const base = baseViewRules.find((r) => r.as === rule.as)
      const inside = rule.optional && !rule.re ? null : await listDir(set, rule.rel).catch(() => null)
      out.push({ as: rule.as, label: rule.label || rule.as, match: rule.re ? rule.re.source : '', on: rule.on, local: Boolean(rule.local), defaultMatch: base?.re ? base.re.source : '', count: inside?.allScripts.length ?? 0,
        ...(rule.optional ? { optional: true, enabled: Boolean(rule.re), node: dirNodeId(set, rule.rel, 1), offNode: dirNodeId(set, '', 1) } : {}) })
    }
    return out
  }
  // 一个目录里的内容：目录在前、脚本在后，自然序（合并目录时，几个来源的内容混在一起排）。
  // 脚本要被适配器认得才算（读 8KB 头，缓存）
  async function listDir(set, rel) {
    const view = viewAt(rel)
    let own
    const rejected = []
    const compiledOnly = []
    if (view) {
      own = { dirs: [], scripts: [] }
      for (const sourceName of await expandViewDirs(set, view)) {
        const sourceRel = [view.parent, sourceName].filter(Boolean).join('/')
        const got = await readEntries(set, sourceRel, view.dirs.length ? (view.badges[sourceName] || sourceName) : '')
        if (got) { own.scripts = own.scripts.concat(await filterViewScripts(set, view, got.scripts)); rejected.push(...got.rejected) }
      }
    } else {
      own = await readEntries(set, rel)
      if (own) { rejected.push(...own.rejected); compiledOnly.push(...own.compiledOnly) }
    }
    if (!own) throw fail('目录不存在', 404)
    const rule = view ? null : mergeRuleAt(rel)
    let dirs = own.dirs
    let scripts = own.scripts
    // 这个目录下挂着的虚拟目录：独占的收走脚本；有内容的才列出来
    for (const sub of viewsUnder(rel)) {
      if (sub.optional && !sub.re) continue
      if (sub.exclusive && !sub.dirs.length && sub.on !== 'marker') scripts = await filterViewScripts(set, sub, scripts, false)
      const inside = await listDir(set, sub.rel).catch(() => null)
      if (inside?.allScripts.length) dirs = dirs.concat({ type: 'dir', name: sub.as, rel: sub.rel, origin: '', virtual: true })
    }
    if (rule) {
      dirs = dirs.filter((d) => !rule.dirs.includes(d.name))
      for (const sourceName of rule.dirs) {
        const sourceRel = rel ? `${rel}/${sourceName}` : sourceName
        const got = await readEntries(set, sourceRel, rule.badges[sourceName] || sourceName)
        if (!got) continue
        rejected.push(...got.rejected)
        dirs = dirs.concat(got.dirs)
        scripts = scripts.concat(got.scripts)
      }
    }
    dirs.sort((a, b) => naturalCompare(a.name, b.name))
    scripts.sort((a, b) => naturalCompare(a.name, b.name))
    // 分组：能匹配分组规则的脚本收进虚拟目录（一个键一张卡片），其余照常列出
    const groupRule = groupRuleAt(rel)
    const groups = []
    let rest = scripts
    if (groupRule) {
      const byKey = new Map()
      rest = []
      for (const script of scripts) {
        const key = groupKeyOf(groupRule, script.stem)
        if (!key) { rest.push(script); continue }
        if (!byKey.has(key)) byKey.set(key, [])
        byKey.get(key).push(script)
      }
      for (const [key, members] of byKey) groups.push({ type: 'group', name: key, key, rel: `g:${key}`, members })
      groups.sort((a, b) => naturalCompare(a.key, b.key))
    }
    return { dirs, groups, scripts: rest, allScripts: scripts, all: [...dirs, ...groups, ...rest], rejected, compiledOnly }
  }

  async function sceneFromFile(adapterId,file,meta){
    // Node paths are relative to the selected script root; adapter context
    // indexes use paths relative to the media directory. Preserve both.
    const sourceMeta={...meta,sourceRel:path.relative(mediaDir,file).split(path.sep).join('/')}
    const ctx=await contextOf(adapterId),text=await galAdapter(adapterId).contextScriptText?.(ctx,sourceMeta)
    return buildScene(adapterId,typeof text==='string'?text:decodeTextFile(await readFile(file)).text,ctx,{...sourceMeta,...(contextErrors.has(adapterId)?{contextError:contextErrors.get(adapterId)}:{})})
  }

  // 脚本摘要：缩略图候选（config 里的模板 → 脚本里第一张存在的背景图）、台词摘要、是不是带视频。按 mtime 缓存
  async function scriptInfo(set, scriptRel, { fresh = false } = {}) {
    galCachePhase('生成列表摘要与缩略图索引')
    // 路径带 ::<场景>（一个文件装多个场景，utage-book 的章）：磁盘上是 ::前面的文件，场景号交给适配器（meta.scene）；只有适配器声明 sceneThumbs 的才算封面（grenze 这类一个文件几十个场景，每个都整份解析太贵）
    const sceneAt = scriptRel.indexOf('::')
    const rel = sceneAt >= 0 ? scriptRel.slice(0, sceneAt) : scriptRel
    const sceneKey = sceneAt >= 0 ? scriptRel.slice(sceneAt + 2) : ''
    const abs = absOf(set, rel)
    const info = await stat(abs)
    const key = `${abs}|${info.mtimeMs}|${info.size}|${infoCfgKey}|${sceneKey}`
    const cached = fresh ? null : cacheGet(scriptInfoCache, key, SCRIPT_INFO_TTL_MS)   // fresh：诊断要重新走一遍选图过程
    if (cached) return cached
    const adapterId = await scriptAdapterOf(abs, Boolean(sceneKey))
    if (sceneKey && !(() => { try { return galAdapter(adapterId)?.sceneThumbs } catch { return false } })()) {
      const empty = { adapterId, renderKey: '', thumb: '', thumbs: [], excerpt: '', hasMovie: false, badge: '', thumbWhy: [], issues: [] }
      cacheSet(scriptInfoCache, key, empty, 30000)
      return empty
    }
    let excerpt = ''
    let hasMovie = false
    let scene = null
    let parseError = ''
    try {
      scene = await sceneFromFile(adapterId, abs, metaFor(adapterId, { rel, stem: stemOf(rel), ...(sceneKey ? { scene: sceneKey } : {}) }))
      excerpt = excerptOf(scene)
      hasMovie = scene.steps.some((step) => step.commands.some((c) => c.op === 'movie'))
    } catch (error) { parseError = error?.message || String(error) /* 解析失败：照样列出来，打开时再报错 */ }
    // 这个脚本渲染时会遇到的问题（给列表页的渲染诊断看，和播放页的诊断同一类：解析失败 / 缺资源 / 暂未渲染的指令）
    const issues = []
    if (parseError) issues.push(`解析失败（适配器 ${adapterId || '未识别'}）：${parseError}`)
    if (scene) {
      const unresolved = Object.entries(scene.stats?.unresolved || {})
      if (unresolved.length) issues.push(`缺少资源 ${unresolved.reduce((n, [, c]) => n + c, 0)} 处：${unresolved.slice(0, 5).map(([k, c]) => `${k}×${c}`).join('、')}${unresolved.length > 5 ? ` 等 ${unresolved.length} 种` : ''}`)
      const rawAllow = (config.rawIgnore || []).map((source) => { try { return new RegExp(source, 'i') } catch { return null } }).filter(Boolean)
      const raw = Object.entries(scene.stats?.raw || {}).filter(([cmd]) => !rawAllow.some((re) => re.test(cmd)))
      if (raw.length) issues.push(`暂未渲染的指令 ${raw.reduce((n, [, c]) => n + c, 0)} 条：${raw.slice(0, 5).map(([k, c]) => `${k}×${c}`).join('、')}${raw.length > 5 ? ` 等 ${raw.length} 种` : ''}`)
    }
    // 缩略图：scriptThumbs 模板 + thumbSources（全部存在的）→ scriptIndex → 脚本第一张背景图（前面都没有才用）。没找到图时 why 给列表页的诊断面板：每个来源试了什么、为什么没成
    const why = []
    const found = await thumbEngine.forScript(stemOf(rel), { why, rel })
    const indexed = indexRules.length ? (await readScriptIndex()).get(stemOf(rel)) : null
    if (indexed?.thumb) await thumbEngine.addPaths(found, [indexed.thumb], 'scriptIndex', why)
    else why.push(indexRules.length ? `scriptIndex：${indexRules.length} 条规则（目录 ${[...new Set(indexRules.map((r) => r.dir))].join(' / ')}），索引里没有「${stemOf(rel)}」（索引了 ${(await readScriptIndex()).size} 个脚本）` : 'scriptIndex：未配置')
    // 兜底封面：脚本里的事件图 / CG → 立绘 → 背景（去重、跳过黑白占位图），见 fallback-thumbs.mjs；只扫前 N 步，结果跟着 scriptInfo 一起缓存
    // topUp：规则命中了但不足 max 张时，规则的图在前，再从脚本自己的图补到 max
    const fillFromScript = async () => {
      const got = collectFallbackImages(scene, config.thumbFallback)
      const max = config.thumbFallback.max
      for (const { src } of got.images) {
        if (found.size >= max) break
        await thumbEngine.addPaths(found, [src], 'thumbFallback', why, max)
      }
      if (!found.size) why.push(`thumbFallback：扫了前 ${got.scanned} 步${got.truncated ? `（脚本共 ${scene.steps.length} 步，其余没扫）` : ''}，事件图 ${got.counts.cg} / 立绘 ${got.counts.stand} / 背景 ${got.counts.bg} 张${got.skipped ? `，${got.skipped} 张是黑白占位图被跳过` : ''}${got.images.length ? '，候选文件都不存在' : '，没有可用的图'}`)
    }
    const ruleHit = found.size > 0   // 规则（不含兜底）已经给了图：不再渲染
    const renderCfg0 = config.thumbRender
    if (!found.size) {
      if (!scene) why.push(`脚本没解析成功（适配器 ${adapterId}）：${parseError || '未知原因'}`)
      else if (config.thumbFallback.enabled) await fillFromScript()
      else {
        const bg = firstBackgroundSrc(scene)
        if (bg) await thumbEngine.addPaths(found, [bg], '脚本第一张背景图', why)
        else why.push(`脚本里没有背景图指令（bg）：${scene.steps.length} 步、${hasMovie ? '只有视频' : '没有画面指令'}`)
      }
    } else if (scene && config.thumbFallback.enabled && config.thumbFallback.topUp && !config.thumbFallback.cgFirst && found.size < config.thumbFallback.max) await fillFromScript()
    // cgFirst（分档，有这一档就不要后面的）：脚本里有 CG → 只用 CG（最多 max 张）；没有 CG → 规则给的图（角色图标）；都没有 → 兜底（背景 / 立绘）
    if (scene && config.thumbFallback.enabled && config.thumbFallback.cgFirst) {
      const got = collectFallbackImages(scene, config.thumbFallback)
      const cgOnly = new Map()
      for (const { src, kind } of got.images) { if (kind !== 'cg' || cgOnly.size >= config.thumbFallback.max) continue; await thumbEngine.addPaths(cgOnly, [src], 'thumbFallback(cg)', why, config.thumbFallback.max) }
      if (cgOnly.size) { found.clear(); for (const [key, value] of cgOnly) found.set(key, value) }
    }
    // 场景内部轮播（thumbRender.inner）：规则 / 兜底给的封面之外，再从场景里挑最多 innerRenders 个不同的骨骼 / 立绘 / CG 画面渲染（骨骼优先），剩下的名额补场景里的图；
    // 总数（规则图 + 渲染图 + 图）不超过 innerMax。封面仍是规则给的第一张（规则没给图时是第一张渲染图）
    let innerPicks = 0
    if (scene && renderCfg0.enabled && renderCfg0.inner) {
      innerPicks = pickRenderSteps(scene, renderCfg0.scanSteps, renderCfg0.innerRenders).length
      const slots = renderCfg0.innerMax - Math.min(innerPicks, Math.max(0, renderCfg0.innerMax - (ruleHit ? 1 : 0)))
      for (const key of [...found.keys()].slice(Math.max(slots, ruleHit ? 1 : 0))) found.delete(key)
      if (found.size < slots) {
        const got = collectFallbackImages(scene, config.thumbFallback)
        for (const { src } of got.images) { if (found.size >= slots) break; await thumbEngine.addPaths(found, [src], 'thumbInner', why, slots) }
      }
    }
    const thumbs = [...found.values()]
    // 渲染缩略图：脚本里有骨骼 / 立绘 / 叠加图（spine / stand / overlay 指令），而规则（thumbSources / scriptThumbs / scriptIndex）没给图时，列表页让浏览器离屏渲染一帧传回来（见 gal-thumb-render.js）；
    // key = 脚本路径 + mtime + 大小 + 版本 + 宽度，脚本改了 key 就变，服务器缓存按 key 存
    const renderCfg = config.thumbRender
    const hasRenderable = Boolean(scene) && scene.steps.slice(0, Math.max(renderCfg.scanSteps * 4, 600)).some((step) => step.commands.some((c) => c.op === 'spine' || c.op === 'live2d' || (c.op === 'stand' && c.parts?.length) || (c.op === 'overlay' && c.src)))
    const hasSpine = hasRenderable && renderCfg.enabled
    if(hasRenderable&&!renderCfg.enabled)why.push('thumbRender.enabled=false：已关闭骨架 / 立绘画面缩略图渲染')   // 有骨骼 / 立绘 / 叠加图（CG）的脚本
    const renderKey = hasSpine && !ruleHit ? createHash('sha1').update(JSON.stringify([abs, ...(sceneKey ? [sceneKey] : []), info.mtimeMs, info.size, RENDER_THUMB_VERSION, renderCfg.width])).digest('hex') : ''
    // 胶片场景（bg.film：Kamihime harem 场景，整张竖排条带转了 90° 存的）：兜底封面不能直接用条带，只有一张灰底；每段不同的胶片渲染一帧（thumbRender.filmFrame 处），最多 filmMax 段，卡片轮播
    const filmRenders = []
    if (scene && renderCfg.enabled && renderCfg.film !== false && !ruleHit) {
      const seenFilm = new Set()
      // 黑 / 白 / 空白的占位胶片（black.jpg 之类）不当封面：用 thumbFallback.skip 的名字规则（skipBlack 关掉就不筛）
      const filmSkip = config.thumbFallback.skipBlack === false ? [] : (config.thumbFallback.skip || []).flatMap((source) => { try { return [new RegExp(source, 'i')] } catch { return [] } })
      const blankFilm = (src) => filmSkip.some((re) => re.test(src.slice(src.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '')))
      for (const step of scene.steps.slice(0, 3000)) {
        for (const c of step.commands) {
          if (c.op === 'bg' && c.film && typeof c.src === 'string' && !seenFilm.has(c.src)) {
            seenFilm.add(c.src)
            if (blankFilm(c.src)) continue
            filmRenders.push({ key: createHash('sha1').update(JSON.stringify([abs, ...(sceneKey ? [sceneKey] : []), 'film', c.src, renderCfg.filmFrame, info.mtimeMs, info.size, RENDER_THUMB_VERSION, renderCfg.width])).digest('hex'), film: c.src })
          }
        }
        if (filmRenders.length >= renderCfg.filmMax) break
      }
    }
    // 胶片场景的内部轮播（thumbRender.inner）：同一条胶片再多取几个不同位置的帧（innerRenders 个，先中间帧），总数不超过 innerMax；不然一条胶片的场景只有一张图，鼠标放上去不会动
    if (renderCfg.inner && filmRenders.length) {
      const n = Math.max(1, renderCfg.innerRenders)
      const fractions = Array.from({ length: n }, (_, k) => Math.round(((k + 0.5) / n) * 1000) / 1000)
      const order = [renderCfg.filmFrame, ...fractions.filter((f) => Math.abs(f - renderCfg.filmFrame) > 0.05)]
      const films = filmRenders.map((r) => r.film)
      const list = []
      for (const frame of order) for (const film of films) list.push({ key: createHash('sha1').update(JSON.stringify([abs, ...(sceneKey ? [sceneKey] : []), 'film', film, frame, info.mtimeMs, info.size, RENDER_THUMB_VERSION, renderCfg.width])).digest('hex'), film, ...(frame === renderCfg.filmFrame ? {} : { frame }) })
      filmRenders.splice(0, filmRenders.length, ...list.slice(0, renderCfg.innerMax))
    }
    const innerRenders = []
    if (innerPicks && !filmRenders.length) {
      const room = renderCfg.innerMax - (ruleHit && thumbs.length ? 1 : 0)
      const n = Math.min(innerPicks, Math.max(0, room))
      const keyOf = (variant) => createHash('sha1').update(JSON.stringify([abs, ...(sceneKey ? [sceneKey] : []), info.mtimeMs, info.size, RENDER_THUMB_VERSION, renderCfg.width, ...(variant ? ['v', variant] : [])])).digest('hex')
      for (let k = ruleHit || !renderKey ? 0 : 1; k < n; k++) innerRenders.push({ key: keyOf(k), variant: k })   // 规则没给图时第 0 个就是 renderKey（缓存 key 和以前一样）
    }
    const shownThumbs = filmRenders.length ? [] : thumbs   // 有胶片渲染图时，兜底的灰底图不要
    const markers = scene ? computeMarkers(scene, config.sceneMarkers.map((rule) => ({ ...rule, re: rule.match ? new RegExp(rule.match, 'i') : null }))) : []
    const viewMarkers = scene ? computeMarkers(scene, config.sceneMarkers.map(rule => ({ ...rule, re: rule.match ? new RegExp(rule.match, 'i') : null })), { includeEndpoints: true }) : []
    const result = { adapterId, renderKey, filmRenders, viewMarkers, ...(markers.length ? { markers } : {}), ...(innerRenders.length ? { innerRenders, ...(ruleHit ? { ruleCover: true } : {}) } : {}), thumb: shownThumbs[0] || '', thumbs: shownThumbs, excerpt, hasMovie, badge: indexed?.badge || '', thumbWhy: shownThumbs.length || filmRenders.length ? [] : why, issues }
    cacheSet(scriptInfoCache, key, result, 30000)
    return result
  }

  // 目录 / 分组卡片的头像：dirThumbs（全部匹配的规则、通配全展开）+ thumbSources → { thumb（= 第一张）, thumbs, thumbWhy（没找到图时：试了哪些规则 / 路径）}
  // 目录 / 分组卡片下面的脚本（深度优先、最多 depth 层、最多 limit 个）：目录卡片没有规则给图时，dirCover 用它们的封面
  async function scriptsBelow(set, rel, depth, limit, out = []) {
    const listing = await listDir(set, rel).catch(() => null)
    if (!listing) return out
    for (const e of listing.all) {
      if (out.length >= limit) break
      if (e.type === 'script') out.push(e.rel)
      else if (e.type === 'group') { for (const m of e.members) { if (out.length >= limit) break; out.push(m.rel) } }
      else if (e.type === 'dir' && depth > 1) await scriptsBelow(set, e.rel, depth - 1, limit, out)
    }
    return out
  }
  // scriptsOfEntry：() => 候选脚本路径数组（目录 = scriptsBelow，分组 = 成员）；config.dirCover 开着（enabled: true；auto 只对 catalog 里声明了 sceneThumbs 的适配器）且规则没给图才用
  const withWhy = async (entry, extra, scriptsOfEntry = null) => {
    const tried = []
    const thumbs = [...(await thumbEngine.forDir(entry, { why: tried })).values()]
    if (!thumbs.length && scriptsOfEntry && config.dirCover.enabled === true) {
      try {
        const cover = await dirCoverOfScripts(coverOrderRes.length ? orderCoverScripts(await scriptsOfEntry()).slice(0, config.dirCover.scan) : config.dirCover.from === 'last' ? (await scriptsOfEntry()).slice(-config.dirCover.scan) : (await scriptsOfEntry()).slice(0, config.dirCover.scan))
        if (cover) return { thumb: cover.thumbs[0] || '', thumbs: cover.thumbs, carousel: config.dirCover.max, ...(cover.renders.length ? { render: cover.renders[0], renders: cover.renders } : {}), ...extra }
      } catch { /* 取不到封面就保持没有图 */ }
    }
    return { thumb: thumbs[0] || '', thumbs, ...(thumbs.length ? {} : { thumbWhy: tried }), ...extra }
  }

  // 目录卡片上的数量：直接子项数（合并目录时 = 合并后的数量），不递归。每个目录按 mtime 缓存读出来的数量
  async function countEntries(abs) {
    let info
    try { info = await stat(abs) } catch { return 0 }
    const key = `${abs}|${info.mtimeMs}`
    const cached = cacheGet(countCache, key, CACHE_TTL_MS)
    if (cached !== undefined) return cached
    let count = 0
    try { count = (await readdir(abs)).filter((name) => !hidden(name)).length } catch { count = 0 }
    cacheSet(countCache, key, count, 20000)
    return count
  }
  async function countChildren(set, rel) {
    if (viewAt(rel)) return (await listDir(set, rel)).allScripts.length
    const rule = mergeRuleAt(rel)
    let total = await countEntries(absOf(set, rel))
    if (rule) {
      for (const sourceName of rule.dirs) {
        const sourceAbs = absOf(set, rel ? `${rel}/${sourceName}` : sourceName)
        const inner = await countEntries(sourceAbs)
        const exists = inner > 0 || await stat(sourceAbs).then((i) => i.isDirectory(), () => false)
        if (exists) total = total - 1 + inner   // 被合并掉的子目录本身不算一项，换成它里面的东西
      }
    }
    return Math.max(0, total)
  }

  // ---------- 父级 / 面包屑 ----------
  async function pageOfChild(set, dirRel, childRel) {
    const { all } = await listDir(set, dirRel)
    const index = all.findIndex((e) => e.rel === childRel)
    return Math.floor(Math.max(0, index) / pageSize) + 1
  }
  async function parentOf(set, kind, rel, key = '') {
    if (kind === 'dir' && !rel) return null
    if (kind === 'group') return dirNodeId(set, rel, await pageOfChild(set, rel, `g:${key}`))
    const dir = effectiveParentDir(rel)
    const groupKey = kind === 'script' ? scriptGroupKey(rel) : ''
    if (groupKey) {
      const { allScripts } = await listDir(set, dir)
      const index = allScripts.filter((s) => groupKeyOf(groupRuleAt(dir), s.stem) === groupKey).findIndex((s) => s.rel === rel)
      return groupNodeId(set, dir, groupKey, Math.floor(Math.max(0, index) / pageSize) + 1)
    }
    // 被合并掉的子目录本身（用链接直接进来的）不在父目录的列表里，回到父目录第 1 页
    const page = mergedSourceRule(rel) ? 1 : await pageOfChild(set, dir, rel)
    return dirNodeId(set, dir, page)
  }
  async function breadcrumbOf(set, kind, rel, key = '') {
    const crumbs = [{ id: dirNodeId(set, '', 1), title: sets.length > 1 && set !== defaultSet ? `首页（${set.label || set.id}）` : '首页' }]
    const parts = rel ? rel.split('/') : []
    let acc = ''
    for (let i = 0; i < parts.length; i++) {
      acc = acc ? `${acc}/${parts[i]}` : parts[i]
      const last = i === parts.length - 1
      const isScript = kind === 'script' && last
      if (!isScript && !last && mergedSourceRule(acc)) continue   // 被合并掉的目录不出现在路径里
      const viewParent = isScript ? viewAt(effectiveParentDir(rel)) : null
      if (viewParent && viewParent.rel !== parentRel(rel)) crumbs.push({ id: dirNodeId(set, viewParent.rel, 1), title: await labelOf(viewParent.as) })   // 被独占视图收走的脚本：路径里补上这个视图
      if (isScript && key) crumbs.push({ id: groupNodeId(set, effectiveParentDir(rel), key, 1), title: await labelOf(key) })
      crumbs.push({ id: isScript ? idOf(set, 'script', acc) : dirNodeId(set, acc, 1), title: isScript ? stemOf(parts[i]) : await labelOf(parts[i]) })
    }
    if (kind === 'group') crumbs.push({ id: groupNodeId(set, rel, key, 1), title: await labelOf(key) })
    return crumbs
  }
  const setChoices = (active) => (sets.length > 1 ? sets.map((s) => ({ id: s.id, label: s.label || s.id || '默认', node: dirNodeId(s, '', 1), active: s === active })) : [])

  // 脚本路径 → { fileRel, sceneKey, real, info, adapterId }：校验扩展名 / 在媒体目录之内 / 有适配器认得（读 8KB 头嗅探，缓存）。打开脚本和随机语音共用
  async function resolveScript(set, rel) {
    // 一个文件里有多个场景的格式（grenze-xml）：脚本路径 = <文件>::<场景号>，磁盘上还是那个文件，场景号交给适配器（meta.scene）
    const sceneAt = rel.indexOf('::')
    const fileRel = sceneAt >= 0 ? rel.slice(0, sceneAt) : rel
    const sceneKey = sceneAt >= 0 ? rel.slice(sceneAt + 2) : ''
    if (!scriptExtensions.includes(extOf(fileRel))) throw fail('无效的脚本路径', 400)
    const abs = absOf(set, fileRel)
    let real
    let info
    try {
      real = await realpath(abs)
      const realMedia = await realpath(mediaDir)
      info = await stat(real)
      if (!real.startsWith(realMedia + path.sep) || !info.isFile()) throw new Error('x')
    } catch { throw fail('脚本不存在', 404) }
    const adapterId = await scriptAdapterOf(abs, Boolean(sceneKey))
    if (!adapterId) {
      // 带上试过哪些适配器 + 文件开头，看一眼就知道是格式不对还是适配器没选
      const head = decodeTextFile((await readFile(real)).subarray(0, 120)).text.replace(/\s+/g, ' ').trim()
      throw fail(`不是可识别的脚本（试过：${(adapters?.length ? adapters : galAdapterIds()).join(' / ')}；文件开头：${head || '空'}）`, 400)
    }
    if (sceneKey && !galAdapter(adapterId).sceneInPath) throw fail('这种脚本不支持 <文件>::<场景> 的路径', 400)
    return { fileRel, sceneKey, real, info, adapterId }
  }

  // ---------- 取节点 ----------
  async function getNodeInner(nodeId, opts = {}) {
    const { set, kind, rel, page, view, key: nodeKey = '' } = parseNodeId(nodeId)
    const catalog = set === defaultSet ? await getCatalog() : null
    if (kind === 'virtual') {
      if (!catalog) throw fail('目录不存在', 404)
      return catalogNode(catalog, nodeKey, page, view)
    }
    if (catalog && kind === 'dir' && !rel) return catalogNode(catalog, '', page, view)
    const key = kind === 'group' ? nodeKey : kind === 'script' ? scriptGroupKey(rel) : ''
    // 脚本在 catalog 里：上一级、面包屑、上一话/下一话都按 catalog 里收它的那个目录来
    const entry = catalog && kind === 'script' ? catalog.scriptEntry.get(rel) : null
    const holderId = entry ? catalog.scriptParent.get(rel) : ''
    const breadcrumb = entry ? catalogCrumbs(catalog, holderId, { id: idOf(set, 'script', rel), title: entry.title }) : await breadcrumbOf(set, kind, rel, key)
    const base = {
      parent: entry ? catalogNodeRef(holderId, holderId ? catalogPageOf(catalog, holderId, entry.id) : catalogPageOf(catalog, '', entry.id)) : await parentOf(set, kind, rel, key).catch(() => null),
      breadcrumb,
      sets: setChoices(set),
      pageSize,
      thumbMode: config.thumbMode,
        thumbCover: config.thumbCover,
        thumbHover: config.thumbHover,
      ...(Object.keys(config.player).length ? { player: config.player } : {}),   // 播放器默认值（config.player）：浏览器里没存过对应设置时用
    }

    if (kind === 'group') {
      const rule = groupRuleAt(rel)
      const { allScripts } = await listDir(set, rel).catch(() => { throw fail('目录不存在', 404) })
      const members = rule ? allScripts.filter((s) => groupKeyOf(rule, s.stem) === key) : []
      if (!members.length) throw fail('分组不存在', 404)
      const paged = await pageOfView(members, view, page, (entry) => ({ title: entry.stem, extra: entry.name }))
      const items = await mapLimit(paged.slice, IO_CONCURRENCY, async (entry) => {
        const info = await scriptInfo(set, entry.rel)
        return { type: 'script', id: entry.rel, title: entry.stem, subtitle: [info.hasMovie ? '含视频' : '', info.excerpt].filter(Boolean).join(' · '), thumb: info.thumb, thumbs: info.thumbs, ...(info.thumb ? {} : { thumbWhy: info.thumbWhy }), ...(info.issues?.length ? { issues: info.issues } : {}), badge: entry.origin || info.badge, ...renderFieldsOf(info), node: idOf(set, 'script', entry.rel) }
      })
      return { node: { id: groupNodeId(set, rel, key, paged.current, view), kind: 'cards', title: await labelOf(key), ...base, pageSize: paged.size, page: paged.current, pageCount: paged.pageCount, total: paged.total, items, ...viewInfo(view, paged, groupNodeId(set, rel, key, 1)) } }
    }

    if (kind === 'dir') {
      // 脚本根本身读不到（目录没按标准结构放、config 还没调对）：不报错，给一个空的首页 + 提示，让人知道该去跑脚本/改 config
      let listing
      try { listing = await listDir(set, rel) } catch (error) {
        if (rel || error.statusCode !== 404) throw error
        const failures = config.containers.enabled ? [containerFailure, ...Object.entries(containerReport(mediaDir)?.arcs || {}).filter(([, r]) => r.error).map(([name, r]) => `${name}: ${r.error}`)].filter(Boolean) : []
        if (config.compatibility.artemis === 'sequential-table-v1') for (const [name, result] of Object.entries(containerReport(mediaDir)?.arcs || {})) {
          for (const error of result.bad?.slice(0, 3) || []) failures.push(`${name}: ${error}`)
        }
        const notice = failures.length ? `脚本根「${set.dir || '.'}」尚未生成，容器展开失败：${failures.slice(0, 3).join('；')}` : `脚本根「${set.dir || '.'}」读不到：这个目录没有按标准结构放，请运行元数据脚本 gal-layout 探测并调整配置（或手动改 config）。`
        return { node: { id: dirNodeId(set, '', 1), kind: 'cards', title: '首页', ...base, page: 1, pageCount: 1, total: 0, items: [], notice, ...viewInfo(view, { size: pageSize, unfiltered: 0 }, dirNodeId(set, '', 1)) } }
      }
      const describe = async (entry) => {
        if (entry.type === 'group') return { title: await labelOf(entry.key), extra: entry.key }
        if (entry.type === 'dir') return { title: await labelOf(entry.name), extra: entry.name }
        return { title: entry.stem, extra: entry.name }
      }
      const paged = await pageOfView(listing.all, view, page, describe)
      const items = await mapLimit(paged.slice, IO_CONCURRENCY, async (entry) => {
        if (entry.type === 'group') {
          const label = await labelOf(entry.key)
          return { type: 'dir', id: entry.rel, title: label, subtitle: `${label !== entry.key ? `${entry.key} · ` : ''}${entry.members.length} 项`, ...(await withWhy({ name: entry.key, parentName: rel ? baseName(rel) : '' }, undefined, async () => entry.members.map((m) => m.rel))), badge: '', node: groupNodeId(set, rel, entry.key, 1) }
        }
        if (entry.type === 'dir') {
          const label = await labelOf(entry.name)
          const n = await countChildren(set, entry.rel)
          return { type: 'dir', id: entry.name, title: label, subtitle: `${label !== entry.name ? `${entry.name} · ` : ''}${n} 项`, ...(await withWhy(entry, undefined, () => scriptsBelow(set, entry.rel, config.dirCover.depth, config.dirCover.from === 'last' || coverOrderRes.length ? 2000 : config.dirCover.scan))), badge: entry.origin, node: dirNodeId(set, entry.rel, 1) }
        }
        const info = await scriptInfo(set, entry.rel)
        return { type: 'script', id: entry.rel, title: entry.stem, subtitle: [info.hasMovie ? '含视频' : '', info.excerpt].filter(Boolean).join(' · '), thumb: info.thumb, thumbs: info.thumbs, ...(info.thumb ? {} : { thumbWhy: info.thumbWhy }), ...(info.issues?.length ? { issues: info.issues } : {}), badge: entry.origin || info.badge, ...renderFieldsOf(info), node: idOf(set, 'script', entry.rel) }
      })
      const title = rel ? await labelOf(baseName(rel)) : '首页'
      const viewRulesList = await viewRulesInfo(set, rel)
      return { node: { id: dirNodeId(set, rel, paged.current, view), kind: 'cards', title, ...base, pageSize: paged.size, page: paged.current, pageCount: paged.pageCount, total: paged.total, items, ...(viewRulesList.length ? { viewRules: viewRulesList } : {}), ...viewInfo(view, paged, dirNodeId(set, rel, 1)) } }
    }

    // script
    const { fileRel, sceneKey, real, adapterId } = await resolveScript(set, rel)
    const scene = await sceneFromFile(adapterId, real, metaFor(adapterId, { rel: fileRel, stem: stemOf(fileRel), ...(sceneKey ? { scene: sceneKey } : {}), ...(opts.showMosaic !== undefined ? { showMosaic: opts.showMosaic } : {}) }))
    warmScene(scene)   // 后台把场景里要用的图预先取出来 / 解码好（BGI 的 CBG 要解码，第一次要几百毫秒到几秒）：不等它，进了播放器图已经在缓存里
    await linkScene(set, rel, scene)   // goto / next 指令的目标脚本名 → 节点 id（同一个目录里按名字找，忽略大小写）；找不到的不补，播放器当没有

    const markers = computeMarkers(scene, config.sceneMarkers.map(rule => ({ ...rule, re: rule.match ? new RegExp(rule.match, 'i') : null })))
    if (entry) {
      const siblings = catalogChildren(catalog, holderId).filter((c) => c.script)
      const at = siblings.findIndex((c) => c.script === rel)
      const neighbour = (c) => (c ? { sectionId: idOf(set, 'script', c.script), title: c.title } : null)
      return {
        node: { id: idOf(set, 'script', rel), kind: 'player', title: entry.title, ...base, markers, rawIgnore: config.rawIgnore, page: 1, pageCount: 1, total: scene.steps.length, items: [] },
        scene,
        sectionNavigation: { prev: at > 0 ? neighbour(siblings[at - 1]) : null, next: at >= 0 && at < siblings.length - 1 ? neighbour(siblings[at + 1]) : null },
      }
    }
    // 上一话/下一话：同一个列表里（合并目录时跨来源）相邻的脚本
    const dir = effectiveParentDir(rel)
    const listed = await listDir(set, dir).catch(() => ({ scripts: [], allScripts: [] }))
    const rule = groupRuleAt(dir)
    const scripts = key ? listed.allScripts.filter((s) => groupKeyOf(rule, s.stem) === key) : listed.scripts
    const at = scripts.findIndex((s) => s.rel === rel)
    const neighbour = (entry) => (entry ? { sectionId: idOf(set, 'script', entry.rel), title: entry.stem } : null)
    return {
      node: { id: idOf(set, 'script', rel), kind: 'player', title: stemOf(rel), ...base, markers, rawIgnore: config.rawIgnore, page: 1, pageCount: 1, total: scene.steps.length, items: [] },
      scene,
      sectionNavigation: { prev: at > 0 ? neighbour(scripts[at - 1]) : null, next: at >= 0 && at < scripts.length - 1 ? neighbour(scripts[at + 1]) : null },
    }
  }

  // 文件索引的状态（适配器上下文的建立时间 / 文件数 / 是否被截断）：给界面「更多」里的索引信息和刷新按钮用
  function indexStatus() {
    const stats = [...usedContextStats.values()]
    if (!stats.length) return null
    return {
      builtAt: stats.map((x) => x.builtAt).sort().at(-1),
      ...(catalogCache?.scriptEntry ? {scenes:catalogCache.scriptEntry.size} : {}),
      files: stats.reduce((n, x) => n + x.files, 0),
      truncated: stats.some((x) => x.truncated),
      sampleTruncated: stats.some((x) => x.sampleTruncated),
      limit: Math.max(...stats.map((x) => x.limit)),
      ms: stats.reduce((n, x) => n + x.ms, 0),
      adapters: stats.map((x) => x.adapter),
    }
  }

  // 列表阶段的问题（便宜的检查，不解析脚本）：索引被截断 / 脚本根不存在 / 扩展名对但没有适配器认得的文件 / 适配器没读到数据 / 适配器自己的体检（health）。
  // 规则和目录结构对不上的时候，这里能直接看到，不会「列表是空的却不知道为什么」
  async function problemsOf(parsed, result) {
    const problems = []
    const add = (level, code, message, details = null) => problems.push({ level, code, message, ...(details?.length ? { details } : {}) })
    const status = indexStatus()
    for(const [adapterId,error]of contextErrors)add('error','adapter-context-failed',`${adapterId} 上下文建立失败：${error}`)
    if (status?.truncated) add('warn', 'index-truncated', `文件索引超过上限 ${status.limit} 个被截断，部分场景 / 资源会找不到（现有 ${status.files} 个）`)
    if (status?.sampleTruncated) add('warn', 'sample-truncated', `脚本抽样超过上限（config.limits.sampleFiles / 适配器 contextSampleLimit）被截断，列表 / 标题可能不全`)
    // config 里被丢掉 / 夹住 / 退回默认的内容（以前悄悄丢）：每条一行，最多 10 条
    for (const w of configWarnings.slice(0, 10)) add('warn', 'config-dropped', `config.${w.field}：${w.reason}${w.snippet ? `（${w.snippet}）` : ''}`)
    if (configWarnings.length > 10) add('warn', 'config-dropped', `config 里还有 ${configWarnings.length - 10} 处被丢掉 / 调整的内容没有列出`)
    if (config.containers.enabled) {
      if (containerFailure) add('error', 'container-failed', `容器展开失败：${containerFailure}`)
      const report = containerReport(mediaDir)
      const arcs = Object.entries(report?.arcs || {})
      for (const [name, r] of arcs) if (r.error) add('error', 'container-failed', `容器 ${name} 展开失败：${r.error}`)
      for (const [name, r] of arcs) if (r.bad?.length) add('warn', 'container-bad-entries', `容器 ${name} 里有 ${r.bad.length} 个条目没展开（名字不安全 / PNA 损坏 / 太大）`, r.bad.slice(0, 5))
      if (report && !arcs.some(([, r]) => r.scripts || r.res || r.pna || r.cached)) add('warn', 'container-empty', `config.containers 已启用，但没有展开出任何东西：检查 containers.scan（容器文件所在目录）和 containers.rules（容器名匹配 / skip 黑名单）`)
    }
    const home = parsed.kind === 'dir' && !parsed.rel
    if (home) {
      for (const set of sets) {
        const info = await stat(absOf(set, '')).catch(() => null)
        if (!info?.isDirectory()) add('error', 'script-root-missing', `脚本根目录不存在：${set.dir || '（媒体目录本身）'}（检查 config.scriptRoots）`)
      }
      if (config.nodes) { await getCatalog(); for (const entry of graphProblems) problems.push(entry) }
      if (catalogAdapter) {
        const catalog = await getCatalog()
        if (!catalog && !config.nodes) add('warn', 'catalog-empty', `适配器 ${catalogAdapter.id} 没有读到可用的数据（场景 / 名称表），已退回按目录浏览——检查目录结构和 adapterOptions.root`)
        else {
          const ctx = await contextOf(catalogAdapter.id)
          if (typeof catalogAdapter.health === 'function' && ctx) for (const entry of catalogAdapter.health(ctx) || []) add(entry.level || 'warn', entry.code || 'adapter', entry.message)
        }
      }
    }
    if (parsed.kind === 'dir' && !(parsed.set === defaultSet && result.node.kind === 'cards' && (config.nodes || catalogAdapter) && (await getCatalog()))) {
      const listed = await listDir(parsed.set, parsed.rel).catch(() => null)
      if (listed?.rejected?.length) {
        // 最多 3 个样例：头 160 个字符（CJK 连续 3 个以上换成 <N字>、控制字符去掉）+ 每个适配器为什么没认（适配器可实现 explainSniff）；不会带出长文本
        const details = []
        for (const file of listed.rejected.slice(0, 3)) {
          const abs = absOf(parsed.set, file)
          let size = null
          let text = ''
          try {
            size = (await stat(abs)).size
            if (size > 0 && size <= maxScriptBytes) {
              const handle = await open(abs, 'r')
              try { const buffer = Buffer.alloc(Math.min(8192, size)); await handle.read(buffer, 0, buffer.length, 0); text = decodeTextFile(buffer).text } finally { await handle.close() }
            }
          } catch { /* 读不了：只说原因 */ }
          const why = explainRejectedFile({ text, size, maxBytes: maxScriptBytes, adapterIds: adapters, options: config.adapterOptions })
          details.push(`样例 ${baseName(file)}（${size ?? '?'} 字节）${why.head ? `，开头：${why.head}` : ''}`, ...why.reasons.map((reason) => `  ${reason}`))
        }
        add('warn', 'unrecognized-scripts', `${listed.rejected.length} 个扩展名对的文件没有适配器认得（格式不符），没有显示：${listed.rejected.slice(0, 5).map(baseName).join('、')}${listed.rejected.length > 5 ? ' 等' : ''}（适配器：${(adapters || []).join(' / ') || '未配置'}）`, details)
      }
      if (listed?.compiledOnly?.length) add('warn', 'compiled-only-scripts', `${listed.compiledOnly.length} 个脚本只有编译产物（.${scriptExtensions[0] || 'rpy'}c）没有源文件，解析不了，没有显示：${listed.compiledOnly.slice(0, 5).map(baseName).join('、')}${listed.compiledOnly.length > 5 ? ' 等' : ''}（需要反编译出源文件，或把源文件放到同一目录）`)
    }
    return problems
  }

  // ---------- 表情（首页入口）：角色 + 预设名的列表，给「表情预设」一个个过用 ----------
  // 适配器实现了 scanExpressions(text)（girlscreation）才有。扫整个脚本目录一次（每个脚本读全文，只在这里读），结果按适配器上下文建立时间缓存，「刷新索引」会清掉
  const expressionAdapter = (adapters || []).map((id) => { try { return galAdapter(id) } catch { return null } }).find((a) => typeof a?.scanExpressions === 'function')
  async function expressionNode() {
    const ctx = await contextOf(expressionAdapter.id)
    const cacheKey = `${mediaDir}|expressions|${contextStats(mediaDir).map((x) => x.builtAt).join(',')}`
    let casts = cacheGet(expressionCache, cacheKey, CACHE_TTL_MS)
    if (!casts) {
      const counts = new Map()   // 骨架名 → Map(预设名 → 次数)
      const scripts = [...(ctx?.scenes?.values() || [])].map((scene) => scene.script).filter(Boolean)
      await mapLimit(scripts, IO_CONCURRENCY, async (rel) => {
        try {
          const real = await realpath(path.join(mediaDir, ...rel.split('/')))
          const text = decodeTextFile(await readFile(real)).text
          for (const [skel, preset] of expressionAdapter.scanExpressions(text)) {
            if (!counts.has(skel)) counts.set(skel, new Map())
            counts.get(skel).set(preset, (counts.get(skel).get(preset) || 0) + 1)
          }
        } catch { /* 读不了就跳过这个脚本 */ }
      })
      casts = []
      for (const [skel, presets] of counts) {
        const files = expressionAdapter.globalSpineFiles?.(ctx, skel)   // 只有全局骨架（maid 的 data/spine/…）有分层脸，能在这里预览
        if (!files) continue
        casts.push({ skel: files.skel, atlas: files.atlas, name: skel, castKey: /^(cast\d+)\//.exec(skel)?.[1] || '', label: skel.split('/').pop(), presets: [...presets].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(([name, count]) => ({ name, count })) })
      }
      casts.sort((a, b) => naturalCompare(a.name, b.name))
      cacheSet(expressionCache, cacheKey, casts, 20)
    }
    return { node: { id: 'x:expr', kind: 'expr', title: '表情', parent: '', breadcrumb: [{ id: '', title: '首页' }, { id: 'x:expr', title: '表情' }], sets: [], pageSize, page: 1, pageCount: 1, total: casts.length, items: [], casts, adapter: expressionAdapter.id } }
  }
  const expressionCards = async () => {
    if (!expressionAdapter) return null
    const ctx = await contextOf(expressionAdapter.id).catch(() => null)
    const skeletons = [...(ctx?.globalSpines?.keys() || [])].filter((key) => !key.includes('/')).length   // 每个骨架登记了「文件名」和「目录/文件名」两个键，只数前一种
    return skeletons ? { type: 'dir', id: 'x:expr', title: '表情', subtitle: `${skeletons} 个角色骨架 · 表情预设逐个确认`, thumb: '', badge: '', node: 'x:expr' } : null
  }

  // ---------- 随机语音：从一个脚本 / 目录 / 当前列表里随机取一条语音，不打开它 ----------
  // 全部按需（点按钮才算），列表接口不碰。脚本 = 和打开它同一条路（resolveScript + 适配器上下文 + buildScene），收 voice 指令，语音表按
  // （脚本路径 mtime size 配置指纹 上下文建立时间）缓存在 voice.mjs 的 LRU 里；目录 / 虚拟目录 / 分组 / 整个列表 = 先用已缓存的列表（listDir / catalog，
  // 不新遍历）收脚本（最多 MAX_VOICE_SCRIPTS 个、最多展开 MAX_VOICE_DIRS 个子目录），打乱后最多试 tries 个，第一个过滤后还有语音的就在它里面均匀随机。
  const MAX_VOICE_SCRIPTS = 500
  const MAX_VOICE_DIRS = 40
  const DEFAULT_VOICE_TRIES = 8
  const MAX_VOICE_TRIES = 30
  // 一个脚本的语音表 { voices, adapterId, cached }（缓存命中不再解析）
  async function voicesOfScript(set, rel) {
    const { fileRel, sceneKey, real, info, adapterId } = await resolveScript(set, rel)
    const ctx = await contextOf(adapterId)
    const built = contextStats(mediaDir).find((x) => x.adapter === adapterId)?.builtAt || ''
    const key = `${real}|${info.mtimeMs}|${info.size}|${infoCfgKey}|${sceneKey}|${built}`
    const hit = voiceCacheGet(key)
    if (hit) return { ...hit, cached: true }
    voiceStats.parses += 1
    const scene = await sceneFromFile(adapterId, real, metaFor(adapterId, { rel: fileRel, stem: stemOf(fileRel), ...(sceneKey ? { scene: sceneKey } : {}) }))
    const value = { voices: collectVoices(scene, { withBg: true }), adapterId }
    voiceCacheSet(key, value)
    return { ...value, cached: false }
  }
  // 节点 id（卡片上的 node）或脚本路径 → 解析后的节点；'' / 只有视图参数 = 当前默认列表的首页
  function parseVoiceNode(raw) {
    const text = String(raw ?? '')
    return parseNodeId(/^(?:@[^|]*\||[sdgvx]:|\||#|$)/.test(text) ? text : `s:${text}`)
  }
  // 节点下的脚本 [{ set, rel, title }]（去重、不超过 MAX_VOICE_SCRIPTS 个）。目录会往子目录展开，但展开次数有上限；列表只要名字，不读脚本
  async function scriptsUnder(parsed) {
    const { set, kind, rel, view, key } = parsed
    if (kind === 'script') return [{ set, rel, title: stemOf(rel) }]
    const seen = new Set()
    const pool = []
    const add = (entry) => { if (pool.length < MAX_VOICE_SCRIPTS * 4 && !seen.has(entry.rel)) { seen.add(entry.rel); pool.push({ set, rel: entry.rel, title: entry.title }) } }
    const catalog = set === defaultSet ? await getCatalog() : null
    if (catalog && (kind === 'virtual' || (kind === 'dir' && !rel))) {
      const holder = kind === 'virtual' ? catalog.byId.get(key) : catalog.tree
      if (!holder?.children) throw fail('目录不存在', 404)
      const top = (await pageOfView(holder.children, { ...view, sort: 'default', size: 1e6 }, 1, (child) => ({ title: child.title, extra: `${child.subtitle || ''} ${child.script ? stemOf(child.script) : child.id}` }))).slice
      const walk = (children) => { for (const child of children) { if (child.script) add({ rel: child.script, title: child.title }); else if (child.children) walk(child.children) } }
      walk(top)
      return shuffled(pool).slice(0, MAX_VOICE_SCRIPTS)
    }
    const describe = async (entry) => (entry.type === 'script' ? { title: entry.stem, extra: entry.name } : { title: await labelOf(entry.key || entry.name), extra: entry.key || entry.name })
    if (kind === 'group') {
      const rule = groupRuleAt(rel)
      const { allScripts } = await listDir(set, rel).catch(() => { throw fail('目录不存在', 404) })
      for (const entry of allScripts) if (rule && groupKeyOf(rule, entry.stem) === key) add({ rel: entry.rel, title: entry.stem })
      if (!pool.length) throw fail('分组不存在', 404)
      return shuffled(pool).slice(0, MAX_VOICE_SCRIPTS)
    }
    const first = await listDir(set, rel)
    const top = (await pageOfView(first.all, { ...view, sort: 'default', size: 1e6 }, 1, describe)).slice
    const queue = []
    for (const entry of top) {
      if (entry.type === 'script') add({ rel: entry.rel, title: entry.stem })
      else if (entry.type === 'group') for (const member of entry.members) add({ rel: member.rel, title: member.stem })
      else queue.push(entry.rel)
    }
    // 子目录：随机一个个展开，直到脚本够多 / 展开次数用完
    let queued = shuffled(queue)
    for (let expanded = 0; queued.length && expanded < MAX_VOICE_DIRS && pool.length < MAX_VOICE_SCRIPTS; expanded += 1) {
      const next = queued.shift()
      const listing = await listDir(set, next).catch(() => null)
      if (!listing) continue
      for (const entry of listing.allScripts) add({ rel: entry.rel, title: entry.stem })
      queued = queued.concat(shuffled(listing.dirs.map((d) => d.rel)))
    }
    return shuffled(pool).slice(0, MAX_VOICE_SCRIPTS)
  }

  // params：{ node, include, exclude, target, bgvoice, tries, resourceBase, rand }。成功返回 { ok: true, ...结果 }；
  // 没有可放的语音返回 { ok: false, status: 404, error: 'no-voice' | 'all-filtered', reason, tried, ms }；参数不合格抛 400（code: invalid-regex / invalid-target）
  async function randomVoice({ node = '', include = '', exclude = '', target = 'path', bgvoice = false, tries = DEFAULT_VOICE_TRIES, resourceBase = '', rand = Math.random } = {}) {
    await prepareContainers()
    const startedAt = Date.now()
    const includeRe = compileVoiceRegex(include || config.voiceInclude, '白名单')
    const excludeRe = compileVoiceRegex(exclude || config.voiceExclude, '黑名单')
    const targets = parseVoiceTargets(target)
    const parsed = parseVoiceNode(node)
    const limit = Math.max(1, Math.min(MAX_VOICE_TRIES, Math.floor(Number(tries)) || DEFAULT_VOICE_TRIES))
    const scripts = await scriptsUnder(parsed)
    const single = parsed.kind === 'script'
    const stats = { tried: 0, withVoice: 0, missing: 0, failed: 0 }
    const done = (extra) => ({ scripts: scripts.length, tried: stats.tried, ms: Date.now() - startedAt, ...extra })
    for (const script of single ? scripts : shuffled(scripts, rand)) {
      if (stats.tried >= limit) break
      stats.tried += 1
      let got
      try { got = await voicesOfScript(script.set, script.rel) } catch (error) {
        if (single) throw error   // 点的就是这个脚本：打不开就如实报错
        stats.failed += 1
        continue
      }
      const all = bgvoice ? got.voices : got.voices.filter((voice) => voice.kind === 'voice')
      if (all.length) stats.withVoice += 1
      const list = filterVoices(all, { include: includeRe, exclude: excludeRe, targets })
      // 随机取一条并确认文件在；不在的丢掉再取（有上限，避免整个脚本的资源都缺时空转）
      const left = list.slice()
      for (let attempt = 0; left.length && attempt < 12; attempt += 1) {
        const voice = pickRandom(left, rand)
        left.splice(left.indexOf(voice), 1)
        try { await resolveAsset(voice.src) } catch { stats.missing += 1; continue }
        return {
          ok: true,
          src: `${resourceBase}?path=${encodeURIComponent(voice.src)}`,
          resource: voice.src,
          scriptId: idOf(script.set, 'script', script.rel),
          scriptTitle: script.title,
          step: voice.step,
          ...(voice.speaker ? { speaker: voice.speaker } : {}),
          ...(voice.text ? { text: voice.text } : {}),
          kind: voice.kind,
          index: list.indexOf(voice) + 1,
          total: list.length,
          adapter: got.adapterId,
          cached: got.cached,
          ...done({}),
        }
      }
    }
    const filtered = stats.withVoice > 0 && !stats.missing
    const where = single ? '这个脚本' : `试了 ${stats.tried} / ${scripts.length} 个脚本`
    if (!scripts.length) return { ok: false, status: 404, error: 'no-voice', reason: '这里面没有脚本', ...done({}) }
    if (stats.missing && !filtered && stats.withVoice) return { ok: false, status: 404, error: 'no-voice', reason: `${where}里的语音文件都找不到（缺 ${stats.missing} 个）`, ...done({}) }
    if (filtered) return { ok: false, status: 404, error: 'all-filtered', reason: `${where}有语音，但都被白名单 / 黑名单过滤掉了`, ...done({}) }
    return { ok: false, status: 404, error: 'no-voice', reason: single ? '这个脚本里没有语音' : `${where}，都没有语音${scripts.length > stats.tried ? '（再点一次会换一批脚本）' : ''}`, ...done({}) }
  }

  // 容器（config.containers）：第一次浏览 / 取随机语音前先展开（幂等，没变的容器直接跳过）；失败不挡浏览，记在 problems 里
  const prepareContainers = () => { galCachePhase('检查容器 / 按需展开脚本'); return ensureContainers({ mediaDir, config }).catch((error) => { containerFailure = String(error.message || error).slice(0, 300) }) }
  let containerFailure = ''

  async function getNode(nodeId, opts = {}) {
    const overrides = normalizeViewOverrides(opts.viewRules)
    return overrides ? viewStore.run(overrides, () => getNodeRun(nodeId, opts)) : getNodeRun(nodeId, opts)
  }
  async function getNodeRun(nodeId, opts = {}) {
    await prepareContainers()
    if (nodeId === 'x:expr') {
      if (!expressionAdapter) throw fail('这个媒体没有表情预设', 404)
      return expressionNode()
    }
    const parsed = parseNodeId(nodeId)
    const result = await getNodeInner(nodeId, opts)
    if (result?.node && result.node.kind === 'cards' && !result.node.parent && parsed.kind === 'dir' && !parsed.rel && parsed.page === 1 && !parsed.view.q) {
      const card = await expressionCards()   // 首页第一页多一张「表情」卡片（分层脸骨架才有）
      if (card) { result.node.items = [...result.node.items, card]; result.node.total += 1 }
    }
    if (result?.node && result.node.kind !== 'player') {
      const status = indexStatus()
      if (status) result.node.index = status
    }
    // 列表页和播放页都带 problems（config 里被丢掉的内容 / 索引截断…）：播放页右下角的渲染诊断也要能看到，不然只有「列表」那一页看得到
    if (result?.node) {
      const problems = await problemsOf(parsed, result).catch(() => [])
      if (problems.length) result.node.problems = problems
    }
    return result
  }

  // 诊断：这张脚本卡片的缩略图是怎么选出来的（每个候选：来源规则 / 容器内大小 / 转换后大小 / 宽高 / 留还是丢、为什么）。不走缓存，重新选一遍；点诊断才会调用
  async function diagnoseThumbs({ scriptRel, limit = 30 }) {
    await prepareContainers()
    const rel = String(scriptRel || '')
    const trace = []
    thumbEngine.setTrace(trace)
    let info
    try { info = await scriptInfo(defaultSet, rel, { fresh: true }) } finally { thumbEngine.setTrace(null) }
    const cap = Math.max(1, Math.min(200, Math.floor(Number(limit)) || 30))
    return { adapterId: info.adapterId, thumbs: info.thumbs || [], why: info.thumbWhy || [], total: trace.length, rows: trace.slice(0, cap), skipRules: config.thumbSkip }
  }

  return { config, getNode, randomVoice, diagnoseThumbs, internals: { parseNodeId, listDir, scriptInfo, idOf, dirNodeId, groupNodeId, virtualNodeId, effectiveParentDir } }
}
