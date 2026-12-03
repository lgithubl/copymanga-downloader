// 适配器：WillPlus AdvHD 引擎（ADVPlayerHD）的剧情脚本（.ws2，由 containers.mjs 从 .arc 里读出来、解成 JSON 文本）→ 规范场景（gal-scene/1）。
// id = advhd::ws2：引擎家族 advhd 的脚本适配器，家族里所有游戏（game.id = advhd::<游戏>）共用；游戏之间的差别只在 config（adapterOptions['advhd::ws2'] + containers 规则），不写死游戏。
//
// 输入（advhd-ws2-decode.mjs 解出来的指令流）：{"format":"advhd-ws2/1","arc","name","size","truncated"?,"ins":[[偏移, 指令名, 参数[, 选项表]]…]}。
// 指令含义的依据：AdvHD.exe 本身——解释器主循环（FUN_14008ce80）按 opcode 查操作数类型表（PTR_DAT_1403ea420，解码器 advhd-ws2-decode.mjs 里的 OPCODE_LAYOUTS）读操作数，再调 LegacyGame+0x1bb0+opcode*8 的处理函数（161 个）；Condition / SetRegister / Unk65 / MoveBackground / Effect1 的语义是读这些处理函数的反编译得到的（见各 case 的注释）。游戏 Lua（LegacyGame.lua）给出标志 / 函数的含义；没读过的处理函数（立绘 / PNA 帧的选取等）仍按数据猜，见下面「推断」。
// 映射（全部可以用 adapterOptions['advhd::ws2'] 改，见 DEFAULT_OPTIONS）：
//   DisplayMessage(id, 'char', 文本)            → text（%K %P 等控制符去掉，{汉字:ふりがな} = ruby，\n = 换行）；SetDisplayName('%LC名字') → speaker（空 = 旁白）
//   SoundEffect(通道, 文件)                      → 通道名按 channels 规则：char* = voice，bgv* = bgvoice（循环背景人声），其余 = se；PlayMusic = bgm，StopMusic = bgmStop
//   SetBackground(图层, 文件)                    → 图层按 layers 规则分角色：bg / ev（事件图 = bg 的 over）/ st；EF_BLACK / EF_WHITE 这类纯色图 = bg.color（colorImages）
//   UsePnaPackage(图层, 包名) + DisplayCharacterImage(图层, 清掉别的, u8, 帧序号表) + MoveBackground(图层, …, x, y, …) → stand（按图层一个 slot）：包 = containers 展开的 <包名>.pna/{index.json,<帧 id>.png}，画 id 表里的帧
//   ClearLayer(图层 | *) 清图层；Unk65 = 一次「过渡」（引擎里叫 %Transition%：图层变更在这里生效，第 3 个操作数 = 过渡时长秒，最后一个 = 遮罩图文件名）；PlayMovie → movie（在索引里找同名视频）
//   ShowChoice → choice；跳到别的脚本的选项（jump 7）→ 带 when 的 goto 指令（script = 目标脚本名；服务端找得到那份脚本就补 node，播放器直接接着播，用户感觉不到换了文件）+ 一步文字提示（找不到时才显示）；NextFile → scene.next.script（看完这份接着播它）；选项的跳转是本脚本的偏移（jump 6）→ 每个选项一段带 when 的分支，汇合点之后不带 when；跳转是文件名（jump 7）→ 记进 stats.links（播放器没有「换脚本」，选项只是展示）
//   Jump / Jump2 跟随；Condition(类型, 变量, 值, p1, p2)：类型最高位 = 比较浮点寄存器（SetRegister 写的）否则比较布尔标志（SetFlag / 函数写的），成立 = 顺着往下，不成立 = p1（else 块）或 p2（结尾）；没有值的标志按 flags.values 默认，再没有按 flags.unknown（默认 = 真），寄存器没写过 = regs.values 默认 / 0；
//   ConditionalJump(a, b)：按 conditionalJump（默认取第二个目标 = 跳过动画）；FileEnd / NextFile = 结束（NextFile 的目标记进 stats.links）
//   ExecuteFunction(名字, 字符串, u16 标志号, byte) 按 functions 表：drop（不记）/ { setFlag: N }（函数把结果写进标志号，GetMsgSkip = 快进状态写 0）/ skip（不渲染，记 raw `ExecuteFunction:名字`、stats.skippedFunctions）；表里没有的名字 = default
//   不认识 / 没做的指令：ignoreOps 里的（布局 / 计时 / 内部状态）只计数（stats.ignored）；别的记 raw（stats.raw）——「立绘/特效等 N 条指令暂未渲染」和渲染诊断里能看到，哪个指令没做一目了然
// 推断（没读过对应的处理函数 / 没有样本，按数据猜的，都可以用 options 改）：
//   · 标志 127 = 相册 / 回放模式（LegacyGame.lua 的 openConfirm：GetFlag(127) 为真时标题确认框换成相册版），正常阅读 = 0；标志 999 = GetMsgSkip 写的「正在快进」，正常阅读 = 0——两个默认值有 Lua 依据
//   · MoveBackground 组 0 的 (x, y) = 图层的基准位置（引擎里是图层的 +0xc / +0x10；原点和锚点没读，这里按「图层左上角在 1280×720 舞台里的位置」摆）
//   · DisplayCharacterImage(图层, 清掉别的 u8, u8, 个数, ...帧序号)：处理函数（FUN_14006bd00）读过——图层必须是 PNA 图层，数组 = 要显示的帧的**序号**（PNA 里帧记录的顺序，FUN_140115930 的数组下标，不是记录里的 id 字段），第一个 u8 非 0 = 先把别的帧都藏起来；帧要不要画 / 每帧怎么摆（x, y, w, h）按 PNA 记录
//   · ConditionalJump(a, b) 取第二个目标：引擎的处理函数把当前位置压成一个返回点再跳到第二个目标，样本里它后面总是同一个立绘的几帧小动画，第二个目标正好跳过它们
//   · PNA 帧里「type 0 = 图片、1 / 2 = 组开始 / 结束」来自 UI 包样本，立绘包没有样本
import { createIndexResolver } from '../resolve.mjs'
import { createOptionsReader, safeRegex } from './options-merge.mjs'

export const ADAPTER_ID = 'advhd::ws2'
export const DEFAULT_OPTIONS = {
  resDir: 'arc/res',   // containers 展开后的资源目录（相对媒体目录）；要和 config.containers.dir + resourceRoots 对上
  stage: [1280, 720],
  layers: [{ match: '^ev', role: 'ev' }, { match: '^bg', role: 'bg' }, { match: '^st', role: 'st' }],
  colorImages: [{ match: '^EF_BLACK', color: [0, 0, 0] }, { match: '^EF_WHITE', color: [255, 255, 255] }],
  channels: [{ match: '^char', as: 'voice' }, { match: '^bgv', as: 'bgvoice', volume: 1 }, { match: '^se', as: 'se' }],
  channelDefault: 'se',
  speaker: { strip: ['^%[A-Za-z]{1,3}'] },
  text: { strip: ['%[A-Za-z]'], newline: '\\n' },
  fade: { max: 10 },
  flags: { values: { 127: 0, 999: 0 }, unknown: true },   // 布尔标志（位图）：values = 开局默认值（0 / 1）；没有默认值也没人写过的标志按 unknown
  regs: { values: {}, unknown: 0 },   // 浮点寄存器（SetRegister 写、Condition 的 128+ 类型读、特效的参数引用）：values = 开局默认值；没写过的 = unknown（0）
  conditionalJump: 'second',
  functions: { default: 'skip', GetMsgSkip: { setFlag: 0 }, ArcGraphicOpenTest: { setFlag: 0 }, openCgBrowser: 'drop', openGallery: 'drop', openGalleryTitle: 'drop', openNmsSaveLoad: 'drop', openNameInput: 'drop', SetStopSkip: 'drop', openSceneSelect: 'drop', openCharSelect: 'drop' },
  skipFiles: ['^LAYER_ORDER$'],
  ignoreOps: ['Unk05', 'Unk08', 'Unk0A', 'Unk0D', 'Unk0E', 'Unk13', 'Unk16', 'Unk17', 'Unk19', 'Unk1B', 'Unk1D', 'Unk3D', 'Unk3E', 'Unk64', 'Unk68', 'UnkFB', 'UnkFC', 'UnkFD', 'CharMessageStart', 'AddMessageToLog', 'InitKeyName', 'LayersList', 'SetFlag', 'SetVariable', 'VariableUnk', 'VariableUnk32', 'VariableUnk3', 'VariableUnk4', 'VariableUnk51', 'VariableUnk2', 'UnkBackground1', 'UnkBackground2', 'UnkBackground3', 'Unk42', 'Unk43', 'SoundUnk1', 'SoundUnk2', 'SoundEffectUnk30', 'MusicUnk1', 'SetMask', 'ShowGraphic', 'Effect2', 'PrepareBackgroundArea', 'UnkScreen', 'Unk67', 'Unk97', 'UnkAF', 'UnkB0', 'SetPnaFile', 'Unk75', 'Unk78', 'Unk7A', 'Unk7B', 'Unk84', 'Unk4A', 'OpenTitle'],
  movie: { exts: ['mp4', 'webm', 'm4v', 'mov', 'dat'] },   // PlayMovie ED_XX.DAT：同名文件（扩展名依次换成这些）在索引里找；.DAT 的实际封装没有样本（Media Foundation 能放的 mp4 / wmv？）
  timers: { wait: true, max: 10 },   // SetTimer(名, _, 秒) + StartTimer(名)：停这么多秒（wait 指令，点一下就跳过）
  // CG 画廊页（Rio.arc 的 CG_PAGE.ws2）：脚本里是一长串 Condition（页码 / 选中格）+ ExecuteFunction openCgBrowser(图) 的查表，不是剧情；有 minCalls 个以上这类调用就按「画廊」读：每个 CG 一步（图 + 名字），页码（pageFlags 里的变量的 Condition 值）当说话人
  gallery: { functions: ['openCgBrowser'], minCalls: 20, pageFlags: [105] },
  extraDirs: [],   // 除 resDir 外还要索引的目录（相对媒体目录），比如游戏目录里的 movie

  audioExts: ['ogg', 'flac', 'wav', 'mp3'],
  imageExts: ['png', 'jpg', 'jpeg'],
  maxReach: 20000,
}
const readOptions = createOptionsReader(DEFAULT_OPTIONS)

const HEAD = /^\s*\{\s*"format"\s*:\s*"advhd-ws2\/1"/
export const sniff = (text) => HEAD.test(String(text || '').replace(/^﻿/, '').slice(0, 512))
export const explainSniff = () => '开头不是 {"format":"advhd-ws2/1"…（这个适配器吃 containers 从 .arc 里解出来的 .ws2 指令流，不是原始二进制）'

// ---------- 上下文：资源索引 + PNA 帧索引 ----------
export const contextFiles = () => []
export const contextDirs = (options) => { const opt = readOptions(options); return [opt.resDir, ...opt.extraDirs].map((dir) => String(dir).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean) }
export const contextTextFilter = () => (rel) => /\.pna\/index\.json$/i.test(rel)
export const contextWalkLimit = 800000
export const contextSampleLimit = 20000

export function prepare({ options, files, texts, toResourcePath, resourceResolve, truncated }) {
  const opt = readOptions(options)
  const toRes = toResourcePath || ((rel) => rel)
  const resources = new Set()
  const pnas = new Map()   // 小写的包名（带 .pna）→ { dir（资源路径）, width, height, frames: Map(id → 帧) }
  for (const rel of files || []) {
    if (/\.pna\/index\.json$/i.test(rel)) continue
    resources.add(toRes(rel))
  }
  let pnaBad = 0
  for (const [rel, text] of Object.entries(texts || {})) {
    const m = /^(.*\/([^/]+\.pna))\/index\.json$/i.exec(rel)
    if (!m) continue
    try {
      const data = JSON.parse(text)
      const frames = new Map()
      for (const frame of Array.isArray(data.frames) ? data.frames : []) if (frame && Number.isInteger(frame.n)) frames.set(frame.n, frame)   // 所有帧都登记（带 kind：image / empty / group / unsupported），画的时候再分   // 键 = 帧序号（文件里的顺序），DisplayCharacterImage 的数组用的就是这个
      const entry = { dir: toRes(m[1]), width: Number(data.width) || 0, height: Number(data.height) || 0, frames }
      pnas.set(m[2].toLowerCase(), entry)
    } catch { pnaBad += 1 }   // 索引被截断 / 损坏：这个包当没有
  }
  const resolver = createIndexResolver({ index: resources, cfg: { ...(resourceResolve || {}), caseInsensitive: true } })
  return { opts: opt, resources, resolver, pnas, pnaBad, hasIndex: Boolean(files?.length), truncated: Boolean(truncated) }
}

// PNA 帧记录的第 7 个 u32（引擎里选图层种类 / 混合状态）→ 播放器的混合方式。引擎的混合状态表（FUN_1400054f0 建、FUN_1400b55f0 按图层种类选）：状态 2 = DEST_COLOR·(1-a) 即正片叠底、3 = 滤色、4 = 加色、5 = 减色（REV_SUBTRACT）；其它种类 = 普通 alpha 叠加
const BLEND_OF_MODE = { 3: 'multiply', 8: 'screen', 10: 'add', 21: 'subtract' }
// ---------- 小工具 ----------
const FILE_ENDS = new Set(['FileEnd', 'NextFile', 'OpenTitle'])
const regexes = (list) => (Array.isArray(list) ? list : []).map((source) => safeRegex(source)).filter(Boolean)
const compiledCache = new WeakMap()
function compiled(opt) {
  if (compiledCache.has(opt)) return compiledCache.get(opt)
  const out = {
    layers: opt.layers.map((r) => ({ re: safeRegex(r?.match), role: String(r?.role || '') })).filter((r) => r.re && r.role),
    colors: opt.colorImages.map((r) => ({ re: safeRegex(r?.match), color: Array.isArray(r?.color) ? r.color.slice(0, 3).map((n) => Math.max(0, Math.min(255, Number(n) || 0))) : [0, 0, 0] })).filter((r) => r.re),
    channels: opt.channels.map((r) => ({ re: safeRegex(r?.match), as: String(r?.as || 'se'), volume: Number.isFinite(Number(r?.volume)) ? Number(r.volume) : 1 })).filter((r) => r.re),
    speakerStrip: regexes(opt.speaker.strip),
    textStrip: regexes(opt.text.strip).map((re) => new RegExp(re.source, 'gi')),
    skipFiles: regexes(opt.skipFiles),
    ignore: new Set(opt.ignoreOps),
    functions: new Map(Object.entries(opt.functions)),
  }
  compiledCache.set(opt, out)
  return out
}
const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback)
const nameOf = (file) => String(file || '').replace(/\\/g, '/').replace(/^.*\//, '')
const stemOf = (file) => nameOf(file).replace(/\.[^.]+$/, '')

// 文本：{汉字:ふりがな} → ruby 片段；%K / %P 等控制符去掉；字面的 \n（反斜杠 + n）= 换行
function segmentsOf(raw, opt, rx) {
  let textValue = String(raw ?? '')
  if (opt.text.newline) textValue = textValue.split(opt.text.newline).join('\n')
  for (const re of rx.textStrip) textValue = textValue.replace(re, '')
  const segments = []
  const ruby = /\{([^{}:]+):([^{}]*)\}/g
  let last = 0
  for (let m = ruby.exec(textValue); m; m = ruby.exec(textValue)) {
    if (m.index > last) segments.push({ text: textValue.slice(last, m.index) })
    segments.push({ text: m[1], ruby: m[2] })
    last = m.index + m[0].length
  }
  if (last < textValue.length) segments.push({ text: textValue.slice(last) })
  return segments.filter((s) => s.text !== '')
}

// ---------- 解析 ----------
export function parse(text, ctx = null, meta = {}) {
  const opt = ctx?.opts || readOptions(meta?.options)
  const rx = compiled(opt)
  let data
  try { data = JSON.parse(String(text || '').replace(/^﻿/, '')) } catch { throw new Error('不是有效的 JSON') }
  if (!data || data.format !== 'advhd-ws2/1' || !Array.isArray(data.ins)) throw new Error('不是 advhd-ws2/1 指令流')
  const list = data.ins.map((row) => ({ at: row[0], name: row[1], args: Array.isArray(row[2]) ? row[2] : [], extra: row[3] }))
  const byAt = new Map(list.map((ins, i) => [ins.at, i]))
  let nextScript = ''   // NextFile 的目标脚本名（最后走到的那个）：scene.next，播放器看完这一份就接着播它
  const stats = { instructions: list.length, messages: 0, choices: 0, voices: { referenced: 0, resolved: 0, unresolved: 0 }, bgm: { referenced: 0, resolved: 0, unresolved: 0 }, images: { referenced: 0, resolved: 0, unresolved: 0 }, stands: 0, raw: {}, ignored: {}, unresolved: {}, skippedFunctions: {}, links: {}, unvisited: 0 }
  if (data.encoding) stats.encoding = data.encoding
  if (data.truncated) stats.truncated = String(data.truncated).slice(0, 200)
  const count = (bucket, key) => { stats[bucket][key] = (stats[bucket][key] || 0) + 1 }
  const hasIndex = Boolean(ctx?.hasIndex)
  stats.transitions = {}
  stats.effects = { pan: 0, standMove: 0 }
  stats.pnaFrames = {}
  stats.masks = {}

  // 资源：脚本里的名字（带扩展名）→ 索引里的路径；找不到按同名换扩展名再找
  const find = (name, exts) => {
    const wanted = nameOf(name)
    if (!wanted || !hasIndex) return ''
    let hit = ctx.resolver.resolveByName(wanted)
    if (hit) return hit
    const stem = stemOf(wanted)
    for (const ext of exts) { hit = ctx.resolver.resolveByName(`${stem}.${ext}`); if (hit) return hit }
    return ''
  }
  const pnaOf = (name) => (ctx?.pnas ? ctx.pnas.get(nameOf(name).toLowerCase()) || ctx.pnas.get(`${stemOf(name).toLowerCase()}.pna`) : null)


  // ---- CG 画廊页：按「画廊」读（见 DEFAULT_OPTIONS.gallery）----
  const galleryCalls = list.filter((ins) => ins.name === 'ExecuteFunction' && opt.gallery.functions.includes(String(ins.args[0])))
  if (opt.gallery.functions.length && (galleryCalls.length >= opt.gallery.minCalls || (data.gallery && galleryCalls.length))) {   // data.gallery：容器展开时按前缀拆出来的一组（config.containers.rules[].gallery），张数少也按画廊读
    const gSteps = []
    let page = null
    let lastPage = null
    for (const ins of list) {
      if (ins.name === 'Condition' && ins.args.length >= 5 && ins.args[0] === 130 && opt.gallery.pageFlags.includes(ins.args[1])) { page = ins.args[2]; continue }
      if (ins.name !== 'ExecuteFunction' || !opt.gallery.functions.includes(String(ins.args[0]))) continue
      const file = String(ins.args[1] || '')
      const parts = file.split('/').filter(Boolean)
      const srcs = parts.map((part) => find(part, opt.imageExts))
      stats.images.referenced += 1
      const commands = []
      if (srcs[0]) { stats.images.resolved += 1; commands.push({ op: 'bg', src: srcs[0], ...(srcs[1] ? { over: srcs[1] } : {}) }) }
      else { stats.images.unresolved += 1; if (hasIndex) count('unresolved', `image:${nameOf(parts[0] || file)}`) }
      if (page !== lastPage) { commands.push({ op: 'speaker', segments: page === null ? [] : [{ text: `ページ ${page}` }] }); lastPage = page }
      commands.push({ op: 'text', segments: [{ text: stemOf(parts[0] || file) }] })
      gSteps.push({ index: gSteps.length, commands })
    }
    stats.messages = gSteps.length
    stats.gallery = { calls: galleryCalls.length }
    stats.commands = gSteps.reduce((n, step) => n + step.commands.length, 0)
    return { steps: gSteps, stats }
  }

  // ---- 输出 ----
  const steps = []
  let commands = []
  let guard = []
  const emit = (command) => { commands.push(guard.length ? { ...command, when: guard } : command) }
  const endStep = () => { steps.push({ index: steps.length, commands }); commands = [] }

  // ---- 画面状态：图层表 + 「提交」时和已显示的比较，有变化才发指令 ----
  let layers = new Map()   // 图层名 → { kind: 'img'|'color'|'pna', src?, color?, pna?, ids?, x, y }
  let shown = { bg: null, stands: new Map() }
  let dirty = false
  let speaker = null
  let pendingName = ''
  let fadeSeconds = 0
  const roleOf = (layer) => rx.layers.find((r) => r.re.test(layer))?.role || ''

  function effectiveBg() {
    let bg = null
    let ev = null
    let color = null
    for (const [name, layer] of layers) {
      const role = roleOf(name)
      if (layer.kind === 'color') { if (role === 'st' || role === 'ev' || role === 'bg') color = { name, role, color: layer.color } }
      else if (layer.kind === 'img') { if (role === 'ev') ev = layer; else if (role === 'bg') bg = layer; else if (!bg) bg = layer }
    }
    if (color && (color.role === 'st' || !ev || color.role === 'ev')) return { color: color.color }
    if (ev && bg) return { src: bg.src, over: ev.src }
    const placed = (layer) => ({ src: layer.src, ...(layer.x || layer.y ? { pos: [layer.x, layer.y] } : {}) })   // 基准位置（MoveBackground 组 0）不是 (0, 0) 才带 pos：播放器按原尺寸摆（长背景图），否则走原来的铺满
    if (ev) return placed(ev)
    if (bg) return placed(bg)
    return color ? { color: color.color } : null
  }
  function standParts(layer) {
    const entry = pnaOf(layer.pna)
    if (!entry) return null
    const [stageW, stageH] = opt.stage
    const parts = []
    // 引擎按帧序号从大到小画（CPNA 图层的绘制循环是 for i = 帧数 - 1 … 0）：序号小的在上面，和脚本里列的顺序无关
    for (const id of [...new Set(layer.ids || [])].sort((a, b) => b - a)) {
      const frame = entry.frames.get(id)
      if (!frame) { if (hasIndex) count('unresolved', `pna-frame:${layer.pna}#${id}`); continue }
      // 有图的帧才画；别的帧不算「没查到」，但在 stats.pnaFrames 里按种类计数：empty = 没有图像数据（引擎里是个空图层）、group = 组开始 / 结束标记、unsupported = 有数据但不是 PNG（索引里记了开头 8 字节）
      if (frame.kind && frame.kind !== 'image') { stats.pnaFrames[frame.kind] = (stats.pnaFrames[frame.kind] || 0) + 1; if (frame.kind === 'unsupported' && hasIndex) count('unresolved', `pna-frame-format:${layer.pna}#${id}(${frame.magic || '?'})`); continue }
      if (typeof frame.file !== 'string') { if (hasIndex) count('unresolved', `pna-frame:${layer.pna}#${id}`); continue }
      const blend = BLEND_OF_MODE[frame.mode]   // 帧记录的第 7 个 u32 = 图层种类（引擎 FUN_140115930：3 → 种类 8 → 混合状态 2 = 正片叠底；8 → 0x11 → 3 = 滤色；10 → 0x12 → 4 = 加色；0x15 → 0x13 → 5 = 减色；别的 = 普通 alpha 叠加）
      const alpha = Number(frame.alpha ?? frame.scale)   // 记录里的 f64 = 这一帧的透明度（引擎里是图层 +0x48，画的时候乘进着色器的 g_Color.a）
      parts.push({ src: `${entry.dir}/${frame.file}`, x: Math.round(layer.x + frame.x + frame.w / 2 - stageW / 2), y: Math.round(layer.y + frame.y + frame.h / 2 - stageH / 2), ...(alpha > 0 && alpha < 0.98 ? { alpha: Math.round(alpha * 100) / 100 } : {}), ...(blend ? { blend } : {}) })
    }
    return parts
  }
  function commit() {
    if (!dirty) return
    dirty = false
    const fade = Math.min(opt.fade.max, Math.max(0, fadeSeconds))
    fadeSeconds = 0
    const bg = effectiveBg()
    const sig = bg ? JSON.stringify(bg) : ''
    if (sig !== (shown.bg ?? '')) {
      if (bg) emit({ op: 'bg', ...bg, ...(fade ? { fade } : {}) })
      else if (shown.bg) emit({ op: 'bgoff', ...(fade ? { fade } : {}) })
      shown.bg = sig
    }
    const now = new Map()
    for (const [name, layer] of layers) if (layer.kind === 'pna') now.set(name, layer)
    for (const [slot, layer] of now) {
      const parts = standParts(layer)
      if (parts === null) { if (hasIndex && !shown.stands.has(`!${slot}:${layer.pna}`)) { count('unresolved', `pna:${layer.pna}`); shown.stands.set(`!${slot}:${layer.pna}`, '') } continue }
      const standSig = JSON.stringify(parts)
      if (shown.stands.get(slot) !== standSig) {
        if (parts.length) { emit({ op: 'stand', slot, parts, stage: opt.stage, ...(fade ? { fade } : {}) }); stats.stands += 1 }
        else emit({ op: 'standOff', slot })
        shown.stands.set(slot, standSig)
      }
    }
    for (const slot of [...shown.stands.keys()]) {
      if (slot.startsWith('!') || now.has(slot)) continue
      emit({ op: 'standOff', slot })
      shown.stands.delete(slot)
    }
  }
  const resetShown = () => { shown = { bg: null, stands: new Map() }; dirty = true }

  // ---- 控制流 ----
  const visited = new Set()
  const env = new Map()    // 布尔标志（SetFlag / 函数写的）
  const regs = new Map()   // 浮点寄存器（SetRegister 写的）
  const timers = new Map()
  const flagOf = (id) => (env.has(id) ? env.get(id) : Object.hasOwn(opt.flags.values, String(id)) ? Number(opt.flags.values[String(id)]) !== 0 : null)
  const regOf = (id) => (regs.has(id) ? regs.get(id) : Object.hasOwn(opt.regs.values, String(id)) ? Number(opt.regs.values[String(id)]) : num(opt.regs.unknown))
  // Condition(kind, var, value, p1, p2)——按引擎的处理函数（FUN_140062a70）：
  //   kind 的最高位（0x80）= 比较「浮点寄存器」：左 = regs[var]，右 = value（kind & 0x40 时 = regs[(int)value]）；kind & 0x3f：0 左 ≥ 右、1 左 ≤ 右、2 ==、3 !=、4 左 > 右、5 左 < 右
  //   否则比较「布尔标志」：左 = flags[var]，右 = value ≠ 0（kind & 0x40 时 = flags[(int)value]）；kind & 0x3f：0 左 ∨ ¬右、1 ¬左 ∨ 右、2 同值、3 异值、4 左 ∧ ¬右、5 ¬左 ∧ 右
  // 返回 true / false；标志没有值（既没人写过也没有默认值）返回 null（按 flags.unknown）
  function condition(args) {
    const [kind, id, value] = args
    const mode = kind & 0x3f
    if (kind & 0x80) {
      const left = regOf(id)
      const right = kind & 0x40 ? regOf(Math.trunc(value)) : value
      switch (mode) {
        case 0: return left >= right
        case 1: return left <= right
        case 2: return left === right
        case 3: return left !== right
        case 4: return left > right
        case 5: return left < right
        default: return null
      }
    }
    const leftRaw = flagOf(id)
    const rightRaw = kind & 0x40 ? flagOf(Math.trunc(value)) : value !== 0
    if (leftRaw === null || rightRaw === null) return null
    const left = leftRaw
    const right = rightRaw
    switch (mode) {
      case 0: return left || !right
      case 1: return !left || right
      case 2: return left === right
      case 3: return left !== right
      case 4: return left && !right
      case 5: return !left && right
      default: return null
    }
  }
  // SetRegister(op, reg, value)：op & 0x80 = value 是另一个寄存器的编号；op & 0x7f：0 = 赋值、1 +=、2 -=、3 *=、4 /=（除 0 不动）
  function setRegister(a) {
    const [op, id, rawValue] = a
    const value = op & 0x80 ? regOf(Math.trunc(rawValue)) : rawValue
    const current = regOf(id)
    switch (op & 0x7f) {
      case 0: regs.set(id, value); break
      case 1: regs.set(id, current + value); break
      case 2: regs.set(id, current - value); break
      case 3: regs.set(id, current * value); break
      case 4: if (value !== 0) regs.set(id, current / value); break
      default: break
    }
  }
  // 从 start 往后能走到的所有偏移（Jump / Condition 两个出口 / ConditionalJump 两个出口 / 顺着往下），用来找选项分支的汇合点
  function reach(startIdx) {
    const seen = new Set()
    const stack = [startIdx]
    while (stack.length && seen.size < opt.maxReach) {
      let i = stack.pop()
      while (i !== undefined && i < list.length && !seen.has(i) && seen.size < opt.maxReach) {
        seen.add(i)
        const ins = list[i]
        if (FILE_ENDS.has(ins.name)) break
        if (ins.name === 'Jump' || ins.name === 'Jump2') { i = byAt.get(ins.args[0]); continue }
        if (ins.name === 'Condition' && ins.args.length >= 5) { const t = ins.args[3] || ins.args[4]; if (t && byAt.has(t)) stack.push(byAt.get(t)) }
        if (ins.name === 'ConditionalJump') { for (const t of ins.args) if (t && byAt.has(t)) stack.push(byAt.get(t)) }
        if (ins.name === 'ShowChoice') { for (const c of ins.extra || []) if (c.jump === 6 && byAt.has(c.target)) stack.push(byAt.get(c.target)); break }
        i += 1
      }
    }
    return seen
  }

  function message(ins) {
    commit()
    const body = segmentsOf(ins.args[2], opt, rx)
    stats.messages += 1
    let name = pendingName
    for (const re of rx.speakerStrip) name = name.replace(re, '')
    name = name.trim()
    if (name !== speaker) { emit({ op: 'speaker', segments: name ? [{ text: name }] : [] }); speaker = name }
    emit({ op: 'text', segments: body })
    endStep()
  }

  function sound(ins) {
    const [channel, file] = ins.args
    const rule = rx.channels.find((r) => r.re.test(String(channel)))
    const as = rule ? rule.as : opt.channelDefault
    const bucket = as === 'voice' || as === 'bgvoice' ? 'voices' : null
    if (bucket) stats.voices.referenced += 1
    const src = find(file, opt.audioExts)
    if (!src) {
      if (bucket) stats.voices.unresolved += 1
      if (hasIndex) count('unresolved', `${as}:${nameOf(file)}`)
      return
    }
    if (bucket) stats.voices.resolved += 1
    if (as === 'voice') emit({ op: 'voice', src })
    else if (as === 'bgvoice') emit({ op: 'bgvoice', slot: String(channel), src, volume: rule.volume })
    else emit({ op: 'se', src })
  }

  function exec(startIdx, stop) {
    let i = startIdx
    while (i !== undefined && i < list.length) {
      const ins = list[i]
      if (stop !== null && ins.at === stop) return 'merge'
      if (visited.has(ins.at)) return 'loop'
      visited.add(ins.at)
      const a = ins.args
      let next = i + 1
      switch (ins.name) {
        case 'Jump': case 'Jump2': next = byAt.has(a[0]) ? byAt.get(a[0]) : list.length; break
        case 'Condition': {
          // Condition(类型, 变量, 值, p1, p2)：条件成立 = 顺着往下走；不成立 = 有 p1（else 块的开头）就去 p1，没有就去 p2（整个 if 的结尾）。
          // 依据：样本里 263 处 p1、p2 都非零的 Condition 全是「真块 + Jump2 p2 + 假块（从 p1 开始）」的版式（253 处是 GetMsgSkip 之后的 StopMusic(0) / StopMusic(1)）；p1 = 0 的是「没有 else」的 if（跳到结尾）
          if (a.length >= 5) {
            const result = condition(a)
            const truth = result === null ? opt.flags.unknown !== false : result
            const target = truth ? 0 : a[3] || a[4]
            if (target) next = byAt.has(target) ? byAt.get(target) : list.length
            if (result === null) stats.ignored['Condition:unknown-flag'] = (stats.ignored['Condition:unknown-flag'] || 0) + 1
          }
          break
        }
        case 'ConditionalJump': {
          const target = opt.conditionalJump === 'first' ? a[0] : opt.conditionalJump === 'second' ? a[1] : 0
          if (target && byAt.has(target)) next = byAt.get(target)
          break
        }
        case 'SetFlag': env.set(a[0], a[1] === 1); break   // 引擎：值 == 1 置位，别的清掉
        case 'SetRegister': setRegister(a); break
        case 'FileEnd': return 'end'
        case 'NextFile': count('links', `next:${a[0]}`); nextScript = String(a[0] ?? ''); return 'end'
        case 'OpenTitle': return 'end'
        case 'RunFile': if (!rx.skipFiles.some((re) => re.test(String(a[0])))) { count('raw', `RunFile:${a[0]}`); emit({ op: 'raw', cmd: 'RunFile', args: [a[0]] }) } break
        case 'ClearLayer': {
          const target = String(a[0])
          if (target === '*') layers = new Map(); else layers.delete(target)
          dirty = true
          break
        }
        case 'SetBackground': {
          const [layer, file] = a
          const color = rx.colors.find((r) => r.re.test(nameOf(file)))
          if (color) layers.set(layer, { kind: 'color', color: color.color })
          else {
            stats.images.referenced += 1
            const src = find(file, opt.imageExts)
            if (src) { stats.images.resolved += 1; layers.set(layer, { kind: 'img', src, x: 0, y: 0 }) } else { stats.images.unresolved += 1; if (hasIndex) count('unresolved', `image:${nameOf(file)}`); layers.delete(layer) }
          }
          dirty = true
          break
        }
        case 'UsePnaPackage': layers.set(a[0], { kind: 'pna', pna: a[1], ids: [], x: 0, y: 0 }); dirty = true; break
        case 'DisplayCharacterImage': { const layer = layers.get(a[0]); if (layer?.kind === 'pna') { const ids = a.slice(4); layer.ids = a[1] ? ids : [...new Set([...(layer.ids || []), ...ids])]; dirty = true } break }   // [图层, 清掉别的（非 0 = 先把没列出来的帧藏起来，0 = 在已显示的上面再加）, u8, 个数, ...帧序号]
        // MoveBackground(图层, 组, 寄存器位掩码, f0..f3)：位掩码从高位起每一位 = 对应的浮点参数是寄存器编号；组 0 = 基准位置 (x, y, z)（引擎里是图层的 +0xc / +0x10 / +0x14），别的组是缩放 / 旋转 / 颜色等（没做）
        case 'MoveBackground': {
          const [, group, flagsByte] = a
          const floats = a.slice(3, 7).map((value, k) => (flagsByte & (0x80 >> k) ? regOf(Math.trunc(value)) : value))
          const layer = layers.get(a[0])
          if (group === 0 && (layer?.kind === 'pna' || layer?.kind === 'img')) { layer.x = num(floats[0]); layer.y = num(floats[1]); dirty = true }
          else stats.ignored[`MoveBackground:group${group}`] = (stats.ignored[`MoveBackground:group${group}`] || 0) + 1
          break
        }
        // DragBackground(图层, 组, 寄存器 A, B, C, D)：把图层这一组属性「读」进寄存器（组 0 = 基准位置 x, y, z → regs[A], regs[B], regs[C]）；别的组没读（记 stats.ignored）
        case 'DragBackground': {
          const [, group, ra, rb, rc] = a
          const layer = layers.get(a[0])
          if (group === 0) { regs.set(Math.trunc(ra), layer?.x ?? 0); regs.set(Math.trunc(rb), layer?.y ?? 0); regs.set(Math.trunc(rc), 0) }
          else stats.ignored[`DragBackground:group${group}`] = (stats.ignored[`DragBackground:group${group}`] || 0) + 1
          break
        }
        // Effect1(图层, 效果名, 种类 u16, 缓动 u8, 寄存器位掩码 u8, f0..f4, 重复 u16, 延迟 f)：给图层的一组属性开一个「从 0 到目标值」的动画（目标 f0.. 位掩码从高位起每一位 = 这个浮点数是寄存器编号；f4 = 时长秒；延迟 = 最后那个 f，掩码 0x04 位）；
        // 动画的增量累加到图层属性上，播完偏移留着（所以 +10 再 -10 回到原位）。种类 1 = 位置偏移 (dx, dy)（属性 4 / 5 加到位置 x / y 上）——背景 / 事件图上的就是长背景图的平移（bgPan），立绘上的是晃动 / ST_QUAKE 抖动（standMove）；缓动 mode = FUN_140132370（easeOf）。别的种类（颜色 / 缩放 / 旋转…）没做，记 raw
        case 'Effect1': {
          const [layerName, , kind, mode, flagsByte] = a
          const f = a.slice(5, 10).map((value, k) => (flagsByte & (0x80 >> k) ? regOf(Math.trunc(value)) : value))
          const delay = flagsByte & 0x04 ? regOf(Math.trunc(a[11])) : a[11]
          const layer = layers.get(layerName)
          if (kind === 1 && layer?.kind === 'img') {
            commit()
            emit({ op: 'bgPan', to: [Math.round(num(f[0]) * 100) / 100, Math.round(num(f[1]) * 100) / 100], seconds: Math.min(600, Math.max(0, num(f[4]))), ease: mode, ...(num(delay) > 0 ? { delay: num(delay) } : {}) })
            stats.effects.pan += 1
          } else if (kind === 1 && layer?.kind === 'pna') {
            // 立绘上的位置偏移（晃动 / ST_QUAKE 抖动：一串小动画同时跑）：每个 Effect1 一条 standMove，播放器把同一步里的叠加起来
            emit({ op: 'standMove', slot: layerName, to: [Math.round(num(f[0]) * 100) / 100, Math.round(num(f[1]) * 100) / 100], seconds: Math.min(600, Math.max(0, num(f[4]))), ease: mode, ...(num(delay) > 0 ? { delay: num(delay) } : {}) })
            stats.effects.standMove += 1
          } else { count('raw', `Effect1:kind${kind}`); emit({ op: 'raw', cmd: 'Effect1', args: a.slice(0, 5) }) }
          break
        }
        case 'SetTimer': timers.set(String(a[0]), num(a[2])); break
        case 'StartTimer': {
          const seconds = Math.min(opt.timers.max, timers.get(String(a[0])) || 0)
          if (opt.timers.wait && seconds > 0) emit({ op: 'wait', seconds })
          break
        }
        // Unk65 = 过渡（引擎日志里叫 %Transition%）：(u16 层组, u8 过渡类型, f 时长秒, f 第二个时长, u8, 遮罩图文件名)；时长 0 = 立刻；样本里类型有 0 / 9 / 22 / 23 / 25 / 100，100 带遮罩图（EFMSK_xx）——都近似成同样时长的淡入淡出，类型和遮罩记进 stats.transitions / stats.masks（看得出哪些画面是近似的）
        case 'Unk65':
          fadeSeconds = Math.max(fadeSeconds, num(a[2]))
          if (dirty) { stats.transitions[`type${a[1]}`] = (stats.transitions[`type${a[1]}`] || 0) + 1; if (a[5]) stats.masks[nameOf(a[5])] = (stats.masks[nameOf(a[5])] || 0) + 1 }
          commit()
          break
        case 'SetDisplayName': pendingName = String(a[0] ?? ''); break
        case 'DisplayMessage': message(ins); break
        case 'SoundEffect': sound(ins); break
        case 'PlayMusic': {
          stats.bgm.referenced += 1
          const src = find(a[1], opt.audioExts)
          if (src) { stats.bgm.resolved += 1; emit({ op: 'bgm', src }) } else { stats.bgm.unresolved += 1; if (hasIndex) count('unresolved', `bgm:${nameOf(a[1])}`) }
          break
        }
        case 'StopMusic': emit({ op: 'bgmStop', fade: Math.min(10, Math.max(0, num(a[1]))) }); break
        case 'PlayMovie': {
          const stem = stemOf(a[1])
          const srcs = hasIndex ? opt.movie.exts.map((ext) => ctx.resolver.resolveByName(`${stem}.${ext}`)).filter(Boolean) : []
          if (srcs.length) emit({ op: 'movie', srcs, loop: false })
          else { count('raw', 'PlayMovie'); if (hasIndex) count('unresolved', `movie:${nameOf(a[1])}`); emit({ op: 'raw', cmd: 'PlayMovie', args: [a[1]] }) }
          break
        }
        case 'ExecuteFunction': {
          // ExecuteFunction(Lua 函数名, 字符串参数, u16 标志号, byte)：函数是游戏 Lua（LegacyGame.lua）里的全局函数。
          // functions 表：'drop' = 不记；{ setFlag: N } = 这个函数把结果写进「标志号」那个标志（GetMsgSkip = 现在是不是在快进，写 0；ArcGraphicOpenTest = 补丁标记图在不在，写 0），之后的 Condition 按它求值；
          // 别的（'skip'、表里没有的名字走 default）= 不渲染，记 raw ExecuteFunction:<名字> + stats.skippedFunctions
          const name = String(a[0])
          const mode = rx.functions.has(name) ? rx.functions.get(name) : rx.functions.get('default') || 'skip'
          if (mode && typeof mode === 'object' && Number.isFinite(Number(mode.setFlag))) { env.set(num(a[2]), Number(mode.setFlag) === 1); stats.ignored[`ExecuteFunction:${name}`] = (stats.ignored[`ExecuteFunction:${name}`] || 0) + 1 }
          else if (mode !== 'drop') { count('skippedFunctions', name); count('raw', `ExecuteFunction:${name}`); emit({ op: 'raw', cmd: `ExecuteFunction:${name}`, args: a.slice(1, 3) }) }
          break
        }
        case 'ShowChoice': { return choice(ins, i) }
        default:
          if (rx.ignore.has(ins.name)) stats.ignored[ins.name] = (stats.ignored[ins.name] || 0) + 1
          else { count('raw', ins.name); emit({ op: 'raw', cmd: ins.name, args: a.slice(0, 8) }) }
      }
      i = next
    }
    return 'end'
  }

  function choice(ins) {
    commit()
    stats.choices += 1
    const options = (ins.extra || []).map((c, n) => ({ value: n + 1, segments: [{ text: String(c.text) }] }))
    // 选项挂在「问题那句台词」的步里（问题留在文本框里，选完直接进分支）；前面还有没发出去的指令（刚换了画面）/ 前一步不是台词时才自己一步（和别的适配器一样，带一句空台词）
    const prev = !commands.length && steps.length ? steps[steps.length - 1] : null
    const host = prev && prev.commands.some((c) => c.op === 'text' && c.segments.length) && !prev.commands.some((c) => c.op === 'choice') ? prev : null
    const stepIndex = host ? host.index : steps.length
    const variable = `sel${stepIndex}`
    const into = host ? host.commands : commands
    const put = (command) => into.push(guard.length ? { ...command, when: guard } : command)
    put({ op: 'choice', id: `${stepIndex}:${into.length}`, var: variable, options })
    if (!host) { put({ op: 'text', segments: [] }); endStep() }
    speaker = null
    const targets = (ins.extra || []).map((c) => (c.jump === 6 && byAt.has(c.target) ? byAt.get(c.target) : null))
    // 跳到别的脚本的选项（jump 7）：播放器没有「换脚本」，选了它就在这里结束——给一步提示（带 when），并且汇合后的内容对它不生效
    const links = []
    ;(ins.extra || []).forEach((c, n) => { if (c.jump === 7) { links.push(n + 1); count('links', `choice ${n + 1} 「${String(c.text).slice(0, 20)}」→ ${c.target}`) } })
    const outer = guard
    for (const [n, c] of (ins.extra || []).entries()) {
      if (c.jump !== 7) continue
      guard = [...outer, { var: variable, op: '==', value: n + 1 }]
      emit({ op: 'goto', script: String(c.target), choice: n + 1 })   // 选了它就直接接着播那个脚本（服务端找得到就补 node；找不到播放器忽略，显示下面的提示）
      emit({ op: 'speaker', segments: [] })
      emit({ op: 'text', segments: [{ text: `（「${String(c.text)}」→ 脚本 ${String(c.target)} へ続く）` }] })
      endStep()
      speaker = ''
    }
    const local = targets.filter((t) => t !== null)
    if (!local.length) { guard = outer; return 'end' }
    // 汇合点：各分支能走到的偏移的交集里最靠前的那个；没有 = 分支各走各的、不汇合
    const reaches = local.map((t) => reach(t))
    let merge = null
    for (const at of [...reaches[0]].map((k) => list[k].at).sort((x, y) => x - y)) if (reaches.every((set) => set.has(byAt.get(at)))) { merge = at; break }
    const saved = new Map([...layers].map(([k, v]) => [k, { ...v }]))
    for (const [n, target] of targets.entries()) {
      if (target === null) continue
      layers = new Map([...saved].map(([k, v]) => [k, { ...v }]))
      resetShown()
      guard = [...outer, { var: variable, op: '==', value: n + 1 }]
      exec(target, merge)
      commit()
    }
    guard = [...outer, ...links.map((value) => ({ var: variable, op: '!=', value }))]
    if (merge === null) { guard = outer; return 'end' }
    resetShown()
    const result = exec(byAt.get(merge), null)
    guard = outer
    return result
  }

  exec(0, null)
  commit()
  // 没走到的指令（被条件 / 跳转绕开的）：只计数
  stats.unvisited = list.filter((ins) => !visited.has(ins.at)).length
  if (commands.length || !steps.length) { commands.push({ op: 'text', segments: [] }); endStep() }
  stats.commands = steps.reduce((n, step) => n + step.commands.length, 0)
  return { steps, stats, ...(nextScript ? { next: { script: nextScript } } : {}) }
}

export const advhdWs2Adapter = { id: ADAPTER_ID, label: 'WillPlus AdvHD（ws2 剧情，经 containers 展开）', sniff, explainSniff, parse, contextFiles, contextDirs, contextTextFilter, contextWalkLimit, contextSampleLimit, prepare }
