import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const PRODUCT_RE = /(?:^|[^A-Z0-9])((?:RJ|VJ|BJ|EJ)\d{6,8})(?=$|[^A-Z0-9])/gi
const COVER_FILE_PRODUCT_RE = /(?:^|[_-])((?:RJ|VJ|BJ|EJ)\d{6,8})(?=(?:[_-]|\.|$))/i
const CACHE_VERSION = 2
let lastRequestAt = 0

export async function generateTags(ctx) {
  const options = normalizeOptions(ctx.script?.options)
  const units = Array.isArray(ctx.units) ? ctx.units : []
  const itemProductIds = productIdsFromTexts([ctx.item?.productId, ctx.item?.title, ctx.item?.itemId, ctx.item?.path, ctx.item?.sourcePath])
  const unitIds = new Map(units.map((unit) => [unit.unitId, productIdsFromTexts(unitTexts(unit))]))
  let allProductIds = unique([...itemProductIds, ...[...unitIds.values()].flat()])
  // 上面（标题 / 编号 / 章节文件名）都没找到时，再按 idSearch.pathFields 从条目的路径字段里找（默认不配置 = 不找，媒体条目行为不变）。
  // Gal 的游戏目录常是 /…/RJ123456/游戏名：编号在上一层目录，目录名和标题里都没有
  const pathFound = allProductIds.length ? null : productIdsFromPaths(ctx.item, options.idSearch)
  if (pathFound?.ids.length) allProductIds = pathFound.ids

  const itemCandidates = [
    tag('script_version', `DL脚本: ${ctx.script?.version || 'unknown'}`),
    tag('product_status', `编号: ${allProductIds.length ? '有' : '无'}`),
    tag('product_multi', `多编号: ${allProductIds.length > 1 ? '是' : '否'}`),
    ...allProductIds.map((id) => tag('product_id', `DLID: ${id}`)),
    ...unique(allProductIds.map(productPrefix)).map((prefix) => tag('product_prefix', `DL类: ${prefix}`)),
  ]

  const detailsById = new Map()
  const logs = [`识别编号 ${allProductIds.length ? allProductIds.join(', ') : '无'}${pathFound?.ids.length ? `（从路径 ${pathFound.field} 的「${pathFound.segment}」找到，策略 ${options.idSearch.pathStrategy}）` : ''}`]
  for (const productId of allProductIds) {
    const detail = await loadProductDetail(productId, options, ctx.cacheDir)
    detailsById.set(productId, detail)
    logs.push(...(detail.logs || []))
    logs.push(`${productId}: DL状态 ${detail.status}${detail.title ? ` · ${detail.title}` : ''}${detail.releaseDate ? ` · 发售日 ${detail.releaseDate}` : ''}${detail.error ? ` · ${detail.error}` : ''}`)
    itemCandidates.push(...detailToTags(productId, detail))
  }
  itemCandidates.unshift(tag('rj_generation', `RJ生成: ${generationStatus(allProductIds, [...detailsById.values()])}`))
  const patchDetail = firstPatchableDetail([...detailsById.values()])

  // 系列关联键：和 rj-series-v1 同一套规则，所以新导入的条目一次跑完就带 系列: tag，
  // 不用再单独跑一遍补系列脚本（那个脚本留着做历史数据回填，它不联网）。
  const series = pickSeriesKey({ patchDetail, persisted: ctx.item?.dlsite, importedId: ctx.item?.productId })
  if (series.key) {
    itemCandidates.push(tag('series_key', `系列: ${series.key}`))
    logs.push(`系列键来源 ${series.from}：${series.key}`)
  } else {
    logs.push('系列键：未找到可用编号，不产出 系列 tag')
  }

  let itemPatch = patchDetail ? detailToItemPatch(patchDetail) : null
  // 封面（cover.enabled，默认关）：只对 Gal 条目——下载 DLsite 封面到缓存（已有就不下载），config.cover 设成 dlsite:RJ…
  if (options.cover.enabled) {
    const coverPatch = await applyGalCover({ ctx, detail: patchDetail, options, logs })
    if (coverPatch) itemPatch = { ...(itemPatch || {}), ...coverPatch }
  }

  return {
    itemTags: filterTags(itemCandidates, options),
    unitTags: [],
    itemPatch,
    logs,
  }
}

// DLsite 封面 → Gal 封面。缓存在 <DATA_DIR>/cache/external-covers/dlsite/<编号>.<扩展名>（服务端读 Gal 封面时也从这里取），
// 已在缓存就不重新下载（要重新下载就删掉文件）；下载失败只记日志、保持原封面。媒体条目的 DL 封面仍由「缩略图生成」负责
async function applyGalCover({ ctx, detail, options, logs }) {
  if (ctx.type !== 'gal') { logs.push('封面：只有 Gal 条目支持替换封面（媒体条目的 DL 封面由「缩略图生成」负责），跳过'); return null }
  if (!detail?.productId || !detail.cover) { logs.push('封面：DLsite 上没取到封面，保持原来的'); return null }
  const dir = ctx.services?.coverCache?.dir?.('dlsite')
  if (!dir) { logs.push('封面：服务端没有提供封面缓存目录（服务端版本太旧？），跳过'); return null }
  const id = detail.productId
  const want = `dlsite:${id}`
  const existing = (await readdir(dir).catch(() => [])).find((name) => name.startsWith(`${id}.`) && !name.endsWith('.part'))
  if (existing) logs.push(`封面 ${id} 已在缓存，不重新下载（${path.join(dir, existing)}；要重新下载就删掉这个文件再执行）`)
  else if (options.cacheOnly) { logs.push(`封面 ${id}：cacheOnly 开启且缓存里没有，不下载`); return null }
  else {
    const ext = (/\.(jpe?g|png|webp|gif)(?:[?#]|$)/i.exec(detail.cover)?.[1] || 'jpg').toLowerCase()
    const file = path.join(dir, `${id}.${ext}`)
    const tmp = `${file}.${process.pid}.${Date.now()}.part`
    try {
      const buffer = await fetchBuffer(detail.cover, options)
      if (!buffer.length) throw new Error('下载到的是空文件')
      await mkdir(dir, { recursive: true })
      await writeFile(tmp, buffer)
      await rename(tmp, file)
      logs.push(`下载封面 ${id}（${(buffer.length / 1024).toFixed(0)} KB）→ ${file}`)
    } catch (error) {
      await rm(tmp, { force: true }).catch(() => {})
      logs.push(`封面：下载失败（${error.message}，${detail.cover}），保持原来的封面`)
      return null
    }
  }
  if (ctx.item?.config?.cover === want) { logs.push(`封面已经是 ${want}`); return null }
  logs.push(`封面：${ctx.item?.config?.cover || '（无）'} → ${want}`)
  return { gal: { config: { cover: want } } }
}

// 系列关联键：有原档用原档 ID，没有就用自己的 ID，这样原档和它的各语言版本落到同一个键下。
// 规则和 rj-series-v1 一致，区别只在数据来源：
//   1. 优先用本次运行刚拿到的 patchDetail。ctx.item.dlsite 是上一次运行落盘的值，新条目首次
//      运行时还是空的，只读它的话首次总会退到导入编号，译版要跑第二遍才对。
//   2. DLsite 整体查不到（patchDetail 为空）时用 ctx.item.dlsite，也就是上次成功时落盘的值：
//      这种运行 itemPatch 为 null，不会覆盖它，所以键保持不变，和单独跑 rj-series-v1 的结果一致。
//   3. 都没有才用导入时从目录名提取的 ctx.item.productId。
function pickSeriesKey({ patchDetail, persisted, importedId }) {
  const pick = (source, from) => {
    const original = cleanId(source?.originalProductId)
    if (original) return { key: original, from: `${from}原档` }
    const own = cleanId(source?.productId)
    if (own) return { key: own, from: `${from}自身` }
    return null
  }
  const persistedDlsite = persisted && typeof persisted === 'object' ? persisted : null
  const imported = cleanId(importedId)
  return pick(patchDetail, '本次')
    || pick(persistedDlsite, '上次落盘')
    || (imported ? { key: imported, from: '导入编号' } : { key: '', from: '无' })
}

function cleanId(value) {
  return String(value || '').trim().toUpperCase()
}

function normalizeOptions(value = {}) {
  return {
    site: String(value.site || 'auto').trim() || 'auto',
    cacheTtlHours: Number.isFinite(Number(value.cacheTtlHours)) ? Number(value.cacheTtlHours) : 168,
    cacheOnly: value.cacheOnly === true,
    fetchAjax: value.fetchAjax !== false,
    fetchHtml: value.fetchHtml !== false,
    requestMinIntervalMs: finiteNumber(value.requestMinIntervalMs, 800),
    requestJitterMs: finiteNumber(value.requestJitterMs, 400),
    requestTimeoutMs: finiteNumber(value.requestTimeoutMs, 20000),
    requestMaxRetries: Math.max(0, Math.floor(finiteNumber(value.requestMaxRetries, 2))),
    requestRetryBaseMs: finiteNumber(value.requestRetryBaseMs, 1500),
    requestRetryMaxMs: finiteNumber(value.requestRetryMaxMs, 60000),
    respectRetryAfter: value.respectRetryAfter !== false,
    preferOriginalWork: value.preferOriginalWork !== false,
    includeKinds: stringSet(value.includeKinds),
    excludeKinds: stringSet(value.excludeKinds),
    includeTags: normalizedTagSet(value.includeTags),
    excludeTags: normalizedTagSet(value.excludeTags),
    // 下载 DLsite 封面替换 Gal 封面（默认关；只对 Gal）
    cover: { enabled: value.cover?.enabled === true },
    // DLsite 2026 新版作品页解析（默认关）：打开后社团从 JSON-LD brand / c-productInfo__makerName / 新面包屑兜底读取，
    // 表格字段兼容 <dt>/<dd>，并且「找到了但社团为空」的缓存视为过期重新抓取
    newPageParse: { enabled: value.newPageParse?.enabled === true },
    // 从路径里找编号（只在标题 / 编号 / 章节文件名都没找到时用）：pathFields 是条目上的路径字段（点分隔），
    // pathStrategy = nearest（离作品最近的那一层目录，找到就停）/ all（整条路径里的都要）
    idSearch: {
      pathFields: Array.isArray(value.idSearch?.pathFields) ? value.idSearch.pathFields.map(String).filter(Boolean) : [],
      pathStrategy: value.idSearch?.pathStrategy === 'all' ? 'all' : 'nearest',
    },
  }
}

function fieldValue(source, fieldPath) {
  let value = source
  for (const key of String(fieldPath).split('.')) value = value === null || value === undefined ? undefined : value[key]
  return typeof value === 'string' ? value : ''
}

// 按配置的顺序看每个路径字段：nearest 从最后一层往上逐层找，第一个带编号的那层停下（这一层名字里有几个编号就都要）；
// all 整条路径里的编号都要。返回 { ids, field, segment }
export function productIdsFromPaths(item, idSearch = {}) {
  for (const field of idSearch.pathFields || []) {
    const value = fieldValue(item || {}, field)
    if (!value) continue
    if (idSearch.pathStrategy === 'all') {
      const ids = productIdsFromTexts([value])
      if (ids.length) return { ids, field, segment: value }
      continue
    }
    const segments = value.split(/[\\/]+/).filter(Boolean)
    for (let i = segments.length - 1; i >= 0; i--) {
      const ids = productIdsFromTexts([segments[i]])
      if (ids.length) return { ids, field, segment: segments[i] }
    }
  }
  return { ids: [], field: '', segment: '' }
}

async function loadProductDetail(productId, options, cacheDir, depth = 0) {
  const logs = []
  const cachePath = cacheDir ? path.join(cacheDir, `${productId}.json`) : ''
  const cached = cachePath ? await readCache(cachePath, options.cacheTtlHours, options) : null
  if (cached) return { ...cached, logs: [`${productId}: 使用缓存 ${cachePath}`] }
  const site = resolveSite(productId, options.site)
  const detail = {
    productId,
    site,
    status: 'fetch_failed',
    title: '',
    circle: '',
    cover: '',
    workType: '',
    age: '',
    genres: [],
    creators: [],
    voiceActors: [],
    series: [],
    releaseDate: '',
    fetchedAt: new Date().toISOString(),
  }
  if (options.cacheOnly) {
    detail.status = 'skipped'
    detail.error = 'cacheOnly enabled and cache missing'
    detail.logs = [`${productId}: cacheOnly 开启且缓存不存在，跳过请求`]
    return detail
  }
  const errors = []
  if (options.fetchAjax) {
    try {
      logs.push(`${productId}: 请求 DLsite ajax ${site}`)
      const ajax = await fetchJson(`https://www.dlsite.com/${site}/product/info/ajax?product_id=${encodeURIComponent(productId)}`, options)
      const row = ajax?.[productId] || ajax?.[productId.toUpperCase()] || (Array.isArray(ajax) ? ajax[0] : null)
      mergeAjaxDetail(detail, row)
      logs.push(`${productId}: ajax ${row ? '命中' : '无数据'}`)
    } catch (error) {
      const message = String(error?.message || error)
      errors.push(message)
      logs.push(`${productId}: ajax 失败 ${message}`)
    }
  }
  if (options.fetchHtml) {
    try {
      logs.push(`${productId}: 请求 DLsite html ${site}`)
      const html = await fetchText(`https://www.dlsite.com/${site}/work/=/product_id/${encodeURIComponent(productId)}.html`, options)
      mergeHtmlDetail(detail, html, options.newPageParse.enabled)
      logs.push(`${productId}: html 获取成功 ${html.length} bytes`)
    } catch (error) {
      const message = String(error?.message || error)
      errors.push(message)
      logs.push(`${productId}: html 失败 ${message}`)
    }
  }
  if (options.preferOriginalWork && depth === 0) {
    const originalProductId = originalProductIdFromDetail(detail)
    if (originalProductId && originalProductId !== productId) {
      logs.push(`${productId}: 发现原始作品 ${originalProductId}`)
      try {
        const original = await loadProductDetail(originalProductId, { ...options, preferOriginalWork: false }, cacheDir, depth + 1)
        logs.push(...(original.logs || []).map((line) => `${productId}: 原作 ${line}`))
        if (original.status === 'found' || original.title || original.circle || original.genres?.length) {
          detail.translation = translationSnapshot(detail)
          detail.originalProductId = originalProductId
          detail.originalSite = original.site || resolveSite(originalProductId, options.site)
          detail.title = original.title || detail.title
          detail.circle = original.circle || detail.circle
          detail.cover = original.cover || detail.cover
          detail.workType = original.workType || detail.workType
          detail.age = original.age || detail.age
          detail.releaseDate = original.releaseDate || detail.releaseDate
          detail.genres = original.genres?.length ? original.genres : detail.genres
          detail.creators = original.creators?.length ? original.creators : detail.creators
          detail.voiceActors = original.voiceActors?.length ? original.voiceActors : detail.voiceActors
          detail.series = original.series?.length ? original.series : detail.series
          logs.push(`${productId}: 使用原作 ${originalProductId} 的 DL 标题/社团/tag`)
        }
      } catch (error) {
        logs.push(`${productId}: 原作 ${originalProductId} 获取失败 ${error.message}`)
      }
    }
  }
  const fetchCount = Number(options.fetchAjax !== false) + Number(options.fetchHtml !== false)
  detail.status = detail.title || detail.genres.length || detail.circle ? 'found' : errors.length >= fetchCount ? 'fetch_failed' : 'not_found'
  if (errors.length) detail.error = errors.join('; ')
  detail.logs = logs
  if (cachePath) await writeCache(cachePath, detail)
  return detail
}

function detailToTags(productId, detail = {}) {
  const status = detail.status === 'found' ? '有' : detail.status === 'not_found' ? '无' : detail.status === 'skipped' ? '跳过' : '获取失败'
  return compact([
    tag('dlsite_status', `DL状态: ${status}`),
    tag('dlsite_site', `DL站点: ${detail.site || resolveSite(productId, 'auto')}`),
    detail.title ? tag('title', `DL标题: ${detail.title}`) : null,
    detail.circle ? tag('circle', `DL社团: ${detail.circle}`) : null,
    detail.originalProductId ? tag('original_product_id', `DL原作ID: ${detail.originalProductId}`) : null,
    detail.translation ? tag('translation_status', 'DL翻译: 有') : null,
    detail.translation?.productId ? tag('translation_product_id', `DL翻译ID: ${detail.translation.productId}`) : null,
    detail.translation?.site ? tag('translation_site', `DL翻译站点: ${detail.translation.site}`) : null,
    detail.translation?.title ? tag('translation_title', `DL翻译标题: ${detail.translation.title}`) : null,
    detail.translation?.circle ? tag('translation_circle', `DL翻译社团: ${detail.translation.circle}`) : null,
    detail.translation?.releaseDate ? tag('translation_release_date', `DL翻译发售日: ${detail.translation.releaseDate}`) : null,
    detail.releaseDate ? tag('release_date', `DL发售日: ${detail.releaseDate}`) : null,
    detail.workType ? tag('work_type', `DL类型: ${detail.workType}`) : null,
    detail.age ? tag('age', `DL年龄: ${detail.age}`) : null,
    ...unique(detail.genres || []).map((value) => tag('genre', `DL标签: ${value}`)),
    ...unique(detail.creators || []).map((value) => tag('creator', `DL作者: ${value}`)),
    ...unique(detail.voiceActors || []).map((value) => tag('voice_actor', `DL声优: ${value}`)),
    ...unique(detail.series || []).map((value) => tag('series', `DL系列: ${value}`)),
  ])
}

function mergeAjaxDetail(detail, row) {
  if (!row || typeof row !== 'object') return
  detail.title ||= clean(row.work_name || row.title || row.name)
  detail.circle ||= clean(row.maker_name || row.circle_name || row.brand_name || row.maker?.name)
  detail.cover ||= normalizeDlsiteImageUrl(clean(row.image_main || row.image || row.image_url || row.work_image))
  detail.workType ||= clean(row.work_type || row.work_type_string || row.category_name || row.work_category)
  detail.age ||= clean(row.age_category_string || row.age_category || row.age_rating || row.rate)
  detail.releaseDate ||= normalizeReleaseDate(row.regist_date || row.release_date || row.sales_date || row.sale_date || row.work_date || row.date)
  detail.genres = unique([...detail.genres, ...valuesFrom(row.genre), ...valuesFrom(row.genres), ...valuesFrom(row.genre_name)])
  const creaters = row.creaters || row.creators || {}
  detail.creators = unique([
    ...detail.creators,
    ...valuesFrom(row.creators),
    ...valuesFrom(row.creaters),
    ...valuesFrom(row.author),
    ...valuesFrom(row.scenario_by),
    ...valuesFrom(row.illust_by),
    ...valuesFrom(creaters.author),
    ...valuesFrom(creaters.scenario_by),
    ...valuesFrom(creaters.illust_by),
  ])
  detail.voiceActors = unique([
    ...detail.voiceActors,
    ...valuesFrom(row.voice_by),
    ...valuesFrom(row.voice_actor),
    ...valuesFrom(row.voice_actors),
    ...valuesFrom(creaters.voice_by),
    ...valuesFrom(creaters.voice_actor),
    ...valuesFrom(creaters.voice_actors),
  ])
  detail.series = unique([...detail.series, ...valuesFrom(row.series), ...valuesFrom(row.series_name)])
}

function mergeHtmlDetail(detail, html, newPage = false) {
  if (!html) return
  detail.title ||= clean(matchText(html, /<h1[^>]*(?:id=["']work_name["'][^>]*)?[^>]*>([\s\S]*?)<\/h1>/i))
  detail.circle ||= clean(matchText(html, /<[^>]+class=["'][^"']*(?:maker_name|maker_name_inner)[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i))
  detail.circle ||= clean(matchText(html, /<li[^>]+class=["'][^"']*topicpath_item[^"']*["'][^>]*>\s*<a[^>]+\/circle\/profile\/=\/maker_id\/[^>]+>\s*<span>([\s\S]*?)<\/span>/i))
  // 2026 DLsite 新版页面（Vue）：社团名不再出现在 maker_name / topicpath_item 里（newPageParse.enabled 才用）
  if (newPage) detail.circle ||= jsonLdBrandName(html)
  if (newPage) detail.circle ||= clean(matchText(html, /<a[^>]+class=["'][^"']*c-productInfo__makerName[^"']*["'][^>]*>([\s\S]*?)<\/a>/i))
  if (newPage) detail.circle ||= clean(matchText(html, /<a[^>]+href=["'][^"']*\/circle\/profile\/=\/maker_id\/[^"']*["'][^>]*class=["'][^"']*breadcrumb__label[^"']*["'][^>]*>([\s\S]*?)<\/a>/i))
  detail.workType ||= clean(labelValue(html, ['作品类型', 'Work type', 'Work Type'], newPage))
  detail.age ||= clean(labelValue(html, ['年龄指定', '年齢指定', 'Age'], newPage))
  detail.releaseDate ||= normalizeReleaseDate(labelValue(html, ['販売日', '発売日', 'Release date', 'Release Date', 'Sales date', 'Sales Date'], newPage))
  detail.genres = unique([...detail.genres, ...anchorTexts(html, /\/(?:maniax|pro|books)\/fsr\/=\/genre\//i)])
  detail.creators = unique([...detail.creators, ...anchorTexts(html, /\/(?:maniax|pro|books)\/fsr\/=\/(?:creater|creator|author|scenario|illust)/i)])
  detail.voiceActors = unique([
    ...detail.voiceActors,
    ...anchorTexts(html, /\/(?:maniax|pro|books)\/fsr\/=\/(?:voice_actor|cv)/i),
    ...splitLabelValues(labelValue(html, ['声優', '声优', 'CV', 'Voice Actor', 'Voice actor'], newPage)),
  ])
  detail.series = unique([...detail.series, ...anchorTexts(html, /\/(?:maniax|pro|books)\/fsr\/=\/series/i)])

  const keywords = clean(matchText(html, /<meta[^>]+name=["']keywords["'][^>]+content=["']([^"']+)["']/i))
  if (keywords) detail.genres = unique([...detail.genres, ...keywords.split(',').map(clean).filter((value) => value && !/^RJ|VJ|BJ|EJ/i.test(value))])
}

async function fetchJson(url, options) {
  const text = await fetchText(url, options)
  return JSON.parse(text)
}

async function fetchText(url, options) {
  return fetchBody(url, options, 'text')
}

async function fetchBuffer(url, options) {
  return fetchBody(url, options, 'buffer')
}

async function fetchBody(url, options, as) {
  let lastError
  for (let attempt = 0; attempt <= options.requestMaxRetries; attempt += 1) {
    if (attempt > 0) await sleep(retryDelayMs(attempt, options, lastError?.retryAfterMs))
    await waitForRateLimit(options)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(new Error('request timeout')), options.requestTimeoutMs)
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; copymanga-tag-script/1.0)',
          Accept: 'application/json,text/html;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ja,en;q=0.8,zh-CN;q=0.7',
        },
      })
      if (!res.ok) {
        const error = new Error(`${res.status} ${res.statusText}`)
        error.status = res.status
        error.retryAfterMs = retryAfterMs(res.headers.get('retry-after'))
        if (!shouldRetry(error, attempt, options)) throw error
        lastError = error
        continue
      }
      return as === 'buffer' ? Buffer.from(await res.arrayBuffer()) : await res.text()
    } catch (error) {
      lastError = error
      if (!shouldRetry(error, attempt, options)) throw error
    } finally {
      clearTimeout(timeout)
    }
  }
  throw lastError || new Error('request failed')
}

async function readCache(filePath, ttlHours, options = {}) {
  if (ttlHours <= 0) return null
  try {
    const cached = JSON.parse(await readFile(filePath, 'utf8'))
    if (cached.cacheVersion !== CACHE_VERSION) return null
    // DLsite 改版后旧解析拿不到社团，这类缓存视为过期以便重新抓取
    if (options.newPageParse?.enabled && cached.status === 'found' && !cached.circle) return null
    const ageMs = Date.now() - Date.parse(cached.fetchedAt || cached.cachedAt || 0)
    if (ageMs <= ttlHours * 3600 * 1000) return cached
  } catch {
    return null
  }
  return null
}

async function writeCache(filePath, payload) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, `${JSON.stringify({ ...payload, cacheVersion: CACHE_VERSION }, null, 2)}\n`)
}

function translationSnapshot(detail = {}) {
  return {
    productId: detail.productId || '',
    site: detail.site || '',
    status: detail.status || '',
    title: detail.title || '',
    circle: detail.circle || '',
    cover: detail.cover || '',
    releaseDate: detail.releaseDate || '',
  }
}

function firstPatchableDetail(details = []) {
  return details.find((detail) => detail?.releaseDate || detail?.title || detail?.circle || detail?.status === 'found') || null
}

function detailToItemPatch(detail = {}) {
  const publishedAt = releaseDateToIso(detail.releaseDate)
  const patch = {
    dlsite: {
      productId: detail.productId || '',
      originalProductId: detail.originalProductId || '',
      status: detail.status || '',
      site: detail.site || '',
      originalSite: detail.originalSite || '',
      title: detail.title || '',
      circle: detail.circle || '',
      cover: detail.cover || '',
      releaseDate: detail.releaseDate || '',
      error: detail.error || '',
      fetchedAt: detail.fetchedAt || '',
      translation: detail.translation ? {
        productId: detail.translation.productId || '',
        site: detail.translation.site || '',
        title: detail.translation.title || '',
        circle: detail.translation.circle || '',
        cover: detail.translation.cover || '',
        releaseDate: detail.translation.releaseDate || '',
      } : null,
    },
  }
  if (publishedAt) patch.publishedAt = publishedAt
  return patch
}

function releaseDateToIso(value) {
  const date = normalizeReleaseDate(value)
  if (!date) return ''
  return `${date}T00:00:00.000Z`
}

function originalProductIdFromDetail(detail = {}) {
  const fromCover = productIdFromCoverFileName(detail.cover)
  return fromCover && fromCover !== detail.productId ? fromCover : ''
}

function productIdFromCoverFileName(cover) {
  const fileName = decodeURIComponent(String(cover || '').split(/[?#]/)[0].split('/').pop() || '')
  const match = COVER_FILE_PRODUCT_RE.exec(fileName)
  return match ? match[1].toUpperCase() : ''
}

function normalizeDlsiteImageUrl(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (text.startsWith('//')) return `https:${text}`
  if (/^https?:\/\//i.test(text)) return text
  if (text.startsWith('/')) return `https://www.dlsite.com${text}`
  return text
}

function filterTags(candidates, options) {
  return unique(candidates.filter((entry) => {
    if (!entry?.tag) return false
    const kind = normalize(entry.kind)
    const normalized = normalize(entry.tag)
    if (options.includeKinds.size && !options.includeKinds.has(kind)) return false
    if (options.excludeKinds.has(kind)) return false
    if (options.includeTags.size && !options.includeTags.has(normalized)) return false
    if (options.excludeTags.has(normalized)) return false
    return true
  }).map((entry) => entry.tag))
}

function generationStatus(productIds, details) {
  if (!productIds.length) return '无编号'
  const failed = details.filter((detail) => detail?.status === 'fetch_failed').length
  if (failed === 0) return '成功'
  return failed === details.length ? '失败' : '部分失败'
}

async function waitForRateLimit(options) {
  const now = Date.now()
  const minDelay = Math.max(0, options.requestMinIntervalMs || 0)
  const jitter = Math.max(0, Math.floor(Math.random() * (options.requestJitterMs || 0)))
  const waitMs = Math.max(0, lastRequestAt + minDelay + jitter - now)
  if (waitMs) await sleep(waitMs)
  lastRequestAt = Date.now()
}

function shouldRetry(error, attempt, options) {
  if (attempt >= options.requestMaxRetries) return false
  if (error?.name === 'AbortError') return true
  if (!error?.status) return true
  return error.status === 429 || error.status === 403 || error.status >= 500
}

function retryDelayMs(attempt, options, retryAfter) {
  if (options.respectRetryAfter && retryAfter) return Math.min(retryAfter, options.requestRetryMaxMs)
  const base = Math.max(0, options.requestRetryBaseMs)
  const jitter = Math.floor(Math.random() * Math.max(0, options.requestJitterMs))
  return Math.min(options.requestRetryMaxMs, base * (2 ** Math.max(0, attempt - 1)) + jitter)
}

function retryAfterMs(value) {
  if (!value) return 0
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? Math.max(0, timestamp - Date.now()) : 0
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function productIdsFromTexts(values) {
  return unique(compact(values).flatMap((value) => [...String(value).matchAll(PRODUCT_RE)].map((match) => match[1].toUpperCase())))
}

function unitTexts(unit = {}) {
  return [unit.title, unit.fileName, unit.relativePath, unit.groupPath, unit.managedPath, unit.streamPath]
}

function resolveSite(productId, requested) {
  const explicit = String(requested || '').trim().toLowerCase()
  if (explicit && explicit !== 'auto') return explicit
  const prefix = productPrefix(productId)
  if (prefix === 'VJ') return 'pro'
  if (prefix === 'BJ') return 'books'
  return 'maniax'
}

function productPrefix(productId) {
  return String(productId || '').slice(0, 2).toUpperCase()
}

function valuesFrom(value) {
  if (!value) return []
  if (Array.isArray(value)) return value.flatMap(valuesFrom)
  if (typeof value === 'object') return compact([
    value.name,
    value.label,
    value.value,
    value.work_name,
    value.creater_name,
    value.creator_name,
    value.voice_actor_name,
  ])
  return compact(String(value).split(/[,/、，]/).map(clean))
}

function splitLabelValues(value) {
  return valuesFrom(clean(value).replace(/\s*[×x]\s*/gi, '/'))
}

function anchorTexts(html, hrefPattern) {
  const result = []
  const anchorRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi
  for (const match of html.matchAll(anchorRe)) {
    if (!hrefPattern.test(match[1] || '')) continue
    const text = clean(match[2])
    if (text) result.push(text)
  }
  return result
}

function labelValue(html, labels, newPage = false) {
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const value = matchText(html, new RegExp(`<tr[^>]*>[\\s\\S]*?<th[^>]*>[\\s\\S]*?${escaped}[\\s\\S]*?<\\/th>[\\s\\S]*?<td[^>]*>([\\s\\S]*?)<\\/td>[\\s\\S]*?<\\/tr>`, 'i'))
    if (value) return value
  }
  // 新版页面使用 <dt class="c-productInfo__key">…</dt><dd>…</dd>
  if (newPage) for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const value = matchText(html, new RegExp(`<dt[^>]*>\\s*(?:<[^>]+>\\s*)*${escaped}\\s*(?:<\\/[^>]+>\\s*)*<\\/dt>\\s*<dd[^>]*>([\\s\\S]*?)<\\/dd>`, 'i'))
    if (value) return value
  }
  return ''
}

function jsonLdBrandName(html) {
  for (const match of String(html || '').matchAll(/"brand"\s*:\s*\{[^{}]*?"name"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) {
    try {
      const name = clean(JSON.parse(`"${match[1]}"`))
      if (name) return name
    } catch {
      // ignore malformed JSON-LD
    }
  }
  return ''
}

function normalizeReleaseDate(value) {
  const text = clean(value)
  if (!text) return ''
  const ymd = /(\d{4})[./-](\d{1,2})[./-](\d{1,2})/.exec(text)
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`
  const jp = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(text)
  if (jp) return `${jp[1]}-${jp[2].padStart(2, '0')}-${jp[3].padStart(2, '0')}`
  const timestamp = Date.parse(text)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : ''
}

function matchText(text, re) {
  const match = re.exec(text || '')
  return match ? match[1] : ''
}

function clean(value) {
  return decodeEntities(stripTags(String(value || ''))).replace(/\s+/g, ' ').trim()
}

function stripTags(value) {
  return value.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ')
}

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
}

function tag(kind, value) {
  const text = clean(value)
  return text ? { kind, tag: text } : null
}

function stringSet(values) {
  return new Set((Array.isArray(values) ? values : String(values || '').split(/[,\n，]+/)).map(normalize).filter(Boolean))
}

function normalizedTagSet(values) {
  return new Set((Array.isArray(values) ? values : String(values || '').split(/[,\n，]+/)).map(clean).map(normalize).filter(Boolean))
}

function normalize(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

function finiteNumber(value, fallback) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

function unique(values) {
  return [...new Set(compact(values))]
}

function compact(values) {
  return values.map((value) => typeof value === 'string' ? value.trim() : value).filter(Boolean)
}
