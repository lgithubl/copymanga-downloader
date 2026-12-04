// VNDB 标签（vndb-v1）：用本地 VNDB dump 索引按标题匹配作品，再按配置生成标签。
//
// 流程：
//   1. 匹配：条目标题按 match.titleRewrite 清洗后，到服务端的本地索引里找（ctx.services.vndb.match）。
//      索引里的标题包括各语言标题、别名、发行版标题；比较前两边都会做同样的规范化（NFKC、小写、去掉空白和标点）。
//      只认唯一结果：0 个 = 失败，多个 = 多个候选（日志里列出），都不写作品数据。
//   2. 结果标签：编号（VNDB: v20431）+ 匹配状态（VNDB匹配: 成功 / 失败 / 多个候选），可选写作品键 vndb:v20431。
//   3. 作品数据：source = dump（默认）直接用本地索引；api = 调 VNDB API（和网站完全一致，带限流和缓存）；
//      auto = 优先 dump，dump 里没有这部作品时再调 API。
//   4. 按 fields（社团 / 发售日期 / 时长 / 评分 / 声优 / 声优角色 / 原语言）和 tags（VNDB 标签白名单映射）生成标签。
//      人名、公司名有原文（日文）就用原文，没有用英文 / 罗马音。
//
// dump 由「合并」页的「刷新 VNDB dump」按钮下载并生成索引（服务端 web/library/vndb-dump.mjs）。
// 标签按 dump 里的原始投票汇总，和网站基本一致（评分可能差 0.01～0.06，阈值附近极少数标签取舍会不同）；
// 要和网站完全一致就把 source 设成 api。

import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

const API_FIELDS = [
  'title', 'alttitle', 'olang', 'released', 'length_minutes', 'rating', 'votecount', 'image{id}',
  'developers{name,original}',
  'tags{id,name,category,rating,spoiler,lie}',
  'va{staff{name,original},character{name,original,vns{id,role}}}',
].join(',')

// —— 限流：同一个服务进程里所有任务共用（模块可能因为脚本更新被重新载入，所以挂在 globalThis 上）——
const limiter = (globalThis.__vndbApiLimiter ||= { last: 0, recent: [] })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitForSlot(api) {
  for (;;) {
    const now = Date.now()
    limiter.recent = limiter.recent.filter((t) => now - t < 300000)
    const gap = api.minIntervalMs + Math.random() * api.jitterMs - (now - limiter.last)
    if (limiter.recent.length >= api.maxPer5Min) { await sleep(Math.max(1000, limiter.recent[0] + 300000 - now)); continue }
    if (gap > 0) { await sleep(gap); continue }
    limiter.last = Date.now()
    limiter.recent.push(limiter.last)
    return
  }
}

async function fetchVnFromApi(vid, api, cacheDir, logs) {
  const file = path.join(cacheDir, 'api', `${vid}.json`)
  try {
    const cached = JSON.parse(await readFile(file, 'utf8'))
    if (Date.now() - Date.parse(cached.fetchedAt) < api.cacheDays * 86400000) return cached.data
  } catch { /* 没缓存 */ }
  const body = JSON.stringify({ filters: ['id', '=', vid], fields: API_FIELDS, results: 1 })
  for (let attempt = 1; ; attempt++) {
    await waitForSlot(api)
    let res
    try {
      res = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/vn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(api.timeoutMs) })
    } catch (error) {
      if (attempt >= api.retries) throw new Error(`VNDB API 请求失败：${error.message}`)
      await sleep(5000 * attempt)
      continue
    }
    if (res.status === 429) {
      // 被限流：按 Retry-After 等，没有就逐次加长
      const retryAfter = Number(res.headers.get('retry-after'))
      const wait = (Number.isFinite(retryAfter) && res.headers.get('retry-after') !== null ? retryAfter : 60 * attempt) * 1000
      logs.push(`VNDB API 限流（429），等 ${Math.round(wait / 1000)} 秒再试`)
      if (attempt >= api.retries) throw new Error('VNDB API 一直被限流，稍后再跑（或调大 api.minIntervalMs / 调小 api.maxPer5Min）')
      await sleep(wait)
      continue
    }
    if (!res.ok) throw new Error(`VNDB API 返回 ${res.status}：${(await res.text().catch(() => '')).slice(0, 200)}`)
    const data = (await res.json()).results?.[0] || null
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, JSON.stringify({ fetchedAt: new Date().toISOString(), data }))
    return data
  }
}

// —— 两种来源统一成一个形状 ——
// { title, olang, released: 'YYYY-MM-DD' | 'YYYY-MM' | 'YYYY' | '', lengthMinutes, rating(10～100), developers: [名称], voices: [{ voice, char, role }], tags: [{ id, name, cat, rating, spoiler, lie }] }
function releasedFromInt(value) {
  const n = Number(value) || 0
  const year = Math.floor(n / 10000)
  const month = Math.floor(n / 100) % 100
  const day = n % 100
  if (!year || year >= 9999) return ''
  if (month < 1 || month > 12) return String(year)
  if (day < 1 || day > 31) return `${year}-${String(month).padStart(2, '0')}`
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function fromDump(d, tagDefs, roles) {
  return {
    image: d.img,   // undefined = 旧版索引（还没有封面编号），'' = VNDB 上没有封面
    title: d.m || '',
    olang: d.o || '',
    released: releasedFromInt(d.d),
    lengthMinutes: d.l || 0,
    rating: d.r ? d.r / 10 : 0,
    developers: (d.dev || []).map(([name, latin]) => name || latin).filter(Boolean),
    voices: (d.va || []).map(([voice, voiceLatin, char, charLatin, rank]) => ({ voice: voice || voiceLatin, char: char || charLatin, role: roles[rank] || 'appears' })),
    tags: (d.tg || []).map(([num, rating, spoiler, lie]) => {
      const id = `g${num}`
      const def = tagDefs[id] || [id, '']
      return { id, name: def[0], cat: def[1], rating: rating / 100, spoiler, lie: Boolean(lie) }
    }),
  }
}

function fromApi(vid, r) {
  const released = /^\d{4}(-\d{2}){0,2}$/.test(String(r.released || '')) ? r.released : ''
  return {
    image: r.image?.id || '',
    title: r.alttitle || r.title || '',
    olang: r.olang || '',
    released,
    lengthMinutes: r.length_minutes || 0,
    rating: r.rating || 0,
    developers: (r.developers || []).map((d) => d.original || d.name).filter(Boolean),
    voices: (r.va || []).map((va) => ({
      voice: va.staff?.original || va.staff?.name || '',
      char: va.character?.original || va.character?.name || '',
      role: (va.character?.vns || []).find((entry) => entry.id === vid)?.role || 'appears',
    })),
    tags: (r.tags || []).map((t) => ({ id: t.id, name: t.name, cat: t.category, rating: t.rating, spoiler: t.spoiler, lie: Boolean(t.lie) })),
  }
}

// —— 封面：下载到本地缓存（已有就不下载），Gal 条目的 config.cover 写成 vndb:cv123 ——
// 地址规则：https://t.vndb.org/cv/<编号末两位>/<编号>.jpg（cv79666 → cv/66/79666.jpg）
export function vndbCoverUrl(baseUrl, imageId) {
  const num = String(imageId).replace(/^cv/, '')
  return `${String(baseUrl || 'https://t.vndb.org').replace(/\/+$/, '')}/cv/${num.slice(-2).padStart(2, '0')}/${num}.jpg`
}

async function ensureCover({ imageId, dir, cfg, api, logs }) {
  const file = path.join(dir, `${imageId}.jpg`)
  const info = await stat(file).catch(() => null)
  if (info?.size) {
    logs.push(`封面 ${imageId} 已在缓存，不重新下载（${file}；要重新下载就删掉这个文件再执行）`)
    return file
  }
  const url = vndbCoverUrl(cfg.baseUrl, imageId)
  await waitForSlot(api)
  const res = await fetch(url, { signal: AbortSignal.timeout(Math.max(1000, Number(cfg.timeoutMs ?? 30000))) })
  if (!res.ok) throw new Error(`下载封面失败：HTTP ${res.status}（${url}）`)
  const buffer = Buffer.from(await res.arrayBuffer())
  if (!buffer.length) throw new Error(`下载的封面是空的（${url}）`)
  await mkdir(dir, { recursive: true })
  // 先写临时文件再改名：中途失败不会留下半张图被当成缓存
  const tmp = `${file}.${process.pid}.${Date.now()}.part`
  try {
    await writeFile(tmp, buffer)
    await rename(tmp, file)
  } finally {
    await rm(tmp, { force: true }).catch(() => {})
  }
  logs.push(`下载封面 ${imageId}（${(buffer.length / 1024).toFixed(0)} KB）→ ${file}`)
  return file
}

// removeSpaces：去掉两个日文 / 汉字之间的空格（VNDB 的原文名常写成「手塚 りょうこ」，DLsite 是「手塚りょうこ」）。
// 只动日文字符之间的：罗马音名（没有原文时用的「Kinomi Hijiri」）不受影响
const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー々〆〇'
const CJK_SPACE_RE = new RegExp(`(?<=[${CJK}])\\s+(?=[${CJK}])`, 'gu')
export function removeCjkSpaces(value) {
  return String(value || '').replace(CJK_SPACE_RE, '')
}

function bucket(value, buckets) {
  if (!(value > 0) || !Array.isArray(buckets)) return ''
  for (const entry of buckets) {
    if (!Array.isArray(entry)) continue
    const [limit, label] = entry
    if (limit === null || limit === undefined || value < Number(limit)) return String(label ?? '')
  }
  return ''
}

function applyRewrite(title, rules, logs) {
  let out = String(title || '')
  for (const rule of Array.isArray(rules) ? rules : []) {
    try {
      out = out.replace(new RegExp(String(rule.pattern), String(rule.flags ?? 'g')), String(rule.replace ?? ''))
    } catch (error) {
      logs.push(`titleRewrite 里的正则无效，忽略：${rule?.pattern}（${error.message}）`)
    }
  }
  return out.trim()
}

const tagOf = (prefix, value) => `${prefix}: ${value}`

export async function generateTags(ctx) {
  const o = ctx.script?.options || {}
  const match = o.match || {}
  const result = o.result || {}
  const fields = o.fields || {}
  const tagCfg = o.tags || {}
  const api = {
    baseUrl: String(o.api?.baseUrl || 'https://api.vndb.org/kana'),
    minIntervalMs: Math.max(200, Number(o.api?.minIntervalMs ?? 1500)),
    jitterMs: Math.max(0, Number(o.api?.jitterMs ?? 500)),
    maxPer5Min: Math.min(200, Math.max(1, Number(o.api?.maxPer5Min ?? 150))),
    timeoutMs: Math.max(1000, Number(o.api?.timeoutMs ?? 15000)),
    cacheDays: Math.max(0, Number(o.api?.cacheDays ?? 30)),
    retries: Math.max(1, Number(o.api?.retries ?? 3)),
  }
  const source = ['dump', 'api', 'auto'].includes(o.source) ? o.source : 'dump'
  const vndb = ctx.services?.vndb
  if (!vndb) throw new Error('服务端没有提供 VNDB 索引（版本太旧？）')
  const logs = []
  const item = ctx.item || {}
  const fullRun = !Array.isArray(ctx.selectedUnitIds) || !ctx.selectedUnitIds.length
  if (!fullRun) return { itemTags: [], logs: ['选中了部分章节：本脚本只在合集维度产出，本次不写'], details: {} }

  const idPrefix = String(result.idTag || 'VNDB')
  const statusPrefix = String(result.statusTag || 'VNDB匹配')
  const statusText = { ok: '成功', none: '失败', multiple: '多个候选', forced: '手动指定', conflict: '指定冲突', ...(result.statusText || {}) }
  const exclusive = [idPrefix, statusPrefix]

  // —— 1. 匹配 ——
  // 手动指定：条目上有「VNDBF: v20431」（前缀是 result.forceTag）就直接用这个编号，不按标题匹配。
  // 这个标签只有人手动打，脚本从不生成、也不会删；删掉它再跑就回到按标题匹配
  const forcePrefix = String(result.forceTag || 'VNDBF').trim()
  const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const forceRe = new RegExp(`^${escapeRe(forcePrefix)}\\s*[:：]\\s*v(\\d+)\\s*$`, 'i')
  const itemTagList = Array.isArray(item.tags) ? item.tags.map(String) : []
  const forced = [...new Set(itemTagList.map((tag) => forceRe.exec(tag.trim())).filter(Boolean).map((m) => `v${Number(m[1])}`))]
  const badForce = itemTagList.filter((tag) => new RegExp(`^${escapeRe(forcePrefix)}\\s*[:：]`, 'i').test(tag.trim()) && !forceRe.test(tag.trim()))
  if (badForce.length) logs.push(`${forcePrefix} 标签写法不对，忽略：${badForce.join('、')}（只认编号，比如「${forcePrefix}: v20431」）`)
  if (forced.length > 1) {
    logs.push(`条目上有多个不同的 ${forcePrefix}：${forced.join('、')}，不猜，先删掉多余的`)
    return { itemTags: [tagOf(statusPrefix, statusText.conflict)], exclusiveTagGroups: exclusive, logs, details: { status: 'conflict', forced } }
  }
  let vids
  if (forced.length === 1) {
    vids = forced
    logs.push(`手动指定：${forcePrefix}: ${forced[0]}（不按标题匹配）`)
  } else {
    const raw = String(item.title || '').trim()
    const cleaned = applyRewrite(raw, match.titleRewrite, logs)
    const tried = [...new Set([cleaned, raw].filter(Boolean))]
    vids = tried.length ? await vndb.match(tried) : []
    logs.push(`匹配标题：${tried.map((t) => `「${t}」`).join(' / ') || '（空）'}`)
  }
  if (vids.length !== 1) {
    const status = vids.length ? 'multiple' : 'none'
    if (vids.length) {
      const names = []
      for (const vid of vids.slice(0, 10)) names.push(`${vid} ${(await vndb.details(vid))?.m || ''}`)
      logs.push(`对应多部作品，不采用：${names.join('；')}${vids.length > 10 ? ` 等 ${vids.length} 部` : ''}`)
    } else logs.push('本地 VNDB 索引里没有这个标题')
    return { itemTags: [tagOf(statusPrefix, statusText[status])], exclusiveTagGroups: exclusive, logs, details: { status, candidates: vids.slice(0, 20) } }
  }
  const vid = vids[0]
  const itemTags = [tagOf(idPrefix, vid), tagOf(statusPrefix, forced.length ? statusText.forced : statusText.ok)]
  // 条目上已有别的「VNDB: v…」：可能是之前手动打的（会挡住这次的编号，造成编号和其它标签对不上），提醒改用强制指定
  const idRe = new RegExp(`^${escapeRe(idPrefix)}\\s*[:：]\\s*(v\\d+)\\s*$`, 'i')
  const otherIds = [...new Set(itemTagList.map((tag) => idRe.exec(tag.trim())?.[1]).filter((id) => id && id.toLowerCase() !== vid))]
  if (otherIds.length) logs.push(`注意：条目上已有 ${otherIds.map((id) => `${idPrefix}: ${id}`).join('、')}，和这次的 ${vid} 不同。如果是手动打的，它会挡住这次的编号（其它标签却来自 ${vid}）：要指定编号请删掉它，改用「${forcePrefix}: v…」`)
  let itemPatch
  const wantKey = `vndb:${vid}`
  if (result.workKey !== false && item.workKey !== wantKey) {
    if (!item.workKey || String(item.workKey).startsWith('vndb:') || result.overwriteWorkKey === true) itemPatch = { workKey: wantKey }
    else logs.push(`已有作品键 ${item.workKey}，不覆盖（要覆盖设 result.overwriteWorkKey: true）`)
  }

  // —— 2. 作品数据 ——
  let data = null
  let from = ''
  if (source !== 'api') {
    const d = await vndb.details(vid)
    if (d) { data = fromDump(d, await vndb.tags(), vndb.roles); from = 'dump' }
  }
  if (!data && source !== 'dump') {
    const r = await fetchVnFromApi(vid, api, path.join(ctx.cacheDir || '', ''), logs)
    if (r) { data = fromApi(vid, r); from = 'api' }
  }
  logs.push(`${forced.length ? '指定' : '匹配到'} ${vid}「${data?.title || ''}」，数据来自 ${from || '（没有）'}`)
  if (!data && forced.length && source === 'dump') logs.push(`本地 VNDB 索引里没有 ${vid}（编号写错了，或者作品比 dump 新）：刷新 VNDB dump，或者把 source 改成 auto 用 API 查`)
  if (!data) return { itemTags, exclusiveTagGroups: exclusive, ...(itemPatch ? { itemPatch } : {}), logs, details: { status: 'ok', vid } }

  // —— 3. 基本信息 ——
  const field = (name) => (fields[name] && typeof fields[name] === 'object' && fields[name].tag ? fields[name] : null)
  const add = (prefix, value, isExclusive = false) => {
    if (!value) return
    itemTags.push(tagOf(prefix, value))
    if (isExclusive && !exclusive.includes(prefix)) exclusive.push(prefix)
  }
  const tidy = (cfg, name) => (cfg.removeSpaces === true ? removeCjkSpaces(name) : name)
  if (field('developer')) for (const name of data.developers) add(fields.developer.tag, tidy(fields.developer, name))
  if (field('released')) add(fields.released.tag, data.released, true)
  if (field('length')) add(fields.length.tag, bucket(data.lengthMinutes, fields.length.buckets), true)
  if (field('rating')) add(fields.rating.tag, bucket(data.rating, fields.rating.buckets), true)
  if (field('olang')) add(fields.olang.tag, data.olang, true)
  const pickVoices = (cfg) => {
    const roles = Array.isArray(cfg.roles) && cfg.roles.length ? cfg.roles : ['main', 'primary']
    const max = Math.max(0, Number(cfg.max ?? 10))
    const list = data.voices.filter((v) => v.voice && roles.includes(v.role))
    // 主角排前面，max 截断时先留主要角色
    list.sort((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role))
    return max ? list.slice(0, max) : list
  }
  if (field('voice')) for (const name of new Set(pickVoices(fields.voice).map((v) => tidy(fields.voice, v.voice)))) add(fields.voice.tag, name)
  if (field('voiceByChar')) {
    const format = String(fields.voiceByChar.format || '{voice}＃{char}')
    for (const v of pickVoices(fields.voiceByChar)) if (v.char) add(fields.voiceByChar.tag, format.replace('{voice}', tidy(fields.voiceByChar, v.voice)).replace('{char}', tidy(fields.voiceByChar, v.char)))
  }

  // —— 4. VNDB 标签按白名单映射 ——
  const minRating = Number(tagCfg.minRating ?? 2)
  const maxSpoiler = Number(tagCfg.maxSpoiler ?? 0)
  const categories = Array.isArray(tagCfg.categories) ? tagCfg.categories : ['cont', 'ero']
  const map = tagCfg.map && typeof tagCfg.map === 'object' ? tagCfg.map : {}
  const mapLower = new Map(Object.entries(map).map(([key, value]) => [key.toLowerCase(), value]))
  const prefix = String(tagCfg.prefix || '')
  const keepUnmapped = tagCfg.unmapped === 'keep'
  let mapped = 0
  for (const t of data.tags) {
    if (t.lie || t.rating < minRating || t.spoiler > maxSpoiler || !categories.includes(t.cat)) continue
    const target = map[t.id] ?? mapLower.get(String(t.name).toLowerCase()) ?? (keepUnmapped ? t.name : null)
    if (!target) continue
    itemTags.push(prefix ? tagOf(prefix, target) : String(target))
    mapped++
  }
  logs.push(`VNDB 标签 ${data.tags.length} 个，按白名单生成 ${mapped} 个`)

  // —— 5. 封面（cover.enabled）：下载到缓存并替换 Gal 条目的封面 ——
  const coverCfg = o.cover && typeof o.cover === 'object' ? o.cover : {}
  if (coverCfg.enabled === true) {
    const wantCover = data.image ? `vndb:${data.image}` : ''
    if (ctx.type !== 'gal') logs.push('封面：只有 Gal 条目支持替换封面，跳过')
    else if (data.image === undefined) logs.push('封面：本地 VNDB 索引是旧版本，没有封面编号 → 到「合并」页点「刷新 VNDB dump」重新生成')
    else if (!data.image) logs.push('封面：VNDB 上这部作品没有封面，保持原来的')
    else if (o.dryRun === true) logs.push(`[dryRun] 封面：会下载 ${data.image}（如果缓存里没有）并替换成 ${wantCover}`)
    else {
      try {
        await ensureCover({ imageId: data.image, dir: vndb.coverDir(), cfg: coverCfg, api, logs })
        if (item.config?.cover === wantCover) logs.push(`封面已经是 ${wantCover}`)
        else {
          itemPatch = { ...(itemPatch || {}), gal: { config: { cover: wantCover } } }
          logs.push(`封面：${item.config?.cover || '（无）'} → ${wantCover}`)
        }
      } catch (error) {
        logs.push(`封面：${error.message}，保持原来的封面`)
      }
    }
  }

  const seen = new Set()
  const unique = itemTags.filter((tag) => { const key = tag.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true })
  if (o.dryRun === true) {
    logs.push(`[dryRun] 会产出 ${unique.length} 个标签：${unique.join('、')}${itemPatch ? `；作品键 ${itemPatch.workKey}` : ''}`)
    return { itemTags: [], logs, details: { status: 'ok', vid, dryRun: true } }
  }
  return { itemTags: unique, exclusiveTagGroups: exclusive, ...(itemPatch ? { itemPatch } : {}), logs, details: { status: 'ok', vid, source: from, tags: unique.length } }
}
