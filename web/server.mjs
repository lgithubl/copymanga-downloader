import { clampThreadPoolSize, THREAD_POOL_DEFAULT } from './threadpool.mjs'   // 必须是第一个 import：它在线程池第一次被用到之前设好大小
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { open, readFile, readdir, stat, writeFile, mkdir, rename, rm, mkdtemp } from 'node:fs/promises'
import { createReadStream, createWriteStream } from 'node:fs'
import readline from 'node:readline'
import { execFile } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Buffer } from 'node:buffer'
import { brotliCompress, constants as zlibConstants, gunzipSync, gzip } from 'node:zlib'
import { promisify } from 'node:util'
import { registerLibraryHandler, libraryHandler, libraryTypes, scanLibraryItems } from './library/registry.mjs'
import { createEpubHandler } from './library/types/epub.mjs'
import { createStreamMediaHandler } from './library/types/stream-media.mjs'
import { ARCHIVE_PROFILE, ARCHIVE_TYPE, createArchiveGalleryHandler, LRR_INIT_PROFILE } from './library/types/archive-gallery.mjs'
import { createGalHandler, GAL_DEFAULT_OPTIONS, GAL_PROFILE, GAL_SUPERSEDED_ACTION_SETS, GAL_TYPE, galProfileEntries, normalizeGalOptions } from './library/types/gal.mjs'
import { runLrrMigration } from './library/archive-migration.mjs'
import { hasGeneratedPreview } from './library/index-flags.mjs'
import { bulkSetItemTags, initTagStore, listTags, normalizeTagName, parseTags, setItemTags, setUnitTags, syncItemTagIndex } from './library/tag-store.mjs'
import { callGsvTtsBatched } from './library/epub-tts.mjs'
import { padWavSilence } from './library/wav-pad.mjs'
import { createVndbIndexReader, readVndbDumpStatus } from './library/vndb-dump.mjs'
import { fork } from 'node:child_process'
import { allTagMaps, compileTagMap, deepMerge, mapTagGroups, mapTags, optionsFingerprint, resolveScriptOptions, scriptAppliesToType } from './library/script-options.mjs'
import { createGalTranslator } from './library/gal-translate.mjs'
import { cleanGalTtsRules, createGalTts } from './library/gal-tts.mjs'
import { annotateEpubSentences } from './library/epub-tts-sentences.mjs'
import { parseReplacements, toSpokenText } from './library/epub-tts-text.mjs'
import { cleanTtsRules, parseTtsRules, ttsParamsFor, ttsVoiceKey } from './library/epub-tts-flags.mjs'
import { INDEX_POS, TagIndex, linearTagMatch, parseTagQuery } from './library/tag-search.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const STATIC_DIR = path.join(__dirname, 'static')
const DATA_DIR = process.env.DATA_DIR || '/data'
const DOWNLOAD_DIR = process.env.DOWNLOAD_DIR || path.join(DATA_DIR, 'downloads')
const PREVIEW_CACHE_DIR = path.join(DATA_DIR, 'cache', 'preview')
const READING_PROGRESS_DIR = path.join(DATA_DIR, 'cache', 'reading-progress')
const INVENTORY_INDEX_DIR = path.join(DATA_DIR, 'cache', 'inventory-index')
const LIBRARY_HISTORY_DIR = path.join(DATA_DIR, 'cache', 'library', 'history')
const LIBRARY_HISTORY_INDEX = path.join(LIBRARY_HISTORY_DIR, 'index.json')
const LIBRARY_INDEX_DIR = path.join(DATA_DIR, 'cache', 'library-index')
const LIBRARY_INDEX_BASE = path.join(LIBRARY_INDEX_DIR, 'media-items')
const TAG_SCRIPTS_DIR = process.env.TAG_SCRIPTS_DIR || path.join(DATA_DIR, 'tag-scripts')
const TAG_SCRIPT_RUN_DIR = path.join(DATA_DIR, 'cache', 'library', 'tag-runs')
const TAG_OVERRIDE_DIR = path.join(DATA_DIR, 'cache', 'library', 'tag-overrides')
const TAG_SCRIPT_CONFIG_DIR = path.join(DATA_DIR, 'cache', 'library', 'tag-script-config')
const EPUB_TTS_CACHE_DIR = path.join(DATA_DIR, 'cache', 'epub-tts')
// 朗读句尾补的静音时长。2 倍速下约 150ms 的实际停顿，足够盖住变速算法吃掉的那截，又不显拖沓
const EPUB_TTS_TAIL_PAD_MS = 300
const EPUB_TTS_TAIL_PAD_MAX_MS = 2000
const GAL_TRANSLATE_CACHE_DIR = path.join(DATA_DIR, 'cache', 'gal-translate')
const GAL_TTS_CACHE_DIR = path.join(DATA_DIR, 'cache', 'gal-tts')
const DEFAULT_API_DOMAIN = process.env.COPYMANGA_API_DOMAIN || 'api.copy202601.com'
const CONFIG_PATH = path.join(DATA_DIR, 'config.json')
const HOST = process.env.HOST || '0.0.0.0'
const PORT = Number(process.env.PORT || 8080)

const jobs = new Map()
const jobQueue = []
const runningJobIds = new Set()
const jobBatches = new Map()
const fileLocks = new Map()
const chapterLocks = new Map()
const imageCheckJobs = new Map()
const imageCheckQueue = []
const runningImageCheckIds = new Set()
let jobQueueTimer = null
let imageCheckQueueTimer = null
let hasIdentifyCache = null
const inventoryUpdates = new Map()
const sseClients = new Set()
const previewSessions = new Map()
const libraryHistoryCache = new Map()
const libraryHistoryDirty = new Set()
const libraryHistoryTimers = new Map()
let libraryHistoryIndex = null
let libraryHistoryVersion = 0         // 历史每变一次 +1（给列表响应的 ETag 用）
let libraryHistoryMapCache = null     // type+itemId → 记录，随 libraryHistoryIndex 失效
let libraryHistoryIndexTimer = null
const SUBTITLE_PRESENT_TAG = normalizeTagName('字幕v1: 有')
const SERIES_TAG_PREFIX = normalizeTagName('系列:')
// 带冒号，所以「系列priority:」不会被 SERIES_TAG_PREFIX 当成系列值吞掉。
const SERIES_PRIORITY_TAG_PREFIX = normalizeTagName('系列priority:')
// 默认脚本列表里自带 builtin-thumbnails 的导入方案，导入后不再自动排一次缩略图
const SELF_THUMBNAIL_IMPORT_PROFILES = new Set(['rj-media', 'monthly-ani'])
const libraryIndexState = {
  items: [],
  seriesMap: new Map(),
  // 合并候选分组（workKey 相同且 >=2 的），和 seriesMap 一样随索引重建
  workGroups: [],
  builtAt: '',
  loadedFrom: '',
  status: 'missing',
  dirty: true,
  error: '',
  buildId: 0,
  sourceCount: 0,
  itemCount: 0,
}
// 排序结果缓存：每次请求都对全量条目排序，50 万条时太慢。按排序方式缓存全量有序数组，索引一换就清空。
const libraryIndexSortedCache = new Map()
const libraryIndexRankCache = new Map()   // 排序方式 → 位置到名次的 Uint32Array（标签倒排索引的结果按它排序）
let libraryIndexVersion = 0                // 条目数组每被换一次 +1（给列表响应的 ETag 用）
let libraryIndexRebuildPromise = null
let libraryIndexRebuildRequested = false
let tagScriptsCache = null
const tagJobs = new Map()
const tagQueue = []
const runningTagJobIds = new Set()
let tagWorkerTimer = null
let config = defaultConfig()
const galTranslator = createGalTranslator({ getConfig: () => config, cacheDir: GAL_TRANSLATE_CACHE_DIR })
const galTts = createGalTts({ getConfig: () => config, cacheDir: GAL_TTS_CACHE_DIR, synth: callGsvTtsBatched, spoken: (text) => epubTtsSpoken(text) })
const execFileAsync = promisify(execFile)
const APP_COMIC_METADATA = '元数据.json'
const APP_CHAPTER_METADATA = '章节元数据.json'

const apiHeaders = {
  'User-Agent': 'COPY/3.0.0',
  Accept: 'application/json',
  version: '2025.08.15',
  platform: '1',
  webp: '1',
  region: '1',
}

function webHeaders(headers = {}) {
  return {
    'Permissions-Policy': 'clipboard-read=(self), clipboard-write=(self)',
    ...headers,
  }
}

// 客户端接受哪些压缩（Accept-Encoding）
function acceptedEncodings(req) {
  const header = String(req?.headers?.['accept-encoding'] || '')
  return { br: /(^|[,\s])br(;|,|$)/i.test(header), gzip: /(^|[,\s])gzip(;|,|$)/i.test(header) }
}

// 条件请求：If-None-Match 里有这个 ETag（可以是逗号分隔的多个，弱校验）就算命中
function etagMatches(req, etag) {
  if (!etag) return false
  const header = String(req?.headers?.['if-none-match'] || '')
  if (!header) return false
  const strip = (value) => value.trim().replace(/^W\//, '')
  return header.split(',').some((candidate) => candidate.trim() === '*' || strip(candidate) === strip(etag))
}

function sendNotModified(res, etag, extra = {}) {
  res.writeHead(304, webHeaders({ ETag: etag, 'Cache-Control': 'no-cache', ...extra }))
  res.end()
}

// JSON 响应：≥1KB 且客户端接受 gzip 时压缩（走 libuv 线程池，不占事件循环；一页 500 条 370KB 压成 ~26KB）。
// etag 给了就带上 ETag + Cache-Control: no-cache（浏览器每次带 If-None-Match 来校验，没变就 304，不用重新算也不用传）
function json(res, status, payload, { etag = '' } = {}) {
  const body = Buffer.from(JSON.stringify(payload))
  const headers = { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding' }
  if (etag) { headers.ETag = etag; headers['Cache-Control'] = 'no-cache' }
  if (body.length >= 1024 && acceptedEncodings(res.req).gzip) {
    gzip(body, { level: 4 }, (error, compressed) => {
      if (error || res.destroyed) {
        if (!res.destroyed) { res.writeHead(status, webHeaders({ ...headers, 'Content-Length': body.length })); res.end(body) }
        return
      }
      res.writeHead(status, webHeaders({ ...headers, 'Content-Encoding': 'gzip', 'Content-Length': compressed.length }))
      res.end(compressed)
    })
    return
  }
  res.writeHead(status, webHeaders({ ...headers, 'Content-Length': body.length }))
  res.end(body)
}

function text(res, status, body) {
  res.writeHead(status, webHeaders({
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  }))
  res.end(body)
}

function binary(res, status, body, contentType) {
  res.writeHead(status, webHeaders({
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'public, max-age=3600',
  }))
  res.end(body)
}

function streamFile(res, filePath, contentType) {
  const stream = createReadStream(filePath)
  // pipe 不转发错误，这是 Node 的经典坑：读流或 res 任意一端 emit error 而没有
  // 监听器，就是同步抛出 -> uncaughtException -> 整个进程死。而触发条件极普通：
  // 看视频中途关标签页（res EPIPE）、文件正在被替换（读流 ENOENT）。
  // 这里的 try/catch 兜不住——streamFile 是同步返回的，错误在它返回之后才发生。
  stream.on('error', (error) => {
    console.error(`[stream] 读取失败 ${filePath}: ${error.message}`)
    // 响应头早发出去了，改不了状态码，只能断连接让客户端知道这次传输不完整
    res.destroy()
  })
  // 客户端先走的情况：必须主动销毁读流，否则它会继续读、继续往已关闭的 res 写
  res.on('error', (error) => {
    console.error(`[stream] 响应中断 ${filePath}: ${error.message}`)
    stream.destroy()
  })
  res.on('close', () => stream.destroy())
  res.writeHead(200, webHeaders({
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=3600',
  }))
  stream.pipe(res)
}

// 带校验头的文件响应（缩略图用）：ETag（大小 + mtime）+ Last-Modified，If-None-Match / If-Modified-Since 命中就 304，
// 否则流式发送（不把整个文件先读进内存）。缓存一天，过期后先用旧的、后台悄悄校验（stale-while-revalidate），
// 封面被重新生成时靠 ETag 变化及时更新。文件不存在 → 404。
async function sendCachedFile(req, res, filePath, contentType, cacheControl = 'public, max-age=86400, stale-while-revalidate=604800') {
  let info
  try {
    info = await stat(filePath)
    if (!info.isFile()) throw new Error('not a file')
  } catch {
    // 抛出去：和别的 404 一样由路由统一回 JSON 错误并只打一行日志（不打堆栈）
    throw Object.assign(new Error('缩略图不存在'), { statusCode: 404 })
  }
  const etag = `W/"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`
  const modified = new Date(Math.floor(info.mtimeMs / 1000) * 1000).toUTCString()
  const cacheHeaders = { ETag: etag, 'Last-Modified': modified, 'Cache-Control': cacheControl }
  const since = Date.parse(String(req.headers['if-modified-since'] || ''))
  if (etagMatches(req, etag) || (!req.headers['if-none-match'] && Number.isFinite(since) && since >= Math.floor(info.mtimeMs / 1000) * 1000)) {
    res.writeHead(304, webHeaders(cacheHeaders))
    return res.end()
  }
  // Range：音频 / 视频靠它边下边播、拖进度条。没有 Range 支持时 Chrome 的媒体缓存会把「预加载取了一半就取消」的响应存成残缺的，
  // 之后同一个 URL 播到缓存的末尾就当成播完（语音放到一半「直接中断」）；所以带 Accept-Ranges，Range 请求回 206 + 精确的 Content-Range
  const range = parseByteRange(req.headers.range, info.size, req.headers['if-range'], etag, modified)
  if (range === 'unsatisfiable') {
    res.writeHead(416, webHeaders({ 'Content-Range': `bytes */${info.size}`, ...cacheHeaders }))
    return res.end()
  }
  const stream = createReadStream(filePath, range ? { start: range.start, end: range.end } : undefined)
  stream.on('error', (error) => {
    console.error(`[thumbnail] 读取失败 ${filePath}: ${error.message}`)
    res.destroy()
  })
  res.on('error', () => stream.destroy())
  res.on('close', () => stream.destroy())
  if (range) res.writeHead(206, webHeaders({ 'Content-Type': contentType, 'Content-Length': range.end - range.start + 1, 'Content-Range': `bytes ${range.start}-${range.end}/${info.size}`, 'Accept-Ranges': 'bytes', ...cacheHeaders }))
  else res.writeHead(200, webHeaders({ 'Content-Type': contentType, 'Content-Length': info.size, 'Accept-Ranges': 'bytes', ...cacheHeaders }))
  stream.pipe(res)
}

// 单段 Range（bytes=a-b / a- / -n）。没带 / 不认识 / If-Range 对不上 = null（整个文件）；越界 = 'unsatisfiable'（416）
function parseByteRange(header, size, ifRange = '', etag = '', modified = '') {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim())
  if (!m || (!m[1] && !m[2])) return null
  if (ifRange && ifRange !== etag && ifRange !== modified) return null
  let start
  let end
  if (!m[1]) { const n = Number(m[2]); if (!n) return 'unsatisfiable'; start = Math.max(0, size - n); end = size - 1 }
  else { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1 }
  if (!Number.isFinite(start) || start >= size || end < start) return 'unsatisfiable'
  return { start, end }
}

function cleanName(value) {
  return String(value || '')
    .replace(/[\\/]/g, ' ')
    .replace(/:/g, '：')
    .replace(/\*/g, '⭐')
    .replace(/\?/g, '？')
    .replace(/"/g, "'")
    .replace(/</g, '《')
    .replace(/>/g, '》')
    .replace(/\|/g, '丨')
    .trim() || 'unknown'
}

function safeSegment(value) {
  return cleanName(value).replace(/\.+/g, '.').slice(0, 180)
}

async function pathExists(filePath) {
  try {
    await stat(filePath)
    return true
  } catch {
    return false
  }
}

async function moveAside(sourcePath, reason = 'redownload') {
  if (!sourcePath || !(await pathExists(sourcePath))) return null
  const resolvedSource = path.resolve(sourcePath)
  const targetRoot = path.join('/tmp', `copymanga-${reason}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const targetPath = path.join(targetRoot, safeSegment(path.basename(resolvedSource)))
  await mkdir(targetRoot, { recursive: true })
  try {
    await rename(resolvedSource, targetPath)
  } catch (error) {
    if (error.code !== 'EXDEV') throw error
    await execFileAsync('mv', [resolvedSource, targetPath])
  }
  return targetPath
}

async function withLock(lockMap, key, work) {
  const previous = lockMap.get(key) || Promise.resolve()
  let release
  const tail = new Promise((resolve) => {
    release = resolve
  })
  const next = previous.catch(() => {}).then(() => tail)
  lockMap.set(key, next)
  await previous.catch(() => {})
  try {
    return await work()
  } finally {
    release()
    if (lockMap.get(key) === next) lockMap.delete(key)
  }
}

async function atomicWriteFile(filePath, body, { jobId = 'job' } = {}) {
  await mkdir(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.tmp-${safeSegment(jobId)}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  await writeFile(tmp, body)
  const info = await stat(tmp)
  if (!info.isFile() || info.size <= 0) throw new Error(`临时文件写入失败 ${path.basename(filePath)}`)
  await rename(tmp, filePath)
}

async function atomicWriteJson(filePath, payload, { jobId = 'job', verify, compact = false } = {}) {
  await withLock(fileLocks, path.resolve(filePath), async () => {
    // compact 用于超大 payload：缩进会多占约 15% 的字符串长度和峰值内存
    await atomicWriteFile(filePath, JSON.stringify(payload, null, compact ? 0 : 2), { jobId })
    const parsed = JSON.parse(await readFile(filePath, 'utf8'))
    if (verify) verify(parsed)
  })
}

async function atomicWriteJsonIfChanged(filePath, payload, { jobId = 'job', verify } = {}) {
  const nextBody = JSON.stringify(payload, null, 2)
  return await withLock(fileLocks, path.resolve(filePath), async () => {
    try {
      const currentBody = await readFile(filePath, 'utf8')
      if (currentBody === nextBody) {
        const parsed = JSON.parse(currentBody)
        if (verify) verify(parsed)
        return false
      }
    } catch {
      // Missing or unreadable metadata should be rewritten normally.
    }
    await atomicWriteFile(filePath, nextBody, { jobId })
    const parsed = JSON.parse(await readFile(filePath, 'utf8'))
    if (verify) verify(parsed)
    return true
  })
}

function defaultConfig() {
  return {
    token: '',
    downloadDir: DOWNLOAD_DIR,
    metadataDir: '',
    exportDir: path.join(DATA_DIR, 'exports'),
    mediaStreamApiBase: 'http://127.0.0.1:8080',
    mediaManagedBasePath: path.join(DATA_DIR, 'library', 'media'),
    mediaStreamBasePath: '/media',
    mediaImportSourceRoots: '/input',
    // TXT 按多少字切成一段（第 1 段、第 2 段…）。0 / 不配置 = 不切，一个文件一个 section。
    // 只影响之后导入/重新扫描的文本合集。
    textSectionChars: 0,
    // 媒体库卡片缩略图（浏览器端分批加载，见 web/static/app.js 的 ThumbLoader）：
    //   libraryThumbFirstBatch  页面列表一到就立刻请求的第一批数量（0 = 页面第一次可见才开始）
    //   libraryThumbBatch       之后每批的数量（滚动到附近 / 页面可见时才请求下一批）
    //   libraryThumbConcurrency 前台页面同时在飞的缩略图请求数；libraryThumbConcurrencyHidden 后台标签页的
    libraryThumbFirstBatch: 30,
    libraryThumbBatch: 60,
    libraryThumbConcurrency: 6,
    libraryThumbConcurrencyHidden: 2,
    // libuv 线程池大小（fs / zlib / crypto 的异步操作共用）。改了要重启服务才生效，见 web/threadpool.mjs。
    threadPoolSize: THREAD_POOL_DEFAULT,
    
    // EPUB 朗读：GSV-TTS-Lite 是参考音频克隆音色，不是挑 voice 枚举，
    // speakerAudio/promptAudio 留空时前端直接把朗读按钮置灰。
    // 没有 mediaType：查过 GSV-TTS-Lite 源码，/tts/batched 的请求模型根本没这个
    // 字段，接口内部写死存 .wav，传了也不会生效，不做一个假装能选格式的配置项。
    epubTtsApiBase: 'http://127.0.0.1:8000',
    epubTtsSpeakerAudio: '',
    epubTtsPromptAudio: '',
    epubTtsPromptText: '',
    // 默认模型（GSV-TTS-Lite 的 voice / gpt_model / sovits_model，'' = 不传，用 GSV 的默认底模）。
    // voice 是 GSV voices.json 里配好的语音；gpt_model / sovits_model 直接给模型路径（GSV 要开 GSV_TTS_ALLOW_MODEL_PATHS=1）。
    // 用 voice 时，默认参考音频一般留空：GSV 里「请求显式传的 > voice 里配的」，填了会盖掉语音自己的参考音频
    epubTtsVoice: '',
    epubTtsGptModel: '',
    epubTtsSovitsModel: '',
    // 文本/参考音频文本的语言：'' = 不传，GSV 自己 auto；ja/zh/en = 传给 /tts/batched。
    // 全局配置，不分书。
    epubTtsTextLanguage: '',
    epubTtsPromptLanguage: '',
    // 朗读前的文本替换规则，一行一条 `/正则/标志 => 替换`，见 library/epub-tts-text.mjs
    epubTtsTextReplacements: '',
    // 朗读规则（JSON 数组）：每条 { match, flag, speaker_audio?, prompt_audio?, prompt_text?, text_language?, prompt_language? }，
    // 见 library/epub-tts-flags.mjs。给句子打 flag，并让每个 flag 可以有自己的 TTS 参数；没写的参数、没命中规则的句子用上面的默认。
    // 空 = 不打 flag，全部用默认。
    epubTtsRules: [],
    // 真实 TTS 是 GPU 推理，扛不住并发乱打——分段预加载 + 用户快速翻页都可能
    // 同时触发好几个请求，默认给 1（排队），愿意的话自己调大。
    epubTtsMaxConcurrency: 1,
    // 预加载从 1 句开始逐批往上加，封顶这个数；配合下面的字符数上限一起限制
    // 单次 /tts/batched 请求的大小——批次越大效率越高，但 GSV-TTS-Lite 的
    // 批量接口是整批成功或整批失败，批次越大一次报错连带坑掉的句子也越多，
    // 默认给个不大不小的值。
    epubTtsBatchMaxSentences: 5,
    // 单批文本总长度上限；单句本身超过这个数会在分句阶段先按次级标点
    // （逗号顿号分号等）拆开，还超就硬切——拆分逻辑见 web/static/app.js 的
    // splitLongEpubTtsText。
    epubTtsBatchMaxChars: 200,
    // Gal 播放器的台词翻译（OpenAI 兼容的 /v1/chat/completions，和 ai-translate-subtitle-v1 同一类后端）。见 library/gal-translate.mjs
    // 缓存按「模型 + 目标语言 + 提示词 + 原文」；并发上限 = 同时打到模型的批数（本地模型 / GPU 扛不住乱打，默认 1）
    galTranslateEnabled: false,
    galTranslateApiBase: 'http://127.0.0.1:8080',
    galTranslateApiKey: '',
    galTranslateModel: 'sakura',
    galTranslatePrompt: '',   // 空 = 内置的「保持口语化和角色语气」提示词
    galTranslateSourceLanguage: 'ja',
    galTranslateTargetLanguage: 'zh',
    galTranslateColor: '',
    galTranslateBatchSize: 15,
    galTranslateContextSize: 2,
    galTranslateMaxConcurrency: 1,
    galTranslateTimeoutMs: 120000,
    galTranslateRetryCount: 2,
    galTranslateLookahead: 40,   // 播放器往后预加载多少句
    // Gal 台词朗读：复用上面 epubTts* 的 GSV-TTS-Lite 服务地址 / 默认参考音频 / 最大并发 / 每批句数字数 / 文本替换规则；这里只加开关、按说话人选音色的规则、预加载句数。见 library/gal-tts.mjs
    galTtsEnabled: false,
    // 每条 { match（正则，不分大小写）, on?: 'speaker'（默认）| 'text', speaker_audio?, prompt_audio?, prompt_text?, text_language?, prompt_language? }，第一条命中的生效；空 = 全部用默认音色
    galTtsRules: [],
    galTtsLookahead: 6,   // 播放器往后预合成多少句（GPU 推理，比翻译少得多）
    mediaImportProfiles: {
      'rj-media': {
        maxDepth: 6,
        idPattern: '(?:RJ|VJ|BJ|EJ)\\d{6,8}',
        defaultMetadataActions: ['builtin-scan-media-units', 'builtin-subtitles', 'rj-dlsite-v1', 'rj-series-v1', 'media-info-v1', 'builtin-thumbnails'],
        fetchDlsiteCover: true,
        fetchDlsiteTitle: true,
        dlsiteRequestMinIntervalMs: 1500,
        dlsiteRequestJitterMs: 800,
      },
      // 压缩包图集（路径导入）的参数；导入页的「导入方案配置」JSON 里改，提交时随请求生效
      'archive-gallery': {
        limit: 0,
        dryRun: false,
        zipFilenameEncoding: 'utf-8',
        managedDir: path.join(DATA_DIR, 'library', 'archive'),   // 新导入的压缩包 mv 到这里（按哈希分片）
        defaultMetadataActions: ['archive-gallery-thumbnail-v1', 'archive-gallery-tags-v1'],
      },
      // Gal 导入：一个目录 = 一个媒体（来源目录不传就用 rootDir），目录本身就是数据（不 mv、不拷贝）；导入只记路径 + adapters + 标题，
      // 不扫描目录。adapters = 脚本格式适配器；defaultMetadataActions = 导入后自动跑的元数据脚本（gal-layout 探测目录结构、
      // 把条目的 config 调对、挑封面；脚本可以在配置页上传新版本，不用改镜像）
      'gal-import': {
        rootDir: path.join(DATA_DIR, 'gal'),
        adapters: GAL_DEFAULT_OPTIONS.adapters,
        defaultMetadataActions: GAL_DEFAULT_OPTIONS.defaultMetadataActions,
        dryRun: false,
      },
      // 文本媒体（EPUB / TXT）。workKeyFromTitle：新建合集时按合集名称写作品键 title:<名称>，
      // 同名合集会出现在合并页里（还是要逐组确认才合并）。默认关，在导入页「导入方案配置」里打开
      'text-media': {
        workKeyFromTitle: false,
      },
      // 初始化压缩包图集（LANraragi 迁移）。dryRun 默认开着：先出报告，确认后改成 false 才真的写
      'lrr-init': {
        dryRun: true,
        overwrite: false,
        limit: 0,
        concurrency: 16,
        zipFilenameEncoding: 'utf-8',
        redisUrl: 'redis://lrr-redis:6379',                          // 临时 Redis（加载 LRR 的 database.rdb）
        contentDir: path.join(DATA_DIR, 'library', 'lrr', 'content'), // LRR 的 zip 目录（只读挂载进来的路径）
        thumbDir: path.join(DATA_DIR, 'library', 'lrr', 'thumb'),     // LRR 的封面目录（只读挂载进来的路径）
        pathFrom: '/home/koyomi/lanraragi/content',                  // LRR 里 file 字段的路径前缀（容器内路径），迁移时换成 contentDir
        // 标签命名空间映射：LRR 标签 "ns:值" 按第一个冒号拆开，ns（不区分大小写）换成右边的名字，空字符串 = 去掉前缀只留值。
        // 例：{ "group": "circle", "tag": "" } → group:X 变成 circle:X，tag:Y 变成 Y。没命中的原样保留。要和标签脚本的 namespaces 保持一致。
        tagMap: {},
        // 磁盘上文件名不是 UTF-8 时（EUC-JP / Shift-JIS …），按这个顺序严格解码出可读的显示名（第一个能完整解出的就用）
        fileNameEncodings: ['euc-jp', 'shift_jis', 'gbk'],
      },
    },
    mediaSubtitleExtensions: 'srt,vtt,crt,ass,ssa,lrc,sbv,smi,sami,ttml,dfxp,xml,sub',
    // 从媒体库/历史里打开媒体时，哪些媒体用新的浏览器标签页：一组规则，命中任意一条就开新页。默认空 = 都在当前页打开；
    // Ctrl/⌘ 点击不受限制，永远开新标签页。规则 = { profile?: 导入方案, kind?: 媒体类型 }，写了的字段都要匹配（AND），至少写一个：
    //   { profile: 'gal-import' }                    这个导入方案的媒体
    //   { kind: 'text' }                             这种类型的媒体（不分方案）
    //   { profile: 'rj-media', kind: 'video' }       这个方案里的这种类型
    // profile = 条目的 sourceProfile（rj-media / normal-video / monthly-ani / text-media / archive-gallery / gal-import），
    // kind = 单元类型（epub / text / video / audio / image-gallery / gal）。
    // 旧版本的 mediaOpenInNewTab（总开关）/ mediaOpenInNewTabKinds / mediaOpenInNewTabProfiles 读到时自动转成规则。
    mediaOpenInNewTabRules: [],
    // 点标签（搜索）时用新的浏览器标签页：同样的规则格式，和上面「打开媒体」分开；Ctrl/⌘ 点击不受限制
    tagSearchOpenInNewTabRules: [],
    // 点媒体库卡片时「直接进浏览」还是「进目录」：一组规则，命中任意一条、且条目的单元数在 [1, unitsBelow) 里，就直接去浏览（接着上次的单元，没看过就是第一个单元）。
    // 规则 = { profile?: 导入方案, kind?: 媒体类型, unitsBelow: 单元数上限（不含；2 = 只有 1 个单元时直接进） }，profile / kind 写了的都要匹配（可以都不写 = 任何条目）。
    // 空数组 = 一律进目录。默认：这几种「一个条目就是一份作品」的导入方案，只有 1 个单元时直接进。
    libraryDirectOpenRules: [
      { profile: 'monthly-ani', unitsBelow: 2 },
      { profile: 'archive-gallery', unitsBelow: 2 },
      { profile: 'gal-import', unitsBelow: 2 },
    ],
    // 压缩包图集阅读用的解压缓存目录（有缓存就不再解压；淘汰由部署方自己管）。
    // 导入/迁移相关的目录、Redis 地址等都在导入页的「导入方案配置」JSON 里，不在这里。
    archiveCacheDir: path.join(DATA_DIR, 'cache', 'archive-gallery'),
    // 新标签页里点「返回」（含沉浸里的返回）：直接关闭这个标签页，而不是回到媒体库页。
    mediaCloseNewTabOnBack: true,
    // AniDB 标题 dump 的存放目录和下载地址。anidb-v1 脚本从这个目录读 dump，
    // 刷新接口往这里写。脚本自己的 dumpDir 必须和这里一致（脚本不读全局配置）。
    anidbDumpDir: path.join(DATA_DIR, 'cache', 'anidb'),
    anidbDumpUrl: 'https://anidb.net/api/anime-titles.xml.gz',
    // VNDB 整库 dump（每天更新，约 190MB）：只在「合并」页手动刷新时下载，抽成本地索引（标题表 / 作品详情 / 标签定义）给 vndb-v1 脚本用
    vndbDumpDir: path.join(DATA_DIR, 'cache', 'vndb'),
    vndbDumpUrl: 'https://dl.vndb.org/dump/vndb-db-latest.tar.zst',
    // 预构建索引（.github/workflows/vndb-index.yml 每天生成，发在 release vndb-index）：刷新默认下这个（十几 MB），
    // 不用自己下 185MB 的官方 dump。{version} 换成索引版本。清空 = 改回从官方 dump 自己生成
    vndbIndexUrl: 'https://github.com/lgithubl/copymanga-downloader/releases/download/vndb-index/vndb-index-v{version}.tar.gz',
    mediaTagDisplayKeys: ['DL标题:', 'DL社团:', 'DL声优:', 'DL标签:', '字幕v1:'],
    apiDomainMode: 'Default',
    customApiDomain: DEFAULT_API_DOMAIN,
    downloadFormat: 'Webp',
    enableFileLogger: true,
    chapterConcurrency: 3,
    chapterDownloadIntervalSec: 0,
    // 任务列表的兜底轮询间隔。实时更新本来就走 SSE，这个只是防 SSE 断线漏事件。
    jobPollIntervalMs: 5000,
    imgConcurrency: 6,
    imgDownloadIntervalSec: 0,
    viewerImageBatchSize: 5,
    siteTheme: 'light',
    readColor: '#ecfdf3',
    unreadColor: '#fff7ed',
    updateDownloadedComicsIntervalSec: 0,
    enablePickedComicSyncGuard: false,
    comicDirFmt: '{comic_title}',
    chapterDirFmt: '{group_title}/{order} {chapter_title}',
    exportDirFmt: '{comic_title}/{export_format}/{group_title}/{order} {chapter_title}',
    mergePdfFmt: '{comic_title}/pdf/{group_title}',
    createPdfConcurrency: 2,
    enableMergePdf: true,
    exportSkipMode: 'None',
  }
}

// 0 / 空 / 非法 = 不切；配了就不能小于 1000 字（再小每段几十行，翻章比翻页还勤）
function normalizeTextSectionChars(value) {
  const n = Math.floor(Number(value))
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(1000000, Math.max(1000, n))
}

// auto 和留空等价（GSV 不传就是 auto），统一成空，缓存键也就不会因为"显式 auto"和"没配"分成两份
function normalizeEpubTtsLanguage(value) {
  const language = String(value || '').trim().toLowerCase()
  return ['ja', 'zh', 'en'].includes(language) ? language : ''
}

// 配置里的整数：不是数字用默认值，超出范围就夹到范围里
function intInRange(value, min, max, fallback) {
  const n = Math.floor(Number(value))
  return Number.isFinite(n) && value !== '' && value !== null ? Math.max(min, Math.min(max, n)) : fallback
}

function normalizeConfig(value) {
  const defaults = defaultConfig()
  const apiDomainMode = value?.apiDomainMode === 'Custom' ? 'Custom' : 'Default'
  const downloadFormat = value?.downloadFormat === 'Jpeg' ? 'Jpeg' : 'Webp'
  const exportSkipMode = ['None', 'SkipExisting', 'SkipExported'].includes(value?.exportSkipMode)
    ? value.exportSkipMode
    : defaults.exportSkipMode
  const siteTheme = ['light', 'dark', 'warm', 'sepia'].includes(value?.siteTheme)
    ? value.siteTheme
    : defaults.siteTheme
  return {
    token: String(value?.token || defaults.token),
    downloadDir: DOWNLOAD_DIR,
    metadataDir: String(value?.metadataDir || defaults.metadataDir),
    exportDir: String(value?.exportDir || defaults.exportDir),
    mediaStreamApiBase: String(value?.mediaStreamApiBase || defaults.mediaStreamApiBase).trim() || defaults.mediaStreamApiBase,
    mediaManagedBasePath: String(value?.mediaManagedBasePath || defaults.mediaManagedBasePath).trim() || defaults.mediaManagedBasePath,
    mediaStreamBasePath: String(value?.mediaStreamBasePath || defaults.mediaStreamBasePath).trim() || defaults.mediaStreamBasePath,
    mediaImportSourceRoots: String(value?.mediaImportSourceRoots || defaults.mediaImportSourceRoots).trim() || defaults.mediaImportSourceRoots,
    textSectionChars: normalizeTextSectionChars(value?.textSectionChars),
    epubTtsApiBase: String(value?.epubTtsApiBase || defaults.epubTtsApiBase).trim() || defaults.epubTtsApiBase,
    epubTtsSpeakerAudio: String(value?.epubTtsSpeakerAudio || defaults.epubTtsSpeakerAudio).trim(),
    epubTtsPromptAudio: String(value?.epubTtsPromptAudio || defaults.epubTtsPromptAudio).trim(),
    epubTtsPromptText: String(value?.epubTtsPromptText || defaults.epubTtsPromptText),
    epubTtsVoice: String(value?.epubTtsVoice ?? defaults.epubTtsVoice).trim().slice(0, 300),
    epubTtsGptModel: String(value?.epubTtsGptModel ?? defaults.epubTtsGptModel).trim().slice(0, 2000),
    epubTtsSovitsModel: String(value?.epubTtsSovitsModel ?? defaults.epubTtsSovitsModel).trim().slice(0, 2000),
    epubTtsTextLanguage: normalizeEpubTtsLanguage(value?.epubTtsTextLanguage),
    epubTtsPromptLanguage: normalizeEpubTtsLanguage(value?.epubTtsPromptLanguage),
    epubTtsTextReplacements: String(value?.epubTtsTextReplacements || '').slice(0, 20000),
    epubTtsRules: cleanTtsRules(value?.epubTtsRules),
    epubTtsMaxConcurrency: clampNumber(value?.epubTtsMaxConcurrency, 1, 8, defaults.epubTtsMaxConcurrency),
    epubTtsBatchMaxSentences: clampNumber(value?.epubTtsBatchMaxSentences, 1, 20, defaults.epubTtsBatchMaxSentences),
    epubTtsBatchMaxChars: clampNumber(value?.epubTtsBatchMaxChars, 20, 2000, defaults.epubTtsBatchMaxChars),
    galTranslateEnabled: value?.galTranslateEnabled === true,
    galTranslateApiBase: String(value?.galTranslateApiBase ?? defaults.galTranslateApiBase).trim().slice(0, 300),
    galTranslateApiKey: String(value?.galTranslateApiKey ?? '').trim().slice(0, 300),
    galTranslateModel: String(value?.galTranslateModel || defaults.galTranslateModel).trim().slice(0, 120),
    galTranslatePrompt: String(value?.galTranslatePrompt ?? '').slice(0, 4000),
    galTranslateSourceLanguage: String(value?.galTranslateSourceLanguage || defaults.galTranslateSourceLanguage).trim().slice(0, 12),
    galTranslateTargetLanguage: String(value?.galTranslateTargetLanguage || defaults.galTranslateTargetLanguage).trim().slice(0, 12),
    galTranslateColor: /^#[0-9a-fA-F]{6}$/.test(String(value?.galTranslateColor ?? '').trim()) ? String(value.galTranslateColor).trim().toLowerCase() : '',
    galTranslateBatchSize: clampNumber(value?.galTranslateBatchSize, 1, 50, defaults.galTranslateBatchSize),
    galTranslateContextSize: clampNumber(value?.galTranslateContextSize, 0, 10, defaults.galTranslateContextSize),
    galTranslateMaxConcurrency: clampNumber(value?.galTranslateMaxConcurrency, 1, 8, defaults.galTranslateMaxConcurrency),
    galTranslateTimeoutMs: clampNumber(value?.galTranslateTimeoutMs, 1000, 3600000, defaults.galTranslateTimeoutMs),
    galTranslateRetryCount: clampNumber(value?.galTranslateRetryCount, 0, 5, defaults.galTranslateRetryCount),
    galTranslateLookahead: clampNumber(value?.galTranslateLookahead, 0, 200, defaults.galTranslateLookahead),
    galTtsEnabled: value?.galTtsEnabled === true,
    galTtsRules: cleanGalTtsRules(value?.galTtsRules),
    galTtsLookahead: clampNumber(value?.galTtsLookahead, 0, 40, defaults.galTtsLookahead),
    mediaImportProfiles: normalizeMediaImportProfiles(value?.mediaImportProfiles, defaults.mediaImportProfiles),
    mediaSubtitleExtensions: normalizeExtensionList(value?.mediaSubtitleExtensions, defaults.mediaSubtitleExtensions),
    mediaOpenInNewTabRules: Array.isArray(value?.mediaOpenInNewTabRules)
      ? normalizeNewTabRules(value.mediaOpenInNewTabRules)
      : legacyNewTabRules(legacyMediaKinds(value), value?.mediaOpenInNewTabProfiles),
    libraryDirectOpenRules: Array.isArray(value?.libraryDirectOpenRules) ? normalizeDirectOpenRules(value.libraryDirectOpenRules) : defaults.libraryDirectOpenRules.map((rule) => ({ ...rule })),
    tagSearchOpenInNewTabRules: Array.isArray(value?.tagSearchOpenInNewTabRules)
      ? normalizeNewTabRules(value.tagSearchOpenInNewTabRules)
      : legacyNewTabRules(value?.tagSearchOpenInNewTabKinds, value?.tagSearchOpenInNewTabProfiles),
    archiveCacheDir: String(value?.archiveCacheDir || defaults.archiveCacheDir).trim() || defaults.archiveCacheDir,
    mediaCloseNewTabOnBack: Boolean(value?.mediaCloseNewTabOnBack ?? defaults.mediaCloseNewTabOnBack),
    libraryThumbFirstBatch: intInRange(value?.libraryThumbFirstBatch, 0, 500, defaults.libraryThumbFirstBatch),
    libraryThumbBatch: intInRange(value?.libraryThumbBatch, 1, 500, defaults.libraryThumbBatch),
    libraryThumbConcurrency: intInRange(value?.libraryThumbConcurrency, 1, 32, defaults.libraryThumbConcurrency),
    libraryThumbConcurrencyHidden: intInRange(value?.libraryThumbConcurrencyHidden, 1, 32, defaults.libraryThumbConcurrencyHidden),
    threadPoolSize: clampThreadPoolSize(value?.threadPoolSize, defaults.threadPoolSize),
    anidbDumpDir: String(value?.anidbDumpDir || defaults.anidbDumpDir).trim() || defaults.anidbDumpDir,
    anidbDumpUrl: String(value?.anidbDumpUrl || defaults.anidbDumpUrl).trim() || defaults.anidbDumpUrl,
    vndbDumpDir: String(value?.vndbDumpDir || defaults.vndbDumpDir).trim() || defaults.vndbDumpDir,
    vndbDumpUrl: String(value?.vndbDumpUrl || defaults.vndbDumpUrl).trim() || defaults.vndbDumpUrl,
    // 空字符串有意义（= 不用预构建索引），所以只在没传时才用默认
    vndbIndexUrl: value?.vndbIndexUrl === undefined || value?.vndbIndexUrl === null ? defaults.vndbIndexUrl : String(value.vndbIndexUrl).trim(),
    mediaTagDisplayKeys: normalizeStringList(value?.mediaTagDisplayKeys, defaults.mediaTagDisplayKeys),
    apiDomainMode,
    customApiDomain: String(value?.customApiDomain || value?.apiDomain || defaults.customApiDomain).trim() || defaults.customApiDomain,
    apiDomain: apiDomainMode === 'Custom'
      ? (String(value?.customApiDomain || value?.apiDomain || defaults.customApiDomain).trim() || defaults.customApiDomain)
      : DEFAULT_API_DOMAIN,
    downloadFormat,
    enableFileLogger: Boolean(value?.enableFileLogger ?? defaults.enableFileLogger),
    chapterConcurrency: clampNumber(value?.chapterConcurrency, 1, 30, defaults.chapterConcurrency),
    chapterDownloadIntervalSec: clampNumber(value?.chapterDownloadIntervalSec, 0, 3600, defaults.chapterDownloadIntervalSec),
    jobPollIntervalMs: clampNumber(value?.jobPollIntervalMs, 1000, 600000, defaults.jobPollIntervalMs),
    imgConcurrency: clampNumber(value?.imgConcurrency, 1, 60, defaults.imgConcurrency),
    imgDownloadIntervalSec: clampNumber(value?.imgDownloadIntervalSec, 0, 3600, defaults.imgDownloadIntervalSec),
    viewerImageBatchSize: clampNumber(value?.viewerImageBatchSize, 1, 50, defaults.viewerImageBatchSize),
    siteTheme,
    readColor: normalizeColor(value?.readColor, defaults.readColor),
    unreadColor: normalizeColor(value?.unreadColor, defaults.unreadColor),
    updateDownloadedComicsIntervalSec: clampNumber(
      value?.updateDownloadedComicsIntervalSec,
      0,
      3600,
      defaults.updateDownloadedComicsIntervalSec,
    ),
    enablePickedComicSyncGuard: Boolean(value?.enablePickedComicSyncGuard ?? defaults.enablePickedComicSyncGuard),
    comicDirFmt: String(value?.comicDirFmt || defaults.comicDirFmt),
    chapterDirFmt: String(value?.chapterDirFmt || defaults.chapterDirFmt),
    exportDirFmt: String(value?.exportDirFmt || defaults.exportDirFmt),
    mergePdfFmt: String(value?.mergePdfFmt || defaults.mergePdfFmt),
    createPdfConcurrency: clampNumber(value?.createPdfConcurrency, 1, 30, defaults.createPdfConcurrency),
    enableMergePdf: Boolean(value?.enableMergePdf ?? defaults.enableMergePdf),
    exportSkipMode,
  }
}

function normalizeTagMap(value, fallback = {}) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : fallback
  const out = {}
  for (const [from, to] of Object.entries(source).slice(0, 200)) {
    const key = String(from).trim().toLowerCase()
    if (key) out[key] = String(to ?? '').trim()
  }
  return out
}

// 只保留 TextDecoder 认识的编码名，写错的忽略；一个都没有就用默认
function normalizeFileNameEncodings(value, fallback) {
  const list = Array.isArray(value) ? value : fallback
  const valid = []
  for (const label of list.slice(0, 10)) {
    try {
      new TextDecoder(String(label).trim().toLowerCase())
      valid.push(String(label).trim().toLowerCase())
    } catch {
      // 不认识的编码名，忽略
    }
  }
  return valid.length ? valid : fallback
}

function normalizeArchiveImportOptions(raw, fallback) {
  const value = raw && typeof raw === 'object' ? raw : {}
  return {
    dryRun: Boolean(value.dryRun ?? fallback.dryRun),
    overwrite: Boolean(value.overwrite ?? fallback.overwrite),
    limit: clampNumber(value.limit, 0, 100000000, fallback.limit),
    concurrency: clampNumber(value.concurrency, 1, 64, fallback.concurrency),
    zipFilenameEncoding: String(value.zipFilenameEncoding || fallback.zipFilenameEncoding).trim().toLowerCase() || fallback.zipFilenameEncoding,
    ...(fallback.tagMap && typeof fallback.tagMap === 'object' ? { tagMap: normalizeTagMap(value.tagMap, fallback.tagMap) } : {}),
    ...(Array.isArray(fallback.fileNameEncodings) ? { fileNameEncodings: normalizeFileNameEncodings(value.fileNameEncodings, fallback.fileNameEncodings) } : {}),
    // 只有该方案的默认里有这个键才带上（迁移才有 redisUrl 等，路径导入才有 managedDir）
    ...Object.fromEntries(['redisUrl', 'contentDir', 'thumbDir', 'pathFrom', 'managedDir']
      .filter((key) => typeof fallback[key] === 'string')
      .map((key) => [key, String(value[key] || fallback[key]).trim() || fallback[key]])),
  }
}

function normalizeMediaImportProfiles(value, defaults) {
  const source = value && typeof value === 'object' ? value : {}
  const rj = source['rj-media'] && typeof source['rj-media'] === 'object' ? source['rj-media'] : {}
  const fallback = defaults['rj-media']
  return {
    'rj-media': {
      maxDepth: clampNumber(rj.maxDepth, 1, 20, fallback.maxDepth),
      idPattern: String(rj.idPattern || fallback.idPattern).trim() || fallback.idPattern,
      defaultMetadataActions: normalizeRjDefaultMetadataActions(rj.defaultMetadataActions, fallback.defaultMetadataActions),
      fetchDlsiteCover: Boolean(rj.fetchDlsiteCover ?? fallback.fetchDlsiteCover),
      fetchDlsiteTitle: Boolean(rj.fetchDlsiteTitle ?? fallback.fetchDlsiteTitle),
      dlsiteRequestMinIntervalMs: clampNumber(rj.dlsiteRequestMinIntervalMs, 0, 60000, fallback.dlsiteRequestMinIntervalMs),
      dlsiteRequestJitterMs: clampNumber(rj.dlsiteRequestJitterMs, 0, 60000, fallback.dlsiteRequestJitterMs),
    },
    'archive-gallery': {
      ...normalizeArchiveImportOptions(source['archive-gallery'], defaults['archive-gallery']),
      defaultMetadataActions: parseTags(source['archive-gallery']?.defaultMetadataActions || defaults['archive-gallery'].defaultMetadataActions),
    },
    'lrr-init': normalizeArchiveImportOptions(source['lrr-init'], defaults['lrr-init']),
    'text-media': {
      workKeyFromTitle: Boolean(source['text-media']?.workKeyFromTitle ?? defaults['text-media'].workKeyFromTitle),
    },
    [GAL_PROFILE]: normalizeGalProfile(source[GAL_PROFILE], defaults[GAL_PROFILE]),
  }
}

// Gal 导入方案：对象（一个游戏）或数组（多个游戏），每一项各自补默认值、规范化。
// 存的脚本列表正好等于旧默认（只有 gal-layout）时升级成新默认（加上 vndb-v1）
function normalizeGalProfile(value, defaults) {
  const one = (entry = {}) => {
    const out = { ...normalizeGalOptions({ ...defaults, ...entry }), rootDir: String(entry.rootDir || defaults.rootDir) }
    if (GAL_SUPERSEDED_ACTION_SETS.has(out.defaultMetadataActions.join(','))) out.defaultMetadataActions = [...defaults.defaultMetadataActions]
    return out
  }
  if (Array.isArray(value)) return value.length ? value.filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)).map(one) : [one()]
  return one(value && typeof value === 'object' ? value : {})
}

// 「Gal 导入」默认跑哪些脚本：数组配置取所有项的并集
function galDefaultActionIds() {
  const saved = config.mediaImportProfiles?.[GAL_PROFILE]
  const lists = saved ? galProfileEntries(saved).map((entry) => parseTags(entry?.defaultMetadataActions || [])) : []
  const merged = [...new Set(lists.flat())]
  return merged.length ? merged : GAL_DEFAULT_OPTIONS.defaultMetadataActions
}

// 历次被取代的默认组合。config.json 一旦存过就会压住代码里的默认值，
// 所以每次改默认都要把上一版的精确组合登记在这里，老实例才跟得上；
// 用户真正改过的自定义列表不会命中，保持原样。
const SUPERSEDED_RJ_ACTION_SETS = new Set([
  'builtin-subtitles,rj-dlsite-v1',
  'builtin-scan-media-units,builtin-subtitles,rj-dlsite-v1,builtin-thumbnails',
])

function normalizeRjDefaultMetadataActions(value, fallback) {
  const tags = parseTags(value || fallback)
  if (SUPERSEDED_RJ_ACTION_SETS.has(tags.join(','))) return fallback
  return tags.length ? tags : fallback
}

function clampNumber(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.max(min, Math.min(max, Math.floor(n)))
}

function normalizeColor(value, fallback) {
  const text = String(value || '').trim()
  return /^#[0-9a-f]{6}$/i.test(text) ? text : fallback
}

function normalizeExtensionList(value, fallback) {
  const input = Array.isArray(value) ? value : String(value || fallback || '').split(/[,\s，]+/)
  const extensions = [...new Set(input
    .map((item) => String(item || '').trim().replace(/^\./, '').toLowerCase())
    .filter((item) => /^[a-z0-9]+$/.test(item)))]
  return extensions.length ? extensions.join(',') : fallback
}

function normalizeStringList(value, fallback = []) {
  const input = Array.isArray(value) ? value : String(value || '').split(/[,\n，]+/)
  const list = [...new Set(input.map((item) => String(item || '').trim()).filter(Boolean))]
  return list.length ? list : fallback
}

async function loadConfig() {
  try {
    return normalizeConfig(JSON.parse(await readFile(CONFIG_PATH, 'utf8')))
  } catch {
    return defaultConfig()
  }
}

async function saveConfig(nextConfig) {
  config = normalizeConfig({ ...config, ...nextConfig })
  await mkdir(DATA_DIR, { recursive: true })
  await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2))
  return config
}

async function readJson(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  const body = Buffer.concat(chunks).toString('utf8')
  return body ? JSON.parse(body) : {}
}

async function readBuffer(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

async function readMultipart(req) {
  const contentType = req.headers['content-type'] || ''
  const boundary = /boundary=([^;]+)/i.exec(contentType)?.[1]?.replace(/^"|"$/g, '')
  if (!boundary) throw new Error('multipart boundary is required')
  const body = await readBuffer(req)
  const parts = splitBuffer(body, Buffer.from(`--${boundary}`))
  const fields = {}
  const files = []
  for (const rawPart of parts) {
    let part = trimPart(rawPart)
    if (!part.length || part.equals(Buffer.from('--'))) continue
    if (part.subarray(0, 2).toString() === '--') continue
    const headerEnd = part.indexOf('\r\n\r\n')
    if (headerEnd < 0) continue
    const headerText = part.subarray(0, headerEnd).toString('utf8')
    let content = part.subarray(headerEnd + 4)
    if (content.subarray(-2).toString() === '\r\n') content = content.subarray(0, -2)
    const disposition = /content-disposition:\s*form-data;([^\r\n]+)/i.exec(headerText)?.[1] || ''
    const name = /name="([^"]+)"/i.exec(disposition)?.[1] || ''
    const filename = /filename="([^"]*)"/i.exec(disposition)?.[1] || ''
    if (!name) continue
    if (filename) {
      files.push({ name, filename, buffer: content })
    } else {
      fields[name] = content.toString('utf8')
    }
  }
  return { fields, files }
}

function splitBuffer(buffer, separator) {
  const parts = []
  let start = 0
  let index = buffer.indexOf(separator, start)
  while (index !== -1) {
    parts.push(buffer.subarray(start, index))
    start = index + separator.length
    index = buffer.indexOf(separator, start)
  }
  parts.push(buffer.subarray(start))
  return parts
}

function trimPart(buffer) {
  let start = 0
  let end = buffer.length
  while (start < end && (buffer[start] === 13 || buffer[start] === 10)) start += 1
  while (end > start && (buffer[end - 1] === 13 || buffer[end - 1] === 10)) end -= 1
  return buffer.subarray(start, end)
}

async function copyFetch(urlPath, { method = 'GET', query, token, form } = {}) {
  const url = new URL(`https://${getApiDomain()}${urlPath}`)
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
    }
  }

  const headers = { ...apiHeaders }
  let body
  const effectiveToken = token || config.token
  if (effectiveToken) headers.authorization = `Token ${effectiveToken}`
  if (form) {
    body = new URLSearchParams(form)
    headers['Content-Type'] = 'application/x-www-form-urlencoded;charset=UTF-8'
  }

  const resp = await fetch(url, { method, headers, body })
  const raw = await resp.text()
  if (!resp.ok && resp.status !== 210) {
    throw new Error(`CopyManga HTTP ${resp.status}: ${raw}`)
  }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new Error(`CopyManga returned non-JSON: ${raw.slice(0, 300)}`)
  }
  if (parsed.code !== 200) {
    throw new Error(`CopyManga code ${parsed.code}: ${raw.slice(0, 500)}`)
  }
  return parsed.results
}

function getApiDomain() {
  return config.apiDomainMode === 'Custom' ? config.customApiDomain : DEFAULT_API_DOMAIN
}

function formatTemplate(template, params) {
  return String(template).replace(/\{([a-zA-Z0-9_]+)(?::([^}]+))?\}/g, (_, key, fmt) => {
    const raw = params[key]
    if (raw === undefined || raw === null) return ''
    if (key === 'order' && fmt) return formatOrder(raw, fmt)
    return String(raw)
  })
}

function formatOrder(value, fmt) {
  const order = String(value)
  const [intPart, fracPart = ''] = order.split('.')
  const match = fmt.match(/^0>(\d+)$/)
  const formatted = match ? intPart.padStart(Number(match[1]), '0') : intPart
  return fracPart && fracPart !== '0' ? `${formatted}.${fracPart}` : formatted
}

function formatPath(template, params) {
  const parts = String(template)
    .split('/')
    .map((part) => cleanName(formatTemplate(part, params)))
    .filter(Boolean)
  return path.join(...parts)
}

function sleep(seconds) {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000))
}

function metadataRoot() {
  return config.metadataDir ? path.resolve(config.metadataDir) : DOWNLOAD_DIR
}

function authorText(comic) {
  return (comic.comic?.author || comic.author || [])
    .map((author) => author.name)
    .filter(Boolean)
    .join(', ')
}

async function login(username, password) {
  const salt = 1729
  return copyFetch('/api/v3/login', {
    method: 'POST',
    form: {
      username,
      password: Buffer.from(`${password}-${salt}`).toString('base64'),
      salt,
    },
  })
}

async function search(keyword, page = 1) {
  const limit = 20
  return copyFetch('/api/v3/search/comic', {
    query: {
      limit,
      offset: (Number(page) - 1) * limit,
      q: keyword,
      q_type: '',
      platform: 1,
    },
  })
}

async function listComics({ ordering = '-datetime_updated', limit = 10, offset = 0, theme = '', region = '', status = '' }) {
  const query = {
    ordering,
    limit: clampNumber(limit, 1, 100, 10),
    offset: Math.max(0, Number(offset) || 0),
  }
  if (theme) query.theme = theme
  if (region !== '') query.region = region
  if (status !== '') query.status = status
  return copyFetch('/api/v3/comics', { query })
}

function favoriteOrdering(value) {
  switch (value) {
    case 'Updated':
      return '-datetime_updated'
    case 'Read':
      return '-datetime_browse'
    case 'Added':
    default:
      return '-datetime_modifier'
  }
}

async function getFavorite(page = 1, ordering = 'Added', token = '') {
  const limit = 18
  if (!token) {
    return { list: [], total: 0, limit, offset: (Number(page) - 1) * limit }
  }
  return copyFetch('/api/v3/member/collect/comics', {
    token,
    query: {
      limit,
      offset: (Number(page) - 1) * limit,
      free_type: 1,
      ordering: favoriteOrdering(ordering),
    },
  })
}

async function getGroupChapters(comicPathWord, groupPathWord) {
  const limit = 100
  const first = await copyFetch(`/api/v3/comic/${comicPathWord}/group/${groupPathWord}/chapters`, {
    query: { limit, offset: 0 },
  })
  const list = [...(first.list || [])]
  const totalPages = Math.ceil((first.total || 0) / limit)
  for (let page = 2; page <= totalPages; page += 1) {
    const pageData = await copyFetch(`/api/v3/comic/${comicPathWord}/group/${groupPathWord}/chapters`, {
      query: { limit, offset: (page - 1) * limit },
    })
    list.push(...(pageData.list || []))
  }
  return list
}

async function getComic(comicPathWord) {
  const data = await copyFetch(`/api/v3/comic2/${comicPathWord}`, { query: { platform: 1 } })
  const groupsChapters = {}
  for (const groupPathWord of Object.keys(data.groups || {})) {
    groupsChapters[groupPathWord] = await getGroupChapters(comicPathWord, groupPathWord)
  }
  return markDownloadedChapters({ ...data, groupsChapters }, await listDownloaded())
}

async function getChapter(comicPathWord, chapterUuid, token) {
  return copyFetch(`/api/v3/comic/${comicPathWord}/chapter2/${chapterUuid}`, {
    token,
    query: { platform: 1 },
  })
}

function emit(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
  for (const client of sseClients) client.write(payload)
}

function updateJob(job, patch) {
  if (!jobs.has(job.id)) return
  Object.assign(job, patch, { updatedAt: new Date().toISOString() })
  if (job.deleted) {
    emit('jobDelete', { id: job.id })
    return
  }
  emit('job', publicJob(job))
}

function publicJob(job) {
  const { token, ...safeJob } = job
  return safeJob
}

function publicJobs() {
  return [...jobs.values()].filter((job) => !job.deleted).map(publicJob)
}

function publicImageCheckJob(job) {
  return { ...job }
}

function publicImageCheckJobs() {
  return [...imageCheckJobs.values()].map(publicImageCheckJob)
}

function latestImageCheckSummary() {
  const jobs = publicImageCheckJobs()
  const counts = { queued: 0, running: 0, completed: 0, failed: 0, skipped: 0 }
  for (const job of jobs) counts[job.status] = (counts[job.status] || 0) + 1
  return {
    total: jobs.length,
    queued: counts.queued || 0,
    running: counts.running || 0,
    completed: counts.completed || 0,
    failed: counts.failed || 0,
    skipped: counts.skipped || 0,
    jobs,
  }
}

function createImageCheckJob({ comicPathWord, chapterUuid, chapterTitle = '', reason = 'manual' }) {
  const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
  return {
    id,
    status: 'queued',
    comicPathWord,
    chapterUuid,
    chapterTitle,
    reason,
    message: '等待检查',
    total: 0,
    checked: 0,
    failed: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function updateImageCheckJob(job, patch) {
  if (!imageCheckJobs.has(job.id)) return
  Object.assign(job, patch, { updatedAt: new Date().toISOString() })
  emit('imageCheck', publicImageCheckJob(job))
}

function enqueueImageCheck(payload) {
  if (!payload?.comicPathWord || !payload?.chapterUuid) return null
  const duplicate = [...imageCheckJobs.values()].find((job) => (
    (job.status === 'queued' || job.status === 'running') &&
    job.comicPathWord === payload.comicPathWord &&
    job.chapterUuid === payload.chapterUuid
  ))
  if (duplicate) return duplicate
  const job = createImageCheckJob(payload)
  imageCheckJobs.set(job.id, job)
  imageCheckQueue.push(job.id)
  emit('imageCheck', publicImageCheckJob(job))
  scheduleImageCheckQueue()
  return job
}

function scheduleImageCheckQueue() {
  if (imageCheckQueueTimer) return
  imageCheckQueueTimer = setTimeout(() => {
    imageCheckQueueTimer = null
    processImageCheckQueue()
  }, 0)
}

function processImageCheckQueue() {
  const limit = 1
  while (runningImageCheckIds.size < limit && imageCheckQueue.length > 0) {
    const id = imageCheckQueue.shift()
    const job = imageCheckJobs.get(id)
    if (!job || job.status !== 'queued') continue
    runningImageCheckIds.add(id)
    runImageCheckJob(job).catch((error) => {
      // .finally 不消费拒绝——p.finally() 返回的仍是 rejected promise，没人接就是
      // 未处理拒绝，进程直接死。这两个函数目前内部自己包了 try/catch，但不能把
      // 「调用方安全」寄托在「被调方永远不抛」上。
      console.error(`[job] 未捕获异常 ${error?.stack || error}`)
    }).finally(() => {
      runningImageCheckIds.delete(id)
      processImageCheckQueue()
    })
  }
}

function publicInventoryUpdate(update) {
  return update
}

function latestInventoryUpdate() {
  return [...inventoryUpdates.values()]
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0]
}

function createJob({ comicPathWord, chapterUuids, token, force = false, batchId = '', retryOf = '', supersededBy = '' }) {
  const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`
  const chapterUuid = chapterUuids?.[0] || ''
  return {
    id,
    status: 'queued',
    stage: 'created',
    comicPathWord,
    chapterUuids,
    chapterUuid,
    chapterTitle: '',
    token,
    force: Boolean(force),
    batchId,
    retryOf,
    supersededBy,
    deleted: false,
    totalChapters: chapterUuids.length,
    doneChapters: 0,
    totalImages: 0,
    doneImages: 0,
    images: [],
    message: '等待开始',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

function createChapterJobs({ comicPathWord, chapterUuids, token, force = false, batchId = '', retryOf = '' }) {
  return chapterUuids.map((chapterUuid) => createJob({
    comicPathWord,
    chapterUuids: [chapterUuid],
    token,
    force,
    batchId,
    retryOf,
  }))
}

function startJob(job) {
  job.status = 'queued'
  job.doneChapters = 0
  job.totalImages = 0
  job.doneImages = 0
  job.images = []
  job.stage = 'created'
  job.message = '等待开始'
  job.updatedAt = new Date().toISOString()
  jobs.set(job.id, job)
  if (!jobQueue.includes(job.id) && !runningJobIds.has(job.id)) jobQueue.push(job.id)
  emit('job', publicJob(job))
  scheduleJobQueue()
}

function scheduleJobQueue() {
  if (jobQueueTimer) return
  jobQueueTimer = setTimeout(() => {
    jobQueueTimer = null
    processJobQueue()
  }, 0)
}

function processJobQueue() {
  const limit = Math.max(1, Number(config.chapterConcurrency || 1))
  while (runningJobIds.size < limit && jobQueue.length > 0) {
    const id = jobQueue.shift()
    const job = jobs.get(id)
    if (!job || job.deleted || job.status !== 'queued') continue
    runningJobIds.add(id)
    runJob(job, job).catch((error) => {
      // .finally 不消费拒绝——p.finally() 返回的仍是 rejected promise，没人接就是
      // 未处理拒绝，进程直接死。这两个函数目前内部自己包了 try/catch，但不能把
      // 「调用方安全」寄托在「被调方永远不抛」上。
      console.error(`[job] 未捕获异常 ${error?.stack || error}`)
    }).finally(() => {
      runningJobIds.delete(id)
      processJobQueue()
    })
  }
}

function validateJobCompletion(job) {
  if (job.doneChapters !== job.totalChapters) {
    throw new Error(`章节完成数异常：${job.doneChapters}/${job.totalChapters}`)
  }
  if (job.totalImages <= 0 || job.doneImages !== job.totalImages) {
    throw new Error(`图片完成数异常：${job.doneImages}/${job.totalImages || '?'}`)
  }
}

function updateJobImage(job, imageIndex, patch) {
  const image = job.images?.[imageIndex]
  if (!image) return
  Object.assign(image, patch, { updatedAt: new Date().toISOString() })
  updateJob(job, {})
}

function findChapter(comic, chapterUuid) {
  normalizeComicMetadata(comic)
  for (const [groupPathWord, chapters] of Object.entries(comic.groupsChapters || {})) {
    const chapter = chapters.find((item) => chapterUuidOf(item) === chapterUuid)
    if (chapter) return { groupPathWord, chapter }
  }
  return undefined
}

async function walk(dir) {
  let entries = []
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const files = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) for (const file of await walk(fullPath)) files.push(file)
    else files.push(fullPath)
  }
  return files
}

async function walkMatchingFiles(dir, predicate) {
  let entries = []
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const files = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) for (const file of await walkMatchingFiles(fullPath, predicate)) files.push(file)
    else if (predicate(fullPath, entry.name)) files.push(fullPath)
  }
  return files
}

function inventoryIndexPath(comicPathWord) {
  return path.join(INVENTORY_INDEX_DIR, `${safeSegment(comicPathWord)}.json`)
}

async function readInventoryIndex(comicPathWord) {
  if (!comicPathWord) return {}
  try {
    return JSON.parse(await readFile(inventoryIndexPath(comicPathWord), 'utf8'))
  } catch {
    return {}
  }
}

async function writeInventoryContentIndex(comicPathWord, patch = {}) {
  if (!comicPathWord) return
  const current = await readInventoryIndex(comicPathWord)
  const next = {
    ...current,
    comicPathWord,
    contentUpdatedAt: patch.contentUpdatedAt || current.contentUpdatedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  await atomicWriteJson(inventoryIndexPath(comicPathWord), next, { jobId: 'inventory-index' })
}

async function countImagesUnder(dir) {
  const files = await walkMatchingFiles(dir, (file) => /\.(webp|jpe?g|png|gif)$/i.test(file))
  return files.length
}

async function newestFileMtime(files = []) {
  let newest = ''
  for (const file of files) {
    try {
      const info = await stat(file)
      const mtime = info.mtime.toISOString()
      if (mtime > newest) newest = mtime
    } catch {
      // Ignore files that disappeared during inventory scan.
    }
  }
  return newest
}

function readingStatsForItem(item, progressMap = {}) {
  const progress = progressMap[item.comicPathWord] || {}
  const read = new Set(Object.keys(progress.readChapters || {}))
  const all = item.allChapterUuids || []
  const total = all.length || Number(item.remoteChapterTotal || 0) || 0
  const readCount = all.length ? all.filter((uuid) => read.has(uuid)).length : read.size
  return { readCount, total, hasAnyRead: read.size > 0 }
}

function inventoryReadMatchesServer(item, readFilter, progressMap = {}) {
  if (!readFilter || readFilter === 'all') return true
  const stats = readingStatsForItem(item, progressMap)
  if (readFilter === 'hasUnread') return stats.total > 0 && stats.readCount < stats.total
  if (readFilter === 'allRead') return stats.total > 0 && stats.readCount >= stats.total
  if (readFilter === 'unread') return stats.readCount === 0
  return true
}

function inventorySearchTokens(query = '') {
  return String(query || '')
    .trim()
    .split(/\s+/)
    .map((raw) => raw.trim())
    .filter(Boolean)
    .map((raw) => {
      const exclude = raw.startsWith('-')
      const body = exclude ? raw.slice(1) : raw
      return { exclude, text: body.replace(/^tag:/i, '').toLowerCase() }
    })
    .filter((item) => item.text)
}

function inventoryImageTag(summary = {}) {
  const failed = Number(summary.failed || 0)
  const checking = Number(summary.checking || 0)
  const pending = Number(summary.pending || 0)
  const unknown = Number(summary.unknown || 0)
  const total = Number(summary.total || 0)
  const passed = Number(summary.passed || 0)
  if (failed > 0) return ['图片异常', '图片未完全检查ok']
  if (checking > 0 || pending > 0) return ['图片检查中', '图片未完全检查ok']
  if (unknown > 0) return ['图片未检查', '图片未完全检查ok']
  if (total > 0 && passed === total) return ['图片ok', '图片检查ok', '图片检查通过']
  return ['图片未检查', '图片未完全检查ok']
}

function inventoryNeedsImageCheckSearch(keyword = '') {
  return inventorySearchTokens(keyword).some((token) => (
    token.text.includes('图片') || token.text.includes('image')
  ))
}

function inventoryImageFilterMatchesServer(item, imageFilter = 'all') {
  if (!imageFilter || imageFilter === 'all') return true
  const summary = item.imageCheckSummary || emptyImageCheckSummary()
  const passed = Number(summary.passed || 0)
  const failed = Number(summary.failed || 0)
  const checking = Number(summary.checking || 0)
  const pending = Number(summary.pending || 0)
  const unknown = Number(summary.unknown || 0)
  const total = Number(summary.total || 0)
  if (imageFilter === 'ok') return total > 0 && passed === total
  if (imageFilter === 'failed') return failed > 0
  if (imageFilter === 'checking') return checking + pending > 0
  if (imageFilter === 'unknown') return total === 0 || unknown > 0
  if (imageFilter === 'not-ok') return total === 0 || failed + checking + pending + unknown > 0 || passed < total
  return true
}

function inventoryKeywordMatchesServer(item, keyword = '') {
  const tokens = inventorySearchTokens(keyword)
  if (!tokens.length) return true
  const tags = inventoryImageTag(item.imageCheckSummary || {})
  const haystack = [
    item.title,
    item.comicPathWord,
    item.path,
    ...(Array.isArray(item.author) ? item.author : []),
    ...tags,
  ].join(' ').toLowerCase()
  return tokens.every((token) => {
    const matched = haystack.includes(token.text)
    return token.exclude ? !matched : matched
  })
}

function publicDownloadedItem(item) {
  const { chapterMetadataFiles, ...publicItem } = item
  return publicItem
}

async function enrichDownloadedComicDetails(summary) {
  const chapterImageChecks = {}
  const imageCheckSummary = emptyImageCheckSummary()
  let chapterFiles = []
  try {
    const chaptersDir = path.join(summary.metadataComicDir, 'chapters')
    const entries = await readdir(chaptersDir, { withFileTypes: true })
    chapterFiles = entries
      .filter((entry) => entry.isFile() && path.extname(entry.name).toLowerCase() === '.json')
      .map((entry) => path.join(chaptersDir, entry.name))
  } catch {
    chapterFiles = summary.chapterMetadataFiles || []
  }
  for (const chapterFile of chapterFiles) {
    try {
      const chapter = JSON.parse(await readFile(chapterFile, 'utf8'))
      const chapterUuid = chapterUuidOf(chapter) || path.basename(chapterFile, '.json')
      if (!chapterUuid) continue
      const tag = chapterImageCheckTag(chapter)
      chapterImageChecks[chapterUuid] = tag
      addImageCheckSummary(imageCheckSummary, tag)
    } catch {
      // Ignore broken chapter metadata and keep the page usable.
    }
  }
  let imageCount = summary.imageCount
  if (imageCount == null && summary.path) {
    imageCount = await countImagesUnder(path.join(DOWNLOAD_DIR, summary.path))
  }
  return {
    ...summary,
    imageCount,
    imageCheckSummary,
    chapterImageChecks,
  }
}

async function listDownloaded({ includeDetails = false } = {}) {
  if (config.metadataDir) return listDownloadedFromMetadataDir({ includeDetails })

  const metadataFiles = await walkMatchingFiles(DOWNLOAD_DIR, (file, name) => (
    name === APP_COMIC_METADATA || name === APP_CHAPTER_METADATA
  ))
  const comicFiles = collectComicMetadataFiles(metadataFiles)
  const comics = []
  for (const file of comicFiles) {
    try {
      const comic = normalizeComicMetadata(JSON.parse(await readFile(file, 'utf8')))
      const metadataComicDir = path.dirname(file)
      const relativeComicDir = inferRelativeComicDir({ comic, comicFile: file, metadataComicDir })
      const downloadComicDir = path.join(DOWNLOAD_DIR, relativeComicDir)
      const chapterFiles = collectChapterMetadataFiles(metadataFiles, metadataComicDir)
      const chapterUuids = []
      const imageCheckSummary = emptyImageCheckSummary()
      const chapterImageChecks = {}
      for (const chapterFile of chapterFiles) {
        try {
          const chapter = JSON.parse(await readFile(chapterFile, 'utf8'))
          const chapterUuid = chapterUuidOf(chapter)
          if (!chapterUuid) continue
          chapterUuids.push(chapterUuid)
          if (includeDetails) {
            const tag = chapterImageCheckTag(chapter)
            chapterImageChecks[chapterUuid] = tag
            addImageCheckSummary(imageCheckSummary, tag)
          }
        } catch {
          // Ignore broken chapter metadata and keep the rest of the inventory usable.
        }
      }
      const allChapterUuids = collectAllChapterUuids(comic)
      const remoteChapterTotal = countComicChapters(comic)
      const info = await stat(file)
      const index = await readInventoryIndex(comicPathWordOf(comic))
      const contentUpdatedAt = index.contentUpdatedAt || await newestFileMtime(chapterFiles) || info.mtime.toISOString()
      const summary = {
        path: relativeComicDir,
        metadataComicFile: file,
        metadataComicDir,
        comicPathWord: comicPathWordOf(comic),
        title: comicTitleOf(comic, path.basename(downloadComicDir)),
        cover: comic.comic?.cover || comic.cover || '',
        author: comic.comic?.author || comic.author || [],
        groups: comic.groups || {},
        allChapterUuids,
        chapterUuids,
        chapterCount: chapterFiles.length,
        remoteChapterTotal: remoteChapterTotal || null,
        imageCount: null,
        imageCheckSummary,
        chapterImageChecks,
        metadataUpdatedAt: info.mtime.toISOString(),
        contentUpdatedAt,
        updatedAt: contentUpdatedAt,
        chapterMetadataFiles: chapterFiles,
      }
      comics.push(includeDetails ? await enrichDownloadedComicDetails(summary) : summary)
    } catch (error) {
      console.warn(`skip invalid inventory file ${file}: ${error.message}`)
    }
  }
  return comics.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

async function listDownloadedPage({ page = 1, limit = 10, readFilter = 'all', imageFilter = 'all', keyword = '' } = {}) {
  const pageNumber = Math.max(1, Math.floor(Number(page) || 1))
  const pageSize = clampNumber(limit, 1, 100, 10)
  const progressMap = await listReadingProgress()
  const needsImageCheck = inventoryNeedsImageCheckSearch(keyword) || (imageFilter && imageFilter !== 'all')
  const summaries = await listDownloaded({ includeDetails: false })
  const searchable = needsImageCheck ? await Promise.all(summaries.map(enrichDownloadedComicDetails)) : summaries
  const filtered = searchable
    .filter((item) => inventoryReadMatchesServer(item, readFilter, progressMap))
    .filter((item) => inventoryImageFilterMatchesServer(item, imageFilter))
    .filter((item) => inventoryKeywordMatchesServer(item, keyword))
  const total = filtered.length
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const normalizedPage = Math.max(1, Math.min(totalPages, pageNumber))
  const offset = (normalizedPage - 1) * pageSize
  const items = await Promise.all(filtered.slice(offset, offset + pageSize).map(enrichDownloadedComicDetails))
  return {
    items: items.map(publicDownloadedItem),
    total,
    page: normalizedPage,
    limit: pageSize,
    totalPages,
  }
}

function metadataComicDir(comicPathWord) {
  return path.join(metadataRoot(), 'comics', safeSegment(comicPathWord))
}

function metadataComicFile(comicPathWord) {
  return path.join(metadataComicDir(comicPathWord), APP_COMIC_METADATA)
}

function metadataChaptersDir(comicPathWord) {
  return path.join(metadataComicDir(comicPathWord), 'chapters')
}

function metadataChapterFile(comicPathWord, chapterUuid) {
  return path.join(metadataChaptersDir(comicPathWord), `${safeSegment(chapterUuid)}.json`)
}

async function listDownloadedFromMetadataDir({ includeDetails = true } = {}) {
  const comicsRoot = path.join(metadataRoot(), 'comics')
  let entries = []
  try {
    entries = await readdir(comicsRoot, { withFileTypes: true })
  } catch {
    return []
  }
  const comics = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const comicPathWord = entry.name
    const file = metadataComicFile(comicPathWord)
    try {
      const summary = await downloadedComicSummaryFromMetadataFile(file, comicPathWord)
      comics.push(includeDetails ? await enrichDownloadedComicDetails(summary) : summary)
    } catch (error) {
      console.warn(`skip invalid inventory file ${file}: ${error.message}`)
    }
  }
  return comics.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

function collectAllChapterUuids(comic) {
  normalizeComicMetadata(comic)
  return Object.values(comic.groupsChapters || {})
    .flatMap((chapters) => Array.isArray(chapters) ? chapters : [])
    .map(chapterUuidOf)
    .filter(Boolean)
}

function countComicChapters(comic) {
  normalizeComicMetadata(comic)
  return Object.values(comic.groupsChapters || {})
    .reduce((total, chapters) => total + (Array.isArray(chapters) ? chapters.length : 0), 0)
}

async function writeDownloadedComicMetadata(downloadedComic, comic) {
  if (!downloadedComic.path) return
  normalizeComicMetadata(comic)
  const comicDir = path.join(DOWNLOAD_DIR, downloadedComic.path)
  const metadataFile = appComicMetadataPath(comic, comicDir)
  await atomicWriteJsonIfChanged(metadataFile, appComicMetadataFrom(comic), {
    jobId: 'inventory',
    verify: (metadata) => {
      if (!comicPathWordOf(metadata)) throw new Error('漫画元数据写入校验失败')
    },
  })
}

async function getDownloadedComic(comicPathWord, { refresh = false, token = '' } = {}) {
  if (config.metadataDir) return getDownloadedComicFromMetadataDir(comicPathWord, { refresh, token })

  const downloadedComics = await listDownloaded()
  const downloadedComicSummary = downloadedComics.find((item) => item.comicPathWord === comicPathWord)
  const downloadedComic = downloadedComicSummary ? await enrichDownloadedComicDetails(downloadedComicSummary) : null
  if (!downloadedComic) throw new Error(`本地库存不存在 ${comicPathWord}`)
  if (refresh) {
    const comic = await getComic(comicPathWord)
    await writeDownloadedComicMetadata(downloadedComic, comic)
    return {
      ...markDownloadedChapters(comic, [downloadedComic]),
      source: 'remote',
      downloadedInfo: downloadedComic,
    }
  }

  const metadataComicFile = downloadedComic.metadataComicFile || path.join(metadataRoot(), downloadedComic.path, APP_COMIC_METADATA)
  const comic = normalizeComicMetadata(JSON.parse(await readFile(metadataComicFile, 'utf8')))
  return {
    ...markDownloadedChapters(comic, [downloadedComic]),
    source: 'metadata',
    downloadedInfo: downloadedComic,
  }
}

async function getDownloadedComicFromMetadataDir(comicPathWord, { refresh = false, token = '' } = {}) {
  const file = metadataComicFile(comicPathWord)
  const comic = normalizeComicMetadata(JSON.parse(await readFile(file, 'utf8')))
  const downloadedComic = await enrichDownloadedComicDetails(await downloadedComicSummaryFromMetadataFile(file, comicPathWord))
  if (refresh) {
    const remote = await getComic(comicPathWord)
    await writeDownloadedComicMetadata(downloadedComic, remote)
    return {
      ...markDownloadedChapters(remote, [downloadedComic]),
      source: 'remote',
      downloadedInfo: downloadedComic,
    }
  }
  return {
    ...markDownloadedChapters(comic, [downloadedComic]),
    source: 'metadata',
    downloadedInfo: downloadedComic,
  }
}

async function downloadedComicSummaryFromMetadataFile(file, fallbackPathWord = '') {
  const comic = normalizeComicMetadata(JSON.parse(await readFile(file, 'utf8')))
  const metadataComicDir = path.dirname(file)
  const relativeComicDir = inferRelativeComicDir({ comic, comicFile: file, metadataComicDir })
  const comicPathWord = comicPathWordOf(comic) || fallbackPathWord || path.basename(metadataComicDir)
  let chapterEntries = []
  try {
    chapterEntries = await readdir(path.join(metadataComicDir, 'chapters'), { withFileTypes: true })
  } catch {
    chapterEntries = []
  }
  const chapterUuids = chapterEntries
    .filter((item) => item.isFile() && path.extname(item.name).toLowerCase() === '.json')
    .map((item) => path.basename(item.name, '.json'))
  const info = await stat(file)
  const index = await readInventoryIndex(comicPathWord)
  const chapterFiles = chapterUuids.map((chapterUuid) => path.join(metadataComicDir, 'chapters', `${chapterUuid}.json`))
  const contentUpdatedAt = index.contentUpdatedAt || await newestFileMtime(chapterFiles) || info.mtime.toISOString()
  return {
    path: relativeComicDir,
    metadataComicFile: file,
    metadataComicDir,
    comicPathWord,
    title: comicTitleOf(comic, comicPathWord),
    cover: comic.comic?.cover || comic.cover || '',
    author: comic.comic?.author || comic.author || [],
    groups: comic.groups || {},
    allChapterUuids: collectAllChapterUuids(comic),
    chapterUuids,
    chapterCount: chapterUuids.length,
    remoteChapterTotal: countComicChapters(comic) || null,
    imageCount: null,
    imageCheckSummary: emptyImageCheckSummary(),
    chapterImageChecks: {},
    metadataUpdatedAt: info.mtime.toISOString(),
    contentUpdatedAt,
    updatedAt: contentUpdatedAt,
  }
}

async function findLocalChapter(comicPathWord, chapterUuid) {
  if (config.metadataDir) return findLocalChapterFromMetadataDir(comicPathWord, chapterUuid)

  const metadataFiles = await walk(metadataRoot())
  const chapterFiles = metadataFiles.filter((file) => isChapterMetadataFile(file))
  for (const chapterFile of chapterFiles) {
    try {
      const chapter = JSON.parse(await readFile(chapterFile, 'utf8'))
      if (chapter.comicPathWord !== comicPathWord || chapterUuidOf(chapter) !== chapterUuid) continue
      const metadataChapterDir = path.dirname(chapterFile)
      let downloadChapterDir = metadataChapterDir
      if (config.metadataDir) {
        const downloadedComic = (await listDownloaded()).find((item) => item.comicPathWord === comicPathWord)
        if (!downloadedComic) continue
        const comic = normalizeComicMetadata(JSON.parse(await readFile(downloadedComic.metadataComicFile, 'utf8')))
        const found = findChapter(comic, chapterUuid)
        if (!found) continue
        const groupTitle = cleanName(chapter.groupName || found.chapter.groupName || found.chapter.group_name || found.groupPathWord)
        const chapterTitle = cleanName(chapterTitleOf(chapter, chapterUuid))
        const chapterDir = path.join(DOWNLOAD_DIR, downloadedComic.path, formatPath(config.chapterDirFmt, {
          ...comicDirParams(comic, comicPathWord),
          group_path_word: found.groupPathWord,
          group_title: groupTitle,
          chapter_uuid: chapterUuid,
          chapter_title: chapterTitle,
          order: chapter.order ?? found.chapter.order ?? 1,
        }))
        downloadChapterDir = chapterDir
      }
      const relativeChapterDir = path.relative(DOWNLOAD_DIR, downloadChapterDir)
      const files = (await walk(downloadChapterDir))
        .filter((file) => /\.(webp|jpe?g|png|gif)$/i.test(file))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      return {
        chapter,
        relativeChapterDir,
        metadataChapterFile: chapterFile,
        metadataChapterDir,
        downloadChapterDir,
        files,
      }
    } catch {
      // Ignore broken metadata and continue scanning.
    }
  }
  return null
}

async function findLocalChapterFromMetadataDir(comicPathWord, chapterUuid) {
  const chapterFile = metadataChapterFile(comicPathWord, chapterUuid)
  try {
    const chapter = JSON.parse(await readFile(chapterFile, 'utf8'))
    const comicFile = metadataComicFile(comicPathWord)
    const comic = normalizeComicMetadata(JSON.parse(await readFile(comicFile, 'utf8')))
    const metadataComicDir = path.dirname(comicFile)
    const relativeComicDir = inferRelativeComicDir({ comic, comicFile, metadataComicDir })
    const found = findChapter(comic, chapterUuid)
    if (!found) return null
    const groupTitle = cleanName(chapter.groupName || found.chapter.groupName || found.chapter.group_name || found.groupPathWord)
    const chapterTitle = cleanName(chapterTitleOf(chapter, chapterUuid))
    const downloadChapterDir = path.join(DOWNLOAD_DIR, relativeComicDir, formatPath(config.chapterDirFmt, {
      ...comicDirParams(comic, comicPathWord),
      group_path_word: found.groupPathWord,
      group_title: groupTitle,
      chapter_uuid: chapterUuid,
      chapter_title: chapterTitle,
      order: chapter.order ?? found.chapter.order ?? 1,
    }))
    const files = (await readdir(downloadChapterDir, { withFileTypes: true }))
      .filter((entry) => entry.isFile() && /\.(webp|jpe?g|png|gif)$/i.test(entry.name))
      .map((entry) => path.join(downloadChapterDir, entry.name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    return {
      chapter,
      relativeChapterDir: path.relative(DOWNLOAD_DIR, downloadChapterDir),
      metadataChapterFile: chapterFile,
      metadataChapterDir: path.dirname(chapterFile),
      downloadChapterDir,
      files,
    }
  } catch {
    return null
  }
}

function imageContentType(filePath, fallback = 'image/webp') {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg'
  if (ext === '.png') return 'image/png'
  if (ext === '.gif') return 'image/gif'
  if (ext === '.webp') return 'image/webp'
  return fallback
}

function previewImageUrl(sessionId, index) {
  return `/api/preview-image?sessionId=${encodeURIComponent(sessionId)}&index=${index}`
}

async function getChapterImages({ comicPathWord, chapterUuid, token = '' }) {
  const navigation = await getChapterNavigation({ comicPathWord, chapterUuid })
  const local = await findLocalChapter(comicPathWord, chapterUuid)
  if (local?.files?.length) {
    return {
      source: 'local',
      title: chapterTitleOf(local.chapter, chapterUuid),
      count: local.files.length,
      navigation,
      images: local.files.map((file, index) => ({
        index,
        url: `/api/local-image?path=${encodeURIComponent(path.relative(DOWNLOAD_DIR, file))}`,
      })),
    }
  }

  const chapter = await getChapter(comicPathWord, chapterUuid, token)
  const contents = chapter.chapter?.contents || []
  const words = chapter.chapter?.words || contents.map((_, index) => index)
  const sessionId = `${Date.now()}-${Math.random().toString(16).slice(2)}`
  const images = contents.map((content, index) => ({
    index: Number(words[index] ?? index),
    url: String(content.url || '').replace('.c800x.', '.c1500x.'),
  })).filter((item) => item.url)
  previewSessions.set(sessionId, {
    id: sessionId,
    comicPathWord,
    chapterUuid,
    images,
    createdAt: Date.now(),
  })
  return {
    source: 'remote',
    sessionId,
    title: chapter.chapter?.name || chapter.chapter?.chapter_name || chapterUuid,
    count: images.length,
    navigation,
    images: images.map((_, index) => ({
      index,
      url: previewImageUrl(sessionId, index),
    })),
  }
}

function readingProgressPath(comicPathWord) {
  return path.join(READING_PROGRESS_DIR, `${safeSegment(comicPathWord)}.json`)
}

function normalizeReadingProgress(progress, comicPathWord = '') {
  const readChapters = progress?.readChapters && typeof progress.readChapters === 'object'
    ? progress.readChapters
    : {}
  return {
    comicPathWord: String(progress?.comicPathWord || comicPathWord || ''),
    comicTitle: String(progress?.comicTitle || ''),
    lastChapterUuid: String(progress?.lastChapterUuid || ''),
    lastChapterTitle: String(progress?.lastChapterTitle || ''),
    readChapters,
    updatedAt: String(progress?.updatedAt || ''),
  }
}

async function readReadingProgress(comicPathWord) {
  if (!comicPathWord) return null
  try {
    const progress = JSON.parse(await readFile(readingProgressPath(comicPathWord), 'utf8'))
    return normalizeReadingProgress(progress, comicPathWord)
  } catch {
    return null
  }
}

async function listReadingProgress() {
  let entries = []
  try {
    entries = await readdir(READING_PROGRESS_DIR, { withFileTypes: true })
  } catch {
    return {}
  }
  const result = {}
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    try {
      const progress = normalizeReadingProgress(JSON.parse(await readFile(path.join(READING_PROGRESS_DIR, entry.name), 'utf8')))
      if (progress.comicPathWord) result[progress.comicPathWord] = progress
    } catch {
      // Ignore broken reading state files; they should not block inventory.
    }
  }
  return result
}

async function recordReadingProgress({ comicPathWord, comicTitle = '', chapterUuid, chapterTitle = '' }) {
  if (!comicPathWord || !chapterUuid) throw new Error('comicPathWord and chapterUuid are required')
  const now = new Date().toISOString()
  const current = await readReadingProgress(comicPathWord)
  const progress = normalizeReadingProgress(current, comicPathWord)
  progress.comicPathWord = comicPathWord
  progress.comicTitle = comicTitle || progress.comicTitle
  progress.lastChapterUuid = chapterUuid
  progress.lastChapterTitle = chapterTitle || progress.lastChapterTitle || chapterUuid
  progress.readChapters ||= {}
  progress.readChapters[chapterUuid] = {
    ...(progress.readChapters[chapterUuid] || {}),
    chapterUuid,
    chapterTitle: chapterTitle || progress.readChapters[chapterUuid]?.chapterTitle || chapterUuid,
    enteredAt: progress.readChapters[chapterUuid]?.enteredAt || now,
    updatedAt: now,
  }
  progress.updatedAt = now
  await mkdir(READING_PROGRESS_DIR, { recursive: true })
  const file = readingProgressPath(comicPathWord)
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, JSON.stringify(progress, null, 2))
  await rename(tmp, file)
  return progress
}

async function markAllReadingProgress({ comicPathWord, comicTitle = '', chapters = [] }) {
  if (!comicPathWord || !Array.isArray(chapters) || chapters.length === 0) {
    throw new Error('comicPathWord and chapters are required')
  }
  const now = new Date().toISOString()
  const current = await readReadingProgress(comicPathWord)
  const progress = normalizeReadingProgress(current, comicPathWord)
  progress.comicPathWord = comicPathWord
  progress.comicTitle = comicTitle || progress.comicTitle
  progress.readChapters ||= {}
  for (const chapter of chapters) {
    const chapterUuid = String(chapter.chapterUuid || chapter.uuid || '').trim()
    if (!chapterUuid) continue
    const chapterTitle = String(chapter.chapterTitle || chapter.title || chapterUuid)
    progress.readChapters[chapterUuid] = {
      ...(progress.readChapters[chapterUuid] || {}),
      chapterUuid,
      chapterTitle,
      enteredAt: progress.readChapters[chapterUuid]?.enteredAt || now,
      updatedAt: now,
    }
    progress.lastChapterUuid = chapterUuid
    progress.lastChapterTitle = chapterTitle
  }
  if (!Object.keys(progress.readChapters).length) throw new Error('chapters are required')
  progress.updatedAt = now
  await mkdir(READING_PROGRESS_DIR, { recursive: true })
  const file = readingProgressPath(comicPathWord)
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, JSON.stringify(progress, null, 2))
  await rename(tmp, file)
  return progress
}

async function serveLocalImage(res, relativePath) {
  const filePath = path.resolve(DOWNLOAD_DIR, relativePath || '')
  if (!filePath.startsWith(path.resolve(DOWNLOAD_DIR) + path.sep)) return text(res, 403, 'Forbidden')
  return streamFile(res, filePath, imageContentType(filePath))
}

async function servePreviewImage(res, sessionId, index) {
  const session = previewSessions.get(sessionId)
  const item = session?.images?.[Number(index)]
  if (!session || !item?.url) return text(res, 404, 'Not found')
  const url = new URL(item.url)
  const ext = path.extname(url.pathname).replace('.', '').toLowerCase() || 'webp'
  const fileName = `${String(Number(index) + 1).padStart(3, '0')}.${['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) ? ext : 'webp'}`
  const cachePath = path.join(
    PREVIEW_CACHE_DIR,
    safeSegment(session.comicPathWord),
    safeSegment(session.chapterUuid),
    fileName,
  )
  try {
    const body = await readFile(cachePath)
    return binary(res, 200, body, imageContentType(cachePath))
  } catch {
    const resp = await fetch(item.url)
    if (!resp.ok) throw new Error(`preview image HTTP ${resp.status}: ${item.url}`)
    const contentType = resp.headers.get('content-type') || imageContentType(cachePath)
    const body = Buffer.from(await resp.arrayBuffer())
    await mkdir(path.dirname(cachePath), { recursive: true })
    await writeFile(cachePath, body)
    return binary(res, 200, body, contentType)
  }
}

function markDownloadedChapters(comic, downloadedComics) {
  const comicPathWord = comic.comic?.path_word || comic.comic?.pathWord || comic.path_word || ''
  const downloaded = downloadedComics.find((item) => item.comicPathWord === comicPathWord)
  if (!downloaded) return comic

  const downloadedChapterUuids = new Set(downloaded.chapterUuids || [])
  for (const chapters of Object.values(comic.groupsChapters || {})) {
    for (const chapter of chapters) {
      const uuid = chapterUuidOf(chapter)
      chapter.isDownloaded = downloadedChapterUuids.has(uuid)
      if (downloaded.chapterImageChecks?.[uuid]) chapter.imageCheck = downloaded.chapterImageChecks[uuid]
    }
  }
  comic.isDownloaded = true
  return comic
}

function activeJobKey(job) {
  return `${job.comicPathWord}:${job.chapterUuids?.[0] || ''}`
}

function comicPathWordOf(comic) {
  return comic.comic?.path_word || comic.comic?.pathWord || comic.path_word || comic.pathWord || ''
}

function comicTitleOf(comic, fallback = '') {
  return comic.comic?.name || comic.name || fallback
}

function chapterUuidOf(chapter) {
  return chapter.chapterUuid || chapter.chapter_uuid || chapter.uuid || ''
}

function chapterTitleOf(chapter, fallback = '') {
  return chapter.chapterTitle || chapter.chapter_title || chapter.chapter_name || chapter.name || fallback
}

function chapterOrderOf(chapter, fallback = 1) {
  return chapter.order ?? chapter.ordered ?? chapter.index ?? fallback
}

function appOrderOf(chapter, fallback = 1) {
  const order = Number(chapterOrderOf(chapter, fallback) || 0)
  return order / (order > 9 ? 10 : 1)
}

function normalizeComicMetadata(comic) {
  if (!comic || typeof comic !== 'object') return comic
  if (!comic.groupsChapters && comic.comic?.groups) {
    comic.groupsChapters = comic.comic.groups
  }
  return comic
}

function isComicMetadataFile(file) {
  return path.basename(file) === APP_COMIC_METADATA
}

function isChapterMetadataFile(file, metadataComicDir = '') {
  const name = path.basename(file)
  if (name === APP_CHAPTER_METADATA) return true
  if (config.metadataDir && path.extname(file).toLowerCase() === '.json' && path.basename(path.dirname(file)) === 'chapters') return true
  if (!metadataComicDir || path.extname(file).toLowerCase() !== '.json') return false
  const chaptersDir = path.join(metadataComicDir, 'chapters')
  return isSameOrChild(file, chaptersDir) && name !== APP_COMIC_METADATA
}

function collectComicMetadataFiles(metadataFiles) {
  return metadataFiles.filter(isComicMetadataFile)
}

function collectChapterMetadataFiles(metadataFiles, metadataComicDir) {
  return metadataFiles.filter((candidate) => (
    candidate.startsWith(`${metadataComicDir}${path.sep}`) && isChapterMetadataFile(candidate, metadataComicDir)
  ))
}

function isAppIndependentMetadataDir(metadataComicDir, comicFile) {
  return config.metadataDir && path.basename(comicFile) === APP_COMIC_METADATA && path.basename(path.dirname(metadataComicDir)) === 'comics'
}

function comicDirParams(comic, fallbackPathWord = '') {
  return {
    comic_uuid: comic.comic?.uuid || comic.uuid || '',
    comic_path_word: comicPathWordOf(comic) || fallbackPathWord,
    comic_title: comicTitleOf(comic, fallbackPathWord),
    author: authorText(comic),
  }
}

function inferRelativeComicDir({ comic, comicFile, metadataComicDir }) {
  const explicitDir = comic.comicDownloadDir || comic.comic_download_dir
  if (explicitDir && isSameOrChild(explicitDir, DOWNLOAD_DIR)) return path.relative(DOWNLOAD_DIR, explicitDir)
  if (isAppIndependentMetadataDir(metadataComicDir, comicFile)) return formatPath(config.comicDirFmt, comicDirParams(comic, path.basename(metadataComicDir)))
  return path.relative(metadataRoot(), metadataComicDir)
}

function appChapterMetadataFrom({ comic, groupPathWord, groupTitle, groupSize, chapterMeta, chapterUuid, chapterTitle, order, chapterSize = 0 }) {
  const statusValue = comic.comic?.status?.value ?? comic.status?.value ?? 0
  return {
    chapterUuid,
    chapterTitle,
    chapterSize,
    comicUuid: comic.comic?.uuid || comic.uuid || '',
    comicTitle: comicTitleOf(comic, ''),
    comicPathWord: comicPathWordOf(comic),
    groupPathWord,
    groupName: groupTitle,
    groupSize: chapterMeta.count ?? groupSize,
    order: Number(order || 0),
    comicStatus: Number(statusValue) === 0 ? 'ongoing' : 'completed',
    isPdfExported: Boolean(chapterMeta.isPdfExported),
    isCbzExported: Boolean(chapterMeta.isCbzExported),
  }
}

function appComicMetadataFrom(comic) {
  const metadata = structuredClone(comic)
  metadata.comic ||= {}
  metadata.comic.groups = {}
  for (const [groupPathWord, chapters] of Object.entries(comic.groupsChapters || {})) {
    const group = comic.groups?.[groupPathWord]
    metadata.comic.groups[groupPathWord] = chapters.map((chapter, index) => {
      const chapterUuid = chapterUuidOf(chapter)
      const groupTitle = group?.name || group?.title || chapter.groupName || chapter.group_name || groupPathWord
      const order = appOrderOf(chapter, index + 1)
      return appChapterMetadataFrom({
        comic,
        groupPathWord,
        groupTitle,
        groupSize: chapters.length,
        chapterMeta: chapter,
        chapterUuid,
        chapterTitle: chapterTitleOf(chapter, chapterUuid),
        order,
        chapterSize: chapter.size || chapter.chapterSize || 0,
      })
    })
  }
  delete metadata.groupsChapters
  delete metadata.isDownloaded
  delete metadata.comicDownloadDir
  delete metadata.comic_download_dir
  return metadata
}

function appComicMetadataPath(comic, comicDir) {
  if (config.metadataDir) {
    return path.join(metadataRoot(), 'comics', comicPathWordOf(comic), APP_COMIC_METADATA)
  }
  return path.join(comicDir, APP_COMIC_METADATA)
}

function appChapterMetadataPath(comic, chapterUuid, chapterDir) {
  if (config.metadataDir) {
    return path.join(metadataRoot(), 'comics', comicPathWordOf(comic), 'chapters', `${chapterUuid}.json`)
  }
  return path.join(chapterDir, APP_CHAPTER_METADATA)
}

function buildChapterNavigation(comic, chapterUuid, downloadedChapterUuids = []) {
  normalizeComicMetadata(comic)
  const downloaded = new Set(downloadedChapterUuids)
  const chapters = []
  for (const [groupPathWord, groupChapters] of Object.entries(comic.groupsChapters || {})) {
    for (const chapter of groupChapters || []) {
      const uuid = chapterUuidOf(chapter)
      if (!uuid) continue
      chapters.push({
        chapterUuid: uuid,
        title: chapterTitleOf(chapter, uuid),
        groupPathWord,
        isDownloaded: downloaded.has(uuid),
      })
    }
  }
  const index = chapters.findIndex((chapter) => chapter.chapterUuid === chapterUuid)
  if (index < 0) return { prev: null, next: null }
  return {
    prev: chapters[index - 1] || null,
    next: chapters[index + 1] || null,
  }
}

async function getChapterNavigation({ comicPathWord, chapterUuid }) {
  if (config.metadataDir) {
    try {
      const comicFile = metadataComicFile(comicPathWord)
      const comic = normalizeComicMetadata(JSON.parse(await readFile(comicFile, 'utf8')))
      const downloadedComic = await downloadedComicSummaryFromMetadataFile(comicFile, comicPathWord)
      return buildChapterNavigation(comic, chapterUuid, downloadedComic.chapterUuids || [])
    } catch {
      return { prev: null, next: null }
    }
  }

  try {
    const downloadedComics = await listDownloaded()
    const downloadedComic = downloadedComics.find((item) => item.comicPathWord === comicPathWord)
    if (downloadedComic?.metadataComicFile) {
      const comic = normalizeComicMetadata(JSON.parse(await readFile(downloadedComic.metadataComicFile, 'utf8')))
      return buildChapterNavigation(comic, chapterUuid, downloadedComic.chapterUuids || [])
    }
  } catch {
    // Fall back to remote metadata below.
  }

  try {
    const comic = await getComic(comicPathWord)
    const downloaded = (await listDownloaded()).find((item) => item.comicPathWord === comicPathWord)
    return buildChapterNavigation(comic, chapterUuid, downloaded?.chapterUuids || [])
  } catch {
    return { prev: null, next: null }
  }
}

function updateInventory(update, patch) {
  Object.assign(update, patch, { updatedAt: new Date().toISOString() })
  emit('inventoryUpdate', publicInventoryUpdate(update))
}

function startInventoryUpdate({ token = '', scope = 'downloadedGroups' } = {}) {
  const running = [...inventoryUpdates.values()].find((update) => update.status === 'running')
  if (running) return running

  const update = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    status: 'running',
    total: 0,
    current: 0,
    groupCurrent: 0,
    groupTotal: null,
    chapterDownloaded: 0,
    chapterTotal: null,
    pendingChapters: 0,
    aggregateChapterDownloaded: 0,
    aggregateChapterTotal: 0,
    aggregatePendingChapters: 0,
    created: 0,
    skipped: 0,
    currentTitle: '',
    message: '准备更新库存',
    scope,
    errors: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  inventoryUpdates.set(update.id, update)
  emit('inventoryUpdate', publicInventoryUpdate(update))
  runInventoryUpdate(update, { token, scope }).catch((error) => {
    updateInventory(update, {
      status: 'failed',
      message: error.message,
      errors: [{ title: '更新库存失败', error: error.message }],
    })
  })
  return update
}

async function runInventoryUpdate(update, { token = '', scope = 'downloadedGroups' } = {}) {
  updateInventory(update, {
    message: '正在扫描本地库存',
  })
  const downloadedComics = await listDownloaded()
  updateInventory(update, {
    total: downloadedComics.length,
    current: 0,
    groupCurrent: 0,
    groupTotal: null,
    chapterDownloaded: 0,
    chapterTotal: null,
    pendingChapters: 0,
    aggregateChapterDownloaded: 0,
    aggregateChapterTotal: 0,
    aggregatePendingChapters: 0,
    message: downloadedComics.length === 0 ? '没有本地库存' : '正在获取最新章节',
  })
  const activeKeys = new Set(
    [...jobs.values()]
      .filter((job) => !job.deleted && job.status !== 'completed')
      .map(activeJobKey),
  )
  const createdJobs = []
  const skipped = []
  let aggregateChapterDownloaded = 0
  let aggregateChapterTotal = 0
  let aggregatePendingChapters = 0

  for (const [index, downloadedComic] of downloadedComics.entries()) {
    const comicPathWord = downloadedComic.comicPathWord
    if (!comicPathWord) continue
    updateInventory(update, {
      current: index + 1,
      groupCurrent: 0,
      groupTotal: null,
      chapterDownloaded: downloadedComic.chapterCount || 0,
      chapterTotal: downloadedComic.remoteChapterTotal || null,
      pendingChapters: 0,
      currentTitle: downloadedComic.title || comicPathWord,
      message: `检查 ${downloadedComic.title || comicPathWord}`,
    })

    try {
      const comic = await getComic(comicPathWord)
      await writeDownloadedComicMetadata(downloadedComic, comic)
      const chapterUuids = []
      const groupEntries = Object.entries(comic.groupsChapters || {})
      const consideredGroups = scope === 'allGroups'
        ? groupEntries
        : groupEntries.filter(([, chapters]) => chapters.some((chapter) => chapter.isDownloaded === true))
      const chapterTotal = consideredGroups.reduce((total, [, chapters]) => total + chapters.length, 0)
      let chapterDownloaded = 0

      updateInventory(update, {
        groupCurrent: 0,
        groupTotal: consideredGroups.length,
        chapterDownloaded: 0,
        chapterTotal,
        pendingChapters: 0,
      })

      for (const [groupIndex, [, chapters]] of consideredGroups.entries()) {
        for (const chapter of chapters) {
          if (chapter.isDownloaded === true) {
            chapterDownloaded += 1
            continue
          }
          const uuid = chapterUuidOf(chapter)
          const key = `${comicPathWord}:${uuid}`
          if (uuid && !activeKeys.has(key)) {
            chapterUuids.push(uuid)
            activeKeys.add(key)
          }
        }
        updateInventory(update, {
          groupCurrent: groupIndex + 1,
          groupTotal: consideredGroups.length,
          chapterDownloaded,
          chapterTotal,
          pendingChapters: chapterUuids.length,
          message: `检查 ${downloadedComic.title || comicPathWord}`,
        })
      }

      const batchId = `${update.id}-${comicPathWord}`
      const nextJobs = createChapterJobs({ comicPathWord, chapterUuids, token, batchId })
      if (nextJobs.length > 0) {
        jobBatches.set(batchId, {
          id: batchId,
          comicPathWord,
          requestedChapterUuids: chapterUuids,
          createdJobIds: nextJobs.map((job) => job.id),
          createdAt: new Date().toISOString(),
          source: 'inventory-update',
        })
      }
      for (const job of nextJobs) startJob(job)
      createdJobs.push(...nextJobs.map(publicJob))
      aggregateChapterDownloaded += chapterDownloaded
      aggregateChapterTotal += chapterTotal
      aggregatePendingChapters += chapterUuids.length
      updateInventory(update, {
        created: createdJobs.length,
        pendingChapters: chapterUuids.length,
        aggregateChapterDownloaded,
        aggregateChapterTotal,
        aggregatePendingChapters,
      })
      if (config.updateDownloadedComicsIntervalSec > 0) await sleep(config.updateDownloadedComicsIntervalSec)
    } catch (error) {
      aggregateChapterDownloaded += downloadedComic.chapterCount || 0
      if (downloadedComic.remoteChapterTotal) aggregateChapterTotal += downloadedComic.remoteChapterTotal
      skipped.push({
        comicPathWord,
        title: downloadedComic.title,
        error: error.message,
      })
      updateInventory(update, {
        skipped: skipped.length,
        errors: skipped.slice(-5),
        groupCurrent: 0,
        groupTotal: null,
        chapterDownloaded: downloadedComic.chapterCount || 0,
        chapterTotal: downloadedComic.remoteChapterTotal || null,
        pendingChapters: 0,
        aggregateChapterDownloaded,
        aggregateChapterTotal,
        aggregatePendingChapters,
      })
      if (config.updateDownloadedComicsIntervalSec > 0) await sleep(config.updateDownloadedComicsIntervalSec)
    }
  }

  updateInventory(update, {
    status: 'completed',
    current: downloadedComics.length,
    groupCurrent: 0,
    groupTotal: null,
    chapterDownloaded: aggregateChapterDownloaded,
    chapterTotal: aggregateChapterTotal || null,
    pendingChapters: aggregatePendingChapters,
    aggregateChapterDownloaded,
    aggregateChapterTotal,
    aggregatePendingChapters,
    created: createdJobs.length,
    skipped: skipped.length,
    errors: skipped.slice(-5),
    currentTitle: '',
    message: skipped.length > 0 ? `完成，跳过 ${skipped.length} 部` : '更新完成',
  })
}

async function downloadImage(url, filePath) {
  if (!url) throw new Error('图片地址为空')
  const resp = await fetch(url)
  if (!resp.ok) throw new Error(`image HTTP ${resp.status}: ${url}`)
  const contentType = resp.headers.get('content-type') || ''
  const normalizedContentType = contentType.toLowerCase()
  if (!normalizedContentType.startsWith('image/')) throw new Error(`图片响应类型异常 ${contentType || 'unknown'}: ${url}`)
  const ext = config.downloadFormat === 'Jpeg' ? 'jpg' : (normalizedContentType.includes('jpeg') || normalizedContentType.includes('jpg') ? 'jpg' : 'webp')
  const target = filePath.replace(/\.[^.]+$/, `.${ext}`)
  await mkdir(path.dirname(target), { recursive: true })
  if (config.downloadFormat === 'Jpeg' && normalizedContentType.includes('webp')) {
    throw new Error('Web 版暂未实现 webp 转 jpg，请使用 Webp 下载格式')
  }
  const tmp = `${target}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const body = Buffer.from(await resp.arrayBuffer())
  if (body.length <= 0) throw new Error(`图片内容为空: ${url}`)
  await writeFile(tmp, body)
  const tmpInfo = await stat(tmp)
  if (!tmpInfo.isFile() || tmpInfo.size <= 0) throw new Error(`图片临时文件无效: ${url}`)
  await rename(tmp, target)
  const targetInfo = await stat(target)
  if (!targetInfo.isFile() || targetInfo.size <= 0) throw new Error(`图片落盘失败: ${path.basename(target)}`)
  return target
}

async function validateDownloadedImages({ chapterDir, files, expectedCount, chapterTitle }) {
  const uniqueFiles = [...new Set(files.map((file) => path.resolve(file)))]
  if (uniqueFiles.length !== expectedCount) {
    throw new Error(`章节图片数量异常：${chapterTitle} ${uniqueFiles.length}/${expectedCount}`)
  }
  for (const file of uniqueFiles) {
    const info = await stat(file)
    if (!info.isFile() || info.size <= 0) throw new Error(`章节图片文件无效：${chapterTitle} ${path.basename(file)}`)
  }
  const entries = await readdir(chapterDir, { withFileTypes: true })
  const validImages = entries.filter((entry) => entry.isFile() && /\.(webp|jpe?g|png|gif)$/i.test(entry.name))
  if (validImages.length < expectedCount) {
    throw new Error(`章节落盘图片不足：${chapterTitle} ${validImages.length}/${expectedCount}`)
  }
}

async function hasIdentify() {
  if (hasIdentifyCache !== null) return hasIdentifyCache
  try {
    await execFileAsync('identify', ['-version'])
    hasIdentifyCache = true
  } catch {
    hasIdentifyCache = false
  }
  return hasIdentifyCache
}

async function imageSignature(filePath) {
  const fd = await open(filePath, 'r')
  try {
    const buffer = Buffer.alloc(12)
    const { bytesRead } = await fd.read(buffer, 0, buffer.length, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await fd.close()
  }
}

function validImageSignature(filePath, signature) {
  const ext = path.extname(filePath).toLowerCase()
  const hex = signature.toString('hex')
  if (ext === '.webp') return /^52494646[0-9a-f]{8}57454250/i.test(hex)
  if (ext === '.jpg' || ext === '.jpeg') return /^ffd8ff/i.test(hex)
  if (ext === '.png') return /^89504e470d0a1a0a/i.test(hex)
  if (ext === '.gif') return /^474946383761|^474946383961/i.test(hex)
  return true
}

async function checkImageFile(filePath) {
  let info
  try {
    info = await stat(filePath)
  } catch (error) {
    return { ok: false, reason: `missing: ${error.message}` }
  }
  if (!info.isFile() || info.size <= 0) return { ok: false, reason: 'empty_or_missing' }
  const signature = await imageSignature(filePath)
  if (!validImageSignature(filePath, signature)) return { ok: false, reason: 'bad_signature' }
  if (await hasIdentify()) {
    try {
      const { stdout } = await execFileAsync('identify', ['-quiet', '-format', '%w %h', filePath])
      const [width, height] = stdout.trim().split(/\s+/).map(Number)
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return { ok: false, reason: 'invalid_dimensions' }
      }
      return { ok: true, width, height, mode: 'imagemagick' }
    } catch (error) {
      return { ok: false, reason: `decode_failed: ${error.message}` }
    }
  }
  return { ok: true, mode: 'signature' }
}

function normalizeImageCheckStatus(imageCheck) {
  const status = String(imageCheck?.status || 'unknown')
  return ['passed', 'failed', 'pending', 'checking', 'unknown'].includes(status) ? status : 'unknown'
}

function chapterImageCheckTag(chapter) {
  const imageCheck = chapter?.imageCheck || {}
  const status = normalizeImageCheckStatus(imageCheck)
  return {
    status,
    checkedAt: String(imageCheck.checkedAt || ''),
    total: Number(imageCheck.total || 0),
    failed: Number(imageCheck.failed || 0),
  }
}

function emptyImageCheckSummary() {
  return {
    passed: 0,
    failed: 0,
    checking: 0,
    pending: 0,
    unknown: 0,
    total: 0,
  }
}

function addImageCheckSummary(summary, tag) {
  const status = normalizeImageCheckStatus(tag)
  summary[status] = (summary[status] || 0) + 1
  summary.total += 1
  return summary
}

async function writeChapterImageCheck(local, imageCheck, jobId = 'image-check') {
  if (!local?.metadataChapterFile) throw new Error('章节元数据不存在')
  await withLock(fileLocks, path.resolve(local.metadataChapterFile), async () => {
    const current = JSON.parse(await readFile(local.metadataChapterFile, 'utf8'))
    current.imageCheck = imageCheck
    await atomicWriteFile(local.metadataChapterFile, JSON.stringify(current, null, 2), { jobId })
    const metadata = JSON.parse(await readFile(local.metadataChapterFile, 'utf8'))
    if (chapterUuidOf(metadata) !== chapterUuidOf(local.chapter)) throw new Error('章节元数据检查状态写入校验失败')
    if (!metadata.imageCheck?.status) throw new Error('章节图片检查状态缺失')
    local.chapter = current
  })
}

async function runImageCheckJob(job) {
  try {
    updateImageCheckJob(job, { status: 'running', message: '读取章节文件' })
    const local = await findLocalChapter(job.comicPathWord, job.chapterUuid)
    if (!local?.files?.length) {
      throw new Error('找不到本地章节图片')
    }
    await writeChapterImageCheck(local, {
      status: 'checking',
      checkedAt: '',
      checkerVersion: 1,
      mode: await hasIdentify() ? 'imagemagick' : 'signature',
      total: local.files.length,
      passed: 0,
      failed: 0,
      failedFiles: [],
    }, job.id)
    updateImageCheckJob(job, { total: local.files.length, checked: 0, failed: 0, message: '检查图片' })
    const failedFiles = []
    let passed = 0
    for (const [index, file] of local.files.entries()) {
      const result = await checkImageFile(file)
      if (result.ok) {
        passed += 1
      } else {
        failedFiles.push({
          index: index + 1,
          file: path.basename(file),
          reason: result.reason,
        })
      }
      updateImageCheckJob(job, {
        checked: index + 1,
        failed: failedFiles.length,
        message: `检查图片 ${index + 1}/${local.files.length}`,
      })
    }
    const imageCheck = {
      status: failedFiles.length ? 'failed' : 'passed',
      checkedAt: new Date().toISOString(),
      checkerVersion: 1,
      mode: await hasIdentify() ? 'imagemagick' : 'signature',
      total: local.files.length,
      passed,
      failed: failedFiles.length,
      failedFiles,
    }
    await writeChapterImageCheck(local, imageCheck, job.id)
    updateImageCheckJob(job, {
      status: failedFiles.length ? 'failed' : 'completed',
      checked: local.files.length,
      failed: failedFiles.length,
      message: failedFiles.length ? `发现异常图片 ${failedFiles.length}` : '检查通过',
    })
  } catch (error) {
    updateImageCheckJob(job, { status: 'failed', message: error.message })
  }
}

async function enqueueInventoryImageChecks() {
  const downloadedComics = await listDownloaded({ includeDetails: true })
  const queued = []
  const skipped = []
  for (const comic of downloadedComics) {
    for (const chapterUuid of comic.chapterUuids || []) {
      const tag = comic.chapterImageChecks?.[chapterUuid]
      if (tag?.status === 'passed') {
        skipped.push({ comicPathWord: comic.comicPathWord, chapterUuid, reason: 'passed' })
        continue
      }
      const job = enqueueImageCheck({
        comicPathWord: comic.comicPathWord,
        chapterUuid,
        chapterTitle: chapterUuid,
        reason: 'inventory-full-check',
      })
      if (job) queued.push(publicImageCheckJob(job))
    }
  }
  return { queued, skipped, summary: latestImageCheckSummary() }
}

async function runWithConcurrency(items, concurrency, worker) {
  let cursor = 0
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      await worker(items[index], index)
    }
  })
  await Promise.all(workers)
}

function isSameOrChild(filePath, root) {
  const resolvedPath = path.resolve(filePath)
  const resolvedRoot = path.resolve(root)
  return resolvedPath === resolvedRoot || resolvedPath.startsWith(`${resolvedRoot}${path.sep}`)
}

async function moveForcedChapterAside({ comicPathWord, chapterUuid, comicDir, metadataComicDir, chapterDir, metadataChapterFile, metadataChapterDir }) {
  const candidates = []
  const local = await findLocalChapter(comicPathWord, chapterUuid)
  if (local?.downloadChapterDir) candidates.push(local.downloadChapterDir)
  if (local?.metadataChapterFile) candidates.push(local.metadataChapterFile)
  else if (local?.metadataChapterDir) candidates.push(local.metadataChapterDir)
  candidates.push(chapterDir, metadataChapterFile || metadataChapterDir)

  const allowedRoots = [DOWNLOAD_DIR, metadataRoot()]
  const protectedDirs = [DOWNLOAD_DIR, metadataRoot(), comicDir, metadataComicDir].map((item) => path.resolve(item))
  const unique = [...new Set(candidates.map((item) => path.resolve(item)).filter((item) => (
    allowedRoots.some((root) => isSameOrChild(item, root)) && !protectedDirs.includes(item)
  )))]

  for (const dir of unique) {
    await moveAside(dir, 'redownload')
  }
}

async function runJob(job, { comicPathWord, chapterUuids, token, force = false }) {
  try {
    updateJob(job, { status: 'running', stage: 'fetching_comic', message: '读取漫画信息' })
    const comic = await getComic(comicPathWord)
    const comicTitle = cleanName(comic.comic?.name || comic.name || comicPathWord)
    const baseParams = {
      comic_uuid: comic.comic?.uuid || comic.uuid || '',
      comic_path_word: comic.comic?.path_word || comic.comic?.pathWord || comicPathWord,
      comic_title: comic.comic?.name || comic.name || comicPathWord,
      author: authorText(comic),
    }
    job.comicTitle = comicTitle
    const relativeComicDir = formatPath(config.comicDirFmt, baseParams)
    const comicDir = path.join(DOWNLOAD_DIR, relativeComicDir)
    const metadataComicFile = appComicMetadataPath(comic, comicDir)
    const metadataComicDir = path.dirname(metadataComicFile)
    await mkdir(comicDir, { recursive: true })
    await mkdir(metadataComicDir, { recursive: true })
    await atomicWriteJson(metadataComicFile, appComicMetadataFrom(comic), {
      jobId: job.id,
      verify: (metadata) => {
        if (!comicPathWordOf(metadata)) throw new Error('漫画元数据写入校验失败')
      },
    })
    updateJob(job, { stage: 'comic_ready', message: '漫画信息已获取' })

    for (const chapterUuid of chapterUuids) {
      await withLock(chapterLocks, `${comicPathWord}:${chapterUuid}`, async () => {
      const found = findChapter(comic, chapterUuid)
      if (!found) throw new Error(`找不到章节 ${chapterUuid}`)

      const chapterMeta = found.chapter
      const groupChapters = comic.groupsChapters?.[found.groupPathWord] || []
      const group = comic.groups?.[found.groupPathWord]
      const groupTitle = cleanName(group?.name || group?.title || chapterMeta.group_name || found.groupPathWord)
      const chapterTitle = cleanName(chapterTitleOf(chapterMeta, chapterUuid))
      const order = appOrderOf(chapterMeta, groupChapters.findIndex((item) => chapterUuidOf(item) === chapterUuid) + 1 || job.doneChapters + 1)
      updateJob(job, { chapterUuid, chapterTitle })

      updateJob(job, { stage: 'fetching_chapter', message: `读取章节 ${chapterTitle}` })
      const chapter = await getChapter(comicPathWord, chapterUuid, token)
      const contents = chapter.chapter?.contents || []
      const words = chapter.chapter?.words || contents.map((_, index) => index)
      if (contents.length === 0) throw new Error(`章节没有图片：${chapterTitle}`)
      for (const [index, content] of contents.entries()) {
        if (!content?.url) throw new Error(`章节图片地址为空：${chapterTitle} #${index + 1}`)
      }
      job.totalImages += contents.length

      const chapterDir = path.join(comicDir, formatPath(config.chapterDirFmt, {
        ...baseParams,
        group_path_word: found.groupPathWord,
        group_title: groupTitle,
        chapter_uuid: chapterUuid,
        chapter_title: chapterTitle,
        order,
      }))
      const metadataChapterFile = appChapterMetadataPath(comic, chapterUuid, chapterDir)
      const metadataChapterDir = path.dirname(metadataChapterFile)
      const imageJobs = contents.map((content, i) => {
        const imageUrl = String(content.url || '').replace('.c800x.', '.c1500x.')
        const index = Number(words[i] ?? i) + 1
        return {
          chapterUuid,
          chapterTitle,
          index,
          url: imageUrl,
          filePath: path.join(chapterDir, `${String(index).padStart(3, '0')}.webp`),
          status: 'pending',
          error: '',
          updatedAt: new Date().toISOString(),
        }
      })
      const imageOffset = job.images.length
      job.images.push(...imageJobs)
      updateJob(job, { stage: 'chapter_ready', totalImages: job.totalImages, message: `章节图片已获取 ${chapterTitle}` })

      if (force) {
        updateJob(job, { stage: 'preparing_chapter', message: `移动旧章节 ${chapterTitle}` })
        await moveForcedChapterAside({ comicPathWord, chapterUuid, comicDir, metadataComicDir, chapterDir, metadataChapterFile, metadataChapterDir })
      }

      const downloadedFiles = []
      updateJob(job, { stage: 'downloading_images', message: `下载 ${chapterTitle} ${job.doneImages}/${job.totalImages}` })
      await runWithConcurrency(imageJobs, config.imgConcurrency, async (imageJob, i) => {
        const absoluteImageIndex = imageOffset + i
        updateJobImage(job, absoluteImageIndex, { status: 'running', error: '' })
        try {
          const downloadedFile = await downloadImage(imageJob.url, imageJob.filePath)
          downloadedFiles.push(downloadedFile)
          job.doneImages += 1
          updateJobImage(job, absoluteImageIndex, { status: 'completed', filePath: downloadedFile })
          updateJob(job, { doneImages: job.doneImages, message: `下载 ${chapterTitle} ${job.doneImages}/${job.totalImages}` })
          if (config.imgDownloadIntervalSec > 0) await sleep(config.imgDownloadIntervalSec)
        } catch (error) {
          updateJobImage(job, absoluteImageIndex, { status: 'failed', error: error.message })
          throw error
        }
      })
      await validateDownloadedImages({ chapterDir, files: downloadedFiles, expectedCount: contents.length, chapterTitle })
      updateJob(job, { stage: 'images_ready', message: `图片下载完成 ${chapterTitle}` })

      await mkdir(metadataChapterDir, { recursive: true })
      const appChapterMetadata = appChapterMetadataFrom({
        comic,
        groupPathWord: found.groupPathWord,
        groupTitle,
        groupSize: (comic.groupsChapters?.[found.groupPathWord] || []).length,
        chapterMeta,
        chapterUuid,
        chapterTitle,
        order,
        chapterSize: contents.length || chapterMeta.size || chapterMeta.chapterSize || 0,
      })
      updateJob(job, { stage: 'writing_metadata', message: `写入元数据 ${chapterTitle}` })
      await atomicWriteJson(metadataChapterFile, appChapterMetadata, {
        jobId: job.id,
        verify: (metadata) => {
          if (chapterUuidOf(metadata) !== chapterUuid) throw new Error(`章节元数据写入校验失败：${chapterTitle}`)
        },
      })
      await writeInventoryContentIndex(comicPathWord, { contentUpdatedAt: new Date().toISOString() })
      updateJob(job, { stage: 'metadata_ready', message: `元数据写入完成 ${chapterTitle}` })
      enqueueImageCheck({ comicPathWord, chapterUuid, chapterTitle, reason: 'download-completed' })
      job.doneChapters += 1
      updateJob(job, { doneChapters: job.doneChapters })
      if (config.chapterDownloadIntervalSec > 0) await sleep(config.chapterDownloadIntervalSec)
      })
    }

    validateJobCompletion(job)
    updateJob(job, { status: 'completed', stage: 'completed', message: '下载完成' })
  } catch (error) {
    updateJob(job, { status: 'failed', stage: 'failed', message: error.message })
  }
}

// 静态文件：ETag（内容哈希）+ Cache-Control: no-cache（每次带 If-None-Match 校验，没变就 304，改了立刻生效）+ 预压缩（br / gzip）。
// 以前每个标签页都完整下载 index.html / app.js / style.css（~525KB，没有压缩也没有校验头），一百个页面就是 52MB，而且浏览器也没法缓存编译结果。
// 每个文件按 mtime+大小缓存一份「内容 + ETag + 压缩版」，文件变了自动重算。
const staticCache = new Map()   // filePath → { mtimeMs, size, etag, type, raw, br, gzip }
const STATIC_TYPES = { '.css': 'text/css', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.svg': 'image/svg+xml', '.json': 'application/json' }
const COMPRESSIBLE_STATIC = new Set(['.css', '.html', '.js', '.mjs', '.svg', '.json'])

async function loadStaticEntry(filePath, info) {
  const cached = staticCache.get(filePath)
  if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size) return cached
  const raw = await readFile(filePath)
  const ext = path.extname(filePath)
  const entry = {
    mtimeMs: info.mtimeMs,
    size: info.size,
    etag: `"${createHash('sha1').update(raw).digest('hex').slice(0, 20)}"`,
    type: `${STATIC_TYPES[ext] || 'application/octet-stream'}${STATIC_TYPES[ext] ? '; charset=utf-8' : ''}`,
    raw,
    br: null,
    gzip: null,
  }
  if (COMPRESSIBLE_STATIC.has(ext) && raw.length >= 1024) {
    // 一次性压好（这个文件没变就一直用）：br 质量 6，体积比 gzip 小一截、压一次也就一百来毫秒
    entry.br = await new Promise((resolve) => brotliCompress(raw, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 6, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.length } }, (error, out) => resolve(error ? null : out)))
    entry.gzip = await new Promise((resolve) => gzip(raw, { level: 9 }, (error, out) => resolve(error ? null : out)))
  }
  staticCache.set(filePath, entry)
  return entry
}

async function serveStatic(req, res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.slice(1)
  const filePath = path.normalize(path.join(STATIC_DIR, relative))
  if (!filePath.startsWith(STATIC_DIR)) return text(res, 403, 'Forbidden')
  try {
    const info = await stat(filePath)
    if (!info.isFile()) return text(res, 404, 'Not found')
    const entry = await loadStaticEntry(filePath, info)
    if (etagMatches(req, entry.etag)) return sendNotModified(res, entry.etag, { Vary: 'Accept-Encoding' })
    const accepts = acceptedEncodings(req)
    const encoding = accepts.br && entry.br ? 'br' : accepts.gzip && entry.gzip ? 'gzip' : ''
    const body = encoding === 'br' ? entry.br : encoding === 'gzip' ? entry.gzip : entry.raw
    res.writeHead(200, webHeaders({
      'Content-Type': entry.type,
      'Content-Length': body.length,
      ETag: entry.etag,
      'Cache-Control': 'no-cache',
      Vary: 'Accept-Encoding',
      ...(encoding ? { 'Content-Encoding': encoding } : {}),
    }))
    res.end(body)
  } catch {
    text(res, 404, 'Not found')
  }
}

// 导入页的「已有合集」列表只取最新的这些条目（以前写的是 limit: 0，实际效果也是 50）
const IMPORT_LIST_LIMIT = 50

// 导入页的「已有合集」候选：只读内存索引，不看索引状态。
// 重建中（building）、重建失败（failed）时内存里仍是上一份完整索引（重建完成才整体替换），
// 候选列表旧几分钟无所谓——这里绝不能为了「新」去扫描全库：库有几十万条时，那条回退路径
// 会让服务长时间无响应（事件循环被逐条写标签库卡住）、响应体超过 V8 单个字符串上限。
// 索引还没建过（items 为空）就返回空数组，和媒体库主列表一致，建好索引再看。
async function scanLibraryItemsWithTags({ type = 'all', tag = '' } = {}) {
  return searchLibraryIndex({
    type,
    tag,
    keyword: '',
    sourceProfile: '',
    page: 1,
    limit: IMPORT_LIST_LIMIT,
    sort: 'imported_desc',
  }).items
}

function libraryIndexPath(version = 0) {
  return `${LIBRARY_INDEX_BASE}.${version}.json`
}

// 缓存是 NDJSON（一行一条）：条目数上来后整体 JSON.stringify 会撞上 V8 单个字符串约 512MB 的上限，
// 而这和机器内存多大无关。逐行写、逐行读，内存里只有解析好的对象。
// 第一行是头（schema 4），之后每行 {"k":"i"|"s"|"w","v":...}：条目 / 系列 / 合并候选分组。
const LIBRARY_INDEX_SCHEMA = 4

function libraryIndexNdjsonPath(version = 0) {
  return `${LIBRARY_INDEX_BASE}.${version}.ndjson`
}

async function readLibraryIndexNdjson(filePath) {
  const stream = createReadStream(filePath, { encoding: 'utf8' })
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity })
  let header = null
  const items = []
  const series = []
  const workGroups = []
  try {
    for await (const line of lines) {
      if (!line) continue
      const row = JSON.parse(line)
      if (!header) {
        if (row?.schema !== LIBRARY_INDEX_SCHEMA) throw new Error('unsupported library index schema')
        header = row
      } else if (row.k === 'i') items.push(row.v)
      else if (row.k === 's') series.push(row.v)
      else if (row.k === 'w') workGroups.push(row.v)
    }
  } finally {
    lines.close()
    stream.destroy()
  }
  if (!header) throw new Error('empty library index')
  if (items.length !== Number(header.itemCount)) throw new Error('library index is truncated')
  return { ...header, items, series, workGroups }
}

async function writeLibraryIndexNdjson(filePath, payload) {
  const stream = createWriteStream(filePath, { encoding: 'utf8' })
  let failure = null
  stream.on('error', (error) => { failure = error })
  const write = async (value) => {
    if (failure) throw failure
    if (!stream.write(`${JSON.stringify(value)}\n`)) {
      await new Promise((resolve) => stream.once('drain', resolve))
    }
  }
  const { items, series, workGroups, ...header } = payload
  await write({ ...header, schema: LIBRARY_INDEX_SCHEMA })
  for (const item of items) await write({ k: 'i', v: item })
  for (const entry of series) await write({ k: 's', v: entry })
  for (const group of workGroups) await write({ k: 'w', v: group })
  await new Promise((resolve, reject) => {
    stream.once('error', reject)
    stream.end(resolve)
  })
  if (failure) throw failure
}

function applyLibraryIndexPayload(payload, filePath) {
  libraryIndexState.items = payload.items.map(normalizeLibraryIndexItem)
  libraryIndexSortedCache.clear()
  libraryIndexState.seriesMap = Array.isArray(payload.series) && payload.series.length
    ? new Map(payload.series.map((entry) => [entry.key, entry]))
    : buildSeriesMap(libraryIndexState.items)
  // 旧版缓存没有 workGroups 字段，现算一次，不强迫用户先重建
  libraryIndexState.workGroups = Array.isArray(payload.workGroups)
    ? payload.workGroups
    : buildWorkGroups(libraryIndexState.items)
  libraryIndexState.builtAt = String(payload.builtAt || '')
  libraryIndexState.loadedFrom = filePath
  libraryIndexState.status = 'ready'
  libraryIndexState.dirty = false
  libraryIndexState.error = ''
  libraryIndexState.sourceCount = Number(payload.sourceCount || payload.items.length || 0)
  libraryIndexState.itemCount = libraryIndexState.items.length
  onLibraryIndexItemsReplaced()
}

async function loadLibraryIndexCache() {
  await mkdir(LIBRARY_INDEX_DIR, { recursive: true })
  for (const version of [0, 1, 2]) {
    const filePath = libraryIndexNdjsonPath(version)
    try {
      applyLibraryIndexPayload(await readLibraryIndexNdjson(filePath), filePath)
      return libraryIndexPublicStatus()
    } catch {
      // Try the next cache generation.
    }
  }
  // 老版本（schema 3，整体一个 JSON）的缓存：读得进就用，下次重建自然换成 NDJSON
  for (const version of [0, 1, 2]) {
    const filePath = libraryIndexPath(version)
    try {
      const payload = JSON.parse(await readFile(filePath, 'utf8'))
      if (payload?.schema !== 3 || !Array.isArray(payload.items)) continue
      applyLibraryIndexPayload(payload, filePath)
      return libraryIndexPublicStatus()
    } catch {
      // Try the next cache generation.
    }
  }
  libraryIndexState.status = 'missing'
  libraryIndexState.dirty = true
  return libraryIndexPublicStatus()
}

function libraryIndexPublicStatus() {
  return {
    status: libraryIndexState.status,
    dirty: Boolean(libraryIndexState.dirty),
    builtAt: libraryIndexState.builtAt,
    loadedFrom: libraryIndexState.loadedFrom,
    sourceCount: libraryIndexState.sourceCount,
    itemCount: libraryIndexState.itemCount,
    error: libraryIndexState.error,
    buildId: libraryIndexState.buildId,
    rebuildQueued: Boolean(libraryIndexRebuildRequested),
    // 标签倒排索引建好了没（没建好时标签搜索走线性扫描，结果一样）
    tagIndex: Boolean(libraryIndexState.tagIndex && libraryIndexState.tagIndex.items === libraryIndexState.items),
  }
}

function markLibraryIndexDirty() {
  if (libraryIndexState.status === 'ready') libraryIndexState.dirty = true
}

async function rebuildLibraryIndex() {
  const buildId = libraryIndexState.buildId + 1
  libraryIndexState.buildId = buildId
  libraryIndexState.status = 'building'
  libraryIndexState.error = ''
  const startedAt = new Date().toISOString()
  try {
    const items = await scanLibraryItems({ type: 'all' })
    if (libraryIndexState.buildId !== buildId) {
      return { ...libraryIndexPublicStatus(), status: 'cancelled' }
    }
    const summaries = items.map(libraryIndexItemFromMetadata).sort(compareLibraryIndexItems)
    const seriesMap = buildSeriesMap(summaries)
    const payload = {
      builtAt: new Date().toISOString(),
      startedAt,
      sourceCount: items.length,
      itemCount: summaries.length,
      items: summaries,
      series: [...seriesMap.values()],
      workGroups: buildWorkGroups(summaries),
    }
    await writeLibraryIndexPayload(payload)
    if (libraryIndexState.buildId !== buildId) {
      return { ...libraryIndexPublicStatus(), status: 'cancelled' }
    }
    libraryIndexState.items = summaries
    libraryIndexSortedCache.clear()
    libraryIndexState.seriesMap = seriesMap
    libraryIndexState.workGroups = payload.workGroups
    libraryIndexState.builtAt = payload.builtAt
    libraryIndexState.loadedFrom = libraryIndexPath(0)
    libraryIndexState.status = 'ready'
    libraryIndexState.dirty = false
    libraryIndexState.error = ''
    libraryIndexState.sourceCount = items.length
    libraryIndexState.itemCount = summaries.length
    onLibraryIndexItemsReplaced()
    return libraryIndexPublicStatus()
  } catch (error) {
    if (libraryIndexState.buildId === buildId) {
      libraryIndexState.status = 'failed'
      libraryIndexState.error = error.message
    }
    throw error
  }
}

function startLibraryIndexRebuild() {
  if (libraryIndexRebuildPromise) {
    libraryIndexRebuildRequested = true
    if (libraryIndexState.status === 'ready') libraryIndexState.dirty = true
    return libraryIndexPublicStatus()
  }
  libraryIndexRebuildPromise = runLibraryIndexRebuildLoop()
  return libraryIndexPublicStatus()
}

async function runLibraryIndexRebuildLoop() {
  try {
    do {
      libraryIndexRebuildRequested = false
      try {
        await rebuildLibraryIndex()
      } catch (error) {
        console.error('library index rebuild failed', error)
      }
    } while (libraryIndexRebuildRequested)
  } finally {
    libraryIndexRebuildPromise = null
  }
}

async function writeLibraryIndexPayload(payload) {
  await mkdir(LIBRARY_INDEX_DIR, { recursive: true })
  const nextPath = `${LIBRARY_INDEX_BASE}.next.ndjson`
  await writeLibraryIndexNdjson(nextPath, payload)
  for (const [from, to] of [[1, 2], [0, 1]]) {
    const source = libraryIndexNdjsonPath(from)
    if (await pathExists(source)) await renameOrMove(source, libraryIndexNdjsonPath(to))
  }
  await renameOrMove(nextPath, libraryIndexNdjsonPath(0))
}

// 没有 系列: tag 的条目按「单成员系列」处理，筛选和展示就不必写特例。
const SERIES_KEY_CACHE = Symbol('seriesKey')
function seriesKeyOf(item) {
  // 每个条目只算一次（以前每次都遍历全部标签并逐个规整：带「有无字幕」/ 系列过滤的搜索对 30 万条要 ~0.6 秒）。
  // 索引条目的标签是不会被原地改的（重建索引时是全新的对象），所以缓存在对象上安全。
  const cached = item[SERIES_KEY_CACHE]
  if (cached !== undefined) return cached
  let key = null
  for (const tag of item.tags || []) {
    const normalized = normalizeTagName(tag)
    if (normalized.startsWith(SERIES_TAG_PREFIX)) {
      const value = normalized.slice(SERIES_TAG_PREFIX.length).trim()
      if (value) { key = value; break }
    }
  }
  if (key === null) key = `\u0000${item.type}\u001f${item.itemId}`
  item[SERIES_KEY_CACHE] = key
  return key
}

// 手动置顶用：系列priority 大的排前面。没打这个 tag 的返回 null，
// 整体落在带 tag 的后面，彼此之间仍走下面的原有规则。
function seriesPriorityOf(item) {
  let best = null
  for (const tag of item.tags || []) {
    const normalized = normalizeTagName(tag)
    if (!normalized.startsWith(SERIES_PRIORITY_TAG_PREFIX)) continue
    // Number('') 是 0 不是 NaN——空值不先挡掉，「系列priority:」会被当成 0 而排到没配置的前面
    const raw = normalized.slice(SERIES_PRIORITY_TAG_PREFIX.length).trim()
    if (!raw) continue
    const value = Number(raw)
    if (Number.isFinite(value) && (best === null || value > best)) best = value
  }
  return best
}

// 先看 系列priority（大的在前）；再带 productId 的整体靠前；都带则先看字幕（有>无）
// 再按 productId 逆序；都不带按标题逆序。排第一的即「快速进入」的目标。
function compareSeriesPriority(a, b) {
  // member 要落盘，JSON 里没有 -Infinity，所以统一按「非有限数 = 没配置」兜底，
  // 让内存态和从缓存读回来的状态行为一致。
  const ra = Number.isFinite(a.priority) ? a.priority : Number.NEGATIVE_INFINITY
  const rb = Number.isFinite(b.priority) ? b.priority : Number.NEGATIVE_INFINITY
  // 用 > 比较而不是相减——两边都是 -Infinity 时相减会得到 NaN
  if (ra !== rb) return ra > rb ? -1 : 1
  const pa = a.productId ? 1 : 0
  const pb = b.productId ? 1 : 0
  if (pa !== pb) return pb - pa
  if (pa === 1) {
    if (a.hasSubtitle !== b.hasSubtitle) return a.hasSubtitle ? -1 : 1
    const cmp = String(b.productId).localeCompare(String(a.productId), undefined, { numeric: true })
    if (cmp !== 0) return cmp
  }
  return String(b.title || '').localeCompare(String(a.title || ''), undefined, { numeric: true })
}

// 合并候选：共享同一个 workKey 且条目数 >= 2 的分组。
// 只认 workKey，不拿「系列」兜底——系列里装的是相关作品（RJ 原档+译版），
// 合并它们是错的；workKey 的语义才是「同一部作品的不同部分」。
// 主条目取创建时间最早的，它可能已经有观看历史和进度，保住它的 itemId。
// AniDB 标题 dump 的本地管理。dump 是服务端的静态文件，带 etag / last-modified
// （实测过，httpapi 则一个缓存头都没有），所以刷新走条件请求：没变返回 304、
// 零字节，不会反复白下 1.8MB。etag 存在旁边的 .meta.json 里。
function anidbDumpPaths() {
  const dir = config.anidbDumpDir
  return { dir, file: path.join(dir, 'anime-titles.xml.gz'), meta: path.join(dir, 'anime-titles.meta.json') }
}

async function readAnidbDumpStatus() {
  const { dir, file, meta } = anidbDumpPaths()
  const status = { dir, url: config.anidbDumpUrl, exists: false, size: 0, mtime: '', etag: '', lastModified: '', animeCount: 0 }
  try {
    const info = await stat(file)
    status.exists = true
    status.size = info.size
    status.mtime = info.mtime.toISOString()
  } catch {
    return status
  }
  try {
    const saved = JSON.parse(await readFile(meta, 'utf8'))
    status.etag = String(saved.etag || '')
    status.lastModified = String(saved.lastModified || '')
    status.animeCount = Number(saved.animeCount || 0)
  } catch {
    // .meta.json 丢了不影响用 dump，只是下次刷新拿不到条件请求的好处
  }
  if (!status.animeCount) {
    // meta 缺失时从 dump 本身算一次并补写回去，别在界面上显示「? 部」。
    // 只在缺的时候算，之后都走 meta，不会每次状态查询都解压 7MB。
    try {
      const count = (gunzipSync(await readFile(file)).toString('utf8').match(/<anime aid="/g) || []).length
      if (count) {
        status.animeCount = count
        await writeFile(meta, JSON.stringify({
          etag: status.etag, lastModified: status.lastModified, animeCount: count,
          fetchedAt: new Date().toISOString(),
        }, null, 2)).catch(() => {})
      }
    } catch {
      // dump 坏了也不该让状态接口报错，animeCount 留 0 让界面自己表达
    }
  }
  return status
}

async function refreshAnidbDump() {
  const { dir, file, meta } = anidbDumpPaths()
  const before = await readAnidbDumpStatus()
  const headers = {}
  // 两个条件头都带上：实测服务端对 If-None-Match 和 If-Modified-Since 都认
  if (before.etag) headers['If-None-Match'] = before.etag
  if (before.lastModified) headers['If-Modified-Since'] = before.lastModified
  const res = await fetch(config.anidbDumpUrl, { headers })
  if (res.status === 304) {
    return { ...before, changed: false, message: '服务端未更新（304），沿用本地 dump' }
  }
  if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`)
  const buffer = Buffer.from(await res.arrayBuffer())
  // 先验证能解开再落盘，别把半截响应写成 dump
  let animeCount = 0
  try {
    animeCount = (gunzipSync(buffer).toString('utf8').match(/<anime aid="/g) || []).length
  } catch (error) {
    throw new Error(`下载内容不是合法 gzip：${error.message}`)
  }
  if (!animeCount) throw new Error('下载内容里没有任何 <anime> 条目')
  await mkdir(dir, { recursive: true })
  await writeFile(file, buffer)
  await writeFile(meta, JSON.stringify({
    etag: res.headers.get('etag') || '',
    lastModified: res.headers.get('last-modified') || '',
    animeCount,
    fetchedAt: new Date().toISOString(),
  }, null, 2))
  return { ...(await readAnidbDumpStatus()), changed: true, message: `已更新，${animeCount} 部` }
}

// —— VNDB dump ——
// 刷新在子进程里跑（下载 + 解压 + 汇总峰值近 1GB，跑完进程退出、内存全部释放），这里只记任务状态给页面轮询
const vndbIndex = createVndbIndexReader(() => config.vndbDumpDir)
let vndbDumpJob = null   // { status: running|done|failed, phase, bytes, total, message, startedAt, finishedAt }

async function readVndbDumpState() {
  return { ...(await readVndbDumpStatus(config.vndbDumpDir, config.vndbDumpUrl)), mode: config.vndbIndexUrl ? 'release' : 'official', indexUrl: config.vndbIndexUrl, job: vndbDumpJob }
}

function startVndbDumpRefresh({ force = false } = {}) {
  if (vndbDumpJob?.status === 'running') return vndbDumpJob
  vndbDumpJob = { status: 'running', phase: 'start', bytes: 0, total: 0, message: '准备下载', startedAt: new Date().toISOString(), finishedAt: '' }
  const job = vndbDumpJob
  // execArgv 显式给：不继承父进程的启动参数（比如 --input-type 会让子进程直接起不来）；堆上限 768MB，实测需要 500～700MB
  // 预构建索引只是下载 + 解压，用不着大内存；官方 dump 要在内存里汇总，堆上限 768MB（实测需要 500～700MB）
  const child = fork(fileURLToPath(new URL('./library/vndb-dump-worker.mjs', import.meta.url)), [config.vndbDumpDir, config.vndbDumpUrl, force ? '1' : '0', config.vndbIndexUrl || ''], { execArgv: ['--max-old-space-size=768'] })
  let settled = false
  child.on('message', (message) => {
    if (message?.type === 'progress') {
      Object.assign(job, { phase: message.phase, bytes: message.bytes || 0, total: message.total || 0 })
      job.message = message.phase === 'download' ? '下载并解析中' : message.phase === 'build' ? '生成索引中' : '连接中'
    } else if (message?.type === 'done') {
      settled = true
      Object.assign(job, { status: 'done', message: message.result?.message || '完成', finishedAt: new Date().toISOString() })
    } else if (message?.type === 'error') {
      settled = true
      Object.assign(job, { status: 'failed', message: message.message || '失败', finishedAt: new Date().toISOString() })
    }
  })
  child.on('exit', (code, signal) => {
    if (settled) return
    Object.assign(job, { status: 'failed', message: `刷新进程意外退出（code ${code}${signal ? `，${signal}` : ''}；内存不够？）`, finishedAt: new Date().toISOString() })
  })
  child.on('error', (error) => {
    if (settled) return
    settled = true
    Object.assign(job, { status: 'failed', message: `启动刷新进程失败：${error.message}`, finishedAt: new Date().toISOString() })
  })
  return job
}

function buildWorkGroups(items) {
  const groups = new Map()
  for (const item of items) {
    const key = String(item.workKey || '')
    if (!key) continue
    const list = groups.get(key) || []
    list.push({
      type: item.type,
      itemId: item.itemId,
      title: item.displayTitle || item.title || item.itemId,
      cover: item.cover || '',
      unitCount: item.unitCount || 0,
      sourceProfile: item.sourceProfile || '',
      createdAt: String(item.importedAt || item.createdAt || ''),
    })
    groups.set(key, list)
  }
  const result = []
  for (const [key, members] of groups) {
    if (members.length < 2) continue
    members.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.itemId.localeCompare(b.itemId))
    result.push({
      key,
      count: members.length,
      targetItemId: members[0].itemId,
      unitTotal: members.reduce((sum, m) => sum + (m.unitCount || 0), 0),
      members,
    })
  }
  return result.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
}

function buildSeriesMap(items) {  const groups = new Map()
  for (const item of items) {
    const key = seriesKeyOf(item)
    const member = {
      type: item.type,
      itemId: item.itemId,
      title: item.displayTitle || item.title || item.itemId,
      cover: item.cover || '',
      productId: String(item.realProductId || ''),
    hasSubtitle: Boolean(item.hasSubtitle),
      // 卡片点系列要按"目标项自己"决定是进目录还是直接播，而那个判断看的是
      // sourceProfile + unitCount。不带上的话只能拿当前卡片的去套，
      // 当前项 1 集、目标项 5 集时就会错跳成直接播第一集。
      sourceProfile: String(item.sourceProfile || ''),
      unitCount: Number(item.unitCount || 0),
      priority: seriesPriorityOf(item),
    }
    const list = groups.get(key)
    if (list) list.push(member)
    else groups.set(key, [member])
  }
  const result = new Map()
  for (const [key, members] of groups) {
    members.sort(compareSeriesPriority)
    result.set(key, {
      key,
      members,
      hasSubtitle: members.some((member) => member.hasSubtitle),
      primaryItemId: members[0]?.itemId || '',
    })
  }
  return result
}

function seriesOfItem(item) {
  return libraryIndexState.seriesMap.get(seriesKeyOf(item)) || null
}

function libraryIndexItemFromMetadata(item = {}) {
  const units = Array.isArray(item.mediaUnits) ? item.mediaUnits : []
  const tags = parseTags(item.tags || [])
  const unitTags = parseTags(units.flatMap((unit) => unit.tags || []))
  const dlsite = item.dlsite && typeof item.dlsite === 'object' ? item.dlsite : {}
  const displayTitle = String(dlsite.title || item.extractedTitle || item.title || item.itemId || '')
  const publishedAt = String(item.publishedAt || item.createdAt || '')
  const productId = String(item.productId || dlsite.productId || item.itemId || '')
  const realProductId = String(item.productId || dlsite.productId || '')
  const searchParts = [
    item.type,
    item.itemId,
    item.title,
    displayTitle,
    item.sourceProfile,
    productId,
    dlsite.title,
    dlsite.circle,
    dlsite.releaseDate,
    ...(Array.isArray(item.author) ? item.author : []),
    ...tags,
    ...unitTags,
  ]
  return normalizeLibraryIndexItem({
    type: item.type,
    itemId: item.itemId,
    title: item.title,
    displayTitle,
    cover: item.cover,
    sourceProfile: item.sourceProfile,
    workKey: String(item.workKey || ''),
    productId,
    unitCount: item.unitCount || units.length || 0,
    // 卡片悬停预览：见 index-flags.mjs。旧的磁盘缓存没有这个字段，读进来按 false，重建一次索引后才有
    hasPreview: hasGeneratedPreview(item),
    primaryKind: item.type === 'epub' ? 'epub' : String(units.find((unit) => unit.mediaKind && unit.mediaKind !== 'subtitle')?.mediaKind || ''),
    tags,
    unitTags,
    dlsite: {
      title: dlsite.title || '',
      circle: dlsite.circle || '',
      releaseDate: dlsite.releaseDate || '',
    },
    createdAt: item.createdAt,
    importedAt: item.createdAt,
    publishedAt,
    sortTitle: displayTitle || item.title || item.itemId,
    sortImportedAt: item.createdAt || '',
    sortPublishedAt: publishedAt,
    sortProductId: productId,
    realProductId,
    hasSubtitle: [...tags, ...unitTags].some((tag) => normalizeTagName(tag) === SUBTITLE_PRESENT_TAG),
    searchText: normalizeTagName(searchParts.filter(Boolean).join('\n')),
  })
}

function normalizeLibraryIndexItem(item = {}) {
  return {
    // 作品身份键。这是 workKey 要穿过的第四道白名单（normalizeItem →
    // mergeItemPatch → normalizeScriptItemPatch → 这里），少一道就会被静默丢掉，
    // 表现是元数据里有值但索引里没有、合并候选永远是 0 组。
    workKey: String(item.workKey || ''),
    type: String(item.type || ''),
    itemId: String(item.itemId || ''),
    title: String(item.title || item.itemId || ''),
    displayTitle: String(item.displayTitle || item.title || item.itemId || ''),
    cover: String(item.cover || ''),
    sourceProfile: String(item.sourceProfile || ''),
    productId: String(item.productId || ''),
    unitCount: Number(item.unitCount || 0),
    primaryKind: String(item.primaryKind || ''),
    hasPreview: Boolean(item.hasPreview),
    tags: parseTags(item.tags || []),
    unitTags: parseTags(item.unitTags || []),
    dlsite: {
      title: String(item.dlsite?.title || ''),
      circle: String(item.dlsite?.circle || ''),
      releaseDate: String(item.dlsite?.releaseDate || ''),
    },
    createdAt: String(item.createdAt || ''),
    importedAt: String(item.importedAt || item.createdAt || ''),
    publishedAt: String(item.publishedAt || item.createdAt || ''),
    sortTitle: normalizeTagName(item.sortTitle || item.displayTitle || item.title || item.itemId || ''),
    sortImportedAt: String(item.sortImportedAt || item.importedAt || item.createdAt || ''),
    sortPublishedAt: String(item.sortPublishedAt || item.publishedAt || item.importedAt || item.createdAt || ''),
    sortProductId: normalizeTagName(item.sortProductId || item.productId || item.itemId || ''),
    realProductId: String(item.realProductId || ''),
    hasSubtitle: Boolean(item.hasSubtitle),
    searchText: String(item.searchText || '').toLowerCase(),
  }
}

function compareLibraryIndexItems(a, b) {
  return String(b.sortImportedAt || '').localeCompare(String(a.sortImportedAt || '')) ||
    String(b.createdAt || '').localeCompare(String(a.createdAt || '')) ||
    String(a.itemId || '').localeCompare(String(b.itemId || ''))
}

// 媒体库列表的查询参数 → searchLibraryIndex 的参数（列表接口和启动接口共用）
function libraryListQuery(params) {
  const pagination = paginationFromSearchParams(params, 50, 1000) || { page: 1, limit: 50, offset: 0, keyword: '' }
  return {
    type: params.get('type') || 'all',
    tag: params.get('tag') || '',
    keyword: pagination.keyword,
    sourceProfile: params.get('sourceProfile') || '',
    seriesSubtitle: params.get('seriesSubtitle') || 'any',
    seriesKey: params.get('seriesKey') || '',
    page: pagination.page,
    limit: pagination.limit,
    sort: params.get('sort') || 'imported_desc',
    // 诊断用：tagIndex=off 强制走线性扫描（和倒排索引结果一定一样，自测里拿它对照）
    useTagIndex: params.get('tagIndex') !== 'off',
  }
}

// 列表响应的 ETag：索引版本 + 索引状态（响应里带 index 状态）+ 历史版本 + 查询串。随机排序每次都不一样，不给 ETag。
function libraryListEtag(search) {
  const params = new URLSearchParams(search)
  if (params.get('sort') === 'random') return ''
  const state = `${libraryIndexVersion}.${libraryIndexState.status}.${libraryIndexState.dirty ? 1 : 0}.${libraryIndexRebuildRequested ? 1 : 0}.${libraryIndexState.tagIndex ? 1 : 0}.${libraryHistoryVersion}`
  params.sort()
  return `W/"${state}.${createHash('sha1').update(params.toString()).digest('hex').slice(0, 16)}"`
}

// 排序方式只认这些；别的值（包括乱写的）都按默认排序，别让每个陌生的 sort 值都在缓存里放一份几十万条的数组
const LIBRARY_SORT_MODES = new Set(['imported_asc', 'imported_desc', 'published_asc', 'published_desc', 'product_id_asc', 'product_id_desc', 'title_asc', 'title_desc', 'unit_count_asc', 'unit_count_desc'])
const normalizeLibrarySort = (sort) => (LIBRARY_SORT_MODES.has(String(sort || '')) ? String(sort) : 'imported_desc')

// 位置 → 在某种排序里的名次。倒排索引命中的是位置集合，按名次排一下就是这种排序下的结果
function libraryIndexRank(mode) {
  let rank = libraryIndexRankCache.get(mode)
  if (!rank) {
    const sorted = sortedLibraryIndexItems(mode)
    rank = new Uint32Array(sorted.length)
    for (let k = 0; k < sorted.length; k++) rank[sorted[k][INDEX_POS]] = k
    libraryIndexRankCache.set(mode, rank)
  }
  return rank
}

// 命中的位置（升序）→ 按 mode 排好序的条目数组。命中很多时（超过全库的 1/8）不如直接顺着排好序的全库走一遍
function orderLibraryPositions(positions, mode) {
  const all = libraryIndexState.items
  if (positions.length * 8 > all.length) {
    const marks = new Uint8Array(all.length)
    for (let i = 0; i < positions.length; i++) marks[positions[i]] = 1
    return sortedLibraryIndexItems(mode).filter((item) => marks[item[INDEX_POS]] === 1)
  }
  const rank = libraryIndexRank(mode)
  const sorted = Uint32Array.from(positions).sort((x, y) => rank[x] - rank[y])
  const out = new Array(sorted.length)
  for (let i = 0; i < sorted.length; i++) out[i] = all[sorted[i]]
  return out
}

function searchLibraryIndex({ type = 'all', tag = '', keyword = '', sourceProfile = '', seriesSubtitle = 'any', seriesKey = '', page = 1, limit = 50, sort = 'imported_desc', useTagIndex = true } = {}) {
  if (!libraryIndexState.items.length) {
    return {
      items: [],
      page,
      limit,
      total: 0,
      totalPages: 1,
      index: libraryIndexPublicStatus(),
    }
  }
  const normalizedType = String(type || 'all')
  const normalizedKeyword = normalizeTagName(keyword)
  const normalizedSourceProfile = String(sourceProfile || '').trim()
  const normalizedSeriesKey = String(seriesKey || '').trim()
  const tagTokens = parseTagQuery(tag, normalizeTagName)
  const requestedSort = String(sort || '')
  const randomOrder = requestedSort === 'random'
  const mode = normalizeLibrarySort(requestedSort)   // 'series'（系列弹窗按系列内优先级排）和 random 之外的都落到这里
  // 除标签外的筛选条件：都是对单个条目的判断，和排序无关
  const predicates = []
  if (normalizedType !== 'all') predicates.push((item) => item.type === normalizedType)
  if (normalizedSourceProfile) predicates.push((item) => item.sourceProfile === normalizedSourceProfile)
  if (normalizedSeriesKey) predicates.push((item) => seriesKeyOf(item) === normalizedSeriesKey)
  if (normalizedKeyword) predicates.push((item) => item.searchText.includes(normalizedKeyword))
  if (seriesSubtitle === 'has' || seriesSubtitle === 'none') {
    const want = seriesSubtitle === 'has'
    predicates.push((item) => Boolean(seriesOfItem(item)?.hasSubtitle) === want)
  }
  const passes = (item) => { for (const predicate of predicates) if (!predicate(item)) return false; return true }

  let items
  const tagIndex = useTagIndex ? libraryIndexState.tagIndex : null
  if (tagTokens.length && tagIndex && tagIndex.items === libraryIndexState.items) {
    // 倒排索引：先拿到命中标签的位置，再套其余条件，最后排序——代价只和命中数有关
    const hits = tagIndex.match(tagTokens)
    let positions = hits
    if (predicates.length) {
      const kept = []
      for (let i = 0; i < hits.length; i++) if (passes(libraryIndexState.items[hits[i]])) kept.push(hits[i])
      positions = kept
    }
    items = randomOrder
      ? shuffleLibraryIndexItems(Array.from(positions, (pos) => libraryIndexState.items[pos]))
      : orderLibraryPositions(positions, mode)
  } else {
    // 没有标签条件，或者索引还没建好（刚启动 / 刚重建，分批建的过程中）：线性扫描
    items = randomOrder ? libraryIndexState.items : sortedLibraryIndexItems(mode)
    if (predicates.length) items = items.filter(passes)
    if (tagTokens.length) items = items.filter((item) => linearTagMatch(item, tagTokens, normalizeTagName, LIBRARY_INDEX_TAGS_NORM))
    if (randomOrder) items = shuffleLibraryIndexItems([...items])
  }
  // 系列弹窗：按系列里的优先级排（和卡片「快速进入」选的主条目同一套顺序）
  if (requestedSort === 'series' && normalizedSeriesKey) {
    const members = libraryIndexState.seriesMap.get(normalizedSeriesKey)?.members || []
    const order = new Map(members.map((member, index) => [libraryHistoryKey(member.type, member.itemId), index]))
    items = [...items].sort((a, b) => (order.get(libraryHistoryKey(a.type, a.itemId)) ?? 1e9) - (order.get(libraryHistoryKey(b.type, b.itemId)) ?? 1e9))
  }
  // 每页 1~1000 条，没有「limit 0 = 全部」：几十万条的库一次返回全部会撑爆响应（V8 单个字符串约 536MB 上限）和浏览器。
  // 以前这里 `Number(limit) || 50` 把 0 当成 50，「全部」分支其实只有负数才能走到，而唯一传 0 的调用方（见 IMPORT_LIST_LIMIT）
  // 拿到的也一直是 50 条——等于一个从没生效过的分支，直接去掉。
  const requestedLimit = Math.floor(Number(limit))
  const safeLimit = Math.max(1, Math.min(1000, Number.isFinite(requestedLimit) && requestedLimit >= 1 ? requestedLimit : 50))
  const safePage = Math.max(1, Math.floor(Number(page) || 1))
  const total = items.length
  const totalPages = Math.max(1, Math.ceil(total / safeLimit))
  const offset = (safePage - 1) * safeLimit
  return {
    items: items.slice(offset, offset + safeLimit).map(decorateWithSeries),
    page: safePage,
    limit: safeLimit,
    total,
    totalPages,
    index: libraryIndexPublicStatus(),
  }
}

function publicLibraryIndexItem(item) {
  return {
    type: item.type,
    itemId: item.itemId,
    title: item.title,
    extractedTitle: item.displayTitle,
    cover: item.cover,
    sourceProfile: item.sourceProfile,
    workKey: item.workKey || '',
    productId: item.productId,
    unitCount: item.unitCount,
    primaryKind: item.primaryKind || '',
    hasPreview: Boolean(item.hasPreview),
    tags: item.tags,
    dlsite: item.dlsite,
    createdAt: item.createdAt,
    importedAt: item.importedAt,
    publishedAt: item.publishedAt,
  }
}

// 线性扫描（回退路径）用的「规整后的标签」缓存键；倒排索引没建好时用，见 web/library/tag-search.mjs
const LIBRARY_INDEX_TAGS_NORM = Symbol('tagsNorm')

// 条目数组换了（启动读缓存 / 重建完成）：清掉所有按旧条目算出来的东西，给新条目标位置，然后分批在后台建标签倒排索引。
// 建的过程中搜索走线性扫描（结果一样，只是慢一点）；建完且条目数组没再换，才切到倒排索引。
function onLibraryIndexItemsReplaced() {
  const items = libraryIndexState.items
  libraryIndexVersion += 1
  libraryIndexSortedCache.clear()
  libraryIndexRankCache.clear()
  libraryIndexState.tagIndex = null
  for (let index = 0; index < items.length; index++) items[index][INDEX_POS] = index
  TagIndex.build(items, normalizeTagName, { isStale: () => libraryIndexState.items !== items })
    .then((tagIndex) => { if (tagIndex && libraryIndexState.items === items) libraryIndexState.tagIndex = tagIndex })
    .catch((error) => console.error(`[library-index] 标签倒排索引构建失败（搜索退回线性扫描）：${error.message}`))
}

// 只给当前页挂系列信息：整库挂一遍没必要，而且会把 payload 撑大几倍。
// 系列只带摘要（主条目的几个字段），不带成员列表：以前每条都夹着整个系列的成员（一个 15 个成员的系列每条 ~3.5KB，500 条一页 2MB）。
// 前端要成员时（点系列弹窗）自己按 seriesKey + sort=series 取，顺序和这里的「主条目」是同一套（见 searchLibraryIndex）。
function decorateWithSeries(item) {
  const entry = seriesOfItem(item)
  const base = publicLibraryIndexItem(item)
  const merge = mergeGroupOfItem(item)
  const withMerge = merge ? { ...base, mergeGroup: merge } : base
  const history = libraryHistoryBrief(item.type, item.itemId)
  const withHistory = history ? { ...withMerge, history } : withMerge
  if (!entry || entry.members.length < 2) return withHistory
  const primary = entry.members[0]   // members 已按优先级排好，第一个就是主条目（primaryItemId）
  return {
    ...withHistory,
    series: {
      key: entry.key,
      count: entry.members.length,
      hasSubtitle: entry.hasSubtitle,
      primaryItemId: entry.primaryItemId,
      selfHasSubtitle: Boolean(item.hasSubtitle),
      // 点卡片「快速进入」要按目标项自己决定是进目录还是直接播（看 sourceProfile + unitCount），所以主条目要带这几个
      primary: { type: primary.type, itemId: primary.itemId, sourceProfile: primary.sourceProfile, unitCount: primary.unitCount },
    },
  }
}

// 卡片上「继续：…」要的那几个字段（没有 title / cover / tags：卡片自己就有）
function libraryHistoryBrief(type, itemId) {
  const record = libraryHistoryMap().get(libraryHistoryKey(type, itemId))
  if (!record) return null
  return {
    lastUnitId: record.lastUnitId,
    lastUnitKind: record.lastUnitKind,
    lastUnitTitle: record.lastUnitTitle,
    lastSectionId: record.lastSectionId,
    lastSectionTitle: record.lastSectionTitle,
    position: record.position,
    updatedAt: record.updatedAt,
  }
}

// 条目所属的可合并分组。媒体库那边挂这个角标，点一下直接跳到合并页对应的组，
// 省得人工记住 workKey 再去翻页找。只给计数，成员明细合并页展开时自己拉。
// （按 key 建 Map：分组几万个时，每页几百条逐个线性 find 会累出几十毫秒）
let workGroupMapSource = null
let workGroupMap = new Map()
function mergeGroupOfItem(item) {
  const key = String(item.workKey || '')
  if (!key) return null
  if (workGroupMapSource !== libraryIndexState.workGroups) {
    workGroupMapSource = libraryIndexState.workGroups
    workGroupMap = new Map((workGroupMapSource || []).map((entry) => [entry.key, entry]))
  }
  const group = workGroupMap.get(key)
  return group ? { key, count: group.count } : null
}

const libraryNumericCollator = new Intl.Collator(undefined, { numeric: true })

// 全量有序数组按排序方式缓存（random 不缓存）；Array.sort 是稳定的，先排后筛和先筛后排结果一致
function sortedLibraryIndexItems(sort) {
  const mode = normalizeLibrarySort(sort)
  if (String(sort || '') === 'random') return libraryIndexState.items
  let sorted = libraryIndexSortedCache.get(mode)
  if (!sorted) {
    sorted = sortLibraryIndexItems(libraryIndexState.items, mode)
    libraryIndexSortedCache.set(mode, sorted)
  }
  return sorted
}

function sortLibraryIndexItems(items, sort) {
  const list = [...items]
  const mode = String(sort || 'imported_desc')
  if (mode === 'random') return shuffleLibraryIndexItems(list)
  // 复用同一个 Collator：每次比较都 localeCompare(..., {numeric:true}) 会反复建 collator，50 万条时慢几个数量级。
  // 时间是 ISO 字符串，直接按字典序比，结果和 localeCompare 一致。
  const byTitle = (a, b) => libraryNumericCollator.compare(String(a.sortTitle || ''), String(b.sortTitle || ''))
  const byIso = (x, y) => (x < y ? -1 : x > y ? 1 : 0)
  const byImported = (a, b) => byIso(String(a.sortImportedAt || ''), String(b.sortImportedAt || ''))
  const byPublished = (a, b) => byIso(String(a.sortPublishedAt || ''), String(b.sortPublishedAt || ''))
  const byProductId = (a, b) => libraryNumericCollator.compare(String(a.sortProductId || ''), String(b.sortProductId || ''))
  const byUnitCount = (a, b) => Number(a.unitCount || 0) - Number(b.unitCount || 0)
  const comparators = {
    imported_asc: byImported,
    imported_desc: (a, b) => byImported(b, a),
    published_asc: byPublished,
    published_desc: (a, b) => byPublished(b, a),
    product_id_asc: byProductId,
    product_id_desc: (a, b) => byProductId(b, a),
    title_asc: byTitle,
    title_desc: (a, b) => byTitle(b, a),
    unit_count_asc: byUnitCount,
    unit_count_desc: (a, b) => byUnitCount(b, a),
  }
  return list.sort(comparators[mode] || comparators.imported_desc)
}

function shuffleLibraryIndexItems(items) {
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    const current = items[index]
    items[index] = items[swapIndex]
    items[swapIndex] = current
  }
  return items
}

function libraryHistoryKey(type, itemId) {
  return `${String(type || '')}\u001f${String(itemId || '')}`
}

function libraryHistoryPath(type, itemId) {
  return path.join(LIBRARY_HISTORY_DIR, safeSegment(type), `${safeSegment(itemId)}.json`)
}

const NEW_TAB_MEDIA_KINDS = ['epub', 'text', 'video', 'audio', 'image-gallery', 'gal']
const NEW_TAB_ID_RE = /^[a-z0-9][a-z0-9_-]{0,40}$/

// 新页面规则：[{ profile?, kind? }]。页面/配置文件传来的东西不能信：只收安全字符、数量有上限、去重。
// 写了但不合法的字段 = 整条丢掉（不能悄悄去掉它变成更宽的规则）；一个字段都没有的空规则也丢掉。
function normalizeNewTabRules(value) {
  const out = []
  const seen = new Set()
  if (!Array.isArray(value)) return out
  for (const raw of value.slice(0, 100)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const rule = {}
    let ok = true
    for (const field of ['profile', 'kind']) {
      if (raw[field] === undefined || raw[field] === null || raw[field] === '') continue
      if (typeof raw[field] === 'string' && NEW_TAB_ID_RE.test(raw[field])) rule[field] = raw[field]
      else ok = false
    }
    if (!ok || (!rule.profile && !rule.kind)) continue
    const key = `${rule.profile || ''}|${rule.kind || ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(rule)
  }
  return out
}

// 直接进浏览的规则：[{ profile?, kind?, unitsBelow }]。同样不信任输入：字段只收安全字符，unitsBelow 必须是 1..100000 的整数，数量有上限、去重。
function normalizeDirectOpenRules(value) {
  const out = []
  const seen = new Set()
  if (!Array.isArray(value)) return out
  for (const raw of value.slice(0, 100)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const rule = {}
    let ok = true
    for (const field of ['profile', 'kind']) {
      if (raw[field] === undefined || raw[field] === null || raw[field] === '') continue
      if (typeof raw[field] === 'string' && NEW_TAB_ID_RE.test(raw[field])) rule[field] = raw[field]
      else ok = false
    }
    const below = Number(raw.unitsBelow)
    if (!ok || !Number.isInteger(below) || below < 1 || below > 100000) continue   // 写错的整条丢掉，不能悄悄变成更宽的规则
    rule.unitsBelow = below
    const key = `${rule.profile || ''}|${rule.kind || ''}|${below}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(rule)
  }
  return out
}

// 旧配置 → 规则：勾选的类型各一条 { kind }；按方案设成「新页面」的各一条 { profile }（「当前页」旧语义没有对应的规则，丢掉）
function legacyNewTabRules(kinds, profiles) {
  const rules = (Array.isArray(kinds) ? kinds : []).filter((k) => typeof k === 'string').map((kind) => ({ kind }))
  if (profiles && typeof profiles === 'object' && !Array.isArray(profiles)) {
    for (const [profile, flag] of Object.entries(profiles)) if (flag === true) rules.push({ profile })
  }
  return normalizeNewTabRules(rules)
}
function legacyMediaKinds(value) {
  if (Array.isArray(value?.mediaOpenInNewTabKinds)) return value.mediaOpenInNewTabKinds
  return value?.mediaOpenInNewTab ? [...NEW_TAB_MEDIA_KINDS] : []   // 更早的总开关
}

function normalizeLibraryHistory(value) {
  const now = new Date().toISOString()
  const type = String(value?.type || '')
  const itemId = String(value?.itemId || '')
  const position = value?.position && typeof value.position === 'object' ? value.position : {}
  return {
    type,
    itemId,
    title: String(value?.title || itemId || 'Untitled'),
    cover: String(value?.cover || ''),
    tags: Array.isArray(value?.tags) ? value.tags.map(String).filter(Boolean) : [],
    // 条目的导入方案（点「继续」时按方案决定是否开新页）；记录时由服务端从条目补，页面传来的不信
    sourceProfile: String(value?.sourceProfile || '').slice(0, 41),
    lastUnitId: String(value?.lastUnitId || ''),
    lastUnitKind: String(value?.lastUnitKind || ''),
    lastUnitTitle: String(value?.lastUnitTitle || ''),
    lastSectionId: String(value?.lastSectionId || ''),
    lastSectionTitle: String(value?.lastSectionTitle || ''),
    position: {
      kind: String(position.kind || ''),
      seconds: Number.isFinite(Number(position.seconds)) ? Number(position.seconds) : 0,
      duration: Number.isFinite(Number(position.duration)) ? Number(position.duration) : 0,
      ratio: Number.isFinite(Number(position.ratio)) ? Math.max(0, Math.min(1, Number(position.ratio))) : 0,
    },
    enteredAt: String(value?.enteredAt || now),
    updatedAt: String(value?.updatedAt || now),
    visits: Math.max(0, Math.floor(Number(value?.visits || 0))),
  }
}

// 历史索引（内存里最多 1000 条）只能通过这个函数换：同时让「按 key 查」的 Map 失效、版本号 +1
function setLibraryHistoryIndex(next) {
  libraryHistoryIndex = next
  libraryHistoryMapCache = null
  libraryHistoryVersion += 1
}

function libraryHistoryMap() {
  if (!libraryHistoryMapCache) libraryHistoryMapCache = new Map((libraryHistoryIndex || []).map((record) => [libraryHistoryKey(record.type, record.itemId), record]))
  return libraryHistoryMapCache
}

async function ensureLibraryHistoryIndex() {
  if (libraryHistoryIndex) return libraryHistoryIndex
  try {
    const records = JSON.parse(await readFile(LIBRARY_HISTORY_INDEX, 'utf8'))
    setLibraryHistoryIndex(Array.isArray(records) ? records.map(normalizeLibraryHistory) : [])
  } catch {
    setLibraryHistoryIndex([])
  }
  return libraryHistoryIndex
}

async function readLibraryHistory(type, itemId) {
  const key = libraryHistoryKey(type, itemId)
  if (libraryHistoryCache.has(key)) return libraryHistoryCache.get(key)
  try {
    const record = normalizeLibraryHistory(JSON.parse(await readFile(libraryHistoryPath(type, itemId), 'utf8')))
    libraryHistoryCache.set(key, record)
    return record
  } catch {
    return null
  }
}

async function listLibraryHistory({ type = 'all', limit = 100, keyword = '' } = {}) {
  const index = await ensureLibraryHistoryIndex()
  const normalizedType = String(type || 'all')
  const normalizedKeyword = String(keyword || '').trim().toLowerCase()
  const max = Math.max(1, Math.min(1000, Math.floor(Number(limit) || 100)))
  return index
    .filter((record) => normalizedType === 'all' || record.type === normalizedType)
    .filter((record) => {
      if (!normalizedKeyword) return true
      return [
        record.title,
        record.itemId,
        record.lastUnitTitle,
        record.lastSectionTitle,
        ...(record.tags || []),
      ].join('\n').toLowerCase().includes(normalizedKeyword)
    })
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, max)
}

function updateLibraryHistoryIndex(record) {
  const next = normalizeLibraryHistory(record)
  const key = libraryHistoryKey(next.type, next.itemId)
  const index = libraryHistoryIndex || []
  const filtered = index.filter((item) => libraryHistoryKey(item.type, item.itemId) !== key)
  filtered.unshift(next)
  setLibraryHistoryIndex(filtered
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, 1000))
  scheduleLibraryHistoryIndexFlush()
}

function scheduleLibraryHistoryIndexFlush(delay = 3000) {
  if (libraryHistoryIndexTimer) clearTimeout(libraryHistoryIndexTimer)
  libraryHistoryIndexTimer = setTimeout(() => {
    flushLibraryHistoryIndex().catch(() => {})
  }, delay)
}

async function flushLibraryHistoryIndex() {
  if (!libraryHistoryIndex) return
  if (libraryHistoryIndexTimer) {
    clearTimeout(libraryHistoryIndexTimer)
    libraryHistoryIndexTimer = null
  }
  await atomicWriteJson(LIBRARY_HISTORY_INDEX, libraryHistoryIndex, { jobId: 'library-history-index' })
}

function scheduleLibraryHistoryFlush(type, itemId, delay = 3000) {
  const key = libraryHistoryKey(type, itemId)
  if (libraryHistoryTimers.has(key)) clearTimeout(libraryHistoryTimers.get(key))
  libraryHistoryTimers.set(key, setTimeout(() => {
    libraryHistoryTimers.delete(key)
    flushLibraryHistory(type, itemId).catch(() => {})
  }, delay))
}

async function flushLibraryHistory(type, itemId) {
  const key = libraryHistoryKey(type, itemId)
  if (libraryHistoryTimers.has(key)) {
    clearTimeout(libraryHistoryTimers.get(key))
    libraryHistoryTimers.delete(key)
  }
  const record = libraryHistoryCache.get(key)
  if (!record || !libraryHistoryDirty.has(key)) return record || null
  await atomicWriteJson(libraryHistoryPath(type, itemId), record, { jobId: `library-history-${type}-${itemId}` })
  libraryHistoryDirty.delete(key)
  updateLibraryHistoryIndex(record)
  await flushLibraryHistoryIndex()
  return record
}

async function recordLibraryHistory(type, itemId, patch, { flush = false } = {}) {
  const now = new Date().toISOString()
  const current = await readLibraryHistory(type, itemId)
  let sourceProfile = current?.sourceProfile || ''
  if (!sourceProfile) {
    try { sourceProfile = String((await libraryHandler(type).getItem(itemId))?.sourceProfile || '') } catch { /* 条目没了：留空，页面退回按类型判断 */ }
  }
  const merged = normalizeLibraryHistory({
    ...(current || {}),
    ...patch,
    sourceProfile,
    type,
    itemId,
    position: {
      ...(current?.position || {}),
      ...(patch?.position || {}),
    },
    enteredAt: current?.enteredAt || patch?.enteredAt || now,
    updatedAt: patch?.updatedAt || now,
    visits: Math.max(1, Number(current?.visits || 0) + (patch?.visit === false ? 0 : 1)),
  })
  const key = libraryHistoryKey(type, itemId)
  libraryHistoryCache.set(key, merged)
  libraryHistoryDirty.add(key)
  updateLibraryHistoryIndex(merged)
  if (flush) await flushLibraryHistory(type, itemId)
  else scheduleLibraryHistoryFlush(type, itemId)
  return merged
}

async function deleteLibraryHistory(type, itemId) {
  const key = libraryHistoryKey(type, itemId)
  if (libraryHistoryTimers.has(key)) {
    clearTimeout(libraryHistoryTimers.get(key))
    libraryHistoryTimers.delete(key)
  }
  libraryHistoryCache.delete(key)
  libraryHistoryDirty.delete(key)
  await rm(libraryHistoryPath(type, itemId), { force: true })
  await ensureLibraryHistoryIndex()
  setLibraryHistoryIndex(libraryHistoryIndex.filter((item) => libraryHistoryKey(item.type, item.itemId) !== key))
  await flushLibraryHistoryIndex()
}

async function clearLibraryHistory(type = 'all') {
  await ensureLibraryHistoryIndex()
  const records = type === 'all' ? libraryHistoryIndex : libraryHistoryIndex.filter((item) => item.type === type)
  for (const record of records) {
    await deleteLibraryHistory(record.type, record.itemId)
  }
}

function normalizeTagScriptManifest(manifest, dirName) {
  const id = safeScriptId(manifest?.id || dirName)
  const defaultOptions = manifest?.options && typeof manifest.options === 'object' ? manifest.options : {}
  return {
    id,
    name: String(manifest?.name || id),
    version: String(manifest?.version || '0.0.0'),
    description: String(manifest?.description || ''),
    scope: Array.isArray(manifest?.scope) ? manifest.scope.map(String) : ['item', 'unit'],
    libraryTypes: Array.isArray(manifest?.libraryTypes) ? manifest.libraryTypes.map(String) : [],
    mediaKinds: Array.isArray(manifest?.mediaKinds) ? manifest.mediaKinds.map(String) : [],
    exclusiveTagGroups: parseTags(manifest?.exclusiveTagGroups || manifest?.exclusiveGroups || []),
    defaultOptions,
    userOptions: {},
    options: defaultOptions,
    defaultEnabled: Boolean(manifest?.defaultEnabled),
    main: String(manifest?.main || 'main.js'),
    dirName,
  }
}

function safeScriptId(value) {
  return String(value || '')
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'script'
}

async function scanTagScripts({ force = false } = {}) {
  if (tagScriptsCache && !force) return tagScriptsCache
  const scripts = []
  const seenIds = new Set()
  for (const rootDir of tagScriptRoots()) {
    if (rootDir.writable) await mkdir(rootDir.dir, { recursive: true }).catch(() => {})
    const entries = await readdir(rootDir.dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const dir = path.join(rootDir.dir, entry.name)
      let scriptId = safeScriptId(entry.name)
      try {
        const manifest = JSON.parse(await readFile(path.join(dir, 'manifest.json'), 'utf8'))
        const script = normalizeTagScriptManifest(manifest, entry.name)
        scriptId = script.id
        if (scriptId === 'subtitle-v1') {
          seenIds.add(scriptId)
          continue
        }
        if (seenIds.has(scriptId)) continue
        const userOptions = await readTagScriptOptions(script.id)
        script.userOptions = userOptions
        // 深合并：嵌套对象（namespaces 之类）只写想改的字段即可。按类型/导入方案的覆盖（byType/byProfile）
        // 留在这份合并结果里，运行时再按条目解析成最终配置（见 library/script-options.mjs）
        script.options = deepMerge(script.defaultOptions, userOptions)
        const mainPath = path.resolve(dir, script.main)
        const root = path.resolve(dir)
        if (!mainPath.startsWith(`${root}${path.sep}`) && mainPath !== root) throw new Error('main path escapes script dir')
        script.mainPath = mainPath
        script.source = rootDir.label
        scripts.push(script)
      } catch (error) {
        if (seenIds.has(scriptId)) continue
        scripts.push({
          id: scriptId,
          name: entry.name,
          version: 'invalid',
          description: `加载失败：${error.message}`,
          scope: [],
          libraryTypes: [],
          mediaKinds: [],
          exclusiveTagGroups: [],
          defaultOptions: {},
          userOptions: {},
          options: {},
          defaultEnabled: false,
          dirName: entry.name,
          source: rootDir.label,
          error: error.message,
        })
      }
      seenIds.add(scriptId)
    }
  }
  tagScriptsCache = scripts.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  return tagScriptsCache
}

async function scanMetadataActions({ force = false } = {}) {
  const scripts = await scanTagScripts({ force })
  return [
    ...builtinMetadataActions(),
    ...scripts.map((script) => ({
      ...script,
      actionType: 'script',
      capabilities: script.capabilities?.length ? script.capabilities : ['tags'],
    })),
  ]
}

function builtinMetadataActions() {
  return [
    {
      id: 'builtin-scan-media-units',
      name: '媒体目录扫描',
      version: '1.0.0',
      description: '扫描托管目录并刷新章节列表、字幕匹配和媒体基础元数据。',
      scope: ['item'],
      libraryTypes: ['media'],
      mediaKinds: [],
      exclusiveTagGroups: [],
      defaultOptions: {},
      userOptions: {},
      options: {},
      defaultEnabled: false,
      actionType: 'builtin',
      capabilities: ['metadata', 'units'],
    },
    {
      id: 'builtin-subtitles',
      name: '字幕扫描',
      version: '1.0.0',
      description: '扫描媒体文件附近的字幕并写入章节元数据，同时刷新字幕 tag。',
      scope: ['item', 'unit'],
      libraryTypes: ['media'],
      mediaKinds: ['audio', 'video'],
      exclusiveTagGroups: ['字幕v1'],
      defaultOptions: {},
      userOptions: {},
      options: {},
      defaultEnabled: false,
      actionType: 'builtin',
      capabilities: ['subtitles', 'tags'],
    },
    {
      id: 'builtin-thumbnails',
      name: '缩略图生成',
      version: '1.0.1',
      description: '为音视频章节生成封面和预览缩略图，并标记 DL 封面刷新状态。',
      scope: ['item', 'unit'],
      libraryTypes: ['media'],
      mediaKinds: ['audio', 'video'],
      exclusiveTagGroups: ['DL封面'],
      defaultOptions: {},
      userOptions: {},
      options: {},
      defaultEnabled: false,
      actionType: 'builtin',
      capabilities: ['thumbnail'],
    },
  ]
}

function tagScriptRoots() {
  return [{ dir: path.resolve(TAG_SCRIPTS_DIR), label: 'runtime', writable: true }]
}

function tagScriptConfigPath(scriptId) {
  return path.join(TAG_SCRIPT_CONFIG_DIR, `${safeScriptId(scriptId)}.json`)
}

async function readTagScriptOptions(scriptId) {
  try {
    const value = JSON.parse(await readFile(tagScriptConfigPath(scriptId), 'utf8'))
    return value?.options && typeof value.options === 'object' ? value.options : {}
  } catch {
    return {}
  }
}

async function saveTagScriptOptions(scriptId, options) {
  const id = safeScriptId(scriptId)
  await atomicWriteJson(tagScriptConfigPath(id), {
    scriptId: id,
    options: options && typeof options === 'object' ? options : {},
    updatedAt: new Date().toISOString(),
  }, { jobId: `tag-script-config-${id}` })
  tagScriptsCache = null
  return await scanTagScripts({ force: true })
}

async function deleteTagScriptOptions(scriptId) {
  await moveAside(tagScriptConfigPath(scriptId), 'metadata-action-config-reset').catch(() => {})
  tagScriptsCache = null
  return await scanTagScripts({ force: true })
}

async function installTagScriptPackage(file) {
  if (!file?.buffer?.length) throw new Error('脚本包不能为空')
  const filename = String(file.filename || '').toLowerCase()
  if (!/\.(tar\.gz|tgz|zip)$/.test(filename)) throw new Error('只支持 .tar.gz/.tgz/.zip 脚本包')
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'copymanga-tag-scripts-'))
  const archivePath = path.join(tempDir, safeSegment(file.filename || 'tag-scripts.tgz'))
  const extractDir = path.join(tempDir, 'extract')
  await mkdir(extractDir, { recursive: true })
  await writeFile(archivePath, file.buffer)
  try {
    if (/\.zip$/.test(filename)) {
      await execFileAsync('unzip', ['-q', archivePath, '-d', extractDir], { timeout: 60000 })
    } else {
      await execFileAsync('tar', ['-xzf', archivePath, '-C', extractDir], { timeout: 60000 })
    }
    const scriptDirs = await findExtractedTagScriptDirs(extractDir)
    if (!scriptDirs.length) throw new Error('脚本包里没有找到 manifest.json')
    await mkdir(TAG_SCRIPTS_DIR, { recursive: true })
    const installed = []
    for (const sourceDir of scriptDirs) {
      const manifest = JSON.parse(await readFile(path.join(sourceDir, 'manifest.json'), 'utf8'))
      const script = normalizeTagScriptManifest(manifest, path.basename(sourceDir))
      const mainPath = path.resolve(sourceDir, script.main)
      const root = path.resolve(sourceDir)
      if (!mainPath.startsWith(`${root}${path.sep}`) && mainPath !== root) throw new Error(`${script.id}: main path escapes script dir`)
      if (!await pathExists(mainPath)) throw new Error(`${script.id}: main.js 不存在`)
      const target = path.join(TAG_SCRIPTS_DIR, safeScriptId(script.id))
      if (await pathExists(target)) await moveAside(target, 'tag-script-replace')
      await renameOrMove(sourceDir, target)
      installed.push({ id: script.id, name: script.name, version: script.version })
    }
    tagScriptsCache = null
    return { installed, scripts: await scanTagScripts({ force: true }) }
  } finally {
    await moveAside(tempDir, 'metadata-action-upload-temp').catch(() => {})
  }
}

async function findExtractedTagScriptDirs(rootDir) {
  const found = []
  async function visit(dir, depth = 0) {
    if (depth > 3) return
    if (await pathExists(path.join(dir, 'manifest.json'))) {
      found.push(dir)
      return
    }
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('__MACOSX')) continue
      await visit(path.join(dir, entry.name), depth + 1)
    }
  }
  await visit(rootDir)
  const resolvedRoot = path.resolve(rootDir)
  return found
    .map((dir) => path.resolve(dir))
    .filter((dir) => dir === resolvedRoot || dir.startsWith(`${resolvedRoot}${path.sep}`))
}

async function renameOrMove(sourcePath, targetPath) {
  await mkdir(path.dirname(targetPath), { recursive: true })
  try {
    await rename(sourcePath, targetPath)
  } catch (error) {
    if (error.code !== 'EXDEV') throw error
    await execFileAsync('mv', [sourcePath, targetPath])
  }
}

function mergePlainObject(base = {}, override = {}) {
  return {
    ...(base && typeof base === 'object' ? base : {}),
    ...(override && typeof override === 'object' ? override : {}),
  }
}

function publicTagJob(job) {
  return {
    id: job.id,
    type: job.type,
    itemId: job.itemId,
    scriptIds: job.scriptIds,
    actionIds: job.scriptIds,
    unitIds: job.unitIds || [],
    force: Boolean(job.force),
    status: job.status,
    message: job.message,
    results: job.results || [],
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  }
}

function publicTagJobSummary(job) {
  return {
    ...publicTagJob(job),
    results: (job.results || []).map((result) => ({
      scriptId: result.scriptId,
      actionId: result.actionId,
      scriptVersion: result.scriptVersion,
      status: result.status,
      message: result.message,
      itemTagCount: result.itemTagCount,
      unitTagCount: result.unitTagCount,
      thumbnailJobs: result.thumbnailJobs,
      startedAt: result.startedAt,
      finishedAt: result.finishedAt,
      elapsedMs: result.elapsedMs,
      error: result.error,
      hasDetails: Boolean(
        result.details ||
        result.result ||
        result.logs?.length ||
        result.itemTags?.length ||
        result.unitTags?.length ||
        result.unitPatches?.length ||
        result.unitPatchCount
      ),
    })),
  }
}

function paginatedResponse(items, { page, limit, total }) {
  const safeLimit = Math.max(1, Math.floor(Number(limit) || 200))
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0))
  const safePage = Math.max(1, Math.floor(Number(page) || 1))
  return {
    items,
    page: safePage,
    limit: safeLimit,
    total: safeTotal,
    totalPages: Math.max(1, Math.ceil(safeTotal / safeLimit)),
  }
}

function paginationFromSearchParams(params, defaultLimit = 200, maxLimit = 1000) {
  const hasPagination = params.has('page') || params.has('limit') || params.has('offset') || params.has('keyword')
  if (!hasPagination) return null
  const limit = Math.max(1, Math.min(maxLimit, Math.floor(Number(params.get('limit') || defaultLimit) || defaultLimit)))
  const page = Math.max(1, Math.floor(Number(params.get('page') || 1) || 1))
  const explicitOffset = params.has('offset') ? Math.max(0, Math.floor(Number(params.get('offset') || 0) || 0)) : null
  const offset = explicitOffset ?? ((page - 1) * limit)
  return { page: Math.floor(offset / limit) + 1, limit, offset, keyword: params.get('keyword') || '' }
}

function importTagScriptIds(fields = {}) {
  const explicit = parseTags(fields.metadataActionIds || fields.actionIds || fields.tagScriptIds || fields.tagScripts || '')
  const profile = String(fields.importProfile || fields.mediaImportProfile || '').trim()
  if (profile === 'gal-import') {
    // 页面勾了什么就跑什么；没带字段（脚本/接口直接调）才退回方案默认
    if (explicit.length) return explicit
    return galDefaultActionIds()
  }
  if (profile === 'rj-media') {
    // 页面勾了什么就跑什么；没带字段（老客户端、脚本直接调接口）才退回方案默认
    if (explicit.length) return explicit
    return parseTags(config.mediaImportProfiles?.['rj-media']?.defaultMetadataActions
      || ['builtin-scan-media-units', 'builtin-subtitles', 'rj-dlsite-v1', 'rj-series-v1', 'media-info-v1', 'builtin-thumbnails'])
  }
  return explicit
}

function updateTagJob(job, patch) {
  Object.assign(job, patch, { updatedAt: new Date().toISOString() })
  emit('tagJob', publicTagJob(job))
}

function enqueueMetadataActions({ type, itemId, actionIds = [], unitIds = [], reason = 'manual', force = false }) {
  const ids = [...new Set((actionIds || []).map((id) => safeScriptId(id)).filter(Boolean))]
  const selectedUnitIds = [...new Set((unitIds || []).map((id) => String(id || '').trim()).filter(Boolean))]
  if (!type || !itemId || !ids.length) return null
  const now = new Date().toISOString()
  const id = `metadata-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const job = {
    id,
    type,
    itemId,
    scriptIds: ids,
    unitIds: selectedUnitIds,
    reason,
    force: Boolean(force),
    status: 'queued',
    message: '等待执行元数据脚本',
    results: [],
    createdAt: now,
    updatedAt: now,
  }
  tagJobs.set(id, job)
  tagQueue.push(id)
  emit('tagJob', publicTagJob(job))
  scheduleTagWorker()
  return job
}

// 批量导入 / 迁移期间不触发索引重建（每导入一批就重建一次，几十万条时会连续重建下去），结束后只触发一次。
let libraryIndexRefreshSuspended = 0
let libraryIndexRefreshDeferred = false

function enqueueLibraryIndexRefreshTrigger({ reason = 'import', delaySeconds = 3 } = {}) {
  if (libraryIndexRefreshSuspended > 0) {
    libraryIndexRefreshDeferred = true
    return null
  }
  const existingId = tagQueue.find((id) => {
    const queued = tagJobs.get(id)
    return queued?.type === 'library-index-refresh' && queued.status === 'queued'
  })
  if (existingId) return tagJobs.get(existingId)
  const now = new Date().toISOString()
  const id = `metadata-${Date.now()}-${Math.random().toString(16).slice(2)}`
  const job = {
    id,
    type: 'library-index-refresh',
    itemId: '__library_index__',
    scriptIds: ['library-index-refresh'],
    unitIds: [],
    reason,
    force: false,
    delaySeconds: Math.max(0, Number(delaySeconds) || 0),
    status: 'queued',
    message: '等待触发媒体缓存刷新',
    results: [],
    createdAt: now,
    updatedAt: now,
  }
  tagJobs.set(id, job)
  tagQueue.push(id)
  emit('tagJob', publicTagJob(job))
  scheduleTagWorker()
  return job
}


// ---------- 压缩包图集：后台导入 / LANraragi 迁移任务 ----------
// 同一时间只跑一个：导入和迁移都是整库级的长任务，并发跑只会互相抢磁盘和标签库的写锁。
const ARCHIVE_REPORT_PATH = path.join(DATA_DIR, 'cache', 'archive-migration', 'last-report.json')
const ARCHIVE_SCRIPT_ENQUEUE_LIMIT = 20000
let archiveJob = null

function publicArchiveJob(job) {
  if (!job) return null
  const { cancel, ...rest } = job
  return { ...rest, cancelRequested: Boolean(cancel) }
}

function truthyField(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase())
}

// 参数来自导入方案的 JSON 配置：已保存的 config.mediaImportProfiles[方案]，再被本次提交带来的 profileOptions 覆盖
// （页面提交时把输入框里的 JSON 一起发过来，不用先点保存）。
function archiveJobOptions(profile, fields) {
  const saved = config.mediaImportProfiles?.[profile] || {}
  let override = {}
  try {
    const parsed = JSON.parse(String(fields.profileOptions || '{}'))
    if (parsed && typeof parsed === 'object') override = parsed
  } catch {
    throw new Error('导入方案配置不是合法的 JSON')
  }
  const fallback = defaultConfig().mediaImportProfiles[profile] || {}
  const options = normalizeArchiveImportOptions({ ...saved, ...override }, { ...fallback, ...saved })
  return profile === LRR_INIT_PROFILE
    ? options
    : { ...options, sourcePath: String(fields.sourcePath || fields.path || '').trim() }
}

function startArchiveJob(fields = {}) {
  if (archiveJob?.status === 'running') throw new Error('已有一个压缩包图集导入/迁移任务在运行，请等它结束或先取消')
  const profile = String(fields.importProfile || fields.mediaImportProfile || ARCHIVE_PROFILE).trim()
  const migration = profile === LRR_INIT_PROFILE
  const job = {
    id: `archive-${Date.now()}`,
    kind: migration ? 'lrr-init' : 'import',
    profile,
    status: 'running',
    startedAt: new Date().toISOString(),
    finishedAt: '',
    options: archiveJobOptions(profile, fields),
    progress: null,
    report: null,
    error: '',
    cancel: false,
  }
  archiveJob = job
  libraryIndexRefreshSuspended += 1
  const actionIds = importTagScriptIds(fields)
  let enqueued = 0
  const afterBatch = async (items) => {
    await bulkSetItemTags(items.map((item) => ({ type: item.type, itemId: item.itemId, tags: item.tags })))
    if (!migration && actionIds.length) {
      for (const item of items) {
        if (enqueued >= ARCHIVE_SCRIPT_ENQUEUE_LIMIT) break
        enqueueMetadataActions({ type: ARCHIVE_TYPE, itemId: item.itemId, actionIds, reason: 'import' })
        enqueued += 1
      }
    }
  }
  ;(async () => {
    try {
      if (migration) {
        const report = await runLrrMigration({
          handler: archiveHandler,
          options: job.options,
          beforeWrite: afterBatch,
          onProgress: (progress) => { job.progress = progress },
          shouldStop: () => job.cancel,
        })
        job.report = report
        await atomicWriteJson(ARCHIVE_REPORT_PATH, report).catch(() => {})
      } else {
        job.report = await archiveHandler.importFromSource({
          sourcePath: job.options.sourcePath,
          tags: parseTags(fields.tags || ''),
          profile,
          options: job.options,
          onItems: afterBatch,
          onProgress: (progress) => { job.progress = progress },
          shouldStop: () => job.cancel,
        })
      }
      job.status = job.cancel ? 'cancelled' : 'completed'
    } catch (error) {
      job.status = 'failed'
      job.error = String(error?.message || error)
    } finally {
      job.finishedAt = new Date().toISOString()
      libraryIndexRefreshSuspended = Math.max(0, libraryIndexRefreshSuspended - 1)
      const wrote = !job.options.dryRun
      if (wrote) markLibraryIndexDirty()
      if (libraryIndexRefreshSuspended === 0 && (wrote || libraryIndexRefreshDeferred)) {
        libraryIndexRefreshDeferred = false
        enqueueLibraryIndexRefreshTrigger({ reason: 'import', delaySeconds: 1 })
      }
    }
  })()
  return publicArchiveJob(job)
}

async function latestArchiveJob() {
  if (archiveJob) return publicArchiveJob(archiveJob)
  try {
    const report = JSON.parse(await readFile(ARCHIVE_REPORT_PATH, 'utf8'))
    return { id: 'last-report', kind: 'lrr-init', status: 'completed', startedAt: report.startedAt, finishedAt: report.finishedAt, options: {}, progress: report, report, error: '' }
  } catch {
    return null
  }
}

function archiveGalleryScriptServices(itemId) {
  const internals = archiveHandler.internals
  return {
    // 只读中央目录和第一张图，生成封面
    generateCover: (options = {}) => internals.generateCover(itemId, options),
    // 预览动图：第一页 + 随机/均匀的 count 页，拼成动图 WebP；count 为 0 不生成
    generatePreview: (options = {}) => internals.generatePreview(itemId, options),
    // 清掉条目上某些互斥标签组里已有的标签（脚本要写新值之前调用，否则旧值会被当成手动设定挡住新值）
    clearTagGroups: (groups) => internals.clearTagGroups(itemId, groups),
    // { pageCount, names, allNames, readText(name), close() }：不解压，用完必须 close()
    inspect: () => internals.inspect(itemId),
    setPageCount: (count) => internals.updateItem(itemId, (item) => ({
      ...item,
      pageCount: Number(count) || 0,
      mediaUnits: [{ ...item.mediaUnits[0], imageCount: Number(count) || 0 }],
    })),
  }
}

function scheduleTagWorker() {
  if (tagWorkerTimer) return
  // 不能裸传 async 函数引用：setImmediate 不接它返回的 promise，
  // processTagQueue 只有 try/finally 没有 catch，一次拒绝就是未处理拒绝。
  tagWorkerTimer = setImmediate(() => {
    processTagQueue().catch((error) => {
      console.error(`[tag-queue] 未捕获异常 ${error?.stack || error}`)
    })
  })
}

async function processTagQueue() {
  tagWorkerTimer = null
  if (runningTagJobIds.size > 0) return
  const id = tagQueue.shift()
  if (!id) return
  const job = tagJobs.get(id)
  if (!job || job.status !== 'queued') return scheduleTagWorker()
  runningTagJobIds.add(id)
  try {
    await runTagJob(job)
  } finally {
    runningTagJobIds.delete(id)
    if (tagQueue.length) scheduleTagWorker()
  }
}

async function runTagJob(job) {
  if (job.type === 'library-index-refresh') {
    updateTagJob(job, { status: 'running', message: '等待媒体脚本任务完成后触发缓存刷新' })
    if (job.delaySeconds) await sleep(job.delaySeconds)
    const status = startLibraryIndexRebuild()
    updateTagJob(job, {
      status: 'completed',
      message: '已触发媒体缓存刷新',
      results: [{
        scriptId: 'library-index-refresh',
        actionId: 'library-index-refresh',
        status: 'completed',
        message: `缓存状态：${status.status}`,
      }],
    })
    return
  }
  updateTagJob(job, { status: 'running', message: '执行元数据脚本中' })
  const actions = await scanMetadataActions()
  const byId = new Map(actions.filter((action) => !action.error).map((action) => [action.id, action]))
  const handler = libraryHandler(job.type)
  const results = []
  for (const scriptId of job.scriptIds) {
    // 给每条结果盖起止时间。循环体里有 5 个 results.push 和好几处 continue，
    // 用一个闭包统一盖，将来新增 push 点也不会漏。
    const startedAtMs = Date.now()
    const resultsBefore = results.length
    const stampTime = () => {
      const finishedAtMs = Date.now()
      for (let i = resultsBefore; i < results.length; i += 1) {
        results[i].startedAt = new Date(startedAtMs).toISOString()
        results[i].finishedAt = new Date(finishedAtMs).toISOString()
        results[i].elapsedMs = finishedAtMs - startedAtMs
      }
    }
    const item = await handler.getItem(job.itemId)
    const units = handler.listUnits ? await handler.listUnits(job.itemId) : (item.mediaUnits || [])
    const action = byId.get(scriptId)
    if (!action) {
      results.push({ scriptId, actionId: scriptId, status: 'failed', message: '脚本不存在或加载失败' })
      stampTime()
      continue
    }
    try {
      if (action.actionType === 'builtin') {
        updateTagJob(job, { message: `运行 ${action.name}` })
        const applied = await executeBuiltinMetadataAction({ action, handler, type: job.type, itemId: job.itemId, unitIds: job.unitIds || [], force: job.force })
        results.push({ scriptId, actionId: action.id, scriptVersion: action.version, status: 'completed', ...applied })
        continue
      }
      // manifest 声明了只适用于某些类型（libraryTypes）：别的类型直接跳过，不运行、不动已有标签
      if (!scriptAppliesToType(action, job.type)) {
        results.push({ scriptId, actionId: action.id, scriptVersion: action.version, status: 'skipped', message: `不适用于此类型（只用于 ${action.libraryTypes.join(' / ')}）` })
        continue
      }
      // 按条目类型 / 导入方案解析出这次实际生效的配置
      const resolved = resolveScriptOptions({ defaultOptions: action.defaultOptions, userOptions: action.userOptions, type: job.type, profile: item?.sourceProfile || '' })
      if (!resolved.enabled) {
        results.push({ scriptId, actionId: action.id, scriptVersion: action.version, status: 'skipped', message: `配置里对这类条目关闭了（${resolved.layers.join(' + ') || '全局'} 里 scriptEnabled: false），已有标签不动` })
        continue
      }
      // 标签映射也算生效配置：改了映射要重跑（旧名字的标签换成新名字）。没配映射时指纹和原来一样，不会白白重跑
      const optionsHash = resolved.tagMap ? optionsFingerprint({ options: resolved.options, scriptTagMap: resolved.tagMap }) : optionsFingerprint(resolved.options)
      const previous = await readTagRun(job.type, job.itemId, action.id)
      // 同版本 + 同配置才算「已生成」；老的运行记录没有配置指纹，按原来的规则只比版本
      const sameOptions = !previous?.optionsHash || previous.optionsHash === optionsHash
      if (!job.force && !(job.unitIds || []).length && sameOptions && isCompletedSameVersionRun(previous, action, item, units)) {
        results.push({
          scriptId,
          actionId: action.id,
          scriptVersion: action.version,
          status: 'skipped',
          message: '同版本已生成，跳过',
        })
        continue
      }
      updateTagJob(job, { message: `运行 ${action.name}` })
      const selectedUnits = (job.unitIds || []).length
        ? units.filter((unit) => job.unitIds.includes(unit.unitId))
        : units
      const output = await executeTagScript(action, { type: job.type, item, units: selectedUnits, selectedUnitIds: job.unitIds || [], options: resolved.options })
      const applied = await applyTagScriptOutput({ type: job.type, itemId: job.itemId, script: action, output, unitIds: job.unitIds || [], optionsHash, tagMap: compileTagMap(resolved.tagMap) })
      results.push({ scriptId, actionId: action.id, scriptVersion: action.version, status: 'completed', ...applied })
    } catch (error) {
      results.push({ scriptId, actionId: scriptId, scriptVersion: action?.version || '', status: 'failed', message: error.message })
    } finally {
      stampTime()      // continue 也会走到这里
    }
  }
  const failed = results.filter((item) => item.status === 'failed').length
  updateTagJob(job, {
    status: failed ? 'failed' : 'completed',
    message: failed ? `元数据脚本执行完成，失败 ${failed} 个` : '元数据脚本执行完成',
    results,
  })
  markLibraryIndexDirty()
}

async function executeBuiltinMetadataAction({ action, handler, type, itemId, unitIds = [], force = false }) {
  if (action.id === 'builtin-scan-media-units') {
    if (!handler.rescanMediaUnits) throw new Error('当前媒体类型不支持目录扫描')
    if (unitIds.length) throw new Error('目录扫描只支持合集级执行')
    const result = await handler.rescanMediaUnits(itemId)
    const updated = await handler.getItem(itemId)
    await syncItemTagIndex(updated)
    return { message: `已扫描目录，章节 ${result.unitCount || 0} 个`, result }
  }
  if (action.id === 'builtin-subtitles') {
    if (!handler.rescanSubtitles) throw new Error('当前媒体类型不支持字幕扫描')
    const result = await handler.rescanSubtitles(itemId)
    const playable = (result.units || []).filter((unit) => unit.mediaKind === 'audio' || unit.mediaKind === 'video')
    const matched = playable.filter((unit) => Array.isArray(unit.subtitles) && unit.subtitles.length > 0)
    const unmatched = (result.units || []).filter((unit) => unit.mediaKind === 'subtitle')
    const output = {
      itemTags: [`字幕v1: ${matched.length || unmatched.length ? '有' : '无'}`],
      unitTags: (result.units || []).map((unit) => ({
        unitId: unit.unitId,
        tags: [`字幕v1: ${unit.mediaKind === 'subtitle' ? '未匹配' : Array.isArray(unit.subtitles) && unit.subtitles.length ? '有' : '无'}`],
      })),
    }
    const applied = await applyTagScriptOutput({ type, itemId, script: action, output, unitIds })
    return { message: unitIds.length ? `已扫描字幕并更新 ${unitIds.length} 个章节 tag` : '已扫描字幕并更新 tag', result, ...applied }
  }
  if (action.id === 'builtin-thumbnails') {
    if (unitIds.length) {
      if (!handler.enqueueThumbnail) throw new Error('当前媒体类型不支持单章节缩略图')
      const jobs = []
      for (const unitId of unitIds) jobs.push(await handler.enqueueThumbnail(itemId, unitId, { force }))
      return { message: `已提交缩略图任务 ${jobs.length} 个`, thumbnailJobs: jobs.length }
    }
    if (!handler.enqueueThumbnails) throw new Error('当前媒体类型不支持批量缩略图')
    return await enqueueThumbnailsWithCoverTag({ action, handler, type, itemId, force })
  }
  throw new Error(`未知内置元数据脚本：${action.id}`)
}

async function enqueueThumbnailsWithCoverTag({ action, handler, type, itemId, force = false }) {
  const result = await handler.enqueueThumbnails(itemId, { force })
  const coverTag = dlCoverTagFromExternalCover(result.externalCover)
  const applied = coverTag
    ? await applyTagScriptOutput({
        type,
        itemId,
        script: action,
        output: {
          itemTags: [coverTag],
          logs: dlCoverLogs(result.externalCover),
        },
      })
    : {}
  return {
    message: coverTag ? `已提交批量缩略图任务，${coverTag}` : '已提交批量缩略图任务',
    result,
    ...applied,
  }
}

function dlCoverLogs(externalCover = {}) {
  return [
    `DL 封面状态: ${externalCover?.status || 'unknown'}`,
    externalCover?.productId ? `DL 编号: ${externalCover.productId}` : '',
    externalCover?.site ? `DL 站点: ${externalCover.site}` : '',
    externalCover?.cover ? `DL 封面: ${externalCover.cover}` : '',
    externalCover?.message ? `DL 信息: ${externalCover.message}` : '',
    externalCover?.error ? `DL 错误: ${externalCover.error}` : '',
  ].filter(Boolean)
}

function dlCoverTagFromExternalCover(externalCover = {}) {
  const status = String(externalCover?.status || '').toLowerCase()
  const message = String(externalCover?.message || '')
  if (status === 'completed') return 'DL封面: 成功'
  if (status === 'not_found') return 'DL封面: 无'
  if (status === 'failed' || status === 'fetch_failed') return 'DL封面: 失败'
  if (status === 'skipped' && /不是 RJ/.test(message)) return 'DL封面: 非RJ'
  if (status === 'skipped') return 'DL封面: 跳过'
  if (status) return `DL封面: ${status}`
  return ''
}

function isCompletedSameVersionRun(previous, script, item, units = []) {
  if (!(previous?.status === 'completed' &&
    previous.scriptId === script.id &&
    previous.scriptVersion === script.version)) return false
  return previousGeneratedTagsExist(previous, item, units)
}

function previousGeneratedTagsExist(previous, item, units = []) {
  const itemTags = new Set((item?.tags || []).map(normalizeTagName))
  const previousItemTags = previous?.itemTags || []
  const previousUnitTags = previous?.unitTags || []
  if (!previousItemTags.length && !previousUnitTags.length) return false
  if (!previousItemTags.every((tag) => itemTags.has(normalizeTagName(tag)))) return false
  const unitsById = new Map((units || []).map((unit) => [unit.unitId, unit]))
  for (const entry of previousUnitTags) {
    const unitTags = new Set((unitsById.get(entry.unitId)?.tags || []).map(normalizeTagName))
    if (!(entry.tags || []).every((tag) => unitTags.has(normalizeTagName(tag)))) return false
  }
  return true
}

async function executeTagScript(script, { type, item, units, selectedUnitIds = [], options = null }) {
  // options：按条目解析好的最终配置；没传（老调用方）就退回只合并全局的那份
  const effectiveOptions = options || resolveScriptOptions({ defaultOptions: script.defaultOptions, userOptions: script.userOptions, type, profile: item?.sourceProfile || '' }).options
  const info = await stat(script.mainPath)
  const mod = await import(`${pathToFileURL(script.mainPath).href}?v=${encodeURIComponent(`${info.mtimeMs}-${script.version}`)}`)
  if (typeof mod.generateTags !== 'function') throw new Error('main.js 必须 export async function generateTags(ctx)')
  const ctx = {
    type,
    item,
    units,
    selectedUnitIds,
    scope: selectedUnitIds.length ? 'units' : 'item',
    filesRoot: item?.mediaUnits?.[0]?.managedPath ? path.dirname(item.mediaUnits[0].managedPath) : '',
    cacheDir: path.join(DATA_DIR, 'cache', 'library', 'tag-script-cache', safeSegment(script.id)),
    script: {
      id: script.id,
      name: script.name,
      version: script.version,
      options: effectiveOptions,
    },
    services: {
      epubTts: epubTtsScriptServices({ type, itemId: item?.itemId }),
      archiveGallery: type === ARCHIVE_TYPE ? archiveGalleryScriptServices(item?.itemId) : null,
      // VNDB 本地索引：match(标题数组) → 作品编号数组；details(编号) → 作品详情；tags() → 标签定义；meta() → 索引信息
      vndb: vndbIndex,
      // 外部来源封面的缓存目录（按来源分子目录，比如 dlsite）：脚本下载到这里，Gal 读封面时也从这里取
      coverCache: { dir: (source) => path.join(DATA_DIR, 'cache', 'external-covers', safeSegment(String(source || 'misc'))) },
    },
    config,
  }
  const timeoutMs = Number.isFinite(Number(effectiveOptions.scriptTimeoutMs)) ? Number(effectiveOptions.scriptTimeoutMs) : 60000
  const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('脚本超时')), timeoutMs))
  return await Promise.race([Promise.resolve(mod.generateTags(ctx)), timeout])
}

function tagRunPath(type, itemId, scriptId) {
  return path.join(TAG_SCRIPT_RUN_DIR, safeSegment(type), safeSegment(itemId), `${safeSegment(scriptId)}.json`)
}

function tagOverridePath(type, itemId) {
  return path.join(TAG_OVERRIDE_DIR, safeSegment(type), `${safeSegment(itemId)}.json`)
}

async function readTagRun(type, itemId, scriptId) {
  try {
    return JSON.parse(await readFile(tagRunPath(type, itemId, scriptId), 'utf8'))
  } catch {
    return null
  }
}

async function readAllTagRuns(type, itemId) {
  const dir = path.dirname(tagRunPath(type, itemId, 'placeholder'))
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  const runs = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    try {
      runs.push(JSON.parse(await readFile(path.join(dir, entry.name), 'utf8')))
    } catch {
      // Ignore corrupt historical script-run records; the next run will rewrite its own record.
    }
  }
  return runs
}

async function readTagOverrides(type, itemId) {
  try {
    return normalizeTagOverrides(JSON.parse(await readFile(tagOverridePath(type, itemId), 'utf8')))
  } catch {
    return normalizeTagOverrides(null)
  }
}

function normalizeTagOverrides(value) {
  const units = {}
  for (const [unitId, tags] of Object.entries(value?.units || {})) {
    units[unitId] = normalizeOverrideMap(tags)
  }
  return {
    item: normalizeOverrideMap(value?.item || {}),
    units,
    updatedAt: String(value?.updatedAt || ''),
  }
}

function normalizeOverrideMap(value) {
  const result = {}
  for (const [group, tag] of Object.entries(value || {})) {
    const normalizedGroup = normalizeTagName(group)
    const normalizedTag = parseTags([tag])[0]
    if (normalizedGroup && normalizedTag) result[normalizedGroup] = normalizedTag
  }
  return result
}

async function writeTagOverrides(type, itemId, overrides) {
  await atomicWriteJson(tagOverridePath(type, itemId), {
    item: overrides.item || {},
    units: overrides.units || {},
    updatedAt: new Date().toISOString(),
  }, { jobId: `tag-overrides-${type}-${itemId}` })
}

async function saveManualTagOverrides({ type, itemId, unitId = '', tags, exclusiveGroups }) {
  const groups = exclusiveGroups instanceof Set ? exclusiveGroups : new Set()
  const normalizedTags = canonicalizeExclusiveTags(tags || [], groups)
  if (!groups.size) return normalizedTags
  const overrides = await readTagOverrides(type, itemId)
  const groupTags = tagsByExclusiveGroup(normalizedTags, groups)
  if (unitId) {
    const unitOverrides = { ...(overrides.units[unitId] || {}) }
    for (const group of groups) {
      if (groupTags[group]) unitOverrides[group] = groupTags[group]
      else delete unitOverrides[group]
    }
    if (Object.keys(unitOverrides).length) overrides.units[unitId] = unitOverrides
    else delete overrides.units[unitId]
  } else {
    for (const group of groups) {
      if (groupTags[group]) overrides.item[group] = groupTags[group]
      else delete overrides.item[group]
    }
  }
  await writeTagOverrides(type, itemId, overrides)
  return normalizedTags
}

function normalizeScriptTags(values) {
  if (!Array.isArray(values)) return []
  return parseTags(values.map((item) => typeof item === 'string' ? item : item?.tag).filter(Boolean))
}

function normalizeTagScriptOutput(output) {
  return {
    itemTags: normalizeScriptTags(output?.itemTags || output?.item || []),
    unitTags: Array.isArray(output?.unitTags || output?.units)
      ? (output.unitTags || output.units).map((entry) => ({
        unitId: String(entry?.unitId || ''),
        tags: normalizeScriptTags(entry?.tags || []),
      })).filter((entry) => entry.unitId && entry.tags.length)
      : [],
    unitPatches: normalizeScriptUnitPatches(output?.unitPatches || output?.unitPatch || []),
    logs: normalizeScriptLogs(output?.logs || output?.log || output?.messages || []),
    details: normalizeScriptDetails(output?.details || output?.detail || null),
    itemPatch: normalizeScriptItemPatch(output?.itemPatch || output?.metadataPatch || null),
    // 脚本这次运行额外声明的互斥标签组（规则驱动的脚本，标签组由配置决定，manifest 里写不死）
    exclusiveTagGroups: parseTags(Array.isArray(output?.exclusiveTagGroups) ? output.exclusiveTagGroups : []).slice(0, 50),
  }
}

function normalizeScriptUnitPatches(values) {
  const list = Array.isArray(values) ? values : (values ? [values] : [])
  return list.map((entry) => {
    const patch = {}
    if (Array.isArray(entry?.subtitles)) {
      patch.subtitles = entry.subtitles.map(normalizeScriptSubtitle).filter((subtitle) => subtitle.relativePath)
    }
    return {
      unitId: String(entry?.unitId || ''),
      patch,
    }
  }).filter((entry) => entry.unitId && Object.keys(entry.patch).length)
}

function normalizeScriptSubtitle(value = {}) {
  return {
    title: String(value.title || value.relativePath || '字幕').slice(0, 500),
    relativePath: String(value.relativePath || '').replace(/^[/\\]+/, '').slice(0, 2000),
    language: String(value.language || '').slice(0, 50),
    url: '',
    contentType: String(value.contentType || 'text/vtt').slice(0, 100),
  }
}

function normalizeScriptItemPatch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const patch = {}
  // 作品身份键：脚本写它来决定合并分组。空字符串是有意义的（显式清除），
  // 所以这里只排除 undefined，不能用真值判断。
  if (value.workKey !== undefined) patch.workKey = String(value.workKey || '').slice(0, 200)
  // 条目标题：脚本可以改（anidb-v1 用它写日文官方标题）。和 workKey 不同，
  // 空串在这里没有意义——清空标题只会让条目变成一个认不出的空行，所以要求非空。
  // 限长 300：标题会进卡片、索引、合并页，让脚本写进一个超长串会拖垮这几处渲染。
  if (value.title !== undefined) {
    const title = String(value.title || '').trim().slice(0, 300)
    if (title) patch.title = title
  }
  const publishedAt = normalizeIsoDateTime(value.publishedAt)
  if (publishedAt) patch.publishedAt = publishedAt
  // Gal 的 config 补丁（gal-layout 写）：这里只确认是个对象，字段的合法性由 Gal 的元数据更新逻辑严格校验
  if (value.gal && typeof value.gal === 'object' && !Array.isArray(value.gal) && value.gal.config && typeof value.gal.config === 'object' && !Array.isArray(value.gal.config)) {
    patch.gal = { config: value.gal.config, replace: value.gal.replace === true }
  }
  if (value.dlsite && typeof value.dlsite === 'object' && !Array.isArray(value.dlsite)) {
    const dlsite = {}
    for (const key of ['productId', 'originalProductId', 'status', 'site', 'originalSite', 'title', 'circle', 'cover', 'releaseDate', 'error', 'fetchedAt']) {
      if (value.dlsite[key] !== undefined) dlsite[key] = String(value.dlsite[key] || '').slice(0, 2000)
    }
    if (value.dlsite.translation && typeof value.dlsite.translation === 'object' && !Array.isArray(value.dlsite.translation)) {
      dlsite.translation = {}
      for (const key of ['productId', 'site', 'title', 'circle', 'cover', 'releaseDate']) {
        if (value.dlsite.translation[key] !== undefined) dlsite.translation[key] = String(value.dlsite.translation[key] || '').slice(0, 2000)
      }
      if (!Object.keys(dlsite.translation).length) delete dlsite.translation
    }
    if (Object.keys(dlsite).length) patch.dlsite = dlsite
  }
  // 导入时的原始位置（路径标签按它解析）：回填脚本（rj-series-v1 的字段规则）可以补写。只收这三个字段，都是字符串
  if (value.origin && typeof value.origin === 'object' && !Array.isArray(value.origin)) {
    const origin = {}
    for (const key of ['sourcePath', 'sourceFile']) {
      if (value.origin[key] !== undefined) origin[key] = String(value.origin[key] || '').slice(0, 2000)
    }
    if (Array.isArray(value.origin.sourceFiles)) origin.sourceFiles = value.origin.sourceFiles.map((entry) => String(entry || '').slice(0, 500)).filter(Boolean).slice(0, 200)
    if (Object.keys(origin).length) patch.origin = origin
  }
  return Object.keys(patch).length ? patch : null
}

function normalizeIsoDateTime(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  const timestamp = Date.parse(text)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : ''
}

function normalizeScriptLogs(value) {
  const list = Array.isArray(value) ? value : (value ? [value] : [])
  return list
    .flatMap((entry) => String(entry || '').split(/\r?\n/))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .slice(0, 80)
    .map((entry) => entry.slice(0, 500))
}

function normalizeScriptDetails(value) {
  if (!value) return null
  if (typeof value === 'string') return value.slice(0, 4000)
  try {
    const text = JSON.stringify(value)
    return text.length > 4000 ? `${text.slice(0, 4000)}...` : value
  } catch {
    return String(value).slice(0, 4000)
  }
}

async function applyTagScriptOutput({ type, itemId, script, output, unitIds = [], optionsHash = '', tagMap = null }) {
  const handler = libraryHandler(type)
  if (!handler.updateItemTags || !handler.updateUnitTags) throw new Error('当前媒体类型不支持 tag 更新')
  const previous = await readTagRun(type, itemId, script.id)
  const allRuns = await readAllTagRuns(type, itemId)
  const overrides = await readTagOverrides(type, itemId)
  const next = normalizeTagScriptOutput(output)
  // scriptTagMap：写入前先改名 / 换值 / 丢弃；互斥组（manifest 声明的 + 脚本这次声明的）跟着改名
  let manifestGroups = [...scriptExclusiveGroups(script)]
  if (tagMap) {
    next.itemTags = mapTags(next.itemTags, tagMap)
    next.unitTags = next.unitTags.map((entry) => ({ ...entry, tags: mapTags(entry.tags, tagMap) })).filter((entry) => entry.tags.length)
    next.exclusiveTagGroups = mapTagGroups(next.exclusiveTagGroups, tagMap)
    manifestGroups = mapTagGroups(parseTags(script?.exclusiveTagGroups || []), tagMap).map(normalizeTagName)
    if (tagMap.errors.length) next.logs = [...next.logs, ...tagMap.errors]
  }
  const selectedUnitIds = new Set(unitIds || [])
  if (selectedUnitIds.size) {
    next.unitTags = next.unitTags.filter((entry) => selectedUnitIds.has(entry.unitId))
    next.unitPatches = next.unitPatches.filter((entry) => selectedUnitIds.has(entry.unitId))
    next.itemTags = []
  }
  const exclusiveGroups = new Set([...manifestGroups, ...next.exclusiveTagGroups.map(normalizeTagName)])
  const item = await handler.getItem(itemId)
  const previousItemTags = previous?.itemTags || []
  let updatedItem = item
  if (!selectedUnitIds.size) {
    const generatedItemTags = allRuns.flatMap((run) => run?.itemTags || [])
    const mergedItemTags = mergeGeneratedTags(item.tags || [], previousItemTags, next.itemTags, exclusiveGroups, {
      generatedTags: generatedItemTags,
      ownedByOthers: allRuns.filter((run) => run?.scriptId && run.scriptId !== script.id).flatMap((run) => run?.itemTags || []),
      manualOverrides: overrides.item,
    })
    updatedItem = await handler.updateItemTags(itemId, mergedItemTags)
    await setItemTags({ type, itemId, tags: updatedItem.tags || [] })
    if (next.itemPatch) {
      if (!handler.patchItemMetadata) throw new Error('当前媒体类型不支持元数据更新')
      updatedItem = await handler.patchItemMetadata(itemId, next.itemPatch)
    }
  }
  const appliedUnitTags = []
  const appliedUnitPatches = []
  if (next.unitPatches.length) {
    if (!handler.patchUnitMetadata) throw new Error('当前媒体类型不支持章节元数据更新')
    for (const entry of next.unitPatches) {
      await handler.patchUnitMetadata(itemId, entry.unitId, entry.patch)
      appliedUnitPatches.push(entry)
    }
  }
  const units = handler.listUnits ? await handler.listUnits(itemId) : (updatedItem.mediaUnits || [])
  const byUnit = new Map(units.map((unit) => [unit.unitId, unit]))
  const previousByUnit = new Map((previous?.unitTags || []).map((entry) => [entry.unitId, entry.tags || []]))
  const touched = selectedUnitIds.size
    ? new Set([...selectedUnitIds])
    : new Set([...next.unitTags.map((entry) => entry.unitId), ...previousByUnit.keys()])
  for (const unitId of touched) {
    const unit = byUnit.get(unitId)
    if (!unit) continue
    const nextEntry = next.unitTags.find((entry) => entry.unitId === unitId)
    const generatedUnitTags = allRuns.flatMap((run) => (
      run?.unitTags || []
    ).filter((entry) => entry?.unitId === unitId).flatMap((entry) => entry.tags || []))
    const merged = mergeGeneratedTags(unit.tags || [], previousByUnit.get(unitId) || [], nextEntry?.tags || [], exclusiveGroups, {
      generatedTags: generatedUnitTags,
      ownedByOthers: allRuns.filter((run) => run?.scriptId && run.scriptId !== script.id).flatMap((run) => (run?.unitTags || []).filter((entry) => entry?.unitId === unitId).flatMap((entry) => entry.tags || [])),
      manualOverrides: overrides.units?.[unitId] || {},
    })
    const updatedUnit = await handler.updateUnitTags(itemId, unitId, merged)
    await setUnitTags({ type, itemId, unitId, tags: updatedUnit.tags || [] })
    appliedUnitTags.push({ unitId, tags: nextEntry?.tags || [] })
  }
  const runRecord = {
    status: 'completed',
    type,
    itemId,
    scriptId: script.id,
    scriptVersion: script.version,
    ...(optionsHash ? { optionsHash } : {}),
    itemTags: selectedUnitIds.size ? previousItemTags : next.itemTags,
    itemPatch: selectedUnitIds.size ? previous?.itemPatch || null : next.itemPatch,
    unitPatches: selectedUnitIds.size
      ? [
        ...(previous?.unitPatches || []).filter((entry) => !selectedUnitIds.has(entry.unitId)),
        ...appliedUnitPatches,
      ]
      : appliedUnitPatches,
    unitTags: selectedUnitIds.size
      ? [
        ...(previous?.unitTags || []).filter((entry) => !selectedUnitIds.has(entry.unitId)),
        ...appliedUnitTags,
      ]
      : appliedUnitTags,
    updatedAt: new Date().toISOString(),
  }
  await atomicWriteJson(tagRunPath(type, itemId, script.id), runRecord, { jobId: `tag-run-${script.id}` })
  return {
    itemTagCount: next.itemTags.length,
    unitTagCount: appliedUnitTags.reduce((sum, entry) => sum + entry.tags.length, 0),
    metadataPatched: Boolean(!selectedUnitIds.size && next.itemPatch),
    unitPatchCount: appliedUnitPatches.length,
    logs: next.logs,
    details: next.details,
  }
}

function mergeGeneratedTags(currentTags, previousGenerated, nextGenerated, exclusiveGroups = new Set(), options = {}) {
  const previous = new Set((previousGenerated || []).map(normalizeTagName))
  const generated = new Set((options.generatedTags || []).map(normalizeTagName))
  // 别的脚本最近一次运行也产出了这个标签：这个脚本不再产出它时不能删 —— 标签换了归属
  // （比如「页数: N」从路径标签脚本挪到了缩略图脚本），先跑新归属方、再跑旧归属方时会被误删
  const ownedByOthers = new Set((options.ownedByOthers || []).map(normalizeTagName))
  const manualOverrides = normalizeOverrideMap(options.manualOverrides || {})
  const nextGroups = new Set(parseTags(nextGenerated || []).map((tag) => exclusiveTagGroup(tag, exclusiveGroups)).filter(Boolean))
  const kept = canonicalizeExclusiveTags(parseTags(currentTags).filter((tag) => {
    const normalized = normalizeTagName(tag)
    const group = exclusiveTagGroup(tag, exclusiveGroups)
    if (previous.has(normalized) && !ownedByOthers.has(normalized)) return false
    if (group && manualOverrides[group]) return false
    if (group && nextGroups.has(group) && generated.has(normalized)) return false
    return true
  }), exclusiveGroups)
  const keptGroups = new Set(kept.map((tag) => exclusiveTagGroup(tag, exclusiveGroups)).filter(Boolean))
  const allowedGenerated = []
  for (const tag of parseTags(nextGenerated || [])) {
    const group = exclusiveTagGroup(tag, exclusiveGroups)
    if (group && (manualOverrides[group] || keptGroups.has(group))) continue
    allowedGenerated.push(tag)
  }
  return canonicalizeExclusiveTags([...kept, ...allowedGenerated, ...Object.values(manualOverrides)], exclusiveGroups)
}

function scriptExclusiveGroups(script) {
  return new Set(parseTags(script?.exclusiveTagGroups || []).map(normalizeTagName))
}

async function knownExclusiveTagGroups() {
  const scripts = await scanMetadataActions()
  const groups = scripts.flatMap((script) => script.exclusiveTagGroups || [])
  // 配了 scriptTagMap 的脚本：改名后的互斥组也要认（手动改标签时按新名字记「手动指定」）
  for (const script of scripts) {
    if (!script.exclusiveTagGroups?.length || !script.defaultOptions) continue
    for (const map of allTagMaps(script.defaultOptions, script.userOptions || {})) groups.push(...mapTagGroups(script.exclusiveTagGroups, compileTagMap(map)))
  }
  return new Set(groups.map(normalizeTagName))
}

function canonicalizeExclusiveTags(tags, exclusiveGroups = new Set()) {
  const result = []
  const indexByGroup = new Map()
  for (const tag of parseTags(tags)) {
    const group = exclusiveTagGroup(tag, exclusiveGroups)
    if (group && indexByGroup.has(group)) result[indexByGroup.get(group)] = null
    if (group) indexByGroup.set(group, result.length)
    result.push(tag)
  }
  return result.filter(Boolean)
}

function exclusiveTagGroup(tag, exclusiveGroups = new Set()) {
  if (!exclusiveGroups?.size) return ''
  const match = /^([^:：]+)\s*[:：]/.exec(String(tag || '').trim())
  const group = normalizeTagName(match?.[1] || '')
  return group && exclusiveGroups.has(group) ? group : ''
}

function tagsByExclusiveGroup(tags, exclusiveGroups = new Set()) {
  const result = {}
  for (const tag of canonicalizeExclusiveTags(tags || [], exclusiveGroups)) {
    const group = exclusiveTagGroup(tag, exclusiveGroups)
    if (group) result[group] = tag
  }
  return result
}

async function route(req, res) {
  const startedAt = process.hrtime.bigint()
  const url = new URL(req.url, `http://${req.headers.host}`)
  const pathname = decodeURIComponent(url.pathname)
  const shouldLogRequest = pathname !== '/api/events'
  if (shouldLogRequest) {
    res.once('finish', () => {
      const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6
      console.log(`${req.method} ${pathname} ${res.statusCode} ${elapsedMs.toFixed(1)}ms`)
    })
  }

  // 这个 try 是整个进程唯一的请求级兜底，但它只接得住「await 过的」异常：
  // try 块里写 `return asyncFn()` 不加 await，try 在 return 那一刻就结束了，
  // 被返回的 promise 拒绝时会直接穿过 route 抛给 http 监听器——监听器不接，
  // 就是未处理拒绝，Node 默认直接杀进程。所以本函数内所有 async 调用必须 await。
  try {
    if (pathname === '/health') return json(res, 200, { ok: true })
    if (pathname === '/api/events') {
      res.writeHead(200, webHeaders({
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      }))
      sseClients.add(res)
      req.on('close', () => sseClients.delete(res))
      res.write(`event: ready\ndata: {}\n\n`)
      return
    }
    if (pathname === '/api/jobs' && req.method === 'GET') return json(res, 200, publicJobs())
    if (pathname === '/api/image-check/status' && req.method === 'GET') return json(res, 200, latestImageCheckSummary())
    if (pathname === '/api/image-check/inventory' && req.method === 'POST') return json(res, 202, await enqueueInventoryImageChecks())
    if (pathname === '/api/image-check/chapter' && req.method === 'POST') {
      const body = await readJson(req)
      const job = enqueueImageCheck({
        comicPathWord: body.comicPathWord || '',
        chapterUuid: body.chapterUuid || '',
        chapterTitle: body.chapterTitle || '',
        reason: 'manual',
      })
      if (!job) return json(res, 400, { error: 'comicPathWord and chapterUuid are required' })
      return json(res, 202, { job: publicImageCheckJob(job) })
    }
    if (pathname === '/api/inventory-update' && req.method === 'GET') {
      return json(res, 200, latestInventoryUpdate() || null)
    }
    // Gal 台词翻译：{ lines: [字符串 | { text, ctx }], priority: 'now' | 'ahead', waitMs }；到点没好的句子回 pending，客户端稍后再要（缓存 / 在途去重，不会重复打模型）。断开连接 = 撤掉这个请求独占、还没开始的句子
    if (pathname === '/api/gal/translate' && req.method === 'POST') {
      const controller = new AbortController()
      res.on('close', () => { if (!res.writableEnded) controller.abort() })
      const out = await galTranslator.handle(await readJson(req), { signal: controller.signal })
      return json(res, out.status, out.body)
    }
    // Gal 台词朗读：{ lines: [{ text, speaker?, lang? }], priority: 'now' | 'ahead', waitMs }；没好的回 pending，客户端再要（缓存 / 在途去重）。断开连接 = 撤掉这个请求独占、还没开始合成的句子
    if (pathname === '/api/gal/tts' && req.method === 'POST') {
      const controller = new AbortController()
      res.on('close', () => { if (!res.writableEnded) controller.abort() })
      const out = await galTts.handle(await readJson(req), { signal: controller.signal })
      return json(res, out.status, out.body)
    }
    if (pathname.startsWith('/api/gal/tts/') && req.method === 'GET') {
      const match = /^([0-9a-f]{40})\.wav$/.exec(pathname.slice('/api/gal/tts/'.length))
      const file = match ? galTts.wavPath(match[1]) : null
      if (!file || !(await pathExists(file))) return json(res, 404, { error: 'audio not found' })
      return streamFile(res, file, 'audio/wav')
    }
    if (pathname === '/api/config' && req.method === 'GET') return json(res, 200, config)
    if (pathname === '/api/config' && req.method === 'POST') {
      return json(res, 200, await saveConfig(await readJson(req)))
    }
    if (pathname === '/api/library/types' && req.method === 'GET') {
      return json(res, 200, libraryTypes())
    }
    if (pathname === '/api/library/tags' && req.method === 'GET') {
      const pagination = paginationFromSearchParams(url.searchParams, 200, 1000)
      if (!pagination) return json(res, 200, listTags())
      const result = listTags(pagination)
      return json(res, 200, paginatedResponse(result.items, {
        page: pagination.page,
        limit: result.limit,
        total: result.total,
      }))
    }
    if ((pathname === '/api/metadata-actions' || pathname === '/api/tag-scripts') && req.method === 'GET') {
      const actions = await scanMetadataActions({ force: url.searchParams.get('reload') === '1' })
      const pagination = paginationFromSearchParams(url.searchParams, 200, 1000)
      if (!pagination) return json(res, 200, actions)
      const keyword = normalizeTagName(pagination.keyword)
      const filtered = keyword
        ? actions.filter((item) => [item.id, item.name, item.description, item.version].some((value) => normalizeTagName(value).includes(keyword)))
        : actions
      return json(res, 200, paginatedResponse(filtered.slice(pagination.offset, pagination.offset + pagination.limit), {
        page: pagination.page,
        limit: pagination.limit,
        total: filtered.length,
      }))
    }
    if ((pathname === '/api/metadata-actions/upload' || pathname === '/api/tag-scripts/upload') && req.method === 'POST') {
      const form = await readMultipart(req)
      const file = form.files.find((item) => item.name === 'file') || form.files[0]
      return json(res, 201, await installTagScriptPackage(file))
    }
    // 配置页「查看生效配置」：给定条目类型 + 导入方案，按分层覆盖算出脚本实际拿到的配置
    if ((pathname.startsWith('/api/metadata-actions/') || pathname.startsWith('/api/tag-scripts/')) && pathname.endsWith('/effective-options') && req.method === 'GET') {
      const [, , scriptId] = pathname.split('/').filter(Boolean)
      const script = (await scanMetadataActions()).find((action) => action.id === scriptId)
      if (!script) return json(res, 404, { error: '脚本不存在' })
      const type = url.searchParams.get('type') || ''
      const profile = url.searchParams.get('profile') || ''
      const resolved = resolveScriptOptions({ defaultOptions: script.defaultOptions || {}, userOptions: script.userOptions || {}, type, profile })
      return json(res, 200, { scriptId, type, profile, applies: scriptAppliesToType(script, type), libraryTypes: script.libraryTypes || [], ...resolved })
    }
    if ((pathname.startsWith('/api/metadata-actions/') || pathname.startsWith('/api/tag-scripts/')) && req.method === 'POST') {
      const [, , scriptId, action] = pathname.split('/').filter(Boolean)
      if (action !== 'config') return json(res, 404, { error: 'Not found' })
      const body = await readJson(req)
      return json(res, 200, await saveTagScriptOptions(scriptId, body.options || body))
    }
    if ((pathname.startsWith('/api/metadata-actions/') || pathname.startsWith('/api/tag-scripts/')) && req.method === 'DELETE') {
      const [, , scriptId, action] = pathname.split('/').filter(Boolean)
      if (action !== 'config') return json(res, 404, { error: 'Not found' })
      return json(res, 200, await deleteTagScriptOptions(scriptId))
    }
    if ((pathname === '/api/metadata-jobs' || pathname === '/api/tag-jobs') && req.method === 'GET') {
      const pagination = paginationFromSearchParams(url.searchParams, 200, 1000)
      const sorted = [...tagJobs.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      if (!pagination) return json(res, 200, sorted.map(publicTagJob))
      const keyword = normalizeTagName(pagination.keyword)
      const filtered = keyword
        ? sorted.filter((job) => [
            job.id,
            job.type,
            job.itemId,
            job.status,
            job.message,
            ...(job.scriptIds || []),
          ].some((value) => normalizeTagName(value).includes(keyword)))
        : sorted
      return json(res, 200, paginatedResponse(filtered.slice(pagination.offset, pagination.offset + pagination.limit).map(publicTagJobSummary), {
        page: pagination.page,
        limit: pagination.limit,
        total: filtered.length,
      }))
    }
    if ((pathname.startsWith('/api/metadata-jobs/') || pathname.startsWith('/api/tag-jobs/')) && req.method === 'GET') {
      const parts = pathname.split('/').filter(Boolean)
      const job = tagJobs.get(parts[2])
      if (!job) return json(res, 404, { error: 'Job not found' })
      return json(res, 200, publicTagJob(job))
    }
    if (pathname === '/api/library/history' && req.method === 'GET') {
      return json(res, 200, await listLibraryHistory({
        type: url.searchParams.get('type') || 'all',
        limit: url.searchParams.get('limit') || 100,
        keyword: url.searchParams.get('keyword') || '',
      }))
    }
    if (pathname === '/api/library/history' && req.method === 'DELETE') {
      await clearLibraryHistory(url.searchParams.get('type') || 'all')
      return json(res, 200, { ok: true })
    }
    if (pathname === '/api/library/index/status' && req.method === 'GET') {
      return json(res, 200, libraryIndexPublicStatus())
    }
    if (pathname === '/api/library/index/rebuild' && req.method === 'POST') {
      return json(res, 202, startLibraryIndexRebuild())
    }
    // AniDB dump 刷新。服务端的 dump 是静态文件、带 etag 和 last-modified
    // （实测过），所以用条件请求：没变就 304 零字节，不会白下 1.8MB。
    // VNDB dump：刷新是后台任务（下载约 190MB），页面轮询 GET 看进度
    if (pathname === '/api/vndb/dump' && req.method === 'GET') {
      return json(res, 200, await readVndbDumpState())
    }
    if (pathname === '/api/vndb/dump/refresh' && req.method === 'POST') {
      const body = await readJson(req).catch(() => ({}))
      startVndbDumpRefresh({ force: body?.force === true })
      return json(res, 202, await readVndbDumpState())
    }
    if (pathname === '/api/anidb/dump' && req.method === 'GET') {
      return json(res, 200, await readAnidbDumpStatus())
    }
    if (pathname === '/api/anidb/dump/refresh' && req.method === 'POST') {
      try {
        return json(res, 200, await refreshAnidbDump())
      } catch (error) {
        return json(res, 502, { error: error.message })
      }
    }
    // 合并候选：workKey 相同且 >=2 的分组。候选随索引重建，所以脚本写完 workKey
    // 之后要先重建缓存才看得到新候选。
    if (pathname === '/api/library/merge-candidates' && req.method === 'GET') {
      const all = libraryIndexState.workGroups || []
      // 过滤必须在分页之前：分页是这里 slice 出去的，前端只拿得到当前一页，
      // 在前端过滤就只能搜到这 20 组，翻页后结果还会变。
      const keyword = String(url.searchParams.get('q') || '').trim().toLowerCase()
      const groups = keyword
        ? all.filter((group) => String(group.key || '').toLowerCase().includes(keyword)
          || (group.members || [])
            .some((member) => String(member.title || '').toLowerCase().includes(keyword)))
        : all
      const pagination = paginationFromSearchParams(url.searchParams, 20, 200)
        || { page: 1, limit: 20, offset: 0 }
      // 媒体库角标跳过来时只知道 workKey，不知道它在第几页。服务端算一次，
      // 省得前端一页页翻着找。找不到就当没传，照常返回请求的那一页。
      const focus = String(url.searchParams.get('focus') || '').trim()
      const focusIndex = focus ? groups.findIndex((group) => group.key === focus) : -1
      const page = focusIndex >= 0 ? Math.floor(focusIndex / pagination.limit) + 1 : pagination.page
      const offset = focusIndex >= 0 ? (page - 1) * pagination.limit : pagination.offset
      const slice = groups.slice(offset, offset + pagination.limit)
      return json(res, 200, {
        items: slice,
        total: groups.length,
        page,
        limit: pagination.limit,
        focusFound: focusIndex >= 0,
        indexStatus: libraryIndexState.status,
        // 索引被标脏之后 status 仍然是 'ready'，不把 dirty 带出去，前端就没法
        // 区分「真的没有新分组」和「脚本写完 workKey 但索引还没重建」。
        indexDirty: Boolean(libraryIndexState.dirty),
        builtAt: libraryIndexState.builtAt,
      })
    }
    if (pathname === '/api/library/merge' && req.method === 'POST') {
      const body = await readJson(req)
      const type = String(body?.type || 'media')
      const handler = libraryHandler(type)
      if (!handler.mergeItems) return json(res, 400, { error: 'This library type does not support merging' })
      const targetItemId = String(body?.targetItemId || '').trim()
      const sourceItemIds = Array.isArray(body?.sourceItemIds) ? body.sourceItemIds : []
      if (!targetItemId || !sourceItemIds.length) {
        return json(res, 400, { error: 'targetItemId 和 sourceItemIds 都是必填' })
      }
      const result = await handler.mergeItems({ targetItemId, sourceItemIds })
      // itemId 之外的状态得在这里收尾：历史不清会在历史页显示孤儿记录（标题退化成
      // itemId）；tag 索引不清只影响标签管理的用量数字；进度没有任何读取路径能
      // 触达，留着无害。
      for (const merged of result.merged) {
        await deleteLibraryHistory(type, merged.itemId).catch(() => {})
        // 注意两点：参数是对象不是位置参数；而且它是 async、写操作排在 writeTail
        // 这条 promise 链上，同步 try/catch 接不住它的抛出——接不住就是未处理拒绝，
        // 直接把进程干掉。所以必须 await + catch。
        // tag 索引只是旁路统计表（影响标签管理的用量数字），清不掉不该让合并失败。
        await setItemTags({ type, itemId: merged.itemId, tags: [] }).catch(() => {})
      }
      await syncItemTagIndex(result.item).catch(() => {})
      markLibraryIndexDirty()
      enqueueLibraryIndexRefreshTrigger({ reason: 'merge', delaySeconds: 1 })
      return json(res, 200, result)
    }
    if (pathname === '/api/library/items' && req.method === 'GET') {
      const hasPagedQuery = url.searchParams.has('page') || url.searchParams.has('limit') || url.searchParams.has('keyword') || url.searchParams.has('sort') || url.searchParams.has('sourceProfile') || url.searchParams.has('seriesSubtitle') || url.searchParams.has('seriesKey')
      if (hasPagedQuery) {
        // 先装好历史索引（卡片上的「继续：…」由服务端按当前页条目附带，不再让页面单独取 1000 条历史）
        await ensureLibraryHistoryIndex()
        // 版本没变（索引 / 历史都没换）+ 同一个查询 = 结果一定一样：直接 304，不搜索、不序列化、不传
        const etag = libraryListEtag(url.search)
        if (etagMatches(req, etag)) return sendNotModified(res, etag, { Vary: 'Accept-Encoding' })
        return json(res, 200, searchLibraryIndex(libraryListQuery(url.searchParams)), { etag })
      }
      return json(res, 200, await scanLibraryItemsWithTags({
        type: url.searchParams.get('type') || 'all',
        tag: url.searchParams.get('tag') || '',
      }))
    }
    // 媒体库搜索页（#/library?tab=new…）的启动请求：配置 + 类型 + 列表（带进度）+ 元数据脚本，一次取回。
    // 开很多个搜索页时每页的请求数才是瓶颈（浏览器对同一主机最多 6 个连接，所有标签页共用），所以合成一个。
    if (pathname === '/api/library/boot' && req.method === 'GET') {
      await ensureLibraryHistoryIndex()
      const actions = await scanMetadataActions({ force: false })
      return json(res, 200, {
        config,
        types: libraryTypes(),
        items: searchLibraryIndex(libraryListQuery(url.searchParams)),
        tagScripts: paginatedResponse(actions.slice(0, 1000), { page: 1, limit: 1000, total: actions.length }),
      })
    }
if (pathname === '/api/library/items/sample' && req.method === 'POST') {
      const handler = libraryHandler(url.searchParams.get('type') || 'epub')
      if (!handler.createSampleItem) return json(res, 400, { error: 'This library type has no sample generator' })
      const item = await handler.createSampleItem()
      await syncItemTagIndex(item)
      markLibraryIndexDirty()
      return json(res, 201, item)
    }
    if (pathname === '/api/archive-gallery/job' && req.method === 'GET') {
      return json(res, 200, { job: await latestArchiveJob() })
    }
    if (pathname === '/api/archive-gallery/job/cancel' && req.method === 'POST') {
      if (archiveJob?.status === 'running') archiveJob.cancel = true
      return json(res, 200, { job: publicArchiveJob(archiveJob) })
    }
    if (pathname === '/api/library/items' && req.method === 'POST') {
      const type = url.searchParams.get('type') || 'epub'
      const handler = libraryHandler(type)
      if (!handler.importItem) return json(res, 400, { error: 'This library type is not importable' })
      const form = await readMultipart(req)
      // 压缩包图集的路径导入和 LANraragi 迁移是后台任务：几十万条不可能塞进一个 HTTP 请求
      if (type === ARCHIVE_TYPE && (String(form.fields.importProfile || '') === LRR_INIT_PROFILE || String(form.fields.sourcePath || form.fields.path || '').trim())) {
        return json(res, 202, { job: startArchiveJob(form.fields) })
      }
      const files = form.files.filter((item) => item.buffer?.length)
      const file = files.find((item) => item.name === 'file') || files[0]
      const item = await handler.importItem({
        fileName: file?.filename || '',
        buffer: file?.buffer || Buffer.alloc(0),
        files,
        fields: form.fields,
      })
      const items = Array.isArray(item?.items) ? item.items : [item]
      const actionIds = importTagScriptIds(form.fields)
      // 页面上勾了脚本就以页面为准；没勾（接口直接调用）时，Gal 数组配置的每个游戏用自己那一项的 defaultMetadataActions
      const explicitActions = parseTags(form.fields.metadataActionIds || form.fields.actionIds || form.fields.tagScriptIds || form.fields.tagScripts || '')
      for (const imported of items) {
        const ownActions = !explicitActions.length && item?.actionIdsByItem?.[imported.itemId]
        const itemActionIds = ownActions && ownActions.length ? ownActions : actionIds
        await syncItemTagIndex(imported)
        // 这些方案的默认脚本列表里已经显式带了 builtin-thumbnails，再自动排一次会重复
        if (handler.enqueueThumbnails && !SELF_THUMBNAIL_IMPORT_PROFILES.has(imported.sourceProfile)) {
          handler.enqueueThumbnails(imported.itemId, { force: false }).catch(() => {})
        }
        if (itemActionIds.length) enqueueMetadataActions({ type, itemId: imported.itemId, actionIds: itemActionIds, reason: 'import' })
      }
      markLibraryIndexDirty()
      if (items.length) enqueueLibraryIndexRefreshTrigger({ reason: 'import', delaySeconds: 3 })
      const { actionIdsByItem: _actionIdsByItem, ...publicResult } = item || {}
      return json(res, 201, Array.isArray(item?.items) ? { ...publicResult, items } : items[0])
    }
    if (pathname.startsWith('/api/library/items/') && req.method === 'GET') {
      const parts = pathname.split('/').filter(Boolean)
      const [, , , type, itemId, action, unitId] = parts
      const handler = libraryHandler(type)
      if (!itemId) return json(res, 400, { error: 'itemId is required' })
      if (!action) return json(res, 200, await handler.getItem(itemId))
      if (action === 'scene-favorites' && handler.getSceneFavorites) return json(res, 200, await handler.getSceneFavorites(itemId))
      if (action === 'cache-status' && handler.cacheStatus) return json(res, 200, await handler.cacheStatus(itemId))
      if (action === 'units') return json(res, 200, await handler.listUnits(itemId))
      if (action === 'history') return json(res, 200, await readLibraryHistory(type, itemId) || null)
      if (action === 'reader') {
        return json(res, 200, annotateReaderForTts(await handler.getReaderContent(itemId, unitId, {
          sectionId: url.searchParams.get('sectionId') || '',
          // Gal：播放器「更多 → 显示马赛克层」（按媒体存在浏览器里）随请求带来；没带 = 按 adapterOptions.showMosaic
          ...(url.searchParams.has('mosaic') ? { showMosaic: url.searchParams.get('mosaic') === '1' } : {}),
          // Gal：「更多 → 虚拟目录规则」存在浏览器本地，随请求带来（JSON，最多 2000 字符；服务端再校验，写坏的忽略）
          ...(url.searchParams.get('vr') ? (() => { try { const text = url.searchParams.get('vr'); return text.length <= 2000 ? { viewRules: JSON.parse(text) } : {} } catch { return {} } })() : {}),
        })))
      }
      if (action === 'thumbnail') {
        // 有 getThumbnailFile 的类型：给出磁盘文件，这里统一做 ETag / 304 / 流式发送
        if (handler.getThumbnailFile) {
          const thumb = await handler.getThumbnailFile(itemId, unitId, parts[7] || 'cover')
          return await sendCachedFile(req, res, thumb.file, thumb.contentType, thumb.cacheControl)
        }
        if (!handler.getThumbnail) return json(res, 400, { error: 'This library type does not support thumbnails' })
        const thumb = await handler.getThumbnail(itemId, unitId, parts[7] || 'cover')
        return binary(res, 200, thumb.body, thumb.contentType)
      }
      // Gal 随机语音：GET …/random-voice?node=<节点 id>&include=&exclude=&target=path|speaker|text&bgvoice=1&tries=8（见 library/gal/README.md「随机语音」）
      if (action === 'random-voice' && handler.getRandomVoice) {
        const q = url.searchParams
        try {
          const result = await handler.getRandomVoice(itemId, { node: q.get('node') || '', include: q.get('include') || '', exclude: q.get('exclude') || '', target: q.get('target') || 'path', bgvoice: q.get('bgvoice') === '1', tries: q.get('tries') || '' })
          const { ok, status, ...body } = result
          return json(res, ok ? 200 : status, body)
        } catch (error) {
          // 参数不合格（正则 / target）：{ error: 代码, reason: 说明 }，前端按 error 分类显示
          if (error?.code === 'invalid-regex' || error?.code === 'invalid-target') return json(res, 400, { error: error.code, reason: error.message })
          throw error
        }
      }
      if (action === 'resource') {
        const resource = await handler.getResource(itemId, url.searchParams.get('path') || '', {
          subtitle: url.searchParams.get('subtitle') === '1',
          frame: url.searchParams.get('frame') === '1',   // Gal：视频的一帧（卡片缩略图）
          width: Number(url.searchParams.get('w')) || 0,   // Gal：图片缩略图的宽度（缩小后的 WebP，不是原图）
        })
        if (resource.file) return await sendCachedFile(req, res, resource.file, resource.contentType, resource.cacheControl)
        return binary(res, 200, resource.body, resource.contentType)
      }
      // Gal 诊断中心：GET …/diagnostics?scope=card|item|global 只列出支持哪些诊断（不计算）；运行见下面的 POST …/diagnostics/<id>
      if (action === 'diagnostics' && handler.listDiagnostics) return json(res, 200, await handler.listDiagnostics(itemId, { scope: url.searchParams.get('scope') || 'card' }))
      if (action === 'render-thumb' && handler.getRenderThumb) {   // Gal：浏览器离屏渲染的缩略图（命中 = JPEG，没有 = 404）
        const found = await handler.getRenderThumb(itemId, url.searchParams.get('key') || '')
        return await sendCachedFile(req, res, found.file, found.contentType, found.cacheControl)
      }
      if (action === 'progress') return json(res, 200, await handler.getProgress(itemId))
    }
    if (pathname.startsWith('/api/library/items/') && req.method === 'PUT') {
      const parts = pathname.split('/').filter(Boolean)
      const [, , , type, itemId, action] = parts
      const handler = libraryHandler(type)
      if (action === 'render-thumb' && handler.putRenderThumb) {
        if (Number(req.headers['content-length']) > 600 * 1024) return json(res, 413, { error: '图片太大' })
        return json(res, 200, await handler.putRenderThumb(itemId, url.searchParams.get('key') || '', await readBuffer(req)))
      }
    }
    if (pathname.startsWith('/api/library/items/') && req.method === 'POST') {
      const parts = pathname.split('/').filter(Boolean)
      const [, , , type, itemId, action] = parts
      const handler = libraryHandler(type)
      if (!itemId) return json(res, 400, { error: 'itemId is required' })
      if (action === 'scene-favorites' && handler.saveSceneFavorites) return json(res, 200, await handler.saveSceneFavorites(itemId, await readJson(req)))
      if (action === 'progress') return json(res, 200, await handler.saveProgress(itemId, await readJson(req)))
      if (action === 'index-refresh') {
        if (!handler.refreshIndex) return json(res, 400, { error: 'This library type has no file index' })
        return json(res, 200, await handler.refreshIndex(itemId, await readJson(req)))
      }
      if (action === 'history') {
        const body = await readJson(req)
        return json(res, 200, await recordLibraryHistory(type, itemId, body, { flush: Boolean(body.flush) }))
      }
      if (action === 'history-flush') {
        const body = await readJson(req)
        return json(res, 200, await recordLibraryHistory(type, itemId, body, { flush: true }))
      }
      if (action === 'diagnostics' && parts[6] && handler.runDiagnostic) {
        try { return json(res, 200, await handler.runDiagnostic(itemId, parts[6], await readJson(req))) } catch (error) {
          if (error?.statusCode) return json(res, error.statusCode, { error: error.message })
          throw error
        }
      }
      if (action === 'metadata-actions' || action === 'tag-scripts') {
        const body = await readJson(req)
        const job = enqueueMetadataActions({
          type,
          itemId,
          actionIds: body.actionIds || body.scriptIds || body.tagScriptIds || [],
          unitIds: body.unitIds || [],
          reason: 'manual',
          force: body.force === true,
        })
        if (!job) return json(res, 400, { error: 'actionIds is required' })
        return json(res, 202, { job: publicTagJob(job) })
      }
      if (action === 'tags') {
        if (!handler.updateItemTags) return json(res, 400, { error: 'This library type does not support tags' })
        const body = await readJson(req)
        const tags = await saveManualTagOverrides({ type, itemId, tags: body.tags || [], exclusiveGroups: await knownExclusiveTagGroups() })
        const item = await handler.updateItemTags(itemId, tags)
        await setItemTags({ type, itemId, tags: item.tags || [] })
        markLibraryIndexDirty()
        return json(res, 200, item)
      }
      if (action === 'thumbnails') {
        if (!handler.enqueueThumbnails) return json(res, 400, { error: 'This library type does not support thumbnails' })
        const body = await readJson(req)
        const thumbnailAction = builtinMetadataActions().find((item) => item.id === 'builtin-thumbnails')
        return json(res, 202, await enqueueThumbnailsWithCoverTag({
          action: thumbnailAction,
          handler,
          type,
          itemId,
          force: body.force !== false,
        }))
      }
      if (action === 'subtitles') {
        if (!handler.rescanSubtitles) return json(res, 400, { error: 'This library type does not support subtitles' })
        return json(res, 200, await handler.rescanSubtitles(itemId))
      }
      if (action === 'units' && parts[6] && parts[7] === 'thumbnail') {
        if (!handler.enqueueThumbnail) return json(res, 400, { error: 'This library type does not support thumbnails' })
        const body = await readJson(req)
        return json(res, 202, { job: await handler.enqueueThumbnail(itemId, parts[6], { force: body.force !== false }) })
      }
      if (action === 'units' && parts[6] && parts[7] === 'subtitles') {
        if (!handler.rescanSubtitles) return json(res, 400, { error: 'This library type does not support subtitles' })
        return json(res, 200, await handler.rescanSubtitles(itemId, { unitId: parts[6] }))
      }
      if (action === 'units' && parts[6] && parts[7] === 'tags') {
        if (!handler.updateUnitTags) return json(res, 400, { error: 'This library type does not support unit tags' })
        const body = await readJson(req)
        const tags = await saveManualTagOverrides({ type, itemId, unitId: parts[6], tags: body.tags || [], exclusiveGroups: await knownExclusiveTagGroups() })
        const unit = await handler.updateUnitTags(itemId, parts[6], tags)
        await setUnitTags({ type, itemId, unitId: parts[6], tags: unit.tags || [] })
        markLibraryIndexDirty()
        return json(res, 200, unit)
      }
    }
    // 配置页「试一试」：看一句话经过替换规则后实际会发给 TTS 什么；rules 可选，传了就用它试（还没保存的草稿）
    if (pathname === '/api/epub/tts-preview' && req.method === 'POST') {
      const body = await readJson(req)
      const draft = typeof body.rules === 'string' ? parseReplacements(body.rules) : null
      const { rules, errors } = draft || epubTtsReplacementRules()
      const texts = Array.isArray(body.texts) ? body.texts.map((text) => String(text ?? '')).slice(0, 50) : []
      const flagDraft = Array.isArray(body.ttsRules) ? parseTtsRules(body.ttsRules) : null
      return json(res, 200, {
        items: texts.map((text) => ({ text, spoken: toSpokenText(text, rules) })),
        ruleCount: rules.length,
        errors: errors.map(({ line, error }) => ({ line, error })),
        // 朗读规则的检查结果（只在传了 ttsRules 时返回）：有效规则数、兜底 flag、每个 flag 实际生效的 TTS 参数、错误（第几条）
        flag: flagDraft ? {
          ruleCount: flagDraft.rules.length + (flagDraft.fallback ? 1 : 0),
          fallback: flagDraft.fallback?.flag || '',
          flags: [...flagDraft.params.keys()].map((flag) => ({ flag, params: ttsParamsFor(epubTtsDefaultParams(), flagDraft, flag) })),
          errors: flagDraft.errors.map(({ index, error }) => ({ index, error })),
        } : null,
      })
    }
    // 配置页「读取语音列表」：转发 GSV-TTS-Lite 的 GET /api/voices（浏览器直连 GSV 会被跨域拦）
    if (pathname === '/api/epub-tts/voices' && req.method === 'GET') {
      if (!config.epubTtsApiBase) return json(res, 400, { error: '没有配置 TTS 服务地址' })
      try {
        const response = await fetch(`${String(config.epubTtsApiBase).replace(/\/+$/, '')}/api/voices`, { signal: AbortSignal.timeout(10000) })
        if (!response.ok) return json(res, 502, { error: `GSV 返回 ${response.status}（GSV 版本太旧没有 /api/voices？）` })
        return json(res, 200, await response.json())
      } catch (error) {
        return json(res, 502, { error: `连不上 GSV：${error.message}` })
      }
    }
    if (pathname.startsWith('/api/epub/') && pathname.endsWith('/tts-chunk') && req.method === 'POST') {
      const parts = pathname.split('/').filter(Boolean)
      const itemId = parts[2]
      if (!itemId) return json(res, 400, { error: 'itemId is required' })
      const body = await readJson(req)
      const rawTexts = Array.isArray(body.texts) ? body.texts : []
      const rawFlags = Array.isArray(body.flags) ? body.flags : []
      // texts 和 flags 一一对应；空文本去掉时 flag 跟着去掉。不认识的 flag 在取参数时当默认
      const texts = []
      const flags = []
      rawTexts.forEach((text, i) => { const t = String(text || ''); if (t) { texts.push(t); flags.push(String(rawFlags[i] || '').slice(0, 24)) } })
      if (!texts.length) return json(res, 400, { error: 'texts is required' })
      const chunks = await resolveEpubTtsChunks(itemId, texts, flags)
      return json(res, 200, { chunks })
    }
    if (pathname.startsWith('/api/epub/') && pathname.includes('/tts-chunk/') && req.method === 'GET') {
      const parts = pathname.split('/').filter(Boolean)
      const itemId = parts[2]
      const filename = parts[4] || ''
      const match = /^([0-9a-f]{40})\.wav$/.exec(filename)
      if (!itemId || !match) return json(res, 400, { error: 'invalid chunk filename' })
      const [, hash] = match
      const filePath = path.join(EPUB_TTS_CACHE_DIR, safeSegment(itemId), `${hash}.wav`)
      if (!(await pathExists(filePath))) return json(res, 404, { error: 'chunk not found' })
      // 发出去之前在句尾补一段静音（缓存文件本身不动，老缓存也能直接受益）：倍速朗读时浏览器的
      // 变速算法会吃掉流末尾的一小截，不补的话被吃的是句尾的真实语音。见 library/wav-pad.mjs
      // 时长由阅读器「更多 → 句尾留白」带过来（?pad=毫秒，0 = 不补）；不带就用默认值
      const padParam = url.searchParams.get('pad')
      const padMs = padParam === null || padParam === '' || !Number.isFinite(Number(padParam))
        ? EPUB_TTS_TAIL_PAD_MS
        : Math.max(0, Math.min(EPUB_TTS_TAIL_PAD_MAX_MS, Math.round(Number(padParam))))
      const audio = await readFile(filePath)
      const padded = (padMs > 0 && padWavSilence(audio, padMs)) || audio
      res.writeHead(200, webHeaders({ 'Content-Type': 'audio/wav', 'Content-Length': String(padded.length), 'Cache-Control': 'public, max-age=3600' }))
      return res.end(padded)
    }
    if (pathname.startsWith('/api/library/items/') && req.method === 'DELETE') {
      const parts = pathname.split('/').filter(Boolean)
      const [, , , type, itemId, action] = parts
      if (!itemId) return json(res, 400, { error: 'itemId is required' })
      if (action === 'history') {
        await deleteLibraryHistory(type, itemId)
        return json(res, 200, { ok: true })
      }
    }
    if (pathname === '/api/reading-progress' && req.method === 'GET') {
      return json(res, 200, await listReadingProgress())
    }
    if (pathname.startsWith('/api/reading-progress/') && req.method === 'GET') {
      return json(res, 200, await readReadingProgress(decodeURIComponent(pathname.split('/').pop())) || null)
    }
    if (pathname === '/api/reading-progress' && req.method === 'POST') {
      return json(res, 200, await recordReadingProgress(await readJson(req)))
    }
    if (pathname === '/api/reading-progress/mark-all' && req.method === 'POST') {
      return json(res, 200, await markAllReadingProgress(await readJson(req)))
    }
    if (pathname === '/api/jobs/retry-failed' && req.method === 'POST') {
      const retried = []
      const superseded = []
      for (const [id, job] of [...jobs.entries()]) {
        if (job.deleted || job.status !== 'failed') continue
        const retry = createJob({ ...job, retryOf: job.id })
        startJob(retry)
        updateJob(job, {
          status: 'superseded',
          stage: 'superseded',
          supersededBy: retry.id,
          message: `${job.message || '失败'} · 已创建重试任务 ${retry.id}`,
        })
        retried.push(publicJob(retry))
        superseded.push(publicJob(job))
      }
      return json(res, 202, { retried, superseded })
    }
    if (pathname === '/api/jobs/clear-active' && req.method === 'POST') {
      let cleared = 0
      for (const [id, job] of [...jobs.entries()]) {
        if (job.deleted || job.status === 'completed') continue
        job.deleted = true
        job.updatedAt = new Date().toISOString()
        cleared += 1
        emit('jobDelete', { id })
      }
      return json(res, 200, { cleared })
    }
    if (pathname === '/api/jobs/clear-completed' && req.method === 'POST') {
      let cleared = 0
      for (const [id, job] of [...jobs.entries()]) {
        if (job.deleted || job.status !== 'completed') continue
        job.deleted = true
        job.updatedAt = new Date().toISOString()
        cleared += 1
        emit('jobDelete', { id })
      }
      return json(res, 200, { cleared })
    }
    if (pathname.startsWith('/api/jobs/') && req.method === 'DELETE') {
      const id = pathname.split('/').pop()
      const job = jobs.get(id)
      if (job && !job.deleted) {
        job.deleted = true
        job.updatedAt = new Date().toISOString()
        emit('jobDelete', { id })
      }
      return json(res, 200, { deleted: Boolean(job) })
    }
    if (pathname === '/api/downloaded' && req.method === 'GET') {
      if (
        url.searchParams.has('page')
        || url.searchParams.has('limit')
        || url.searchParams.has('readFilter')
        || url.searchParams.has('imageFilter')
        || url.searchParams.has('keyword')
      ) {
        return json(res, 200, await listDownloadedPage({
          page: url.searchParams.get('page') || 1,
          limit: url.searchParams.get('limit') || 10,
          readFilter: url.searchParams.get('readFilter') || 'all',
          imageFilter: url.searchParams.get('imageFilter') || 'all',
          keyword: url.searchParams.get('keyword') || '',
        }))
      }
      return json(res, 200, (await listDownloaded({ includeDetails: false })).map(publicDownloadedItem))
    }
    if (pathname.startsWith('/api/downloaded/comic/') && req.method === 'GET') {
      const comicPathWord = pathname.split('/').pop()
      return json(res, 200, await getDownloadedComic(comicPathWord, {
        refresh: url.searchParams.get('refresh') === '1',
        token: url.searchParams.get('token') || '',
      }))
    }
    if (pathname === '/api/downloaded/update' && req.method === 'POST') {
      const body = await readJson(req)
      return json(res, 202, publicInventoryUpdate(startInventoryUpdate({
        token: body.token || '',
        scope: body.scope === 'allGroups' ? 'allGroups' : 'downloadedGroups',
      })))
    }
    if (pathname === '/api/login' && req.method === 'POST') {
      const body = await readJson(req)
      return json(res, 200, await login(body.username, body.password))
    }
    if (pathname === '/api/profile' && req.method === 'GET') {
      return json(res, 200, await copyFetch('/api/v3/member/info', { token: url.searchParams.get('token') }))
    }
    if (pathname === '/api/search' && req.method === 'GET') {
      return json(res, 200, await search(url.searchParams.get('q') || '', url.searchParams.get('page') || 1))
    }
    if (pathname === '/api/comics' && req.method === 'GET') {
      return json(res, 200, await listComics({
        ordering: url.searchParams.get('ordering') || '-datetime_updated',
        limit: url.searchParams.get('limit') || 10,
        offset: url.searchParams.get('offset') || 0,
        theme: url.searchParams.get('theme') || '',
        region: url.searchParams.get('region') ?? '',
        status: url.searchParams.get('status') ?? '',
      }))
    }
    if (pathname === '/api/favorite' && req.method === 'GET') {
      return json(res, 200, await getFavorite(
        url.searchParams.get('page') || 1,
        url.searchParams.get('ordering') || 'Added',
        url.searchParams.get('token') || '',
      ))
    }
    if (pathname.startsWith('/api/comic/') && req.method === 'GET') {
      return json(res, 200, await getComic(pathname.split('/').pop()))
    }
    if (pathname.startsWith('/api/chapter/') && req.method === 'GET') {
      const [, , , comicPathWord, chapterUuid] = pathname.split('/')
      return json(res, 200, await getChapter(comicPathWord, chapterUuid, url.searchParams.get('token') || ''))
    }
    if (pathname === '/api/chapter-images' && req.method === 'GET') {
      return json(res, 200, await getChapterImages({
        comicPathWord: url.searchParams.get('comicPathWord') || '',
        chapterUuid: url.searchParams.get('chapterUuid') || '',
        token: url.searchParams.get('token') || '',
      }))
    }
    if (pathname === '/api/local-image' && req.method === 'GET') {
      return await serveLocalImage(res, url.searchParams.get('path') || '')
    }
    if (pathname === '/api/preview-image' && req.method === 'GET') {
      return await servePreviewImage(res, url.searchParams.get('sessionId') || '', url.searchParams.get('index') || 0)
    }
    if (pathname === '/api/download' && req.method === 'POST') {
      const body = await readJson(req)
      if (!body.comicPathWord || !Array.isArray(body.chapterUuids) || body.chapterUuids.length === 0) {
        return json(res, 400, { error: 'comicPathWord and chapterUuids are required' })
      }
      const batchId = `${Date.now()}-${Math.random().toString(16).slice(2)}`
      const nextJobs = createChapterJobs({ ...body, batchId })
      jobBatches.set(batchId, {
        id: batchId,
        comicPathWord: body.comicPathWord,
        requestedChapterUuids: body.chapterUuids,
        createdJobIds: nextJobs.map((job) => job.id),
        createdAt: new Date().toISOString(),
      })
      for (const job of nextJobs) startJob(job)
      return json(res, 202, { batch: jobBatches.get(batchId), jobs: nextJobs.map(publicJob) })
    }

    return await serveStatic(req, res, pathname)
  } catch (error) {
    // 预期内的 4xx（比如缩略图/预览不存在）：回对应状态码，只打一行日志，不打堆栈
    const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 0
    if (status) {
      console.warn(`[http ${status}] ${req.method} ${req.url} ${error.message}`)
      return json(res, status, { error: error.message })
    }
    console.error(error)
    return json(res, 500, { error: error.message })
  }
}

const epubHandler = createEpubHandler({ dataDir: DATA_DIR, safeSegment, pathExists, moveAside })
registerLibraryHandler(epubHandler)
registerLibraryHandler(createStreamMediaHandler({ type: 'media', dataDir: DATA_DIR, safeSegment, pathExists, getConfig: () => config, epubSupport: epubHandler }))
const archiveHandler = createArchiveGalleryHandler({ type: ARCHIVE_TYPE, dataDir: DATA_DIR, safeSegment, pathExists, getConfig: () => config })
registerLibraryHandler(archiveHandler)
registerLibraryHandler(createGalHandler({ type: GAL_TYPE, dataDir: DATA_DIR, safeSegment, pathExists, getConfig: () => config }))

// EPUB 朗读分句只在这里做：阅读器返回的 html 已经把每句包成 <span data-tts-index>，
// 同时带上 sentences（句子文本，下标即 data-tts-index）。前端不再自己切句，
// 预生成脚本用的也是同一个函数，缓存键因此天然一致。
// 句子切法受 epubTtsBatchMaxChars 影响，缓存键里带上它，改配置后下一次请求自然重算。
const EPUB_TTS_ANNOTATE_CACHE_MAX = 48
const epubTtsAnnotateCache = new Map()

// 朗读规则按配置内容缓存编译结果，解析错误只在第一次编译时告警一次
let epubTtsRulesCompiled = { source: null, parsed: null }
function epubTtsFlagRules() {
  const source = JSON.stringify(config.epubTtsRules || [])
  if (epubTtsRulesCompiled.source !== source) {
    const parsed = parseTtsRules(config.epubTtsRules || [])
    for (const error of parsed.errors) console.warn(`[epub-tts] 忽略朗读规则第 ${error.index} 条：${error.error}`)
    epubTtsRulesCompiled = { source, parsed }
  }
  return epubTtsRulesCompiled.parsed
}

// 默认的 TTS 参数（配置页上面那几项）；某个 flag 的规则里没写的参数落回这里
function epubTtsDefaultParams() {
  return {
    speakerAudio: config.epubTtsSpeakerAudio,
    promptAudio: config.epubTtsPromptAudio,
    promptText: config.epubTtsPromptText,
    textLanguage: config.epubTtsTextLanguage,
    promptLanguage: config.epubTtsPromptLanguage,
    voice: config.epubTtsVoice || '',
    gptModel: config.epubTtsGptModel || '',
    sovitsModel: config.epubTtsSovitsModel || '',
  }
}
// 这个 flag 实际用的 TTS 参数。flag 不是配置里的（页面传来的不能信）就是默认
function epubTtsParamsFor(flag) {
  return ttsParamsFor(epubTtsDefaultParams(), epubTtsFlagRules(), String(flag || ''))
}

function annotateEpubHtml(content) {
  const maxChars = config.epubTtsBatchMaxChars
  // 切句结果同时取决于分句上限和 flag 规则（flag 变了会在那里断句），两者都要进缓存键
  // 断句只取决于「选择器 + flag」，TTS 参数变了不用重新断句
  const rulesKey = createHash('sha1').update(JSON.stringify((config.epubTtsRules || []).map((rule) => [rule.match, rule.flag]))).digest('hex').slice(0, 12)
  const key = `${maxChars}\u0000${rulesKey}\u0000${createHash('sha1').update(content).digest('hex')}`
  const hit = epubTtsAnnotateCache.get(key)
  if (hit) {
    epubTtsAnnotateCache.delete(key)
    epubTtsAnnotateCache.set(key, hit)
    return hit
  }
  const result = annotateEpubSentences(content, { maxChars, flagRules: epubTtsFlagRules() })
  epubTtsAnnotateCache.set(key, result)
  while (epubTtsAnnotateCache.size > EPUB_TTS_ANNOTATE_CACHE_MAX) {
    epubTtsAnnotateCache.delete(epubTtsAnnotateCache.keys().next().value)
  }
  return result
}

function annotateReaderForTts(reader) {
  if (reader?.type !== 'html' || typeof reader.content !== 'string') return reader
  const { content, sentences } = annotateEpubHtml(reader.content)
  return { ...reader, content, sentences }
}

// 预生成脚本用：返回 [{ unitId, sectionId, title, texts }]，一个 unit 的每个 html 章节一项。
async function epubTtsSectionSentences({ type, itemId, unit }) {
  const handler = libraryHandler(type)
  const sections = (unit.sections || []).filter((section) => section.type !== 'gallery')
  const out = []
  for (const section of sections) {
    const reader = await handler.getReaderContent(itemId, unit.unitId, { sectionId: section.sectionId })
    if (reader?.type !== 'html') continue
    const { sentences } = annotateEpubHtml(reader.content || '')
    out.push({ unitId: unit.unitId, sectionId: section.sectionId, title: section.title || '', texts: sentences.map((entry) => entry.text), flags: sentences.map((entry) => entry.flag || '') })
  }
  return out
}

// 缓存键 = 哈希(真正发给 TTS 的文本 + 音色)。文本替换规则不单独进键：规则让句子文本变了键就变了，
// 没被规则碰到的句子键不变，缓存继续有效；没有规则时和以前完全一样。
function epubTtsHash(spokenText, params = epubTtsDefaultParams()) {
  return createHash('sha1').update(`${spokenText}\n${ttsVoiceKey(params)}`).digest('hex')
}

// 参考音频或语言一变缓存键就全变，旧缓存等于作废；tag 里带这个短指纹，换设置后一眼能看出来
// 现在每个 flag 可以有自己的参数，所以指纹覆盖「默认 + 所有 flag 的参数」，哪个变了指纹都变
function epubTtsFingerprint() {
  const parsed = epubTtsFlagRules()
  const keys = [ttsVoiceKey(epubTtsDefaultParams()), ...[...parsed.params.keys()].sort().map((flag) => `${flag}=${ttsVoiceKey(epubTtsParamsFor(flag))}`)]
  return createHash('sha1').update(keys.join('\n\u0000')).digest('hex').slice(0, 6)
}

// 替换规则按配置原文缓存编译结果；配置没变就不重复编译。解析错误只在第一次编译时告警一次。
let epubTtsRulesCache = { source: null, rules: [], errors: [] }
function epubTtsReplacementRules() {
  const source = config.epubTtsTextReplacements || ''
  if (epubTtsRulesCache.source !== source) {
    const parsed = parseReplacements(source)
    for (const error of parsed.errors) console.warn(`[epub-tts] 忽略朗读替换规则第 ${error.line} 行：${error.error}：${error.text}`)
    epubTtsRulesCache = { source, ...parsed }
  }
  return epubTtsRulesCache
}

// 发给 TTS 的文本；null = 没有可读内容（分隔线、省略号、只有数字、被规则删空），不合成也不算失败
function epubTtsSpoken(text) {
  return toSpokenText(text, epubTtsReplacementRules().rules)
}

// 每个句子（{ text, flag }）：{ spoken, hash, cached }。spoken 为 null = 跳过（没有可读内容）。
// hash = 缓存键（朗读文本 + 这个 flag 实际生效的音色参数）：同一句话在不同音色下是两份缓存，预生成脚本按 hash 去重
async function epubTtsPlan(itemId, entries) {
  const cacheDir = path.join(EPUB_TTS_CACHE_DIR, safeSegment(itemId))
  return await Promise.all(entries.map(async ({ text, flag }) => {
    const spoken = epubTtsSpoken(text)
    if (spoken === null) return { spoken: null, hash: '', cached: false }
    const hash = epubTtsHash(spoken, epubTtsParamsFor(flag))
    return { spoken, hash, cached: await pathExists(path.join(cacheDir, `${hash}.wav`)) }
  }))
}

// 给 tag 脚本的服务：脚本可能放在 DATA_DIR/tag-scripts 下，没法 import 仓库里的模块，
// 也不该自己拼 HTTP 去打本机，所以由服务端经 ctx.services 递过去。
function epubTtsScriptServices({ type, itemId }) {
  return {
    configured: Boolean(config.epubTtsApiBase),
    fingerprint: epubTtsFingerprint(),
    batchMaxSentences: config.epubTtsBatchMaxSentences,
    batchMaxChars: config.epubTtsBatchMaxChars,
    sections: (unit) => epubTtsSectionSentences({ type, itemId, unit }),
    plan: (entries) => epubTtsPlan(itemId, entries),
    // 生成缺的句子（走和听书同一个并发队列/批量/缓存/替换规则；entries = [{ text, flag }]，不同 flag 按各自的音色参数分批）。返回每句 { ok, skipped?, error? }
    generate: async (entries) => {
      const chunks = await resolveEpubTtsChunks(itemId, entries.map((entry) => entry.text), entries.map((entry) => entry.flag || ''))
      return chunks.map((chunk) => (chunk?.skipped ? { ok: true, skipped: true } : chunk?.error ? { ok: false, error: String(chunk.error) } : { ok: true }))
    },
  }
}

// EPUB 朗读：按「文本+参考音频」内容寻址缓存，命中就不用再打 GSV-TTS-Lite。
// GSV-TTS-Lite 的 Docker 部署（docker/web_app.py，Dockerfile.web 唯一真实跑的
// 入口）在 disable-auto-download 分支上加了 /tts/batched。统一走这一个接口，
// 不管缺几句——之前按"缺 1 句走单句 /api/tts、缺 2+ 句走批量"分过两条路，
// 理由是"单句批量接口要等整批合成完，首句去凑批更慢"，但查了 infer_batched
// 的底层实现，单条场景就是包成长度 1 的 list 走同一套流程，没有结构性的
// 拖慢原因，纯属没验证过的主观判断。统一成一条路径更简单，还白捡一个好处：
// 所有句子（含当前正在读的这句）都能拿到 subtitle 时间戳。
// 文件统一存 .wav：接口本身写死返回 wav。
// GSV 返回 4xx/500 说明是内容本身的问题（比如这句话它切不出可读段）；连接失败/502/503/超时是服务问题，
// 逐句重试只会把同样的失败再来 N 遍。
const EPUB_TTS_CONTENT_ERROR = /GSV-TTS-Lite 返回 (?:400|422|500)\b/

async function resolveEpubTtsChunks(itemId, texts, flags = []) {
  const cacheDir = path.join(EPUB_TTS_CACHE_DIR, safeSegment(itemId))
  const chunks = new Array(texts.length)
  const spokenTexts = texts.map(epubTtsSpoken)
  const paramsList = texts.map((_, i) => epubTtsParamsFor(flags[i]))   // 每句按自己 flag 的音色参数
  const missing = []
  for (let i = 0; i < texts.length; i++) {
    // 没有可读内容的句子不发给 GSV：它一定失败，而且 /tts/batched 整批成败，会连累同批的正常句子
    if (spokenTexts[i] === null) { chunks[i] = { index: i, skipped: true }; continue }
    const hash = epubTtsHash(spokenTexts[i], paramsList[i])
    const audioPath = path.join(cacheDir, `${hash}.wav`)
    const subtitlePath = path.join(cacheDir, `${hash}.json`)
    if (await pathExists(audioPath)) {
      const subtitle = await readFile(subtitlePath, 'utf8').then(JSON.parse).catch(() => null)
      chunks[i] = { index: i, url: `/api/epub/${itemId}/tts-chunk/${hash}.wav`, subtitle }
    } else {
      missing.push(i)
    }
  }
  if (!missing.length) return chunks
  await mkdir(cacheDir, { recursive: true })

  const synth = (indexes) => callGsvTtsBatched({
    apiBase: config.epubTtsApiBase,
    speakerAudio: paramsList[indexes[0]].speakerAudio,
    promptAudio: paramsList[indexes[0]].promptAudio,
    promptText: paramsList[indexes[0]].promptText,
    textLanguage: paramsList[indexes[0]].textLanguage,
    promptLanguage: paramsList[indexes[0]].promptLanguage,
    voice: paramsList[indexes[0]].voice,
    gptModel: paramsList[indexes[0]].gptModel,
    sovitsModel: paramsList[indexes[0]].sovitsModel,
    texts: indexes.map((i) => spokenTexts[i]),
  })

  // /tts/batched 一批只能用一套参考音频和语言：缺的句子按「实际生效的参数」分组，每组各打各的
  const groups = new Map()
  for (const i of missing) {
    const key = ttsVoiceKey(paramsList[i])
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(i)
  }

  // GSV-TTS-Lite 是 GPU 推理，扛不住并发乱打——预加载窗口和用户快速翻页都
  // 可能同时触发好几个 /api/epub/.../tts-chunk 请求，这里排队到配置的上限。
  await withEpubTtsConcurrencyLimit(async () => {
    for (const group of groups.values()) {
      let results = await synth(group)
      // /tts/batched 整批成败：同批里一句话出内容问题，其余正常的句子也一起失败。
      // 批里不止一句、且是内容类错误时，逐句重试一遍，把失败收窄到真正有问题的那一句。
      if (group.length > 1 && results.some((result) => result.error && EPUB_TTS_CONTENT_ERROR.test(result.error))) {
        results = []
        for (const i of group) results.push((await synth([i]))[0])
      }
      await Promise.all(group.map(async (i, j) => {
        const result = results[j]
        if (result.error) { chunks[i] = { index: i, error: result.error }; return }
        const hash = epubTtsHash(spokenTexts[i], paramsList[i])
        const audioPath = path.join(cacheDir, `${hash}.wav`)
        const subtitlePath = path.join(cacheDir, `${hash}.json`)
        await withLock(fileLocks, audioPath, async () => {
          if (await pathExists(audioPath)) return // 并发请求已经写过了
          const audioTmp = `${audioPath}.${process.pid}.${Date.now()}.tmp`
          await writeFile(audioTmp, result.buffer)
          await rename(audioTmp, audioPath)
          const subtitleTmp = `${subtitlePath}.${process.pid}.${Date.now()}.tmp`
          await writeFile(subtitleTmp, JSON.stringify(result.subtitle || null))
          await rename(subtitleTmp, subtitlePath)
        })
        chunks[i] = { index: i, url: `/api/epub/${itemId}/tts-chunk/${hash}.wav`, subtitle: result.subtitle || null }
      }))
    }
  })
  return chunks
}

// 简单的并发限制队列：max 每次都现读 config，运行时调配置能立刻生效，
// 不用重建这个队列。只包住真正打 GSV-TTS-Lite 的那一步，缓存命中/磁盘写入
// 不受影响——那些本来就不是瓶颈，没必要跟着排队。
let epubTtsActive = 0
const epubTtsWaiters = []
async function withEpubTtsConcurrencyLimit(fn) {
  const max = Math.max(1, Number(config.epubTtsMaxConcurrency) || 1)
  if (epubTtsActive >= max) {
    await new Promise((resolve) => epubTtsWaiters.push(resolve))
  }
  epubTtsActive++
  try {
    return await fn()
  } finally {
    epubTtsActive--
    epubTtsWaiters.shift()?.()
  }
}

await mkdir(DOWNLOAD_DIR, { recursive: true })
await initTagStore(DATA_DIR)
config = await loadConfig()
await loadLibraryIndexCache()
// 最后一道防线。上面每个已知入口都补了 await，但「以后新增的某个入口忘了 await」
// 是迟早的事，而这类疏漏的代价是整个进程被杀——一次瞬时的对端超时就能让所有
// 正在下载的任务一起陪葬。所以这里选择记录并存活，而不是让它死。
//
// 不退出是权衡过的：本服务的持久状态都在磁盘上且走原子写，内存里只有队列和缓存，
// 残留一个坏请求远好过丢掉全部在途任务。真正的修复永远是补 await，不是靠这里兜。
process.on('unhandledRejection', (reason) => {
  console.error('[fatal-guard] 未处理的 Promise 拒绝，进程继续运行：',
    reason instanceof Error ? reason.stack : reason)
})
process.on('uncaughtException', (error) => {
  console.error('[fatal-guard] 未捕获异常，进程继续运行：', error?.stack || error)
})

// route 是 async，而 createServer 不消费它返回的 promise。route 内部那个
// try/catch 已经是请求级的，对 await 过的异常完全有效；但「漏了 await」的拒绝
// 既进不了那个 catch，也没人接——只能掉到进程级兜底，结果是进程活下来了，
// res 却从没被 end，这个请求挂到客户端超时为止。
// 在这里收口，让最后一道防线留在请求级：该失败的请求拿到 500，别的请求不受影响。
const httpServer = createServer((req, res) => {
  route(req, res).catch((error) => {
    console.error('[request-guard] 请求未捕获异常：', error?.stack || error)
    if (res.writableEnded) return
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ error: error?.message || 'internal error' }))
      return
    }
    // 头已经发出去了（多半是流式响应中途炸的），改不了状态码，只能断掉
    res.destroy()
  })
})
// Node 默认空闲 5 秒就关连接：开很多标签页、请求稀稀拉拉时，浏览器老得重新建连接。放宽到 65 秒（比常见反代的 60 秒空闲略长）
httpServer.keepAliveTimeout = 65_000
httpServer.headersTimeout = 66_000
httpServer.listen(PORT, HOST, () => {
  console.log(`copymanga web listening on http://${HOST}:${PORT}`)
  console.log(`download dir: ${DOWNLOAD_DIR}`)
})
