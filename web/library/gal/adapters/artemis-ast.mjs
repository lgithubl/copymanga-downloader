import { artemisNativeMetadata, artemisNativeCatalog } from '../artemis-native-tables.mjs'
import {prepareImel,parseImel,imelContextFile} from './imel-scene.mjs'
import { LuaTable, parseLua } from '../artemis-lua.mjs'
import { reaani2Assignment, reaani2Condition } from '../artemis-reaani2.mjs'
import { artemisStripAnimation } from '../artemis-animation.mjs'
// 适配器：Artemis 引擎的剧情脚本（.ast = Lua 表，astver = 2.0；由 containers.mjs 从 pf8 档案里解密、原样展开成文本）→ 规范场景（gal-scene/1）。
// id = artemis::ast：引擎家族 artemis 的脚本适配器，家族里所有游戏（game.id = artemis::<游戏>）共用；游戏之间的差别只在 config（adapterOptions['artemis::ast'] + containers 规则）。
//
// 依据：采集的真实游戏（g13，83 个剧本）。脚本结构：
//   astver / astname / ast = { block_00000 = { {命令…}, text = { vo = { {"vo", file, ch} }, ja = { { name = {说话人…}, "一行文字", {"rt2"}, … } } }, select = { ja = { 选项文字… } }, linknext, linkback }, …, label = { top = { block } } }
//   命令 = { "名字", 键 = 值 … }；{"text"} 标记「这里显示文字」；{"rt2"} = 一行结束
// 映射（全部可以用 adapterOptions['artemis::ast'] 改，见 DEFAULT_OPTIONS）：
//   text.ja[…] → speaker（name 的最后一项，没有 = 旁白）+ text（rt2 之间换行）；text.vo → voice（sound/vo/<ch>/ 或 sound/vobin/<ch>/ 下按文件名找）
//   bg（file + path）→ bg：path 的 ":bg/" → image/bg/、":ev/<组>/" → image/ev/<组>/ …；black / white 找不到文件时 = 纯色
//   fg（mode = 2，ch / file / face / x）→ stand；mode = -2 → standOff
//   bgm（file | stop）→ bgm / bgmStop；se（file）→ se；ex（func = wait）→ wait
//   select（每个 {"select", file} = 一个选项跳去的脚本，文字在 block.select.ja）→ choice + 带 when 的 goto
//   excall（file）：整个脚本最后一个 block 里的 = scene.next（接着播）；别的只记 stats.links
// 推断（没有对照画面，都可以用 options 改）：
//   · 立绘：游戏本身用 E-mote（image/fg/*.psb，30~67MB 一个，浏览器放不了），这里改用 image/fg/_blog/<file>/<face>.png（和脚本里 file / face 一一对上，样本里 3209 次使用全部有对应的 png）当立绘；真实图（v1.6 采集）是 576×324、透明背景的 16:9 半身像（角色大约在画框中间偏左、表情已经画好），所以按铺满 1920 宽的设计画面放大（zoom 1920 / 576）、底边对齐；位置（x）没有游戏截图对照
//   · fg 的 x（±280 / ±150 …）按「相对画面中心的偏移（1280 舞台像素，×1.5 换成设计坐标）」处理（没有对照）；mx / size / lv / id / always（动作）不用；mode = 1 / -1 的含义不明，忽略
//   · bg 带 id（>= 1）= 叠在主背景上的图层（cinema 黑边 / 白闪 / sd 小人）→ overlay（槽 bg<id>）；bg 不带 id（主背景）会删掉所有立绘和图层（face=1 除外）；fg mode = -1 删这个角色；cgdel（id = -1 全部 / id = N）去图层——依据 system/image/image_bg.lua 的 image_view / cgdel_main
//   · extrans / quake / flash / fgf / fgact / scene / evset 等记进 stats.ignored，不渲染
import { createIndexResolver } from '../resolve.mjs'
import { createOptionsReader, safeRegex } from './options-merge.mjs'

export const ADAPTER_ID = 'artemis::ast'
export const DEFAULT_OPTIONS = {
  resDir: 'arc/res',
  scriptDir:'arc/script',
  stage: [1280, 720],
  language: 'ja',
  variables: {},
  colorImages: [{ match: '^black$', color: [0, 0, 0] }, { match: '^white$', color: [255, 255, 255] }],
  speaker: { strip: [] },
  imageDirs: { bg: 'image/bg', ev: 'image/ev', sd: 'image/sd', sys: 'image/sys' },   // path 前缀 ":xx/…" → 目录
  imageExts: ['png', 'jpg', 'jpeg', 'webp'],
  videoExts: ['mp4', 'webm', 'ogv'],   // bg 找不到图时按同名找视频（ev_*_m01_* 是 Theora 的 .ogv 动态事件图）→ movie（循环）。mp4 在前：Chrome 系浏览器不再支持 Theora，containers.video 把 .ogv 转成 .mp4（虚拟路径），没转才用 .ogv
  audioExts: ['ogg', 'flac', 'wav', 'mp3'],
  bgmDir: 'sound/bgm',
  seDir: 'sound/se',
  voiceDirs: ['sound/vo', 'sound/vobin'],
  stand: { enabled: true, dir: 'image/fg/_blog', ext: 'png', align: 'center', useX: true, zoom: 3.3333, xScale: 1.5 },   // _blog 图 576×324（16:9 的半身像画框）：放大到铺满 1920 宽的设计画面（1920 / 576）；脚本里的 x 是 1280 舞台的像素，×1.5 换成设计坐标
  emote: { enabled: true, dir: 'image/fg', ext: 'emote.psb', xScale: 1.5, view: 'bust', zoom: 0.72, top: 0.04 },   // E-mote 立绘（FreeMote WebGL SDK 在浏览器里播）：模型 = containers 转好的 image/fg/<file>.emote.psb；播放器「更多」里的 E-mote 开关关了就用上面的静态立绘。view: bust（半身，按 zoom 缩放、头顶留 top 比例）| full（整身塞进舞台）；zoom = 每个单位多少设计像素（半身框；psb 一个单位 ≈ 1 像素的图集像素）；x 用 xScale 换成设计像素
  cgDirs: ['ev'],   // bg 的 path 是 ":<这些>/…"（:ev/ev_com_h05/）= 事件图（CG）：bg 指令带 cg: true，兜底封面当 CG 优先挑
  layers: { enabled: true, maxFade: 5 },   // bg 带 id（>= 1）= 叠在主背景上的图层（cinema 黑边 / 白闪 / sd 小人 / reco …），不是换背景；图都是 1280×720 的整幅画布（真实样本核对：cinema01 / reco / sd 都是 1280×720 带透明），按舞台 stage 原样叠；cgdel 去掉
  wait: { enabled: true, max: 10 },
  nativePortraitAnimation:{enabled:true,interval:3,frameSeconds:.035},
  nativePortraitParts: ['file','face','hoho','ex01','ex02','ex03','ex04','eye','mouth','brow','tear'],
  extraDirs: [],
}
const readOptions = createOptionsReader(DEFAULT_OPTIONS)

const HEAD = /^\s*astver\s*=/
export const sniff = (text) => /^\s*\{\s*"format"\s*:\s*"imel-scene\/1"/.test(String(text||'')) || HEAD.test(String(text || '').replace(/^﻿/, '').slice(0, 256))
export const explainSniff = () => '开头不是 astver = …（这个适配器吃 containers 从 pf8 里解密出来的 Artemis .ast 脚本）'

export const contextFiles = (options) => options?._imel ? [imelContextFile(options)] : []
export const contextDirs = (options) => { const opt = readOptions(options); return [opt.resDir, opt.scriptDir, ...opt.extraDirs].map((dir) => String(dir).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean) }
export const contextTextFilter = (options) => rel => !options?._imel && ( Boolean((options?._nativeArtemis || options?._reaani2) && /(?:^|\/)system\/table\/list_windows\.(?:tbl|native\.json)$/i.test(rel)) || /\.png\.pos\.json$|\.(?:ast|ipt)$/i.test(rel))
export const contextWalkLimit = 800000
export const contextSampleLimit = 20000

export function prepare({ options, files, texts, toResourcePath, resourceResolve, truncated }) {
  if(options?._imel)return prepareImel({options,texts})
  const opt = readOptions(options)
  const toRes = toResourcePath || ((rel) => rel)
  const resources = new Set()
  for (const rel of files || []) resources.add(toRes(rel))
  const resolver = createIndexResolver({ index: resources, cfg: { ...(resourceResolve || {}), caseInsensitive: true } })
  const pngInfo = new Map(), imageRecipes = new Map()
  for (const [rel, text] of Object.entries(texts || {})) {
    if (/\.png\.pos\.json$/i.test(rel)) {
      try { pngInfo.set(toRes(rel).replace(/\.pos\.json$/i, '').toLowerCase(), JSON.parse(text)) } catch {}
    } else if (/\.ipt$/i.test(rel)) {
      // IPT is declarative Lua data. Never execute the game's Lua code.
      try { imageRecipes.set(toRes(rel).toLowerCase(), readImageRecipe(text)) }
      catch (error) { imageRecipes.set(toRes(rel).toLowerCase(), { error: error.message, unsupported: error.code === 'ARTEMIS_IPT_MODE' }) }
    }
  }
  const wrappers=[],stories=[];for(const[rel,text]of Object.entries(texts||{})){if(!/\.ast$/i.test(rel))continue;if(/\bselback\b/.test(text)){try{const ast=parseLua(text).get('ast');for(const b of ast?.map?.values()||[]){if(!(b instanceof LuaTable))continue;const back=b.list.find(c=>c instanceof LuaTable&&c.list[0]==='selback'&&c.get('file')==='scene'),call=b.list.find(c=>c instanceof LuaTable&&c.list[0]==='excall');if(back&&call){const stem=String(call.get('file')||''),target=(files||[]).find(f=>f.replace(/\\/g,'/').split('/').at(-1)===stem+'.ast');if(target)wrappers.push({id:target+'::'+(call.get('label')||'top'),title:stem,script:target+'::'+(call.get('label')||'top')})}}}catch{}}else if(/(?:^|\n)text\s*=\s*\{/.test(text))stories.push({id:rel,title:rel.replace(/\\/g,'/').split('/').at(-1).replace(/\.ast$/i,''),script:rel})}
  let catalogTree=wrappers.length&&[...pngInfo.values()].some(v=>v.hasPosition)?{children:[{id:'special',title:'特殊场景',children:wrappers},{id:'story',title:'剧情',children:stories}]}:null
  const native = opt._nativeArtemis || opt._reaani2 ? artemisNativeMetadata(texts) : null
  if (native) catalogTree = artemisNativeCatalog(files || [], texts, native) || catalogTree
  return { catalogTree, native, layeredPortraits:[...pngInfo.values()].some(v=>v.hasPosition), pngInfo, imageRecipes, opts: opt, resources, resolver, hasIndex: Boolean(files?.length), truncated: Boolean(truncated) }
}

// Native system/image/image.lua prioritises IPT over a same-name PNG. A diff
// PNG is only a cropped patch; cut recipes split one canvas into several PNGs.
// Coordinates and canvas dimensions stay in the recipe's native pixel space.
export function readImageRecipe(text) {
  if (String(text).length > 65536) throw Error('IPT 超过 64KB')
  const value = parseLua(text).get('ipt'), base = value?.get?.('base')
  if (!(value instanceof LuaTable) || !(base instanceof LuaTable)) throw Error('IPT 缺少 base')
  const mode = value.get('mode')
  if (mode === 'anime_full') {
    const width = base.get('w'), height = base.get('h'), seconds = base.get('time') / 1000, frames = value.list.map(t => t?.list?.[0])
    if (![width, height].every(n => Number.isFinite(n) && n > 0 && n <= 32768) || !(seconds > 0 && seconds <= 120) || frames.length !== base.get('max') || !frames.length || frames.length > 256 || frames.some(n => typeof n !== 'string' || !n)) throw Error('IPT anime_full 帧定义无效')
    const x = base.get('x') || 0, y = base.get('y') || 0, scale = (base.get('zoom') ?? 100) / 100
    if (![x, y, scale].every(Number.isFinite) || scale <= 0) throw Error('IPT anime_full 坐标无效')
    return { mode, width, height, x, y, ax: base.get('ax') ?? width / 2, ay: base.get('ay') ?? height / 2, zoom: scale, frames, seconds, loop: (base.get('loop') ?? -1) !== 0 }
  }
  if (!['diff', 'cut'].includes(mode)) {
    const error = Error(`IPT 模式尚未支持: ${mode}`); error.code = 'ARTEMIS_IPT_MODE'; throw error
  }
  const coordinate = (table, key, fallback = 0) => {
    const n = table.get(key) ?? fallback
    if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > 32768) throw Error(`IPT ${key} 无效`)
    return n
  }
  const x = coordinate(base, 'x'), y = coordinate(base, 'y')
  const width = coordinate(base, 'w'), height = coordinate(base, 'h')
  if (width <= 0 || height <= 0 || !value.list.length || value.list.length > 256) throw Error('IPT 画布 / 图层数无效')
  const parts = []
  if (mode === 'diff') {
    if (typeof base.list[0] !== 'string' || !base.list[0]) throw Error('IPT 缺少底图')
    parts.push({ file: base.list[0], x: 0, y: 0 })
  }
  for (const item of value.list) {
    if (!(item instanceof LuaTable) || typeof item.get('file') !== 'string' || !item.get('file')) throw Error('IPT 图层无效')
    parts.push({ file: item.get('file'), x: coordinate(item, 'x'), y: coordinate(item, 'y') })
  }
  const zoom = coordinate(base, 'zoom', 100) / 100
  if (zoom <= 0) throw Error('IPT zoom 无效')
  return { mode, x, y, width, height, zoom, ax: coordinate(base, 'ax', width / 2), ay: coordinate(base, 'ay', height / 2), parts }
}

// ---------- Lua 表解析（只认 ast 用到的子集：表 / 字符串 / 数字 / true false nil / 标识符；注释） ----------
export { LuaTable, parseLua } from '../artemis-lua.mjs'

const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback)
const isTable = (v) => v instanceof LuaTable
const cmdName = (t) => (isTable(t) && typeof t.list[0] === 'string' ? t.list[0] : '')
const param = (t, key) => t.map.get(key)
const strParam = (t, key) => { const v = param(t, key); return typeof v === 'string' ? v : '' }

const compiledCache = new WeakMap()
function compiled(opt) {
  if (compiledCache.has(opt)) return compiledCache.get(opt)
  const out = {
    colors: opt.colorImages.map((r) => ({ re: safeRegex(r?.match, 'i'), color: Array.isArray(r?.color) ? r.color.slice(0, 3).map((x) => Math.max(0, Math.min(255, Number(x) || 0))) : [0, 0, 0] })).filter((r) => r.re),
    speakerStrip: (Array.isArray(opt.speaker.strip) ? opt.speaker.strip : []).map((s) => safeRegex(s)).filter(Boolean),
  }
  compiledCache.set(opt, out)
  return out
}

export function parse(text, ctx = null, meta = {}) {
  if(ctx?._imel)return parseImel(text,ctx,meta)
  const opt = ctx?.opts || readOptions(meta?.options)
  const rx = compiled(opt)
  let root
  try { root = parseLua(String(text || '').replace(/^﻿/, '')) } catch (error) { throw new Error(error.message || '不是有效的 Lua 表') }
  const ast = root.get('ast')
  if (!isTable(ast)) throw new Error('没有 ast 表')
  const hasIndex = Boolean(ctx?.hasIndex)
  const stats = { events: 0, messages: 0, choices: 0, voices: { referenced: 0, resolved: 0, unresolved: 0 }, bgm: { referenced: 0, resolved: 0, unresolved: 0 }, images: { referenced: 0, resolved: 0, unresolved: 0 }, stands: 0, raw: {}, ignored: {}, unresolved: {}, links: {}, blocks: { total: 0, walked: 0 } }
  const count = (bucket, key) => { stats[bucket][key] = (stats[bucket][key] || 0) + 1 }
  const nameOf = (file) => String(file || '').replace(/\\/g, '/').replace(/^.*\//, '')
  const find = (candidates, exts) => {
    if (!hasIndex) return ''
    for (const base of candidates) {
      if (!base) continue
      let hit = ctx.resolver.resolve(base)
      if (hit) return hit
      for (const ext of exts) { hit = ctx.resolver.resolve(`${base}.${ext}`); if (hit) return hit }
    }
    return ''
  }
  const findByName = (name, exts) => {
    const wanted = nameOf(name)
    if (!wanted || !hasIndex) return ''
    let hit = ctx.resolver.resolveByName(wanted)
    if (hit) return hit
    for (const ext of exts) { hit = ctx.resolver.resolveByName(`${wanted}.${ext}`); if (hit) return hit }
    return ''
  }
  const colorOf = (name) => rx.colors.find((r) => r.re.test(name))?.color || null

  const steps = []
  let commands = []
  let nextScript = ''
  const emit = (command) => commands.push(command)
  const endStep = () => { steps.push({ index: steps.length, commands }); commands = [] }
  if (ctx?.native || opt._reaani2) for (const [name, value] of Object.entries(opt.variables || {})) if (/^[fgs]\.[A-Za-z0-9_]+$/.test(name) && Number.isFinite(value)) emit({ op: 'set', var: name, value })
  function reaaniWarning(command, block) {
    const warning = { script: meta.rel || meta.stem || '', block: block.get('sourceBlock') ?? key, line: block.get('sourceLine') ?? null, command, step: steps.length }
    stats.warnings ??= []
    if (stats.warnings.length < 200) stats.warnings.push(warning)
    count('raw', command)
    emit({ op: 'raw', cmd: 'artemis:' + command, args: `${warning.script} block=${warning.block} line=${warning.line}` })
  }

  // ---- 画面状态：视觉变化在发台词那一刻提交 ----
  let bgState = null
  let stands = new Map()   // ch → { parts, x }
  let overlays = new Map()   // 槽（bg<id>）→ overlay 指令
  let shown = { bg: null, stand: null, overlays: new Map() }
  let dirty = false
  function commit() {
    if (!dirty) return
    dirty = false
    const sig = bgState ? JSON.stringify(bgState) : ''
    if (sig !== (shown.bg ?? '')) {
      if (bgState?.movie) emit({ op: 'movie', srcs: [bgState.movie], loop: true, ...(bgState.fade ? { fade: bgState.fade } : {}) })
      else {
        if (shown.movieOn) emit({ op: 'movieOff' })
        if (bgState) emit({ op: 'bg', ...bgState })
        else if (shown.bg) emit({ op: 'bgoff' })
      }
      shown.movieOn = Boolean(bgState?.movie)
      shown.bg = sig
    }
    const parts = []
    for (const [, stand] of [...stands].sort((a, b) => a[1].x - b[1].x)) for (const part of stand.parts) parts.push(part)
    const standSig = JSON.stringify(parts)
    if (standSig !== (shown.stand ?? '[]')) {
      if (parts.length) { emit({ op: 'stand', parts }); stats.stands += 1 } else emit({ op: 'standOff' })
      shown.stand = standSig
    }
    // Canvas additive blending needs the backdrop in the same surface. The DOM
    // background is otherwise outside the overlay canvas, leaving opaque black
    // video pixels over it. Native PNG layers can be composed together safely.
    let visibleOverlays = overlays
    if (ctx?.native && [...overlays.values()].some(spec => spec.blend === 'add')) {
      visibleOverlays = new Map([...overlays].map(([slot, spec]) => [slot, { ...spec, under: false }]))
      if (bgState?.src || bgState?.color) {
        const color = bgState.color ? '#' + bgState.color.map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('') : null
        visibleOverlays.set('native:composite-base', { op: 'overlay', slot: 'native:composite-base', stage: opt.stage, z: -1000, ...(bgState.src ? { src: bgState.src, fit: 'cover' } : { color }) })
      }
    }
    for (const slot of [...shown.overlays.keys()]) if (!visibleOverlays.has(slot)) { emit({ op: 'overlayOff', slot }); shown.overlays.delete(slot) }
    for (const [slot, spec] of visibleOverlays) {
      const sig = JSON.stringify(spec)
      if (shown.overlays.get(slot) === sig) continue
      emit(spec)
      shown.overlays.set(slot, sig)
    }
  }

  const imageRef = (found, name) => {
    stats.images.referenced += 1
    if (found) { stats.images.resolved += 1; return { src: found } }
    stats.images.unresolved += 1
    if (hasIndex) count('unresolved', `image:${name}`)
    return null
  }
  // path ":bg/" / ":ev/<组>/" → image/bg/ / image/ev/<组>/
  const imageDirOf = (p) => {
    const m = /^:([A-Za-z0-9_]+)\/(.*)$/.exec(String(p || ''))
    if (!m) return ''
    const base = (ctx?.native && m[1] === 'ani' ? 'image/anime' : opt.imageDirs[m[1]]) || `image/${m[1]}`
    return `${base}/${m[2]}`.replace(/\/+$/, '')
  }

  function clearImageRecipe(slot) {
    for (const key of overlays.keys()) if (key.startsWith(`${slot}:ipt:`)) { overlays.delete(key); dirty = true }
  }
  function imageRecipeWarning(file, reason) {
    count('raw', `image:${file}: ${reason}`)
    const warning = { script: meta.rel || meta.stem || '', block: key, command: 'ipt', step: steps.length, file, reason }
    stats.warnings ??= []
    if (stats.warnings.length < 200) stats.warnings.push(warning)
    emit({ op: 'raw', cmd: 'artemis:ipt', args: `${warning.script} ${key} ${file}: ${reason}` })
  }
  function imageRecipe(dir, file, slot, cmd) {
    const recipePath = dir ? find([`${dir}/${file}.ipt`], []) : findByName(`${file}.ipt`, [])
    if (!recipePath) return null
    const recipe = ctx?.imageRecipes?.get(recipePath.toLowerCase())
    if (!recipe || recipe.error) {
      imageRecipeWarning(file, recipe?.error || 'IPT 未读取（检查上下文抽样上限）')
      // Preserve the existing PNG/movie fallback for other native IPT modes,
      // while reporting their missing semantics rather than silently claiming support.
      return recipe?.unsupported ? null : { failed: true }
    }
    const folder = recipePath.slice(0, recipePath.lastIndexOf('/') + 1)
    if (recipe.mode === 'anime_full') {
      const frames = recipe.frames.map(name => name === 'none' ? { seconds: recipe.seconds, placement: { alpha: 0 } } : { src: find([folder + name], opt.imageExts), seconds: recipe.seconds })
      if (frames.some((frame, i) => recipe.frames[i] !== 'none' && !frame.src)) { imageRecipeWarning(file, 'IPT 动画帧缺失'); return { failed: true } }
      const src = frames.find(frame => frame.src)?.src
      if (!src) return { failed: true }
      const scale = recipe.zoom
      overlays.set(`${slot}:ipt:0`, { op: 'overlay', slot: `${slot}:ipt:0`, src, stage: opt.stage, anchor: [0, 0], x: recipe.x + recipe.ax * (1 - scale) - opt.stage[0] / 2, y: recipe.y + recipe.ay * (1 - scale) - opt.stage[1] / 2, scaleX: scale, scaleY: scale, z: num(param(cmd, 'lv'), 5), animation: { key: `${slot}:${file}:${steps.length}`, loop: recipe.loop, frames } })
      dirty = true
      return { base: src, cg: false }
    }
    const parts = recipe.parts.map(p => ({ ...p, src: find([folder + p.file], opt.imageExts) }))
    if (parts.some(p => !p.src)) {
      for (const part of parts) if (!part.src) imageRef('', part.file)
      imageRecipeWarning(file, 'IPT 底图 / 差分资源缺失')
      return { failed: true }
    }
    // Normal recipes declare the screen-sized canvas. Oversized CGs declare
    // symmetric negative padding (e.g. 2560/-320 -> a 1920-wide viewport).
    const stage = [recipe.width + 2 * Math.min(0, recipe.x), recipe.height + 2 * Math.min(0, recipe.y)]
    if (stage.some(n => n <= 0)) { imageRecipeWarning(file, 'IPT 视口无效'); return { failed: true } }
    const kind = opt.cgDirs.includes(/^:([A-Za-z0-9_]+)\//.exec(strParam(cmd, 'path'))?.[1] || '') ? 'still' : 'background'
    const alpha = param(cmd, 'alpha') ?? param(cmd, 'a')
    for (const [i, part] of parts.entries()) {
      imageRef(part.src, part.file)
      const key = `${slot}:ipt:${i}`, scale = recipe.zoom
      overlays.set(key, {
        op: 'overlay', slot: key, src: part.src, kind, cg: kind === 'still',
        under: slot === 'bg0', fit: 'none', stage, anchor: [0, 0],
        x: recipe.x + recipe.ax * (1 - scale) + part.x * scale - stage[0] / 2,
        y: recipe.y + recipe.ay * (1 - scale) + part.y * scale - stage[1] / 2,
        scaleX: scale, scaleY: scale, z: num(param(cmd, 'lv'), 5) + i / 1000,
        ...(alpha === undefined ? {} : { alpha: Math.max(0, Math.min(1, num(alpha, 255) / 255)) }),
      })
    }
    dirty = true
    return { base: parts[0].src, cg: kind === 'still' }
  }

  // 引擎（system/image/image_bg.lua image_view）：bg 不带 id（= 0）是主背景——换它会把所有立绘删掉（fgdelall）并重置所有图层（reset_bg），除非 face=1；
  // 带 id（>= 1）是叠在上面的图层（no = id + 1 > 1），不动立绘，由 cgdel（id = -1 全部 / id = N 一个）去掉
  function onLayerBg(cmd, id, file) {
    if (!opt.layers.enabled) { count('ignored', 'bg:layer'); return }
    clearImageRecipe(`bg${id}`)
    const dir = imageDirOf(strParam(cmd, 'path'))
    const recipe = imageRecipe(dir, file, `bg${id}`, cmd)
    if (recipe) { overlays.delete(`bg${id}`); dirty = true; return }
    const video = num(param(cmd, 'movie')) === 1 || ctx?.native ? find([dir ? `${dir}/${file}` : ''], opt.videoExts) || findByName(file, opt.videoExts) : ''
    const hit = video || find([dir ? `${dir}/${file}` : ''], opt.imageExts) || findByName(file, opt.imageExts)
    const img = imageRef(hit, file)
    if (!img) return
    const alpha = param(cmd, 'alpha') ?? param(cmd, 'a')
    const slot = `bg${id}`
    const spec = { op: 'overlay', slot, src: img.src, fit: 'none', stage: opt.stage, z: num(param(cmd, 'lv'), 5), ...(video ? { video: true, loop: num(param(cmd, 'loop'), 1) !== 0 } : {}), ...(strParam(cmd, 'style') === 'add' ? { blend: 'add' } : {}) }
    if (alpha !== undefined) spec.alpha = Math.max(0, Math.min(1, num(alpha, 255) / 255))
    const time = num(param(cmd, 'time'), 0)
    if (!overlays.has(slot) && time > 2) spec.fade = Math.min(opt.layers.maxFade, time / 1000)
    overlays.set(slot, spec)
    dirty = true
  }
  function onCgdel(cmd) {
    const id = num(param(cmd, 'id'), -1)
    if (id === -1) {
      // cgdel(all) removes secondary CG layers, never the main background.
      for (const slot of overlays.keys()) if (!slot.startsWith('bg0:ipt:')) { overlays.delete(slot); dirty = true }
      return
    }
    clearImageRecipe(`bg${id}`)
    if (overlays.delete(`bg${id}`)) dirty = true
  }
  function onBg(cmd) {
    const file = strParam(cmd, 'file')
    if (!file) return
    const layerId = num(param(cmd, 'id'), 0)
    if (layerId >= 1) { onLayerBg(cmd, layerId, file); return }
    clearImageRecipe('bg0')
    if (num(param(cmd, 'face'), 0) !== 1) { if (stands.size || overlays.size) dirty = true; stands = new Map(); overlays = new Map() }
    const dir = imageDirOf(strParam(cmd, 'path'))
    const recipe = imageRecipe(dir, file, 'bg0', cmd)
    if (recipe) { bgState = recipe.failed ? null : { src: recipe.base, ...(recipe.cg ? { cg: true } : {}) }; dirty = true; return }
    const hit = find([dir ? `${dir}/${file}` : ''], opt.imageExts) || findByName(file, opt.imageExts)
    if (hit) { bgState = imageRef(hit, file); if (bgState && opt.cgDirs.includes(/^:([A-Za-z0-9_]+)\//.exec(strParam(cmd, 'path'))?.[1] || '')) bgState = { ...bgState, cg: true } }
    else if (find([dir ? `${dir}/${file}` : ''], opt.videoExts) || findByName(file, opt.videoExts)) {
      const video = find([dir ? `${dir}/${file}` : ''], opt.videoExts) || findByName(file, opt.videoExts)
      stats.images.referenced += 1; stats.images.resolved += 1; stats.videos = (stats.videos || 0) + 1
      const ms = num(param(cmd, 'time'), 0)
      bgState = { movie: video, ...(ms > 2 ? { fade: Math.min(5, ms / 1000) } : {}) }   // time = 换视频的交叉淡入（ms）
    } else {
      const solid = colorOf(file)
      if (solid) bgState = { color: solid }
      else bgState = imageRef('', file)
    }
    dirty = true
  }
  function clearNativeFg(ch) { for(const slot of overlays.keys())if(slot.startsWith('fg:')&&(!ch||slot.startsWith(`fg:${ch}:`))) {overlays.delete(slot);dirty=true} }
  function onNativeFg(cmd) {
    const ch=strParam(cmd,'ch')||strParam(cmd,'file'),dir=imageDirOf(strParam(cmd,'path')),head=strParam(cmd,'head')
    clearNativeFg(ch)
    const parts=opt.nativePortraitParts;let rendered=0
    for(const [i,key]of parts.entries()){
      const value=strParam(cmd,key);if(!value)continue
      const hit=find([`${dir}/${value}`,`${dir}/${head}${value}`],opt.imageExts),img=imageRef(hit,value)
      if(!img)continue
      const info=ctx?.pngInfo?.get(hit.toLowerCase());if(!info?.hasPosition){count('raw',`fg:missing-png-origin:${value}`);continue}
      const slot=`fg:${ch}:${key}`,scale=num(param(cmd,'zoom'),100)/100
      const crop=info.animation?[0,0,info.animation.width,info.animation.height]:null
      let animation=null;if(info.animation&&opt.nativePortraitAnimation.enabled){try{animation=artemisStripAnimation(info,img.src,{...opt.nativePortraitAnimation,key:'artemis:'+ch+':'+key+':'+steps.length})}catch(error){count('raw','fg:'+error.message)}}
      overlays.set(slot,{op:'overlay',slot,src:img.src,fit:'none',stage:opt.stage,kind:'stand',anchor:[0,0],x:info.x+num(param(cmd,'x'))-opt.stage[0]/2,y:info.y+num(param(cmd,'y'))-opt.stage[1]/2,z:num(param(cmd,'lv'),4)*10+i,scaleX:scale,scaleY:scale,...(crop?{crop}:{}),...(animation?{animation}:{})});rendered++
    }
    if(rendered)stats.stands++;dirty=true
  }
  function onFg(cmd) {
    const native=Boolean(strParam(cmd,'path').startsWith(':fg/')&&(num(param(cmd,'mode'))===3||ctx?.layeredPortraits));const mode = num(param(cmd, 'mode'), native?3:0)
    if(native&&opt.stand.enabled){const ch=strParam(cmd,'ch');if(mode===-2){clearNativeFg();return}if(mode===-1||mode===1){clearNativeFg(ch);return}if(mode>=2){onNativeFg(cmd);return}}
    if (mode === -2) { if (stands.size) { stands = new Map(); dirty = true } return }
    if (mode === -1) { if (stands.delete(strParam(cmd, 'ch') || strParam(cmd, 'file'))) dirty = true; return }   // 删这个角色的立绘（mx / time 的滑出动画不做）
    if (mode !== 2 || !opt.stand.enabled) { count('ignored', `fg:mode=${mode}`); return }
    const ch = strParam(cmd, 'ch') || strParam(cmd, 'file')
    const file = strParam(cmd, 'file')
    const face = strParam(cmd, 'face')
    if (!file || !face) { count('ignored', 'fg:nofile'); return }
    const src = find([`${opt.stand.dir}/${file}/${face}.${opt.stand.ext}`], [])
    const img = imageRef(src, `${file}/${face}`)
    if (!img) return
    const x = opt.stand.useX && Number.isFinite(Number(param(cmd, 'x'))) ? num(param(cmd, 'x')) : 0
    const shiftX = Math.round(x * opt.stand.xScale)
    let emote = null
    if (opt.emote.enabled) {
      const psb = find([`${opt.emote.dir}/${file}.${opt.emote.ext}`], [])
      stats.emote = stats.emote || { referenced: 0, resolved: 0 }
      stats.emote.referenced += 1
      if (psb) {
        stats.emote.resolved += 1
        const always = strParam(cmd, 'always')
        emote = { slot: ch, src: psb, main: always, diff: face, x: Math.round(x * opt.emote.xScale), view: opt.emote.view, zoom: opt.emote.zoom, top: opt.emote.top }
      }
    }
    stands.set(ch, { parts: [{ src: img.src, align: opt.stand.align, ...(opt.stand.zoom && opt.stand.zoom !== 1 ? { zoom: opt.stand.zoom } : {}), ...(shiftX ? { shiftX } : {}), ...(emote ? { emote } : {}) }], x })
    dirty = true
  }
  function onSound(name, cmd) {
    if (name === 'bgm') {
      if (num(param(cmd, 'unlock')) === 1) { count('ignored', 'bgm:unlock'); return }
      const file = strParam(cmd, 'file')
      if (file) {
        stats.bgm.referenced += 1
        const nativeFile = ctx?.native?.bgm?.[file]?.file || file
        const hit = find([`${opt.bgmDir}/${nativeFile}`], opt.audioExts) || findByName(nativeFile, opt.audioExts)
        if (hit) {
          stats.bgm.resolved += 1
          const row = ctx?.native?.bgm?.[file]
          const body = row?.timing?.loopMilliseconds > 0 && /_a$/i.test(nativeFile) ? nativeFile.replace(/_a$/i, '_b') : ''
          const loopSrc = body ? find([`${opt.bgmDir}/${body}`], opt.audioExts) || findByName(body, opt.audioExts) : ''
          emit({ op: 'bgm', src: hit, ...(loopSrc ? { loopSrc } : {}) })
        } else { stats.bgm.unresolved += 1; if (hasIndex) count('unresolved', `bgm:${file}`) }
      } else if (num(param(cmd, 'stop')) === 1) emit({ op: 'bgmStop', fade: Math.min(10, num(param(cmd, 'time')) / 1000) })
    } else {
      const file = strParam(cmd, 'file')
      if (!file) { count('ignored', 'se:stop'); return }
      const hit = find([`${opt.seDir}/${file}`], opt.audioExts) || findByName(file, opt.audioExts)
      if (hit) emit({ op: 'se', src: hit }); else if (hasIndex) count('unresolved', `se:${file}`)
    }
  }
  function voiceOf(vo) {
    const file = strParam(vo, 'file')
    const ch = strParam(vo, 'ch')
    if (!file) return
    stats.voices.referenced += 1
    const hit = find(opt.voiceDirs.map((d) => `${d}/${ch}/${file}`), opt.audioExts) || findByName(file, opt.audioExts)
    if (hit) { stats.voices.resolved += 1; emit({ op: 'voice', src: hit }) } else { stats.voices.unresolved += 1; if (hasIndex) count('unresolved', `voice:${file}`) }
  }

  const lineOf = (entry) => {
    const parts = []
    let line = ''
    for (const item of entry.list) {
      if (typeof item === 'string') line += item
      else if (isTable(item) && cmdName(item) === 'rt2') { parts.push(line); line = '' }
    }
    if (line) parts.push(line)
    return parts.join('\n')
  }
  function onText(block) {
    const textTable = block.get('text')
    if (!isTable(textTable)) return false
    const ja = textTable.get(opt.language) || textTable.get('ja')
    const vos = textTable.get('vo')
    const entries = isTable(ja) ? ja.list.filter(isTable) : []
    if (!entries.length) return false
    commit()
    entries.forEach((entry, k) => {
      const vo = isTable(vos) ? vos.list.filter(isTable)[k] : null
      if (vo && cmdName(vo) === 'vo') voiceOf(vo)
      const nameTable = entry.get('name')
      let who = isTable(nameTable) ? String(nameTable.list.filter((v) => typeof v === 'string').at(-1) || '') : ''
      for (const re of rx.speakerStrip) who = who.replace(re, '')
      emit({ op: 'speaker', segments: who ? [{ text: who }] : [] })
      const body = lineOf(entry)
      emit({ op: 'text', segments: body ? [{ text: body }] : [] })
      stats.messages += 1
      endStep()
    })
    return true
  }
  function onSelect(block, selects) {
    const options = block.get('select')?.get?.(opt.language) || block.get('select')?.get?.('ja')
    const texts = isTable(options) ? options.list.filter((v) => typeof v === 'string') : []
    const targets = selects.map((c) => {
      const file = strParam(c, 'file'), label = strParam(c, 'label')
      return ctx?.native && (file || label) ? (file || meta.stem || nameOf(meta.rel).replace(/\.ast$/i, '')) + (label ? `::${label}` : '') : file
    }).filter(Boolean)
    if (!texts.length) { count('ignored', 'select:notext'); return }
    commit()
    stats.choices += 1
    const prev = !commands.length && steps.length ? steps[steps.length - 1] : null
    const host = prev && prev.commands.some((c) => c.op === 'text' && c.segments.length) && !prev.commands.some((c) => c.op === 'choice') ? prev : null
    const stepIndex = host ? host.index : steps.length
    const variable = `sel${stepIndex}`
    const into = host ? host.commands : commands
    into.push({ op: 'choice', id: `${stepIndex}:${into.length}`, var: variable, options: texts.map((t, n) => ({ value: n + 1, segments: [{ text: t }] })) })
    if (!host) { into.push({ op: 'text', segments: [] }); endStep() }
    targets.forEach((script, n) => {
      count('links', `select:${script}`)
      if (n < texts.length) {
        const when = [{ var: variable, op: '==', value: n + 1 }]
        if (opt._reaani2 && strParam(selects[n], 'reaaniExp')) emit({ ...reaani2Assignment(strParam(selects[n], 'reaaniExp')), when })
        emit({ op: 'goto', script, when })
      }
    })
    if (commands.length) { emit({ op: 'text', segments: [] }); endStep() }
  }

  // ---- 走 block 链：从 label.top.block 起沿 linknext ----
  const blocks = new Map()
  for (const [key, value] of ast.map) if (key !== 'label' && isTable(value)) blocks.set(key, value)
  stats.blocks.total = blocks.size
  const labels = ast.get('label')
  const top = isTable(labels) && isTable(labels.get(meta.scene||'top')) ? labels.get(meta.scene||'top').get('block') : null
  let key = typeof top === 'string' && blocks.has(top) ? top : [...blocks.keys()][0]
  if(meta.scene&&!top)throw Error('Artemis 场景标签不存在：'+meta.scene)
  const seen = new Set()
  while (key && blocks.has(key) && !seen.has(key)) {
    seen.add(key)
    stats.blocks.walked += 1
    const block = blocks.get(key)
    const selects = []
    let textDone = false
    let lastExcall = ''
    let localJump = ''
    let replayEnded = false
    for (const item of block.list) {
      const name = cmdName(item)
      if (!name) continue
      stats.events += 1
      if (name === 'text') { if (!textDone) { textDone = true; if (selects.length) { onSelect(block, selects); selects.length = 0 } else onText(block) } }
      else if (name === 'rt2') continue
      else if (name === 'bg') {
        onBg(item)
        if (opt._reaani2 && ['x2', 'y2', 'speed', 'zoom'].some(field => param(item, field) !== undefined)) reaaniWarning('bg-camera', block)
      }
      else if (name === 'fg') {
        onFg(item)
        if (opt._reaani2 && num(param(item, 'mode')) === 1 && strParam(item, 'face')) reaaniWarning('message-face', block)
      }
      else if (name === 'cgdel') onCgdel(item)
      else if (ctx?.native && name === 'extrans') {
        const fade = Math.max(0, Math.min(opt.layers.maxFade, num(param(item, 'time'), 200) / 1000))
        if (dirty) {
          if (bgState) bgState = { ...bgState, fade }
          for (const [slot, spec] of overlays) if (JSON.stringify(spec) !== shown.overlays.get(slot)) overlays.set(slot, { ...spec, crossfade: true, fade })
        }
        if (strParam(item, 'rule')) reaaniWarning('extrans:wipe-as-fade:' + strParam(item, 'rule'), block)
      }
      else if (name === 'bgm' || name === 'se') onSound(name, item)
      else if ((opt._reaani2 || ctx?.native) && name === 'eval') emit(reaani2Assignment(strParam(item, 'exp')))
      else if (opt._reaani2 && name === 'reaani2:goto') emit({ op: 'goto', script: strParam(item, 'file'), when: reaani2Condition(strParam(item, 'condition')) })
      else if ((opt._reaani2 || ctx?.native) && name === 'vostop') emit({ op: 'voiceStop' })
      else if ((opt._reaani2 || ctx?.native) && name === 'sceneend') { if (meta.scene === 'scene') { replayEnded = true; break } }
      else if ((opt._reaani2 || ctx?.native) && name === 'lvo') {
        const slot = strParam(item, 'ch') || 'artemis'
        if (num(param(item, 'stop')) === 1) emit({ op: 'bgvoiceOff', slot })
        else {
          const file = strParam(item, 'file'), src = findByName(file, opt.audioExts)
          if (src) emit({ op: 'bgvoice', slot, src, volume: 1 })
          else if (file) count('unresolved', 'bgvoice:' + file)
        }
      }
      else if (name === 'ex') { if (strParam(item, 'func') === 'wait') { if (opt.wait.enabled) { const seconds = Math.min(opt.wait.max, num(param(item, 'time')) / 1000); if (seconds > 0) emit({ op: 'wait', seconds }) } } else count('ignored', `ex:${strParam(item, 'func')}`) }
      else if (name === 'select') selects.push(item)
      else if (name === 'excall') {
        const file = strParam(item, 'file'), label = strParam(item, 'label'), condition = strParam(item, 'cond')
        if (ctx?.native && num(param(item, 'call')) === 1) reaaniWarning('excall:call', block)
        else if (ctx?.native && condition) emit({ op: 'goto', script: (file || meta.stem || nameOf(meta.rel).replace(/\.ast$/i, '')) + (label ? `::${label}` : ''), when: reaani2Condition(condition) })
        else if (ctx?.native && !file && label) {
          localJump = labels?.get?.(label)?.get?.('block')
          if (!blocks.has(localJump)) throw Error('Artemis 跳转标签不存在：' + label)
          break
        } else if (file) { lastExcall = file + (ctx?.native && label ? `::${label}` : ''); count('links', `excall:${lastExcall}`) }
      }
      else {count('ignored', name);if((ctx?.layeredPortraits||opt._reaani2)&&!['savetitle','msg','selback','bookmark','scene','evset'].includes(name)){stats.warnings??=[];if(stats.warnings.length<200)stats.warnings.push({script:meta.rel||meta.stem||'',block:block.get('sourceBlock')??key,line:block.get('sourceLine')??null,command:name,step:steps.length});emit({op:'raw',cmd:'artemis:'+name,args:(meta.rel||meta.stem||'')+' '+key})}}
    }
    if (replayEnded) break
    if (selects.length) onSelect(block, selects)
    if (!textDone && !localJump) onText(block)   // 没有 {"text"} 标记但有 text 表（保险）
    const next = localJump || block.get('linknext')
    if (lastExcall && !(typeof next === 'string' && blocks.has(next))) nextScript = lastExcall
    key = typeof next === 'string' ? next : ''
  }
  commit()
  if (commands.length || !steps.length) { emit({ op: 'text', segments: [] }); endStep() }
  stats.commands = steps.reduce((total, step) => total + step.commands.length, 0)
  return { steps, stats, ...(nextScript ? { next: { script: nextScript } } : {}) }
}

export const catalog=ctx=>ctx?.catalogTree
export const artemisAstAdapter = { catalog,sceneInPath:true,sceneThumbs:true, id: ADAPTER_ID, label: 'Artemis（.ast，经 containers 从 pf8 展开）', sniff, explainSniff, parse, contextFiles, contextDirs, contextTextFilter, contextWalkLimit, contextSampleLimit, prepare }
