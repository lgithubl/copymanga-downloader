import { createSceneFavorites, favoritesNode, FAVORITES_NODE } from '../gal/favorites.mjs'
import { createDjibrilResourceCache } from '../gal/djibril-assets.mjs'
import { SILKY_RESOURCE_VERSION } from '../gal/silky.mjs'
import { packedRpgView } from '../gal/rpgmaker-packed.mjs'
import { candidatePaths } from '../gal/resolve.mjs'
// Gal（视觉小说 / 剧情脚本）：一个目录 = 一个媒体条目，条目只有一个单元（'main'）；单元里是一棵由后端按需给出的「浏览节点」树
//   首页 → 一层层目录 → 脚本列表 → 播放页，节点怎么来见 web/library/gal/browse.mjs。前端走通用的 reader?sectionId=<节点 id>。
// 目录本身就是数据，不 mv、不拷贝、不改——导入只是给它建一份元数据 JSON：来源路径 source.path + adapters（脚本格式适配器）+ 标题。
//   - 元数据里的 config（见 gal/config.mjs）是引擎和 tag 脚本（gal-layout）之间唯一的配置字段：脚本根、资源根、名称文件、
//     缩略图目录、目录标签、合并目录、头像/缩略图模板、封面……缺的用默认（= 标准结构：UViewer 资源包的布局），所以标准结构的目录导入完就能用；
//     目录没按标准结构放时，由脚本探测实际结构、把 config 里的参数调对。
//   - 元数据：<data>/library-meta/gal/ab/cd/<id>.json（分片）；条目 id = sha1('gal:' + 目录真实路径)，重复导入原地更新（config 保留）
//   - 资源：脚本里的相对路径（如 download/bg/x.jpg）按 config.resourceRoots 依次查找
//   - 封面：config.cover（脚本写；取的时候原样返回，不缩放）

import { createHash } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withFileLock } from '../atomic-json-store.mjs'
import {createGalBrowseCache,browseSourceSignature,galBrowseRevision} from '../gal/browse-cache.mjs'
import { galAdapter, galAdapterIds } from '../gal/adapters/index.mjs'
import { createBrowseProvider, invalidateBrowseCaches } from '../gal/browse.mjs'
import { applyGalConfigPatchWithWarnings, cleanGalConfigRawWithWarnings, normalizeGalConfig } from '../gal/config.mjs'
import { createArcResCache } from '../gal/arc-res-cache.mjs'
import { extractExeIcon, decodeIco } from '../gal/pe-icon.mjs'
import { ensureContainers, setKeysFile, virtualEntry, virtualHas, virtualIndex } from '../gal/containers.mjs'
import { createRpgMakerResourceCache, isRpgMakerEncryptedFile } from '../gal/rpgmaker.mjs'
import { IMAGE_THUMB_EXT, bucketOf, createImageThumbCache } from '../gal/image-thumb.mjs'
import { resolveOnDisk } from '../gal/resolve.mjs'
import { isVideoPath } from '../gal/thumbs.mjs'
import { createFrameCache } from '../gal/video-thumb.mjs'
import { shardedPath, walkShardedFiles, writeJsonAtomic } from '../meta-shard.mjs'
import { parseTags } from '../tag-store.mjs'
import { decodeTextFile } from '../text-decode.mjs'
import { diagnosticText, findDiagnostic, listDiagnostics as listDiagnosticDefs, normalizeParams } from '../gal/diag-center.mjs'

export const GAL_TYPE = 'gal'
export const GAL_PROFILE = 'gal-import'
export const GAL_MAIN_UNIT = 'main'   // 一个媒体只有一个单元

// 导入方案「gal-import」的参数：来源目录（不传来源时用的默认目录）、脚本格式适配器、导入后自动跑的元数据脚本
export const GAL_DEFAULT_OPTIONS = {
  adapters: ['uviewer-csv'],
  // 先 gal-layout（探测目录结构、可能改游戏标题），再 vndb-v1（按标题匹配 VNDB 打标签）
  defaultMetadataActions: ['gal-layout', 'vndb-v1'],
}
// 历次被取代的默认脚本组合：存过配置的实例，值正好等于旧默认时升级成新默认（自己改过的不动）。和 RJ 方案的做法一样
export const GAL_SUPERSEDED_ACTION_SETS = new Set(['gal-layout'])

// 「Gal 导入」方案的配置可以是一个对象（一个游戏），也可以是对象数组（一次导入多个游戏，每个各用自己的
// rootDir / adapters / config / defaultMetadataActions / dryRun）。这里统一成数组
export function galProfileEntries(value) {
  if (Array.isArray(value)) return value
  return value && typeof value === 'object' ? [value] : [{}]
}
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac',
  mp4: 'video/mp4', webm: 'video/webm', m4v: 'video/mp4', ogv: 'video/ogg',
  ttf: 'font/ttf',
}
const extOf = (file) => path.extname(file).slice(1).toLowerCase()
const contentTypeOf = (file) => MIME[extOf(file)] || 'application/octet-stream'
const sha1 = (value) => createHash('sha1').update(value).digest('hex')

const GAL_DLSITE_KEYS = ['productId', 'originalProductId', 'status', 'site', 'originalSite', 'title', 'circle', 'cover', 'releaseDate', 'error', 'fetchedAt']
const GAL_DLSITE_TRANSLATION_KEYS = ['productId', 'site', 'title', 'circle', 'cover', 'releaseDate']
function normalizeGalDlsite(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const out = {}
  for (const key of GAL_DLSITE_KEYS) out[key] = String(value[key] || '')
  if (value.translation && typeof value.translation === 'object' && !Array.isArray(value.translation)) {
    out.translation = {}
    for (const key of GAL_DLSITE_TRANSLATION_KEYS) out.translation[key] = String(value.translation[key] || '')
  } else out.translation = null
  return out
}

export function normalizeGalOptions(value = {}) {
  const v = value && typeof value === 'object' ? value : {}
  const adapters = (Array.isArray(v.adapters) ? v.adapters : GAL_DEFAULT_OPTIONS.adapters).map(String).filter((id) => galAdapterIds().includes(id))
  const actions = Array.isArray(v.defaultMetadataActions) ? v.defaultMetadataActions : parseTags(v.defaultMetadataActions ?? GAL_DEFAULT_OPTIONS.defaultMetadataActions)
  return {
    rootDir: String(v.rootDir || '').trim(),
    adapters: adapters.length ? adapters : GAL_DEFAULT_OPTIONS.adapters,
    defaultMetadataActions: [...new Set(actions.map((id) => String(id).trim()).filter(Boolean))],
    // 导入时直接写进条目的初始 config（比如 {"game":{"id":"monmusu"}}）：新条目 = 这份 config；已有条目 = 作为补丁合并
    ...(v.config && typeof v.config === 'object' && !Array.isArray(v.config) ? { config: v.config } : {}),
    dryRun: Boolean(v.dryRun),
  }
}

export function createGalHandler({ type = GAL_TYPE, dataDir, safeSegment, pathExists, getConfig }) {
  setKeysFile(path.join(dataDir, 'gal-krkr-keys.json'))   // KiriKiri Z（Hxv4）的密钥包（可选；也可以写在 config.containers.keys 里）
  const browseCache = createGalBrowseCache({dir:path.join(dataDir,'cache','gal-browse')})
  const metaRoot = path.join(dataDir, 'library-meta', type)
  const djibrilResources=createDjibrilResourceCache(path.join(dataDir,'cache','gal-djibril-res'))
  const rpgResources = createRpgMakerResourceCache(path.join(dataDir, 'cache', 'gal-rpgmaker-res'))
  const sceneFavorites = createSceneFavorites(path.join(dataDir, 'library-state', 'gal-scene-favorites'))
  const progressRoot = path.join(dataDir, 'cache', 'library', 'reading-progress', type)
  const arcRes = createArcResCache({ dir: path.join(dataDir, 'cache', 'gal-arc-res') })   // .arc 里的资源取原图 / 原音频：写这里（有总量上限、LRU），不再写进媒体目录
  const imageThumbs = createImageThumbCache({ dir: path.join(dataDir, 'cache', 'gal-img-thumbs') })   // 卡片 / 画廊的图片缩略图（WebP）
  const frames = createFrameCache({ dir: path.join(dataDir, 'cache', 'gal-thumbs') })   // 视频缩略图（一帧 JPEG）的缓存目录

  // 已保存的方案配置是数组时，它的每一项是独立的游戏，不能当公共默认值合并进来（展开数组会得到 0、1… 这样的键）
  const savedProfile = () => {
    const saved = getConfig().mediaImportProfiles?.[GAL_PROFILE]
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}
  }
  const options = (override = {}) => normalizeGalOptions({ ...savedProfile(), ...override })
  const rootDir = (override = '') => path.resolve(override || options().rootDir || path.join(dataDir, 'gal'))

  function assertId(itemId) {
    const id = String(itemId || '')
    if (!id || id !== safeSegment(id)) throw new Error(`无效的条目 id：${id}`)
    return id
  }
  const metaPath = (itemId) => shardedPath(metaRoot, assertId(itemId))
  const progressPath = (itemId) => shardedPath(progressRoot, assertId(itemId))
  const resourceBase = (itemId) => `/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}/resource`
  const coverUrl = (itemId, version = '') => `/api/library/items/${encodeURIComponent(type)}/${encodeURIComponent(itemId)}/thumbnail/script/cover${version ? '?v=' + encodeURIComponent(version) : ''}`

  // ---------- 元数据 ----------

  function normalizeUnit(unit, item, index) {
    return {
      type,
      unitId: String(unit?.unitId || ''),
      title: String(unit?.title || unit?.fileName || unit?.unitId || ''),
      fileName: String(unit?.fileName || ''),
      relativePath: String(unit?.relativePath || ''),
      mediaKind: 'gal',
      stepCount: Number(unit?.stepCount || 0),
      size: Number(unit?.size || 0),
      tags: parseTags(unit?.tags || []),
      index,
      createdAt: String(unit?.createdAt || item.createdAt || ''),
      updatedAt: String(unit?.updatedAt || item.updatedAt || ''),
    }
  }

  // config 被丢掉 / 夹住的内容（{ field, reason, snippet }）：上次写 config（导入 / 元数据脚本的补丁）时记下来的 + 这次读出来又丢掉的，≤ 20 条，去重；
  // 浏览层把它们报进列表页的「渲染诊断」（code: config-dropped）。没有就不写这个字段（条目 JSON 和以前一样）
  const cleanWarnings = (list) => (Array.isArray(list) ? list : []).filter((w) => w && typeof w.field === 'string').map((w) => ({ field: String(w.field).slice(0, 80), reason: String(w.reason || '').slice(0, 200), snippet: String(w.snippet || '').slice(0, 80) }))

  function normalizeItem(raw) {
    const now = new Date().toISOString()
    const cleaned = cleanGalConfigRawWithWarnings(raw?.config)
    const warnings = []
    for (const w of [...cleanWarnings(raw?.configWarnings), ...cleaned.warnings]) if (!warnings.some((x) => x.field === w.field && x.reason === w.reason && x.snippet === w.snippet)) warnings.push(w)
    const item = {
      type,
      itemId: String(raw?.itemId || ''),
      title: String(raw?.title || raw?.itemId || 'Untitled'),
      author: Array.isArray(raw?.author) ? raw.author : [],
      tags: parseTags(raw?.tags || []),
      cover: '',
      coverPath: '',
      // DLsite 信息（rj-dlsite-v1 在 Gal 上运行时写；字段和媒体条目一样）。原来这里强制清空，脚本写了也存不下来
      productId: String(raw?.productId || ''),
      sourceProfile: String(raw?.sourceProfile || GAL_PROFILE),
      workKey: String(raw?.workKey || ''),
      dlsite: normalizeGalDlsite(raw?.dlsite),
      // 脚本格式适配器（可以有几个，按顺序试）
      adapters: (Array.isArray(raw?.adapters) ? raw.adapters.map(String) : []).filter((id) => galAdapterIds().includes(id)).slice(0, 5),
      source: { path: String(raw?.source?.path || '') },
      // 唯一的配置字段：只存写过的字段（缺的在读的时候用默认补），见 gal/config.mjs
      config: cleaned.clean,
      scriptCount: 0,
      createdAt: String(raw?.createdAt || now),
      publishedAt: String(raw?.publishedAt || raw?.createdAt || now),
      updatedAt: String(raw?.updatedAt || now),
    }
    // 被丢掉的适配器 id（不认识 / 写坏了 / 超过 5 个）：不可枚举（不写进元数据），给浏览层的诊断（code: config-dropped）报告
    const known = galAdapterIds()
    const rawAdapters = Array.isArray(raw?.adapters) ? raw.adapters.map(String) : []
    const adapterWarnings = [
      ...rawAdapters.filter((id) => !known.includes(id)).map((id) => ({ field: 'adapters', reason: '不认识的适配器 id，已丢掉', snippet: id.slice(0, 80) })),
      ...rawAdapters.filter((id) => known.includes(id)).slice(5).map((id) => ({ field: 'adapters', reason: '最多 5 个适配器，多出的丢掉', snippet: id })),
    ]
    if (!item.adapters.length) {
      item.adapters = [...GAL_DEFAULT_OPTIONS.adapters]
      if (rawAdapters.length) adapterWarnings.push({ field: 'adapters', reason: `没有可用的适配器，退回默认 ${item.adapters.join(' / ')}`, snippet: rawAdapters.join(',').slice(0, 80) })
    }
    Object.defineProperty(item, 'adapterWarnings', { value: adapterWarnings, enumerable: false })
    // 封面、脚本数来自 config（卡片/索引读的是 item.cover / item.scriptCount，这里同步出来）
    if (warnings.length) item.configWarnings = warnings.slice(0, 20)
    item.coverPath = item.config.cover || ''
    const coverVersion = createHash('sha1').update(JSON.stringify([item.coverPath,item.config.coverCrop||null,item.config.script?.ranAt||''])).digest('hex').slice(0,12)
    item.cover = item.coverPath ? coverUrl(item.itemId,coverVersion) : ''
    item.scriptCount = Math.max(0, Number(item.config.scriptCount) || 0)
    // 一个媒体只有一个单元：浏览、选脚本都在这个单元里面（节点树）
    const prevTags = Array.isArray(raw?.mediaUnits) ? raw.mediaUnits.find((unit) => unit?.unitId === GAL_MAIN_UNIT)?.tags : []
    item.mediaUnits = [normalizeUnit({ unitId: GAL_MAIN_UNIT, title: item.title, fileName: path.basename(item.source.path), tags: prevTags, stepCount: item.scriptCount }, item, 0)]
    item.unitCount = 1
    return item
  }

  const readItem = async (itemId) => {
    const item = normalizeItem(JSON.parse(await readFile(metaPath(itemId), 'utf8')))
    const packedExe = item.config?.adapterOptions?.['rpgmaker-json']?.packedExe
    if (packedExe) Object.defineProperty(item, 'packedView', { value: await packedRpgView(item.source.path, packedExe, path.join(dataDir, 'cache', 'gal-rpgmaker-packed')), enumerable: false })
    return item
  }
  const itemExists = (itemId) => pathExists(metaPath(itemId))
  async function writeItem(item) {
    const normalized = normalizeItem(item)
    await withFileLock(metaPath(normalized.itemId), () => writeJsonAtomic(metaPath(normalized.itemId), normalized))
    return normalized
  }
  async function updateItem(itemId, mutate) {
    const file = metaPath(itemId)
    return withFileLock(file, async () => {
      const next = normalizeItem(await mutate(normalizeItem(JSON.parse(await readFile(file, 'utf8')))))
      await writeJsonAtomic(file, next)
      return next
    })
  }

  async function scanItems() {
    const items = []
    for await (const file of walkShardedFiles(metaRoot)) {
      try {
        items.push(normalizeItem(JSON.parse(await readFile(file, 'utf8'))))
      } catch {
        // 单个损坏的元数据不应该让整个列表消失
      }
    }
    return items
  }
  const getItem = readItem
  const listUnits = async (itemId) => (await readItem(itemId)).mediaUnits

  // ---------- 目录约定 ----------

  const workDirOf = (item) => {
    if (!item.source.path) throw new Error('条目没有记录来源目录')
    return item.packedView?.root || path.resolve(item.source.path)
  }

  // 把脚本里的相对路径解析成磁盘上的真实文件。路径相对「资源根」（config.resourceRoots，按顺序找，取第一个存在的）；
  // `~/` 开头 = 相对媒体目录：资源接口只放行缩略图缓存目录（config.thumbsDirs），封面（allowMedia）可以是媒体目录里的任意文件，别的拒绝。
  // 只认媒体目录之内的真实路径（realpath），目录穿越和符号链接逃逸都挡掉。
  async function resolveAsset(item, resourcePath, { allowMedia = false, skipMaterialize = false, wantedOut = null } = {}) {
    const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
    const config = normalizeGalConfig(item.config)
    let rel = String(resourcePath || '').replace(/\\/g, '/').replace(/^\/+/, '')
    const fromMedia = rel.startsWith('~/')
    if (fromMedia) rel = rel.slice(2)
    if (!rel || rel.split('/').some((part) => part === '..' || part === '')) throw bad('资源路径无效')
    const work = workDirOf(item)
    await ensureContainers({ mediaDir: work, config }).catch(() => {})   // 容器（.arc）还没展开就先展开：直接打开资源链接（没经过浏览）也能找到文件
    // 解析顺序（规则全在 gal/resolve.mjs，config.resourceResolve 配）：原路径（资源根依次 + stripPrefixes 去前缀）→ rewrites → extensionFallbacks → normalizeUnicode → 按路径段忽略大小写；
    // 找到的真实路径（realpath）必须在媒体目录内，或在管理员写的 resourceResolve.allowedRoots 内——目录穿越和符号链接逃逸都挡掉。
    // 容器 hybrid 方式：磁盘上没有的资源，从 .arc 里取那一个条目放进缓存目录（gal-arc-res，有上限）；媒体目录里已有的文件照旧优先
    const roots = (config.resourceRoots?.length ? config.resourceRoots : ['']).map((root) => String(root || '').replace(/^\.\/?/, '').replace(/\/+$/, ''))
    const wanted = fromMedia ? [rel] : [rel, ...config.stripPrefixes.filter((prefix) => rel.startsWith(prefix)).map((prefix) => rel.slice(prefix.length))].flatMap((variant) => roots.map((root) => (root ? `${root}/${variant}` : variant)))
    if (wantedOut) wantedOut.push(...wanted)
    if (item.packedView && !fromMedia) {
      const variants = [rel, ...config.stripPrefixes.filter(prefix => rel.startsWith(prefix)).map(prefix => rel.slice(prefix.length))]
      const candidates = variants.flatMap(v => candidatePaths(v, config.resourceResolve)).flatMap(v => roots.map(root => root ? `${root}/${v}` : v))
      const hit = item.packedView.find(candidates)
      if (hit) {
        if (wantedOut) wantedOut.push(hit)
        if (skipMaterialize) return path.join(work, ...hit.split('/'))
        const file = await item.packedView.materialize(hit)
        return rpgResources(file, work, config.adapterOptions?.['rpgmaker-json'])
      }
    }
    const onDisk = async () => {
      if (fromMedia) {
        if (!allowMedia && !config.thumbsDirs.some((dir) => rel === dir || rel.startsWith(`${dir}/`))) throw bad('不允许的路径', 403)
        const hit = await resolveOnDisk({ work: item.packedView?.source || work, rootRels: [''], variants: [rel], cfg: null, caseInsensitiveFallback: false })   // ~/ 路径：只认媒体目录内的原路径，不套任何解析规则 / allowedRoots
        if (hit) return skipMaterialize ? hit : rpgResources(hit, work, config.adapterOptions?.['rpgmaker-json'], item.packedView?.source || work)
        throw bad('资源不存在', 404)
      }
      const variants = [rel, ...config.stripPrefixes.filter((prefix) => rel.startsWith(prefix)).map((prefix) => rel.slice(prefix.length))]
      const hit = await resolveOnDisk({ work, rootRels: config.resourceRoots, variants, cfg: config.resourceResolve })
        || (item.packedView ? await resolveOnDisk({work:item.packedView.source,rootRels:config.resourceRoots,variants,cfg:{...config.resourceResolve,allowedRoots:[]}}) : null)
      if (hit) return skipMaterialize ? hit : rpgResources(hit, work, config.adapterOptions?.['rpgmaker-json'], item.packedView?.source || work)
      throw bad('资源不存在', 404)
    }
    if (skipMaterialize) return onDisk()
    try { return await onDisk() } catch (error) {
      if (error?.statusCode !== 404) throw error
      // 容器 hybrid 方式：磁盘上没有、但是 .arc 里有的条目 → 取出来放进缓存目录（不写媒体目录），返回缓存文件
      const entry = await virtualEntry({ mediaDir: work, config, rels: wanted })
      if (!entry) throw error
      return arcRes.get(entry)
    }
  }

  // 列表阶段的存在性检查（封面 / 语音有没有）：磁盘上有就给真实路径；容器（.arc）里还没展开的条目给它将来落盘的路径，不解压——
  // 真正要内容的时候（取资源 / 缩略图）才取。不然列表一建就把每个封面候选、每条语音都从 .arc 里解压成文件，几百张 MB 级的原图落盘
  async function resolveExists(item, rel) {
    const wanted = []
    try { return await resolveAsset(item, rel, { skipMaterialize: true, wantedOut: wanted }) } catch (error) {
      if (error?.statusCode && error.statusCode !== 404) throw error
      const work = workDirOf(item)
      const virtual = await virtualHas({ mediaDir: work, config: normalizeGalConfig(item.config), rels: wanted })
      if (virtual) return path.join(work, ...virtual.split('/'))
      throw error
    }
  }

  // frame：视频 → 一帧 JPEG（卡片缩略图）。resolveAsset 已经把路径限制在媒体目录内，截出来的图缓存在 cache/gal-thumbs，返回 { file, contentType } 让路由按文件发（ETag / 长缓存）
  async function getResource(itemId, resourcePath, { frame = false, width = 0 } = {}) {
    const item = await readItem(itemId)
    // width：图片缩略图（卡片 / 画廊）。磁盘上已有的文件直接缩；容器（.arc）里还没展开的条目从 .arc 里读出来缩，原图不落盘；缩不了（sharp 没装 / 不是图片）退回原图
    if (width && !frame && bucketOf(width) && IMAGE_THUMB_EXT.test(String(resourcePath))) {
      const wanted = []
      let source = null
      try {
        const original = await resolveAsset(item, resourcePath, { skipMaterialize: !item.packedView, wantedOut: wanted })
        const onDisk = await rpgResources(original, workDirOf(item), normalizeGalConfig(item.config).adapterOptions?.['rpgmaker-json'])
        const tallTop = await imageThumbs.tallTopOf(onDisk, bucketOf(width), normalizeGalConfig(item.config).coverCrop)   // 超长图取顶部一段（卡片居中裁会裁到中段）
        if (tallTop) return { file: tallTop, contentType: 'image/webp', cacheControl: 'public, max-age=604800, stale-while-revalidate=2592000' }
        source = await imageThumbs.fileSource(onDisk)
      } catch (error) {
        if (error?.statusCode && error.statusCode !== 404) throw error
        const work = workDirOf(item)
        const entry = await virtualEntry({ mediaDir: work, config: normalizeGalConfig(item.config), rels: wanted })
        if (entry) source = { id: `arc:${entry.key}`, read: entry.read }
      }
      const thumb = source ? await imageThumbs.thumbOf(source, width) : null
      if (thumb) return { file: thumb, contentType: 'image/webp', cacheControl: 'public, max-age=604800, stale-while-revalidate=2592000' }
    }
    const file = await djibrilResources(await resolveAsset(item, resourcePath),item.adapters.includes('djibril-json'))
    if (frame) {
      if (!isVideoPath(file)) throw Object.assign(new Error('不是视频文件'), { statusCode: 415 })
      return { file: await frames.frameOf(file, normalizeGalConfig(item.config).thumbFrame), contentType: 'image/jpeg', cacheControl: 'public, max-age=604800, stale-while-revalidate=2592000' }
    }
    // 给文件、不读进内存：服务端用 sendCachedFile 流式发（带 ETag / 304 和 Range / 206——音频 / 视频靠 Range 边下边播；
    // 以前整个读进内存、回 200 不带 Accept-Ranges，Chrome 对「预加载取一半就取消」的音频会缓存成残缺的，之后语音放到一半就当播完）
    return { file, contentType: contentTypeOf(file), cacheControl: 'public, max-age=3600' }
  }

  // 渲染缩略图（浏览器离屏渲染的一帧 JPEG）：按 key 存在 cache/gal-render-thumbs。GET 命中返回图、没有 404（前端据此决定要不要渲染）；PUT 存图（只收 JPEG、≤ 600KB、key 必须是 40 位十六进制）
  const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode })
  const renderDir = path.join(dataDir, 'cache', 'gal-render-thumbs')
  const renderFile = (key) => {
    if (!/^[0-9a-f]{40}$/.test(String(key))) throw bad('key 不合法', 400)
    return path.join(renderDir, key.slice(0, 2), `${key}.jpg`)
  }
  async function getRenderThumb(itemId, key) {
    await readItem(itemId)
    const file = renderFile(key)
    try { if ((await stat(file)).size > 0) return { file, contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' } } catch { /* 没有 */ }
    throw bad('还没有渲染缩略图', 404)
  }
  async function putRenderThumb(itemId, key, buffer) {
    await readItem(itemId)
    const file = renderFile(key)
    if (!Buffer.isBuffer(buffer) || buffer.length < 200 || buffer.length > 600 * 1024) throw bad('图片大小不合格（200B ~ 600KB）', 413)
    if (!(buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)) throw bad('只收 JPEG', 415)
    await mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}-${Date.now()}.tmp`
    try { await writeFile(tmp, buffer); await rename(tmp, file) } finally { await rm(tmp, { force: true }).catch(() => {}) }   // 同一个 key 两个页面同时传：后到的覆盖，内容等价
    return { ok: true }
  }

  // 封面 = exe:<相对媒体目录的 exe 路径>：从 exe 的资源里取最大的图标（PNG），缓存在 <DATA_DIR>/cache/gal-exe-icons/<sha1(路径 / 大小 / 修改时间)>.png；取不出来 / 不是 exe → 404
  async function exeIconFile(item, coverPath) {
    const rel = String(coverPath).slice(4)
    if (!/\.exe$/i.test(rel)) throw Object.assign(new Error('不是 exe'), { statusCode: 404 })
    const exe = await resolveOnDisk({ work: path.resolve(item.source.path), rootRels: [''], variants: [rel], cfg: null, caseInsensitiveFallback: true })
    if (!exe) throw Object.assign(new Error('exe 不存在'), { statusCode: 404 })
    const info = await stat(exe)
    const key = createHash('sha1').update(JSON.stringify([exe, info.size, Math.round(info.mtimeMs), 'v1'])).digest('hex')
    const file = path.join(dataDir, 'cache', 'gal-exe-icons', `${key}.png`)
    if (await stat(file).then((st) => st.size > 0, () => false)) return file
    const png = await extractExeIcon(exe)
    if (!png) throw Object.assign(new Error('exe 里没有可用的图标'), { statusCode: 404 })
    await mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}-${Date.now()}.tmp`
    try { await writeFile(tmp, png); await rename(tmp, file) } finally { await rm(tmp, { force: true }).catch(() => {}) }
    return file
  }
  async function coverFileOf(item) {
    // vndb-v1 下载的 VNDB 封面：<vndbDumpDir>/covers/cv123.jpg
    const vndbCover = /^vndb:(cv\d+)$/.exec(String(item.coverPath))
    if (vndbCover) {
      const file = path.join(getConfig().vndbDumpDir || path.join(dataDir, 'cache', 'vndb'), 'covers', `${vndbCover[1]}.jpg`)
      if (!(await stat(file).catch(() => null))) throw Error('VNDB 封面缓存不存在（重跑 vndb-v1 会重新下载）')
      return file
    }
    // rj-dlsite-v1 下载的 DLsite 封面：<DATA_DIR>/cache/external-covers/dlsite/RJ….<扩展名>
    const dlsiteCover = /^dlsite:((?:RJ|VJ|BJ|EJ)\d{6,8})$/.exec(String(item.coverPath))
    if (dlsiteCover) {
      const dir = path.join(dataDir, 'cache', 'external-covers', 'dlsite')
      for (const ext of ['jpg', 'jpeg', 'png', 'webp', 'gif']) {
        const file = path.join(dir, `${dlsiteCover[1]}.${ext}`)
        if (await stat(file).catch(() => null)) return file
      }
      throw Error('DLsite 封面缓存不存在（重跑 rj-dlsite-v1 会重新下载）')
    }
    if(String(item.coverPath).startsWith('exe:')) return exeIconFile(item,item.coverPath)
    if(!String(item.coverPath).startsWith('icon:')) return resolveAsset(item,item.coverPath,{allowMedia:true})
    const rel=item.coverPath.slice(5)
    if(!rel||rel.split(/[\\/]/).some(p=>!p||p==='..'||p==='.'))throw Error('图标路径无效')
    const file=await resolveOnDisk({work:path.resolve(item.source.path),rootRels:[''],variants:[rel],cfg:null,caseInsensitiveFallback:true})
    if(!file)throw Error('图标不存在')
    if(!/\.ico$/i.test(file))return file
    const info=await stat(file);if(info.size>16*1024*1024)throw Error('图标超过大小上限')
    const key=createHash('sha1').update(JSON.stringify([file,info.size,info.mtimeMs])).digest('hex'),target=path.join(dataDir,'cache','gal-exe-icons',key+'.png')
    if(await stat(target).catch(()=>null))return target
    const png=decodeIco(await readFile(file));if(!png)throw Error('图标格式不支持')
    await mkdir(path.dirname(target),{recursive:true});const tmp=target+'.'+process.pid+'-'+Date.now()+'.part';await writeFile(tmp,png);await rename(tmp,target);return target
  }

  async function getThumbnail(itemId) {
    const item = await readItem(itemId)
    if (!item.coverPath) throw Object.assign(new Error('缩略图不存在'), { statusCode: 404 })
    try {
      const file = await coverFileOf(item)
      return { body: await readFile(file), contentType: contentTypeOf(file) }
    } catch {
      throw Object.assign(new Error('缩略图不存在'), { statusCode: 404 })
    }
  }

  async function getThumbnailFile(itemId) {
    const item = await readItem(itemId)
    if (!item.coverPath) throw Object.assign(new Error('缩略图不存在'), { statusCode: 404 })
    try {
      const file = await coverFileOf(item)
      // 超长图（整本说明书拼成一张的 Manual.jpg 之类）：卡片居中裁会裁到正文里，取顶部一段缩小当封面；普通图原样
      const top = IMAGE_THUMB_EXT.test(file) ? await imageThumbs.tallTopOf(file, 960, normalizeGalConfig(item.config).coverCrop) : null
      if (top) return { file: top, contentType: 'image/webp', cacheControl: 'public, max-age=0, must-revalidate' }
      return { file, contentType: contentTypeOf(file), cacheControl: 'public, max-age=0, must-revalidate' }
    } catch {
      throw Object.assign(new Error('缩略图不存在'), { statusCode: 404 })
    }
  }

  // 容器（hybrid）里这个资源的原始大小；磁盘上本来就有的文件 / 不在容器里 = null
  async function storedSizeOf(item, rel) {
    const wanted = []
    try { const file = await resolveAsset(item, rel, { skipMaterialize: true, wantedOut: wanted }); return item.packedView?.index.files.get(path.relative(item.packedView.root, file).split(path.sep).join('/').toLowerCase())?.size ?? null } catch { /* 磁盘上没有：看容器 */ }
    if (!wanted.length) return null
    const entry = await virtualEntry({ mediaDir: workDirOf(item), config: normalizeGalConfig(item.config), rels: wanted })
    return entry?.size ?? null
  }

  function providerOf(item) {
    return createBrowseProvider({
      mediaDir: workDirOf(item),
      sourceFiles: item.packedView?.files || [],
      assetDir: item.packedView?.source || workDirOf(item),
      config: item.config,
      adapters: item.adapters,
      isEncodedAsset: file => Boolean(item.config?.adapterOptions?.['rpgmaker-json']) && isRpgMakerEncryptedFile(file),
      resolveAsset: (rel) => resolveExists(item, rel),
      warmAsset: (rel) => resolveAsset(item, rel),   // 预热：取场景时后台把要用的图取出来 / 解码进缓存
      storedSize: (rel) => storedSizeOf(item, rel),   // 诊断用：容器里这张图转格式之前的大小
      extraWarnings: [...(item.configWarnings || []), ...(item.adapterWarnings || [])],
    })
  }

  // ---------- 诊断中心（见 gal/diagnostics.mjs）：列出来不计算；run 才算 ----------
  async function listDiagnostics(itemId, { scope = 'card' } = {}) {
    await readItem(itemId)
    return { diagnostics: listDiagnosticDefs(scope) }
  }
  // body：{ node?: { type, id }（card 范围要带，就是卡片的 item.type / item.id）, params?: {...} }
  async function runDiagnostic(itemId, diagId, body = {}) {
    const def = findDiagnostic(diagId)
    if (!def) throw Object.assign(new Error('没有这个诊断'), { statusCode: 404 })
    const item = await readItem(itemId)
    const card = body?.node && typeof body.node === 'object' ? { type: String(body.node.type || ''), id: String(body.node.id || '') } : null
    if (def.scope === 'card' && !card?.id) throw Object.assign(new Error('这个诊断要指定卡片（node）'), { statusCode: 400 })
    const config = normalizeGalConfig(item.config)
    const params = normalizeParams(def, body?.params)
    const started = Date.now()
    const result = await def.run({ item, card, config, provider: providerOf(item), dataDir, extraWarnings: [...(item.configWarnings || []), ...(item.adapterWarnings || [])] }, params)
    return { id: def.id, title: def.title, params, tookMs: Date.now() - started, ...result, text: diagnosticText(def.title, result) }
  }

  async function browseRequest(item, unitId, opts = {}) {
    const config=normalizeGalConfig(item.config),mediaDir=workDirOf(item)
    const id=createHash('sha256').update(JSON.stringify([await galBrowseRevision(),item.itemId,mediaDir,config,item.adapters,item.title,item.configWarnings,item.adapterWarnings])).digest('hex')
    const key=createHash('sha256').update(JSON.stringify([id,opts])).digest('hex')
    return {id,key,persist:!opts.sectionId,build:()=>buildReaderContent(item,unitId,opts),
      signature:()=>browseSourceSignature(mediaDir,config,(item.adapters||[]).map(id=>{try{return galAdapter(id)}catch{return{}}})),
      invalidate:()=>invalidateBrowseCaches(mediaDir,{preserveContexts:true})}
  }
  async function cacheStatus(itemId) {
    const item=await readItem(itemId),request=await browseRequest(item,GAL_MAIN_UNIT,{})
    return browseCache.status(request.id)
  }
  // Refresh joins the serial queue; old pages remain usable until replacement.
  async function refreshIndex(itemId, opts = {}) {
    const item=await readItem(itemId),request=await browseRequest(item,GAL_MAIN_UNIT,readerOptions(opts))
    return browseCache.refresh(request)
  }
  const readerOptions=({sectionId='',showMosaic,viewRules=null}={})=>({sectionId,...(showMosaic===undefined?{}:{showMosaic}),viewRules})
  async function getSceneFavorites(itemId) {
    await readItem(itemId)
    const data = await sceneFavorites.read(itemId)
    return { nodes: data.items.map(card => card.node), count: data.items.length }
  }
  async function saveSceneFavorites(itemId, patch) {
    await readItem(itemId)
    return sceneFavorites.update(itemId, patch)
  }
  async function getReaderContent(itemId,unitId,opts={}) {
    const item=await readItem(itemId)
    if(unitId&&unitId!==GAL_MAIN_UNIT)throw Error(`Unit not found: ${unitId}`)
    opts=readerOptions(opts)
    const saved = await sceneFavorites.read(itemId)
    const favorites = { nodes: saved.items.map(card => card.node), count: saved.items.length }
    const {mediaUnits,...publicItem}=item
    if (opts.sectionId === FAVORITES_NODE || opts.sectionId.startsWith(FAVORITES_NODE + '|') || opts.sectionId.startsWith(FAVORITES_NODE + '#')) {
      const config = normalizeGalConfig(item.config), node = { ...favoritesNode(saved,opts.sectionId), thumbMode: config.thumbMode, thumbCover: config.thumbCover, thumbHover: config.thumbHover, player: config.player }
      return { type:'gal', item:publicItem, unit:mediaUnits[0], sections:[], section:{sectionId:node.id,title:node.title,index:0}, navigation:{prev:null,next:null}, sectionNavigation:{prev:null,next:null}, node, scene:null, resourceBase:resourceBase(itemId), favorites }
    }
    if(/(^|\|)s:/.test(opts.sectionId)||opts.sectionId.startsWith('x:'))return {...await buildReaderContent(item,unitId,opts), favorites}
    const result=await browseCache.get(await browseRequest(item,unitId,opts))
    return {...result.value,item:publicItem,unit:item.mediaUnits[0],cache:result.cache,favorites}
  }

  // ---------- 阅读 ----------

  // sectionId = 浏览节点 id（见 gal/browse.mjs）：空 = 首页；播放页节点带规范场景，其余节点只有选项列表
  async function buildReaderContent(item, unitId, { sectionId = '', showMosaic, viewRules = null } = {}) {
    if (unitId && unitId !== GAL_MAIN_UNIT) throw new Error(`Unit not found: ${unitId}`)
    const unit = item.mediaUnits[0]
    const { node, scene = null, sectionNavigation = { prev: null, next: null } } = await providerOf(item).getNode(sectionId, { ...(showMosaic === undefined ? {} : { showMosaic }), ...(viewRules ? { viewRules } : {}) })
    const { mediaUnits, ...publicItem } = item
    const resourceVersion=item.config?.containers?.format==='unity-native'?(await virtualIndex({mediaDir:workDirOf(item),config:normalizeGalConfig(item.config)}))?.sig||'':item.config?.containers?.format==='silky'?SILKY_RESOURCE_VERSION:''
    return {
      type: 'gal',
      item: publicItem,
      unit,
      sections: [],
      section: { sectionId: node.id, title: node.title, index: 0 },
      navigation: { prev: null, next: null },
      sectionNavigation,
      node,
      scene,
      resourceBase: resourceBase(item.itemId),
      ...(resourceVersion ? { resourceVersion } : {}),
    }
  }

  // ---------- 随机语音 ----------
  // params：{ node, include, exclude, target, bgvoice, tries }（见 gal/browse.mjs 的 randomVoice）；结果里的 src 已是可直接播的资源地址
  async function getRandomVoice(itemId, params = {}) {
    const item = await readItem(itemId)
    return providerOf(item).randomVoice({ ...params, resourceBase: resourceBase(itemId) })
  }

  // ---------- 导入（只建元数据） ----------

  // 一个目录 = 一个媒体：只记路径、adapters、标题，不扫描、不探测——配置按标准结构取默认，结构不对的由 gal-layout 脚本调。
  // 重复导入 = 原地更新（config、标签、标题都保留）。dryRun 只检查不写。返回 { items, report }
  async function importFromSource({ sourcePath = '', tags = [], options: override = {}, onProgress = null } = {}) {
    const opts = options(override)
    const dir = path.resolve(String(sourcePath || '').trim() || rootDir(opts.rootDir))
    let real
    try {
      real = await realpath(dir)
      if (!(await stat(real)).isDirectory()) throw new Error('not a directory')
    } catch {
      throw new Error(`Gal 目录不存在或不可读：${dir}`)
    }
    const report = { root: dir, dryRun: opts.dryRun, scanned: 1, imported: 0, updated: 0, warnings: [], errors: [] }
    const itemId = sha1(`gal:${real.normalize('NFC')}`)
    const existing = (await itemExists(itemId)) ? await readItem(itemId) : null
    const now = new Date().toISOString()
    const importApplied = opts.config ? applyGalConfigPatchWithWarnings(existing?.config || {}, opts.config) : null
    const item = normalizeItem({
      ...(existing || {}),
      itemId,
      title: String(importApplied?.config?.game?.title || existing?.config?.game?.title || existing?.title || path.basename(real).normalize('NFC')),
      tags: [...new Set([...(existing?.tags || []), ...parseTags(tags)])],
      sourceProfile: GAL_PROFILE,
      adapters: opts.adapters,
      source: { path: real },
      config: importApplied ? importApplied.config : existing?.config || {},
      ...(importApplied?.warnings.length ? { configWarnings: cleanWarnings(importApplied.warnings).slice(0, 20) } : {}),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    })
    // 只做一次很轻的检查：脚本根在不在——不在也照样建，报告里提示，由元数据脚本去调。
    // 只有「靠默认脚本根（UViewer 的 resources/download/adv/text）」时才有意义：config 里还没写 scriptRoots、用的是 UViewer 适配器、
    // 也没声明成别的游戏。别的游戏（tenkeiprdx / monmusu…）的目录结构本来就不是这个，它们的脚本根由 gal-layout 脚本写，
    // 在这里提示「没有按标准结构放」只会误导（实际导入完脚本一跑就对了）。
    const cfg = normalizeGalConfig(item.config)
    const explicitRoots = item.config.scriptRoots !== undefined   // 脚本 / 用户写过脚本根：它不存在就是真问题
    const relyOnDefaultRoot = !explicitRoots && item.adapters.includes('uviewer-csv') && (!cfg.game || cfg.game.id === 'uviewer' || cfg.game.id === 'deepone')
    if (explicitRoots || relyOnDefaultRoot) {
      const firstRoot = cfg.scriptRoots[0]
      try {
        if (!(await stat(path.join(real, ...(firstRoot.dir ? firstRoot.dir.split('/') : [])))).isDirectory()) throw new Error('x')
      } catch {
        report.warnings.push(`脚本根「${firstRoot.dir || '.'}」不存在：这个目录没有按标准结构放，需要运行元数据脚本 gal-layout（或手动改 config）来调整`)
      }
    }
    if (existing) report.updated = 1
    else report.imported = 1
    if (!opts.dryRun) await writeItem(item)
    onProgress?.({ done: 1, total: 1 })
    return { items: opts.dryRun ? [] : [item], report }
  }

  // ---------- 标签 / 进度 ----------

  const updateItemTags = (itemId, tags = []) => updateItem(itemId, (item) => ({ ...item, tags: parseTags(tags), updatedAt: new Date().toISOString() }))
  async function updateUnitTags(itemId, unitId, tags = []) {
    const next = await updateItem(itemId, (item) => ({
      ...item,
      mediaUnits: item.mediaUnits.map((unit) => (unit.unitId === unitId ? { ...unit, tags: parseTags(tags) } : unit)),
      updatedAt: new Date().toISOString(),
    }))
    const unit = next.mediaUnits.find((entry) => entry.unitId === unitId)
    if (!unit) throw new Error(`Unit not found: ${unitId}`)
    return unit
  }
  // 容器（config.containers，如 WillPlus .arc）：gal-layout 把 config 写好之后马上在后台展开（大 arc 要几分钟，别等到第一次打开列表才开始；和浏览共用同一次展开——单飞）。
  // 失败不抛：浏览时会再试一次，错误在列表页的渲染诊断里
  const warmContainers = (item) => {
    try {
      const config = normalizeGalConfig(item.config)
      if (config.containers.enabled) ensureContainers({ mediaDir: workDirOf(item), config }).catch(() => {})
    } catch { /* 目录没了 / 配置坏了：浏览时会报 */ }
  }
  const patchItemMetadata = async (itemId, patch = {}) => {
    const next = await patchItemMetadataNow(itemId, patch)
    if (patch.gal?.config !== undefined) warmContainers(next)
    return next
  }
  const patchItemMetadataNow = (itemId, patch = {}) => updateItem(itemId, (item) => {
    const next = { ...item }
    if (patch.workKey !== undefined) next.workKey = String(patch.workKey || '')
    if (patch.title !== undefined && String(patch.title || '').trim()) next.title = String(patch.title).trim()
    const published = Date.parse(String(patch.publishedAt || ''))
    if (Number.isFinite(published)) next.publishedAt = new Date(published).toISOString()
    // DLsite 信息：按字段合并（只写了部分字段时不冲掉别的），和媒体条目的 mergeItemPatch 一样
    if (patch.dlsite && typeof patch.dlsite === 'object' && !Array.isArray(patch.dlsite)) {
      const current = normalizeGalDlsite(item.dlsite) || {}
      const merged = { ...current }
      for (const key of GAL_DLSITE_KEYS) if (patch.dlsite[key] !== undefined) merged[key] = String(patch.dlsite[key] || '')
      if (patch.dlsite.translation && typeof patch.dlsite.translation === 'object') {
        merged.translation = { ...(current.translation || {}) }
        for (const key of GAL_DLSITE_TRANSLATION_KEYS) if (patch.dlsite.translation[key] !== undefined) merged.translation[key] = String(patch.dlsite.translation[key] || '')
      }
      next.dlsite = normalizeGalDlsite(merged)
      if (next.dlsite?.productId && !next.productId) next.productId = next.dlsite.productId
    }
    // gal.config：tag 脚本（gal-layout）写的配置补丁。默认合并（补丁里写了的字段替换原来的，值为 null = 删掉回默认），replace = 整体替换
    if (patch.gal && typeof patch.gal === 'object' && !Array.isArray(patch.gal) && patch.gal.config !== undefined) {
      const applied = applyGalConfigPatchWithWarnings(item.config, patch.gal.config, { replace: patch.gal.replace === true })
      next.config = applied.config
      // 这次补丁里被丢掉 / 夹住的内容记在条目上（替换上一次的），列表页的渲染诊断里能看到
      if (applied.warnings.length) next.configWarnings = cleanWarnings(applied.warnings).slice(0, 20)
      else delete next.configWarnings
    }
    return { ...next, updatedAt: new Date().toISOString() }
  })
  const patchUnitMetadata = async (itemId, unitId) => (await readItem(itemId)).mediaUnits.find((unit) => unit.unitId === unitId)

  const clamp = (value) => Math.max(0, Math.min(1, Number.isFinite(Number(value)) ? Number(value) : 0))
  const MAX_NODE_PROGRESS = 3000
  // 选项的选择：{ '步序号:指令序号': 选了第几个 }。只收格式对的、数量有上限，不信任页面传来的任意内容
  const cleanChoices = (value) => {
    const out = {}
    if (!value || typeof value !== 'object') return out
    for (const [id, picked] of Object.entries(value).slice(0, 200)) {
      const n = Math.floor(Number(picked))
      if (/^\d{1,6}:\d{1,6}$/.test(id) && Number.isFinite(n) && n >= 1 && n <= 99) out[id] = n
    }
    return out
  }
  const normalizeProgress = (value, itemId) => ({
    itemId,
    lastUnitId: String(value?.lastUnitId || ''),
    lastSectionId: String(value?.lastSectionId || ''),
    lastScrollRatio: clamp(value?.lastScrollRatio || 0),
    readUnits: value?.readUnits && typeof value.readUnits === 'object' ? value.readUnits : {},
    // 每个脚本（播放页节点）各自的进度：重新进某个脚本接着看，列表里也能标已读
    nodes: value?.nodes && typeof value.nodes === 'object' ? value.nodes : {},
    updatedAt: String(value?.updatedAt || ''),
  })
  async function getProgress(itemId) {
    try {
      return normalizeProgress(JSON.parse(await readFile(progressPath(itemId), 'utf8')), itemId)
    } catch {
      return normalizeProgress(null, itemId)
    }
  }
  // 只有播放页（s:…）算进度；在首页/分类里逛不改「上次看到哪」，不然「继续」会落到一个列表页上
  async function saveProgress(itemId, patch = {}) {
    const current = await getProgress(itemId)
    const now = new Date().toISOString()
    const unitId = String(patch.unitId || patch.lastUnitId || '').trim()
    const sectionId = String(patch.sectionId || '')
    if (unitId && sectionId.startsWith('s:')) {
      const ratio = clamp(patch.scrollRatio ?? patch.lastScrollRatio ?? current.lastScrollRatio)
      current.lastUnitId = unitId
      current.lastSectionId = sectionId
      current.lastScrollRatio = ratio
      const entry = current.readUnits[unitId] || {}
      current.readUnits[unitId] = { ...entry, unitId, title: String(patch.title || entry.title || unitId), enteredAt: entry.enteredAt || now, updatedAt: now }
      const choices = patch.choices !== undefined ? cleanChoices(patch.choices) : current.nodes[sectionId]?.choices || {}
      current.nodes[sectionId] = { ratio, title: String(patch.sectionTitle || current.nodes[sectionId]?.title || ''), updatedAt: now, ...(Object.keys(choices).length ? { choices } : {}), ...(ratio >= 0.98 ? { completedAt: current.nodes[sectionId]?.completedAt || now } : {}) }
      const keys = Object.keys(current.nodes)
      if (keys.length > MAX_NODE_PROGRESS) {
        for (const key of keys.sort((a, b) => String(current.nodes[a].updatedAt).localeCompare(String(current.nodes[b].updatedAt))).slice(0, keys.length - MAX_NODE_PROGRESS)) delete current.nodes[key]
      }
    } else if (unitId && !current.lastUnitId) {
      current.lastUnitId = unitId
    }
    current.updatedAt = now
    await writeJsonAtomic(progressPath(itemId), current)
    return current
  }

  return {
    type,
    label: 'Gal',
    scanItems,
    getItem,
    listUnits,
    getReaderContent,
    getSceneFavorites,
    saveSceneFavorites,
    refreshIndex,
    cacheStatus,
    listDiagnostics,
    runDiagnostic,
    getRandomVoice,
    getResource,
    getRenderThumb,
    putRenderThumb,
    getThumbnail,
    getThumbnailFile,
    getProgress,
    saveProgress,
    updateItemTags,
    updateUnitTags,
    patchItemMetadata,
    patchUnitMetadata,
    // 上传没有意义（作品是整个目录）；这里的「导入」就是扫根目录建元数据，同步完成
    // 配置是对象 = 导入一个游戏（和以前一样，出错直接报错）；
    // 是数组 = 一次导入多个游戏，逐项导入、互不影响：某一项出错记进报告，其余照常。
    // 请求里没带配置时用已保存的（保存的也可以是数组）
    importItem: async ({ fields = {} }) => {
      let override
      try { override = fields.profileOptions ? JSON.parse(String(fields.profileOptions)) : getConfig().mediaImportProfiles?.[GAL_PROFILE] || {} } catch { throw new Error('导入方案配置不是合法的 JSON') }
      const sourcePath = String(fields.sourcePath || fields.path || '').trim()
      const tags = parseTags(fields.tags || '')
      if (!Array.isArray(override)) {
        const { items, report } = await importFromSource({ sourcePath, tags, options: override })
        return { items, report, actionIdsByItem: Object.fromEntries(items.map((item) => [item.itemId, options(override).defaultMetadataActions])) }
      }
      if (!override.length) throw new Error('导入方案配置是空数组：至少写一个游戏')
      const bad = override.findIndex((entry) => !entry || typeof entry !== 'object' || Array.isArray(entry))
      if (bad >= 0) throw new Error(`导入方案配置第 ${bad + 1} 项不是对象`)
      const items = []
      const actionIdsByItem = {}
      const report = { imported: 0, updated: 0, warnings: [], errors: [], entries: [] }
      for (const [index, entry] of override.entries()) {
        const label = `第 ${index + 1} 项（${entry.rootDir || '默认目录'}）`
        try {
          // 数组模式下来源目录只看每一项自己的 rootDir（页面上的「来源路径」对多个游戏没有意义）
          const result = await importFromSource({ tags, options: entry })
          items.push(...result.items)
          for (const item of result.items) actionIdsByItem[item.itemId] = options(entry).defaultMetadataActions
          report.imported += result.report.imported
          report.updated += result.report.updated
          report.warnings.push(...result.report.warnings.map((warning) => `${label}：${warning}`))
          report.entries.push({ index: index + 1, ...result.report })
        } catch (error) {
          report.errors.push({ dir: label, error: error.message })
          report.entries.push({ index: index + 1, root: entry.rootDir || '', error: error.message })
        }
      }
      return { items, report, actionIdsByItem }
    },
    importFromSource,
    internals: { normalizeItem, writeItem, readItem, updateItem, resolveAsset, rootDir, metaPath, coverUrl, providerOf },
  }
}
