import {materializeCrowdRead} from './gal-crowd-read.js'
import {saveGalTransitionFrame,loadGalTransitionFrame,clearGalTransitionFrame} from './gal-transition-frame.js'
import { GAL_VOLUME_KEYS as VOL_KEY, loadGalVolume as loadVolume } from './gal-volume.js'
import {saveEntryPresentation,loadEntryPresentation,withEntryPresentation} from './gal-entry-presentation.js'
import{createInteractionCall,saveInteractionReturn,clearInteractionReturn}from'./gal-interaction-return.js'
import{createSpineEventAudio}from'/gal-spine-event-audio.js'
import {createGalInteraction} from '/gal-interaction.js'
import { createRpgUiLayer } from '/gal-rpgmaker-ui.js'
import { rpgShakeFrames } from '/gal-shake.js'
import { NEKO_SHAKE_GLOBAL_KEY, cleanNekoShake, combinedNekoShake, isNekoShake, withNekoShake } from '/gal-neko-shake.js'
import { mountSceneFonts } from '/gal-fonts.js'
// Gal 播放器（DOM + 音频）。纯逻辑在 gal-engine.js。输入是服务端给的规范场景（见 web/library/gal/scene.mjs）。
// 目前渲染：背景（渐变/纯色）、说话人和台词（含描边/颜色等样式片段）、BGM/语音/音效、黑场、wait、视频。
// 另外：Spine 骨骼动画（站位立绘、整幅静态画面，gal-spine.js）、镜头（整个画面一起平移/缩放）、背景音效声道、闪屏。
// 立绘 / 遮罩等 raw 指令先忽略（脚本里保留着，后面接对应渲染方式时再用），播放器会在栏里提示忽略了多少条。
import { castKeysOf, createSpineLayer, mergeExpressions, resolveExpression } from '/gal-spine.js'
import { createLive2dLayers } from '/gal-live2d.js'
import { createTranslateClient } from '/gal-translate.js'
import { createTtsClient, ttsKey } from '/gal-tts-client.js'
import { createOverlayLayer, createStageMedia, createStandLayer } from '/gal-stand.js'
import { createEmoteLayer } from '/gal-emote.js'
import { createRpgMakerMapLayer } from '/gal-rpgmaker-map.js'
import { attachBarLock } from '/gal-barlock.js'
import { adjacentSceneMarker, activeCommandsAt, activePath, applyCommand, visibleChoiceOptions, assetUrl, backlog, choiceIn, commandDuration, condMet, dropChoicesFrom, easeOf, galPlayerDefaults, ratioOfStep, scaleCommandTime, segmentsText, stateAt, stepOfRatio, volumeGain } from '/gal-engine.js'

// se = 旧版「语音/音效」合在一起的那一个（只读：新的几个滑块没存过时拿它当初始值，升级后听感不变）
// 自动进入下一章时，自动播放 / 快进的状态带给下一章的播放器（每章是新建的播放器实例）
let carryOver = null
// 音频分组（设置 → 音频，每组一个滑块；op = 场景里的音频指令）：脚本里没出现的组，滑块自动隐藏
const AUDIO_GROUPS = [
  { key: 'voice', label: '语音', ops: ['voice'], title: '语音音量（滑块位置，实际增益 = 位置²）' },
  { key: 'sfx', label: '音效', ops: ['se'], title: '音效音量（se 指令：单次音效；滑块位置，实际增益 = 位置²）' },
  { key: 'bgse', label: '背景音效', ops: ['bgse'], title: '背景音效音量（bgse 指令：循环的环境音；滑块位置，实际增益 = 位置²）' },
  { key: 'bgvoice', label: '背景人声', ops: ['bgvoice'], title: '背景人声音量（bgvoice 指令：循环的背景人声，再乘脚本里写的音量；滑块位置，实际增益 = 位置²）' },
  { key: 'movie', label: '视频', ops: ['movie'], title: '视频自带声音的音量（滑块位置，实际增益 = 位置²）' },
  { key: 'tts', label: '朗读', ops: [], always: 'tts', title: '朗读（TTS）音量（滑块位置，实际增益 = 位置²）' },
]
// 其它界面设置，都按浏览器存（和音量、阅读速度这些一样，不进服务端配置）
export const GAL_SETTINGS = {
  boxOpacityKey: 'copymanga.gal.boxOpacity',        // 文本框背景不透明度 0..1
  boxOpacityDefault: 0.74,                          // 原来写死的值
  autoVoiceDelayKey: 'copymanga.gal.autoVoiceDelay', // 自动播放：语音播完后再等多少秒下一句
  autoVoiceDelayDefault: 1,
  autoVoiceDelayMax: 30,
  fontScaleKey: 'copymanga.gal.fontScale',          // 台词字体大小倍数（脚本里 <size=N> 的相对大小跟着一起缩放）
  fontScaleDefault: 1,
  fontScaleMin: 0.6,
  fontScaleMax: 2,
  fitMin: 0.6,                                      // 台词太长时自动缩小到字体大小设置的多少倍（再长就滚动）
  movieBrightnessKey: 'copymanga.gal.movieBrightness', // 视频亮度（百分比，100 = 原样；CSS filter，不动视频文件）
  movieContrastKey: 'copymanga.gal.movieContrast',     // 视频对比度（百分比，100 = 原样）
  movieFilterMin: 30,
  movieFilterMax: 200,
  frameSeamKey: 'copymanga.gal.frameSeam',          // 帧动画首尾混合：最后 N 帧渐变到开头 N 帧，循环处没有「一跳」（0 = 关）
  frameSeamDefault: 3,
  frameSeamMax: 12,
  frameFadeSeconds: 0.3,                            // 换进 / 换出帧动画背景的交叉淡入
  frameBitmapBudget: 400 * 1024 * 1024,             // 帧位图总字节上限（宽 × 高 × 4 × 帧数）；超了退回 CSS 换背景图的老办法
  frameFpsKey: 'copymanga.gal.frameFps',            // 帧动画（FRAME_ANIM）每秒几帧：脚本里的速度参数不用，统一在这里设
  frameFpsDefault: 30,
  frameFpsMax: 60,
  slowKey: 'copymanga.gal.slow',                    // 静态画面 animation4 的降速倍率（1 = 不降速）
  slowDefault: 0.2,                                 // 原查看器写死的值
  slowMin: 0.05,
  transColorKey: 'copymanga.gal.transColor',         // 译文颜色（#rrggbb；空 = 跟服务端设置 / 内置浅绿）
  transColorDefault: '#9fe0c8',
  translateOnKey: 'copymanga.gal.translateOn',      // 工具栏「翻译」开关
  autoTranslateKey: 'copymanga.gal.autoTranslate',  // 自动播放等译文（阻塞翻页）
  translateBlockKey: 'copymanga.gal.translateBlockSec', // 阻塞最多几秒（0 = 一直等到译文好）
  translateBlockDefault: 10,
  translateBlockMax: 600,
  ttsOnKey: 'copymanga.gal.ttsOn',                  // 工具栏「朗读」开关
  ttsSourceKey: 'copymanga.gal.ttsSource',          // 朗读什么：orig 原文 | trans 译文
  ttsVoicedKey: 'copymanga.gal.ttsVoiced',          // 游戏本来有语音的句子也朗读
  fastResumeKey: 'copymanga.gal.fastResume',        // 快进遇到选项：false = 停下（默认，原来的行为）；true = 选完接着快进
  autoNextKey: 'copymanga.gal.autoNextChapter',     // 看完一章：false = 回列表 / 停在「继续下一章」（默认）；true = 自动进入下一章
  animSpeedKey: 'copymanga.gal.animSpeed',           // 动画速度倍率（渐变 / 黑场 / 等待 / 立绘淡入…的时长除以它；1 = 不调整）
  animSpeedDefault: 1,
  animSpeedMin: 0.1,
  animSpeedMax: 10,
  viewKeyPrefix: 'copymanga.gal.view.',             // 画面放大 / 中心（每个媒体各存一份：copymanga.gal.view.<条目 id> = { still: { zoom, cx, cy }, actor: { … } }）
  stillZoomKey: 'copymanga.gal.stillZoom',          // 旧版全局设置（只读，当作没有按媒体存过时的默认值）
  stillCenterKey: 'copymanga.gal.stillCenter',
  viewZoomDefault: 1,
  viewZoomMin: 0.5,
  viewZoomMax: 4,
  autoChoiceKey: 'copymanga.gal.autoChoice',        // 自动选择：-1 关；0 随机；1/2/3… 选对应项（没有该项就随机）
  autoChoiceDefault: -1,
  autoChoiceMax: 9,
  autoChoiceDelayMs: 700,                           // 选项出现后等一下再自动选，别闪过去
}
const loadNumber = (key, fallback, min, max) => {
  const raw = localStorage.getItem(key)
  const n = Number(raw)
  return raw !== null && raw !== '' && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

// 片段 → DOM（只用 textContent + 内联样式，没有 innerHTML）
export function renderSegments(target, segments, { plain = false } = {}) {
  target.replaceChildren()
  for (const segment of segments || []) {
    // 注音：<ruby>基字<rt>读音</rt></ruby>
    let span
    if (segment.ruby) {
      span = el('ruby', '')
      span.append(document.createTextNode(segment.text), el('rt', '', segment.ruby))
    } else span = el('span', '', segment.text)
    const style = segment.style || {}
    // <size=N>：N 以正文 30 为基准按比例缩放，再乘上界面里的字体大小设置（用 em，所以跟着一起变）
    if (style.size && !plain) span.style.fontSize = `${Math.max(0.6, Math.min(1.8, style.size / 30))}em`
    if (style.color && !plain) span.style.color = style.color
    if (style.bold) span.style.fontWeight = '700'
    if (style.italic) span.style.fontStyle = 'italic'
    if (style.outline && !plain) span.style.webkitTextStroke = `${Math.max(0.5, style.outline.width / 2)}px ${style.outline.color}`
    if (style.outline && !plain) span.style.paintOrder = 'stroke fill'
    target.append(span)
  }
}

// onToggleImmersive / onEscape / chapter 由页面传入：沉浸模式、上下一话、返回都属于页面层，播放器只负责放按钮和调用。
//   chapter: { jump(节点 id)（脚本里的 goto：直接接着播那个脚本，返回 true = 已经跳走）, canPrev(), canNext(), prev(), next(), back()（离开这个媒体）, up()（回到上一级列表，没有上一级就不传）, finish()（可选：最后一句看完——存「已看完」再回上一级列表；不传就直接 up()） }
export function createGalPlayer({ container, reader, startRatio = 0, startStep = null, startChoices = {}, onStep = () => {}, onChoices = () => {}, onToggleImmersive = null, onEscape = null, onDetails = null, chapter = null, viewKey = '', onReload = null, translate = null, tts = null }) {
  if(reader.scene?.interaction?.format==='gal-interaction/1')return createGalInteraction({container,reader,chapter,onEscape,onToggleImmersive,onDetails,viewKey})
  let interactionCall=null,interactionActive=false
  const interactionView=viewKey||reader.itemId||reader.resourceBase||'default',interactionSource=reader.section?.sectionId||reader.node?.id||''
  let scene = withEntryPresentation(materializeCrowdRead(reader.scene,startChoices),loadEntryPresentation(interactionView,reader.node?.id||reader.section?.sectionId||'',reader.resourceVersion))
  const sceneChoices=new Map(scene.steps.flatMap(s=>s.commands.filter(c=>c.op==='choice').map(c=>[c.id,c])))
  // 选择 + 当前实际会走到的步（没选过的分支不在里面）。步数、进度比例、上一句/下一句都按这条路算
  let choices = { ...(startChoices || {}) }
  if(scene.nativeRead)reader.scene.next=scene.next
  let path = activePath(scene, choices)
  const hasSteps = scene.steps.length > 0
  const base = reader.resourceBase
  const url = (src) => assetUrl(base, src, reader.resourceVersion)
  function refreshNativeReading(){
    if(!scene.nativeRead)return
    scene=materializeCrowdRead(scene,choices)
    reader.scene.next=scene.next
    sceneChoices.clear()
    for(const step of scene.steps)for(const c of step.commands)if(c.op==='choice')sceneChoices.set(c.id,c)
    usedOps.clear()
    for(const step of scene.steps)for(const c of step.commands)usedOps.add(c.op)
    for(const g of AUDIO_GROUPS)audioRanges[g.key].row.hidden=g.always==='tts'?!tts?.enabled:!g.ops.some(op=>usedOps.has(op))
    refreshRawGroups()
    extraStats=Object.entries(scene.stats||{}).filter(([key,value])=>!STATS_HANDLED.has(key)&&!emptyStat(value))
    updateNote()
  }

  // 暂未渲染的指令：按指令名汇总（数量、样例参数）；config.rawIgnore（node.rawIgnore，正则列表）里匹配的算「已允许」，不计入提示
  const pd = galPlayerDefaults(reader.node?.player)   // 这个游戏的默认值；浏览器里存过的设置优先
  const rawAllow = (Array.isArray(reader.node?.rawIgnore) ? reader.node.rawIgnore : []).map((source) => { try { return new RegExp(source, 'i') } catch { return null } }).filter(Boolean)
  const rawGroups = new Map()   // cmd -> { cmd, count, allowed, samples: [{ step, args }] }
  const rawKey = (cmd, args) => `${cmd}${(Array.isArray(args) ? args : args == null ? [] : [args]).map((a) => `,${a}`).join('')}`
  let rawTotal=0,rawIgnored=0
  function refreshRawGroups(){
    rawGroups.clear()
  for (const step of scene.steps) {
    for (const command of step.commands || []) {
      if (command?.op !== 'raw') continue
      const group = rawGroups.get(command.cmd) || { cmd: command.cmd, count: 0, allowed: 0, samples: [] }
      group.count += 1
      const key = rawKey(command.cmd, command.args)
      if (rawAllow.some((re) => re.test(command.cmd) || re.test(key))) group.allowed += 1
      else if (group.samples.length < 3) group.samples.push({ step: step.index, args: key })
      rawGroups.set(command.cmd, group)
    }
  }
  if (!rawGroups.size) {   // 没扫到（指令藏在别处）：退回适配器的统计，只能按指令名判断
    for (const [cmd, count] of Object.entries(scene.stats?.raw || {})) rawGroups.set(cmd, { cmd, count, allowed: rawAllow.some((re) => re.test(cmd)) ? count : 0, samples: [] })
  }
    rawTotal=[...rawGroups.values()].reduce((sum,g)=>sum+g.count,0)
    rawIgnored=[...rawGroups.values()].reduce((sum,g)=>sum+g.count-g.allowed,0)
  }
  refreshRawGroups()
  const missing = new Set()
  // 渲染诊断的「适配器统计」：scene.stats 里除了上面单独处理的（raw / unresolved / notes / arrayGuess / arrayUnknown）之外的字段——所有游戏统一在这里露出来，不再只有认识的几个字段才显示。
  // 纯结构计数（指令数 / 行数 / 立绘数…）只在诊断文本里列出，不算「有问题」；别的非空字段（missing / fallbacks / ignored / frameEffects / indexTruncated / unmatchedEndif…）会让右下角提示可点
  const STATS_HANDLED = new Set(['raw', 'unresolved', 'notes', 'arrayGuess', 'arrayUnknown', 'opcodeWarnings'])
  const STATS_STRUCTURE = new Set(['commands', 'rows', 'grids', 'frames', 'stands', 'live2d', 'movies', 'spines', 'choices', 'scene', 'scenes', 'form', 'dialect', 'classified'])
  const emptyStat = (value) => value === 0 || value === '' || value === false || value == null || (typeof value === 'object' && !Object.keys(value).length)
  let extraStats = Object.entries(scene.stats || {}).filter(([key, value]) => !STATS_HANDLED.has(key) && !emptyStat(value))
  const nodeProblems = Array.isArray(reader.node?.problems) ? reader.node.problems : []   // 后端的列表阶段检查：config 里被丢掉 / 夹住的内容、索引截断…（播放页也带）

  // ---------- DOM ----------
  const root = el('div', 'gal-player')
  const stage = el('div', 'gal-stage')
  stage.tabIndex = 0
  const layers = [el('div', 'gal-bg'), el('div', 'gal-bg')]
  const newVideo = () => { const video = el('video', 'gal-movie'); video.hidden = true; video.playsInline = true; return video }
  let movie = newVideo()   // 当前在放的那个（换视频时先在另一个里加载好再换过去，见 paintMovie）
  const world = el('div', 'gal-world')   // 背景 + 视频 + Spine：镜头（平移/缩放）作用在它上面
  const black = el('div', 'gal-black')
  const flashEl = el('div', 'gal-flash')
  const hud = el('div', 'gal-hud')
  const box = el('div', 'gal-box')
  const nameplate = el('div', 'gal-name')
  const textEl = el('div', 'gal-text')
  const transEl = el('div', 'gal-trans')   // 译文：原文下面单独一行（翻译开着才显示；原文永远先显示，译文好了再填）
  transEl.hidden = true
  const marker = el('div', 'gal-next', '▼')
  box.append(nameplate, textEl, transEl, marker)
  const empty = el('div', 'gal-empty', '没有可播放的内容')
  // 工具栏在文本框底部（同一块半透明背景里），按钮都是小号的；没有台词时文本框收起，工具栏仍留在原位
  const bar = el('div', 'gal-bar')
  const btn = (text, title, extra = '') => {
    const b = el('button', `gal-btn ${extra}`.trim(), text)
    b.type = 'button'
    b.title = title
    return b
  }
  const upBtn = btn('↑ 列表', '回到上一级列表（选其它脚本）', 'gal-up')
  const prevBtn = btn('◀ 上一句', '上一句（← / Backspace）', 'gal-prev')
  const count = el('span', 'gal-count', '')
  const nextBtn = btn('下一句 ▶', '下一句（空格 / 回车 / →；按住 Ctrl 或点「快进」快进）', 'gal-next-btn')
  const autoBtn = btn('自动', '自动播放（A / 单按 Alt）', 'gal-auto')
  const replayBtn = btn('重播', '重新播放当前句的语音', 'gal-replay-btn')
  const logBtn = btn('记录', '台词记录（L）', 'gal-log-btn')
  const transBtn = btn('翻译', '显示译文（原文先显示，译文在后台翻好了再填；需要在设置页配好翻译模型）', 'gal-trans-btn')
  transBtn.hidden = !translate?.enabled
  transBtn.setAttribute('aria-pressed', 'false')
  const ttsBtn = btn('朗读', '朗读台词（没有语音的句子；原文先显示，声音合成好了再播；需要在设置页配好 TTS 服务并启用 Gal 朗读）', 'gal-tts-btn')
  ttsBtn.hidden = !tts?.enabled
  ttsBtn.setAttribute('aria-pressed', 'false')
  const fastBtn = btn('快进', '快进开关（X；点一下开始，再点停止，遇到选项停下；也可以按住 Ctrl 快进）', 'gal-fast-btn')
  fastBtn.setAttribute('aria-pressed', 'false')
  const markPrevBtn = btn('上个标签', '跳到上一个中途开始标签', 'gal-mark-prev')
  const markNextBtn = btn('下个标签', '跳到下一个中途开始标签', 'gal-mark-next')
  const sceneMarkers = (reader.node?.markers || []).filter(m => Number.isInteger(m.step) && m.step >= 0 && m.step < scene.steps.length)
  function markerTarget(direction) {
    const first=path[0],last=path.at(-1)
    if(first===undefined || (direction<0 ? index<=first : index>=last))return null
    return adjacentSceneMarker([{step:first,label:'首页'},...sceneMarkers.filter(m=>m.step>first&&m.step<last),{step:last,label:'末页'}],index,direction)
  }
  function updateMarkerButtons() {
    for (const [button, direction] of [[markPrevBtn,-1],[markNextBtn,1]]) {
      const target = markerTarget(direction)
      button.disabled = !target
      button.title = target ? `${direction < 0 ? '上一个' : '下一个'}中途开始标签：${target.label}` : `没有${direction < 0 ? '上一个' : '下一个'}中途开始标签`
    }
  }
  function jumpMarker(direction) {
    const target = markerTarget(direction)
    if (!target || destroyed) return
    fastLatched = false; setFast(false); stopAuto()
    choices = { ...dropChoicesFrom(choices,target.step), ...(target.choices || {}) }
    path = activePath(scene,choices)
    onChoices({ ...choices })
    enterStep(target.step)
  }
  const autoSelBtn = btn('自选', '自动选择选项开关（具体选第几个在「设置」里设置）', 'gal-autosel')
  // 设置 / 更多合成一个按钮：.gal-cfg 和 .gal-more-btn 两个类都留着（老的选择器还能用）
  const cfgBtn = btn('设置 ▾', '详情 / 设置：显示（字体 / 透明度 / 沉浸 / 全屏）、音频、播放、画面', 'gal-cfg gal-more-btn')
  const chPrevBtn = btn('上话', '上一话', 'gal-ch-prev gal-imm-only')
  const chNextBtn = btn('下话', '下一话', 'gal-ch-next gal-imm-only')
  const contBtn = btn('继续下一章 ▶', '这一章看完了，继续下一章', 'gal-continue')
  contBtn.hidden = true
  const immBtn = btn('沉浸', '沉浸模式（I）', 'gal-imm')
  const fsBtn = btn('全屏', '全屏（F）', 'gal-fs')
  // 静态画面（Spine）的 animation4 播放时会降速，降到原速度的多少在这里改（1 = 不降速）
  const slowInput = el('input', 'gal-more-number')
  slowInput.type = 'number'
  slowInput.min = '0.05'
  slowInput.max = '1'
  slowInput.step = '0.05'
  slowInput.title = '动画 4 开始后 1 秒内降速到原速度的多少倍（1 = 不降速，原查看器是 0.2）'
  const slowRow = el('label', 'gal-more-field')
  slowRow.append(el('span', '', '动画4降速'), slowInput, el('span', '', '倍'))
  const animInput = el('input', 'gal-more-number')
  animInput.type = 'number'
  animInput.min = String(GAL_SETTINGS.animSpeedMin)
  animInput.max = String(GAL_SETTINGS.animSpeedMax)
  animInput.step = '0.1'
  animInput.title = '动画速度倍率：换背景的渐变、黑场、等待、立绘淡入等动画的时长除以它（2 = 快一倍，0.5 = 慢一半，1 = 不调整）；语音 / 音乐 / 视频不受影响'
  const animRow = el('label', 'gal-more-field')
  animRow.append(el('span', '', '动画速度'), animInput, el('span', '', '倍'))
  const fpsInput = el('input', 'gal-more-number')
  fpsInput.type = 'number'
  fpsInput.min = '1'
  fpsInput.max = String(GAL_SETTINGS.frameFpsMax)
  fpsInput.step = '1'
  fpsInput.title = '逐帧动画（FRAME_ANIM）每秒播放几帧，循环播放；脚本里写的速度不用'
  const fpsRow = el('label', 'gal-more-field')
  fpsRow.append(el('span', '', '帧动画速度'), fpsInput, el('span', '', '帧/秒'))
  const seamInput = el('input', 'gal-more-number')
  seamInput.type = 'number'
  seamInput.min = '0'
  seamInput.max = String(GAL_SETTINGS.frameSeamMax)
  seamInput.step = '1'
  seamInput.title = '帧动画循环处的首尾混合：最后 N 帧渐变到开头 N 帧，让循环接得上、没有「一跳」；0 = 关（原样硬循环）'
  const seamRow = el('label', 'gal-more-field')
  seamRow.append(el('span', '', '帧动画首尾混合'), seamInput, el('span', '', '帧'))
  // 视频亮度 / 对比度：本机设置，只影响视频（CSS filter），改了立刻生效
  const mkFilterRow = (label, title) => {
    const input = el('input', 'gal-more-number')
    input.type = 'number'
    input.min = String(GAL_SETTINGS.movieFilterMin)
    input.max = String(GAL_SETTINGS.movieFilterMax)
    input.step = '5'
    input.title = title
    const row = el('label', 'gal-more-field')
    row.append(el('span', '', label), input, el('span', '', '%'))
    return { input, row }
  }
  const movieBrightnessCtl = mkFilterRow('视频亮度', '视频亮度（100 = 原样；觉得视频太亮就调低）。只影响视频，不改文件')
  const movieContrastCtl = mkFilterRow('视频对比度', '视频对比度（100 = 原样）。只影响视频，不改文件')
  // 静态画面放大：倍率 + 中心（拖动选，和库页面的「页面宽度」同一种操作）
  const zoomInput = el('input', 'gal-more-number')
  zoomInput.type = 'number'
  zoomInput.min = String(GAL_SETTINGS.viewZoomMin)
  zoomInput.max = String(GAL_SETTINGS.viewZoomMax)
  zoomInput.step = '0.1'
  zoomInput.title = '画面放大倍率（这个媒体自己的设置；当前画面是静态画面就调静态画面，是角色就调角色）：1 = 原样；大于 1 = 放大，边缘裁掉'
  const zoomRow = el('label', 'gal-more-field')
  const zoomLabel = el('span', '', '画面放大')
  zoomRow.append(zoomLabel, zoomInput, el('span', '', '倍'))
  const cgZoomInput=el('input','gal-more-number');cgZoomInput.type='number';cgZoomInput.min=String(GAL_SETTINGS.viewZoomMin);cgZoomInput.max=String(GAL_SETTINGS.viewZoomMax);cgZoomInput.step='0.1';cgZoomInput.setAttribute('aria-label','场景 CG 缩放');cgZoomInput.title='当前游戏所有 Spine 场景 CG 共用的缩放倍率，1 为默认；不改变立绘大小'
  const cgZoomRow=el('label','gal-more-field'),cgZoomReset=btn('重置','恢复场景 CG 默认大小','gal-btn');cgZoomRow.append(el('span','','场景 CG 缩放'),cgZoomInput,el('span','','倍'),cgZoomReset)
  const centerBtn = btn('选择中心', '在画面上拖动十字线，选放大时放在舞台正中的那一点（这个媒体自己的设置；Enter / 确定 保存，Esc 取消）', 'gal-center-btn')
  const centerText = el('span', 'gal-more-hint', '')
  const centerRow = el('div', 'gal-more-field')
  const centerLabel = el('span', '', '画面中心')
  centerRow.append(centerLabel, centerBtn, centerText)
  // 角色摆放（只有当前画面里有角色时才显示）：自动 = 把骨架包围盒放进舞台居中（默认，和以前一样）；固定相机 = 原查看器的做法，窗口宽 / 中心 X / 中心 Y 是「骨骼单位」，
  // 每个游戏的查看器常数不一样（Girls Creation R Viewer 是 1920 / 0 / 900，别的游戏的没有源码），所以交给你按媒体自己调，存在这个媒体里
  const camModeSelect = el('select', 'gal-more-select')
  for (const [value, label] of [['fit', '自动（包围盒居中）'], ['fixed', '固定相机'], ['widget', '原版（Aku）']]) { const option = el('option', '', label); option.value = value; camModeSelect.append(option) }
  camModeSelect.title = '自动：把骨架整个放进舞台居中；固定相机：世界窗口宽 / 中心点按下面的数字，每个骨骼单位 = 舞台宽 / 窗口宽 个像素，脚本里的 x / y / 缩放按它摆；原版（Aku）：照 Aku 查看器的 spine-widget（2.2 倍窗口、底边偏移 120，水平按包围盒居中）'
  const camModeRow = el('label', 'gal-more-field')
  camModeRow.append(el('span', '', '角色摆放'), camModeSelect)
  const camNumber = (title, step) => { const input = el('input', 'gal-more-number'); input.type = 'number'; input.step = String(step); input.title = title; return input }
  const camWidth = camNumber('世界窗口宽（骨骼单位）：每个单位 = 舞台宽 / 这个数 个像素；Girls Creation R Viewer 是 1920', 10)
  const camCx = camNumber('相机中心 X（骨骼单位）：Girls Creation R Viewer 是 0', 10)
  const camCy = camNumber('相机中心 Y（骨骼单位，y 向上）：Girls Creation R Viewer 是 900；原点在画面中心的骨架（CG）一般是 0', 10)
  const camRow = el('div', 'gal-more-field gal-cam-row')
  camRow.append(el('span', '', '窗口宽'), camWidth, el('span', '', '中心 X'), camCx, el('span', '', '中心 Y'), camCy)
  // 混合模式（骨骼里有 additive / multiply / screen 的槽才显示）：有的显卡驱动上这几种混合会画成白屏——换成「加色改普通」或「全部按普通」试试；按媒体存
  const blendSelect = el('select', 'gal-more-select')
  for (const [value, label] of [['native', '原样'], ['noAdditive', '加色(additive)改按普通'], ['allNormal', '全部按普通']]) { const option = el('option', '', label); option.value = value; blendSelect.append(option) }
  blendSelect.title = '骨骼里的 additive / multiply / screen 槽怎么画：原样；加色改按普通；全部按普通。画面发白 / 全白时试试后两个'
  const blendRow = el('label', 'gal-more-field')
  blendRow.append(el('span', '', '混合模式'), blendSelect)
  blendRow.hidden = true
  // 角色表情（maid 的分层脸骨架）：脚本里写的是预设名（通常 / 喜 / 照れ …），对应到每个部件第几号的表读不到（加密），所以在这里调；按媒体存，也可以复制成配置
  const exprBtn = btn('表情…', '分层脸骨架的表情预设：把脚本里的预设名对应到各部件（眼 / 眉 / 嘴 / 腮红…）第几号；按媒体存', 'gal-expr-btn')
  const exprRow = el('div', 'gal-more-field')
  exprRow.append(el('span', '', '角色表情'), exprBtn)
  exprRow.hidden = true
  // 马赛克层（misttrain：still_configuration.json 里 IsMosaic 的层默认不叠）：这个场景有马赛克层时才出现；改了按媒体存，并按新设置重取这份脚本
  const mosaicInput = el('input')
  mosaicInput.type = 'checkbox'
  mosaicInput.title = '叠上 still_configuration.json 里标成马赛克（IsMosaic）的层（这个媒体自己的设置）'
  const mosaicRow = el('label', 'gal-more-field')
  mosaicRow.append(el('span', '', '显示马赛克层'), mosaicInput)
  mosaicRow.hidden = !(scene?.stats?.mosaic?.total > 0 || scene?.stats?.live2d > 0)
  // E-mote 立绘（Artemis：image/fg/*.psb，FreeMote WebGL SDK 播放）：这个场景有 E-mote 立绘时才出现；默认开，关了 = 用静态立绘（_blog）；按媒体存
  const emoteInput = el('input')
  emoteInput.type = 'checkbox'
  emoteInput.title = '用 E-mote 动态立绘（眨眼 / 表情 / 摇晃）；关了就用静态立绘。要服务端转好 PSB 并且有 E-mote 运行时（构建时下载），缺了会自动用静态立绘（这个媒体自己的设置）'
  const emoteRow = el('label', 'gal-more-field')
  emoteRow.append(el('span', '', 'E-mote 立绘'), emoteInput)
  emoteRow.hidden = !(scene?.stats?.emote?.resolved > 0)
  const backBtn = btn('返回', '退出沉浸并离开这个媒体', 'gal-back gal-imm-only')
  const lockBtn = btn('🔒', '', 'gal-lock')
  const note = el('span', 'muted gal-note', '')
  note.setAttribute('role', 'button')
  note.tabIndex = 0
  bar.append(upBtn, prevBtn, count, nextBtn, contBtn, autoBtn, autoSelBtn, fastBtn, markPrevBtn, markNextBtn, transBtn, ttsBtn, logBtn, replayBtn, cfgBtn, chPrevBtn, chNextBtn, lockBtn, backBtn, note)

  // 设置弹层（原来的 ⚙ 设置和「更多」菜单合在这里）：显示 / 音频 / 播放 / 画面 四组。.gal-more 和 .gal-settings 两个类都留着
  // 立绘大小 / 偏移（只对 stand 立绘，Spine 角色不受影响）：存在这个媒体里
  const standNumber = (title, step, min, max) => { const input = el('input', 'gal-more-number'); input.type = 'number'; input.step = String(step); input.min = String(min); input.max = String(max); input.title = title; return input }
  const standScaleInput = standNumber('立绘整体缩放（百分比，100 = 原样；绕画面底边中心缩放）', 5, 20, 400)
  const standXInput = standNumber('立绘整体水平偏移（1920×1080 设计像素，正 = 向右）', 10, -1920, 1920)
  const standYInput = standNumber('立绘整体垂直偏移（1920×1080 设计像素，正 = 向下）', 10, -1080, 1080)
  const standResetBtn = btn('重置', '立绘大小 / 偏移恢复默认', 'gal-more-btn')
  const standRow = el('div', 'gal-more-field')
  standRow.append(el('span', '', '立绘'), standScaleInput, el('span', '', '%'), el('span', '', '偏移'), standXInput, standYInput, standResetBtn)
  const settings = el('div', 'gal-settings gal-more')
  settings.hidden = true
  const detailBtn = btn('详情', '当前游戏、场景标题和标签', 'gal-detail-btn')
  detailBtn.hidden = !onDetails
  detailBtn.addEventListener('click', (event) => { event.stopPropagation(); settings.hidden = true; onDetails?.() })
  const range = (min, max, step, title) => { const r = el('input'); r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String(step); r.title = title; return r }
  const row = (label, control, valueEl) => { const r = el('label', 'gal-set-row'); r.append(el('span', 'gal-set-label', label), control); if (valueEl) r.append(valueEl); return r }
  const opacityRange = range(0, 100, 5, '文本框背景不透明度')
  const opacityValue = el('span', 'gal-set-value', '')
  const bgmRange = range(0, 1, 0.02, 'BGM 音量（滑块位置，实际增益 = 位置²）')
  const audioRanges = {}   // 组 key → { range, value }
  for (const g of AUDIO_GROUPS) audioRanges[g.key] = { range: range(0, 1, 0.02, g.title), value: el('span', 'gal-set-value', '') }
  const bgmValue = el('span', 'gal-set-value', '')
  const checkRow = (label, title) => { const input = el('input'); input.type = 'checkbox'; const r = el('label', 'gal-set-row gal-set-check'); r.title = title; r.append(el('span', 'gal-set-label', label), input); return { row: r, input } }
  const fastResumeCtl = checkRow('快进：选完选项后继续', '快进（工具栏的「快进」按钮）遇到选项时：不勾 = 停下；勾上 = 等你选完后接着快进')
  const autoNextCtl = checkRow('看完后自动进入下一章', '一章看完（自动 / 快进 / 点到最后一句）：不勾 = 回列表或停在「继续下一章」；勾上 = 直接进入下一章，自动播放 / 快进的状态也带过去')
  const autoTransCtl = checkRow('自动翻译：自动播放等译文', '开着：自动播放翻到下一句之前，如果这一句的译文还没翻好就等（最多等下面的秒数）；关着：不等，译文晚到就晚点显示。快进不受影响')
  const blockInput = el('input')
  blockInput.type = 'number'
  blockInput.min = '0'
  blockInput.max = String(GAL_SETTINGS.translateBlockMax)
  blockInput.step = '1'
  blockInput.className = 'gal-set-number'
  blockInput.title = '自动播放等译文 / 等朗读的声音最多等几秒；0 = 一直等到好（失败 / 服务不可用时不会死等，直接放行）。自动翻译和朗读共用'
  const colorInput = el('input')
  colorInput.type = 'color'
  colorInput.className = 'gal-set-color'
  colorInput.title = '译文那一行的颜色（只改这台设备；「恢复默认」= 跟服务端设置 / 内置浅绿）'
  const colorReset = btn('恢复默认', '清掉这台设备上的译文颜色，回到服务端设置的颜色（没设就是内置浅绿）', 'gal-set-color-reset')
  const colorRow = el('label', 'gal-set-row')
  colorRow.append(el('span', 'gal-set-label', '译文颜色'), colorInput, colorReset)
  colorRow.hidden = !translate?.enabled
  const blockRow = el('label', 'gal-set-row')
  blockRow.append(el('span', 'gal-set-label', '阻塞最大'), blockInput, el('span', 'gal-set-value', '秒'))
  autoTransCtl.row.hidden = !translate?.enabled
  blockRow.hidden = !translate?.enabled && !tts?.enabled   // 自动翻译 / 朗读共用
  const ttsSourceSelect = el('select', 'gal-set-select')
  for (const [value, label] of [['orig', '原文'], ['trans', '译文（需要开翻译）']]) { const o = el('option', '', label); o.value = value; ttsSourceSelect.append(o) }
  ttsSourceSelect.title = '朗读读什么：原文 / 译文（译文翻好了才读，没翻好之前不读）'
  const ttsSourceRow = el('label', 'gal-set-row')
  ttsSourceRow.append(el('span', 'gal-set-label', '朗读内容'), ttsSourceSelect, el('span', 'gal-set-value', ''))
  const ttsVoicedCtl = checkRow('朗读也读有语音的句子', '不勾：游戏本来有语音的句子不朗读（只读没有语音的）；勾上：有语音的也朗读')
  ttsSourceRow.hidden = ttsVoicedCtl.row.hidden = !tts?.enabled
  const delayInput = el('input')
  delayInput.type = 'number'
  delayInput.min = '0'
  delayInput.max = String(GAL_SETTINGS.autoVoiceDelayMax)
  delayInput.step = '0.01'
  delayInput.title = '自动播放时，语音播完后再等多少秒进入下一句（可以小数，如 0.01）。没有语音的句子：按台词长度估一个阅读时间，再乘「这个数 ÷ 默认值 1」——0 = 不等，1 = 估算值，2 = 两倍'
  delayInput.className = 'gal-set-number'
  const delayUnit = el('span', 'gal-set-value', '秒')
  const fontRange = range(Math.round(GAL_SETTINGS.fontScaleMin * 100), Math.round(GAL_SETTINGS.fontScaleMax * 100), 5, '台词字体大小')
  const fontValue = el('span', 'gal-set-value', '')
  const autoChoiceInput = el('input')
  autoChoiceInput.type = 'number'
  autoChoiceInput.min = '-1'
  autoChoiceInput.max = String(GAL_SETTINGS.autoChoiceMax)
  autoChoiceInput.step = '1'
  autoChoiceInput.title = '遇到选项时自动选：-1 不开启；0 随机选一个；1/2/3… 选对应的项（没有这一项就随机）'
  autoChoiceInput.className = 'gal-set-number gal-set-autochoice'
  // 分组标题用 ::before 画（data-title），不占子元素位置：每组里的行序号保持稳定
  const section = (title, ...rows) => { const d = el('div', 'gal-set-section'); d.dataset.title = title; d.append(...rows); return d }
  const nekoGlobalCtl = checkRow('全局启用晃动', '控制此浏览器内所有 NekoSDK 游戏；全局关闭后，各游戏的局部开关都不能开启晃动')
  nekoGlobalCtl.input.classList.add('gal-neko-shake-global-enabled')
  const nekoGlobalFrequency = range(1, 400, 1, '全局频率百分比，与当前游戏的频率相乘')
  const nekoGlobalAmplitude = range(0, 400, 1, '全局幅度百分比，与当前游戏的幅度相乘')
  nekoGlobalFrequency.classList.add('gal-neko-shake-global-frequency')
  nekoGlobalAmplitude.classList.add('gal-neko-shake-global-amplitude')
  const nekoGlobalFrequencyValue = el('span', 'gal-set-value'), nekoGlobalAmplitudeValue = el('span', 'gal-set-value')
  const nekoEffective = el('span', 'gal-neko-shake-effective')
  const nekoShakeCtl = checkRow('当前游戏启用晃动', '只控制 NekoSDK 的循环位置晃动，不影响普通镜头移动、缩放和声音；按当前游戏保存')
  nekoShakeCtl.input.classList.add('gal-neko-shake-enabled')
  const nekoFrequency = range(1, 400, 1, '晃动频率：100% 为脚本速度，25% 为四分之一速度；只影响当前游戏')
  const nekoAmplitude = range(0, 400, 1, '晃动幅度：100% 为脚本位移，25% 为四分之一位移；0% 不晃动')
  nekoFrequency.classList.add('gal-neko-shake-frequency')
  nekoAmplitude.classList.add('gal-neko-shake-amplitude')
  const nekoFrequencyValue = el('span', 'gal-set-value'), nekoAmplitudeValue = el('span', 'gal-set-value')
  const nekoShakeSection = section('循环晃动', nekoGlobalCtl.row, row('全局频率', nekoGlobalFrequency, nekoGlobalFrequencyValue), row('全局幅度', nekoGlobalAmplitude, nekoGlobalAmplitudeValue), nekoShakeCtl.row, row('当前游戏频率', nekoFrequency, nekoFrequencyValue), row('当前游戏幅度', nekoAmplitude, nekoAmplitudeValue), row('实际效果（全局 × 当前游戏）', nekoEffective))
  nekoShakeSection.hidden = scene.adapter !== 'nekosdk::advscript2' && !scene.steps.some(step => step.commands.some(c => isNekoShake(c.cycle)))
  settings.append(
    section('显示', row('字体大小', fontRange, fontValue), row('文本框透明度', opacityRange, opacityValue), colorRow, detailBtn, immBtn, fsBtn),
    section('音频', row('BGM 音量', bgmRange, bgmValue), ...AUDIO_GROUPS.map((g) => { const r = row(`${g.label}音量`, audioRanges[g.key].range, audioRanges[g.key].value); r.dataset.audioGroup = g.key; audioRanges[g.key].row = r; return r })),
    section('播放', row('自动：语音播完后等', delayInput, delayUnit), row('自动选择（-1 关 / 0 随机 / 1 2 3）', autoChoiceInput), fastResumeCtl.row, autoNextCtl.row, autoTransCtl.row, blockRow, ttsSourceRow, ttsVoicedCtl.row),
    section('画面', animRow, slowRow, fpsRow, seamRow, movieBrightnessCtl.row, movieContrastCtl.row, standRow, cgZoomRow, zoomRow, centerRow, camModeRow, camRow, blendRow, exprRow, mosaicRow, emoteRow),
    nekoShakeSection,
  )
  hud.append(box)
  // 工具栏不再叠在舞台里：放在舞台下面、播放器最底部，和列表页底部固定条同一个位置、同一个顺序（↑ 在最左）
  const barWrap = el('div', 'gal-bar-wrap')
  barWrap.append(bar, settings)
  world.append(...layers, movie)
  stage.append(world, black, flashEl, hud)
  const logPanel = el('div', 'gal-log')
  logPanel.hidden = true
  const choiceBox = el('div', 'gal-choices')   // 选项：画面正中，竖排
  choiceBox.hidden = true
  const diagPanel = el('div', 'gal-log gal-diag')   // 点右下角提示展开：未渲染的指令 / 缺资源 / Spine 状态，可复制
  diagPanel.hidden = true
  const exprPanel = el('div', 'gal-log gal-expr')   // 「更多 → 表情…」：表情预设面板
  exprPanel.hidden = true
  stage.append(logPanel, diagPanel, exprPanel, choiceBox)
  // 舞台外面包一层：沉浸 / 全屏时靠它按「去掉底栏后剩下的高度」定舞台大小（舞台 16:9，宽高都不超过这一层），底栏永远不会被挤出屏幕
  const stageArea = el('div', 'gal-stage-area')
  stageArea.append(stage)
  const barHot = el('div', 'gal-bar-hot')   // 底栏没锁定时：鼠标移到最下沿，底栏滑出来
  root.append(stageArea, barHot, barWrap)
  attachBarLock({ root, button: lockBtn })
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => root.style.setProperty('--gal-bar-h', `${Math.ceil(barWrap.getBoundingClientRect().height)}px`)).observe(barWrap)
  container.replaceChildren(root)
  const transitionNode=reader.node?.id||reader.section?.sectionId||''
  const transitionFrame=loadGalTransitionFrame(interactionView,transitionNode)
  if(transitionFrame){Object.assign(transitionFrame.style,{position:'absolute',top:'0',left:'0',zIndex:'30',width:'100%'});root.append(transitionFrame)}
  let transitionReleased=false
  const releaseTransitionFrame=()=>{if(!transitionFrame||transitionReleased)return;transitionReleased=true;transitionFrame.remove();clearGalTransitionFrame(interactionView,transitionNode,transitionFrame.dataset.transitionToken)}
  if (!hasSteps) stage.append(empty)

  // ---------- 文本框：固定 2 行高，太长就缩字号 ----------
  // 文本区高度在 CSS 里固定 = 2 行（按当前字体大小设置），名牌也是固定位置，所以文本框的矩形在任何一步都不变。
  // 台词放不下时只缩台词字号（--gal-fit，相对用户设置的字号，二分查找，最小 FIT_MIN）；到最小还放不下就保持最小并允许滚动（完整台词在记录里）。
  // 只在换台词 / 舞台尺寸变化 / 改字体大小时量一次（二分是对一个小元素读 scrollHeight，不会每帧重排）
  const FIT_MIN = pd.minFitScale ?? GAL_SETTINGS.fitMin
  let fitRaf = 0
  const overflows = () => textEl.scrollHeight > textEl.clientHeight + 1
  function fitText() {
    cancelAnimationFrame(fitRaf)
    fitRaf = 0
    textEl.classList.remove('gal-text-scroll')
    textEl.style.removeProperty('--gal-fit')
    textEl.scrollTop = 0
    if (box.hidden || !textEl.clientHeight || !overflows()) return
    textEl.style.setProperty('--gal-fit', String(FIT_MIN))
    if (overflows()) { textEl.classList.add('gal-text-scroll'); return }
    let lo = FIT_MIN   // lo 放得下，hi 放不下
    let hi = 1
    for (let i = 0; i < 6; i += 1) {
      const mid = (lo + hi) / 2
      textEl.style.setProperty('--gal-fit', String(mid))
      if (overflows()) hi = mid
      else lo = mid
    }
    textEl.style.setProperty('--gal-fit', String(lo))
  }
  const scheduleFit = () => { if (!fitRaf) fitRaf = requestAnimationFrame(fitText) }
  if (typeof ResizeObserver === 'function') new ResizeObserver(scheduleFit).observe(stage)

  // ---------- 音频 ----------
  let bgmVolume = loadVolume('bgm', 0.7)   // 滑块位置；0.7² ≈ 旧默认线性 0.5 的响度
  const legacyVolume = loadVolume('se', 1)
  const vol = Object.fromEntries(AUDIO_GROUPS.map((g) => [g.key, loadVolume(g.key, legacyVolume)]))   // 组 key → 滑块位置
  const gainOf = (key) => volumeGain(vol[key])
  const usedOps = new Set(scene.steps.flatMap((step) => step.commands.map((c) => c.op === 'bgvoice' && ['voice','bgse'].includes(c.kind) ? c.kind : c.op)))
  for(const step of scene.steps)for(const c of step.commands)if(c.eventAudio)for(const mapping of Object.values(c.eventAudio)){if(mapping.sounds?.length)usedOps.add('se');if(mapping.voices?.length)usedOps.add('voice')}
  for (const g of AUDIO_GROUPS) audioRanges[g.key].row.hidden = g.always === 'tts' ? !tts?.enabled : !g.ops.some((op) => usedOps.has(op))
  bgmRange.value = String(bgmVolume)
  for (const g of AUDIO_GROUPS) { audioRanges[g.key].range.value = String(vol[g.key]); }
  const pct = (p) => `${Math.round(p * 100)}%`
  bgmValue.textContent = pct(bgmVolume)
  for (const g of AUDIO_GROUPS) audioRanges[g.key].value.textContent = pct(vol[g.key])
  let slowFactor = loadNumber(GAL_SETTINGS.slowKey, GAL_SETTINGS.slowDefault, GAL_SETTINGS.slowMin, 1)
  slowInput.value = String(slowFactor)
  slowInput.addEventListener('change', () => {
    const n = Number(slowInput.value)
    slowFactor = Number.isFinite(n) ? Math.max(GAL_SETTINGS.slowMin, Math.min(1, n)) : GAL_SETTINGS.slowDefault
    slowInput.value = String(slowFactor)
    try { localStorage.setItem(GAL_SETTINGS.slowKey, String(slowFactor)) } catch { /* 存不了就只在这一页生效 */ }
    if (spineLayer) paintSpines(false)
  })
  const loadFlag = (key) => { try { return localStorage.getItem(key) === '1' } catch { return false } }
  let fastResume = loadFlag(GAL_SETTINGS.fastResumeKey)
  let autoNext = loadFlag(GAL_SETTINGS.autoNextKey)
  fastResumeCtl.input.checked = fastResume
  autoNextCtl.input.checked = autoNext
  fastResumeCtl.input.addEventListener('change', () => { fastResume = fastResumeCtl.input.checked; try { localStorage.setItem(GAL_SETTINGS.fastResumeKey, fastResume ? '1' : '0') } catch { /* 存不了就只在这一页生效 */ } })
  autoNextCtl.input.addEventListener('change', () => { autoNext = autoNextCtl.input.checked; try { localStorage.setItem(GAL_SETTINGS.autoNextKey, autoNext ? '1' : '0') } catch { /* 同上 */ } })
  // ---------- 翻译（原文永远先显示，译文在后台翻好了再填；见 gal-translate.js / library/gal-translate.mjs）----------
  // 译文颜色：本机设置（localStorage）优先，其次服务端设置（translate.color），最后是样式里的内置浅绿；用 CSS 变量，改了不用重绘
  const colorOk = (v) => /^#[0-9a-fA-F]{6}$/.test(String(v || ''))
  const savedColor = () => { try { const v = localStorage.getItem(GAL_SETTINGS.transColorKey); return colorOk(v) ? v.toLowerCase() : '' } catch { return '' } }
  const applyTransColor = () => {
    const color = savedColor() || (colorOk(translate?.color) ? String(translate.color).toLowerCase() : '')
    if (color) transEl.style.setProperty('--gal-trans-color', color); else transEl.style.removeProperty('--gal-trans-color')
    colorInput.value = color || GAL_SETTINGS.transColorDefault
  }
  colorInput.addEventListener('input', () => { try { localStorage.setItem(GAL_SETTINGS.transColorKey, colorInput.value) } catch { /* 存不了就只对这次有效 */ } applyTransColor() })
  colorReset.addEventListener('click', (event) => { event.preventDefault(); try { localStorage.removeItem(GAL_SETTINGS.transColorKey) } catch { /* 同上 */ } applyTransColor() })
  applyTransColor()
  let transOn = false
  let autoTrans = loadFlag(GAL_SETTINGS.autoTranslateKey)
  let blockSec = loadNumber(GAL_SETTINGS.translateBlockKey, GAL_SETTINGS.translateBlockDefault, 0, GAL_SETTINGS.translateBlockMax)
  autoTransCtl.input.checked = autoTrans
  blockInput.value = String(blockSec)
  autoTransCtl.input.addEventListener('change', () => { autoTrans = autoTransCtl.input.checked; try { localStorage.setItem(GAL_SETTINGS.autoTranslateKey, autoTrans ? '1' : '0') } catch { /* 同上 */ } })
  blockInput.addEventListener('change', () => {
    const n = Number(blockInput.value)
    blockSec = Number.isFinite(n) && blockInput.value !== '' ? Math.max(0, Math.min(GAL_SETTINGS.translateBlockMax, n)) : GAL_SETTINGS.translateBlockDefault
    blockInput.value = String(blockSec)
    try { localStorage.setItem(GAL_SETTINGS.translateBlockKey, String(blockSec)) } catch { /* 同上 */ }
  })
  const tr = translate?.enabled
    ? createTranslateClient({ lookahead: translate.lookahead ?? 40, chunk: translate.batch ?? 15, contextSize: translate.context ?? 2, onChange: () => { paintTrans(); if (ttsOn && ttsSource === 'trans') { focusTts(true); ttsTryPlay() } } })
    : null
  // 每步的台词（按播放顺序，没台词的步 ''）：给翻译客户端当「这个脚本的句子表」；路径变了（选了选项）重算
  const stepText = (stepIndex) => {
    const commands = scene.steps[stepIndex]?.commands || []
    for (let k = commands.length - 1; k >= 0; k--) { if (commands[k].op === 'text') { const t = segmentsText(commands[k].segments).replace(/\s+/g, ' ').trim(); if (t) return t } }
    return ''
  }
  let pathTextsFor = null
  let pathTexts = []
  const currentText = () => segmentsText(state.text).replace(/\s+/g, ' ').trim()
  function paintTrans() {
    if (!tr || !transOn) { transEl.hidden = true; return }
    const text = currentText()
    if (!text) { transEl.hidden = true; return }
    const v = tr.get(text)
    transEl.hidden = false
    transEl.classList.toggle('gal-trans-wait', v?.state !== 'ok')
    transEl.textContent = v?.state === 'ok' ? v.t : !tr.available ? '（翻译不可用）' : v?.state === 'error' ? '（翻译失败）' : '翻译中…'
  }
  let lastFocusAt = -2
  function focusTrans(force = false) {
    if (!tr || !transOn) return
    if (pathTextsFor !== path) { pathTextsFor = path; pathTexts = path.map(stepText); lastFocusAt = -2 }
    const at = Math.max(0, posNow())
    if (!force && at === lastFocusAt) return
    lastFocusAt = at
    tr.focus({ texts: pathTexts, at })
  }
  function setTranslate(on) {
    transOn = Boolean(on) && Boolean(tr)
    transBtn.classList.toggle('active', transOn)
    transBtn.setAttribute('aria-pressed', String(transOn))
    try { localStorage.setItem(GAL_SETTINGS.translateOnKey, transOn ? '1' : '0') } catch { /* 同上 */ }
    tr?.pause(!transOn || fast)
    paintTrans()
    if (transOn) focusTrans(true)
  }
  transBtn.addEventListener('click', () => setTranslate(!transOn))
  // ---------- 朗读（TTS）：没有语音的句子，原文显示之后后台合成，合成好了再播（见 gal-tts-client.js / library/gal-tts.mjs）----------
  let ttsOn = false
  let ttsSource = (() => { try { return localStorage.getItem(GAL_SETTINGS.ttsSourceKey) === 'trans' ? 'trans' : 'orig' } catch { return 'orig' } })()
  let ttsVoiced = loadFlag(GAL_SETTINGS.ttsVoicedKey)
  ttsSourceSelect.value = ttsSource
  ttsVoicedCtl.input.checked = ttsVoiced
  const ttsClient = tts?.enabled ? createTtsClient({ lookahead: tts.lookahead ?? 6, onChange: () => onTtsChange() }) : null
  const voicedSteps = new Map()
  const stepHasVoice = (stepIndex) => { if (!voicedSteps.has(stepIndex)) voicedSteps.set(stepIndex, (scene.steps[stepIndex]?.commands || []).some((c) => c.op === 'voice' || c.op === 'bgvoice' && c.kind === 'voice' && c.loop === false)); return voicedSteps.get(stepIndex) }
  let speakers = null   // 每步的说话人（没有 speaker 指令的步沿用上一步）
  const speakerAt = (stepIndex) => {
    if (!speakers) {
      speakers = []
      let last = ''
      for (const step of scene.steps) {
        for (const c of step.commands) if (c.op === 'speaker') last = segmentsText(c.segments).replace(/\s+/g, ' ').trim()
        speakers.push(last)
      }
    }
    return speakers[stepIndex] || ''
  }
  // 这个播放位置要读的东西：{ text, speaker, lang }；没有 = null（没台词 / 游戏有语音且没勾「也读」/ 要读译文但译文还没翻好）
  function ttsItemAt(pos) {
    const stepIndex = path[pos]
    if (stepIndex === undefined || (!ttsVoiced && stepHasVoice(stepIndex))) return null
    const original = stepText(stepIndex)
    if (!original) return null
    const useTrans = ttsSource === 'trans' && tr && transOn
    if (!useTrans) return { text: original, speaker: speakerAt(stepIndex), lang: tts.sourceLang || '' }
    const v = tr.get(original)
    return v?.state === 'ok' && v.t ? { text: v.t, speaker: speakerAt(stepIndex), lang: tts.targetLang || '' } : null
  }
  let ttsRecord = null       // { gen, key, audio, endedAt, failed }：当前这一步正在播（或播过）的朗读
  let ttsWaitTimer = 0
  let ttsGaveUp = ''         // 等声音等够了的 key：自动播放不再等它
  let lastTtsFocus = -2
  const ttsCurrent = () => (ttsOn && ttsClient && !fast ? ttsItemAt(posNow()) : null)
  function focusTts(force = false) {
    if (!ttsClient || !ttsOn || fast) return
    const at = Math.max(0, posNow())
    if (!force && at === lastTtsFocus) return
    lastTtsFocus = at
    const list = new Array(path.length).fill(null)
    for (let i = at; i < Math.min(path.length, at + 1 + (tts.lookahead ?? 6)); i++) list[i] = ttsItemAt(i)
    ttsClient.focus({ items: list, at })
  }
  function stopTts() {
    if (ttsRecord?.audio) { try { ttsRecord.audio.pause() } catch { /* 没在播就算了 */ } }
    ttsRecord = null
    clearTimeout(ttsWaitTimer)
    ttsWaitTimer = 0
    ttsGaveUp = ''
  }
  // 当前这一步的声音合成好了、这一步也跑完了、还没播过 → 播（原文早就显示了）
  function ttsTryPlay() {
    if (!ttsClient || !ttsOn || fast || running || skipping || destroyed) return
    const item = ttsCurrent()
    if (!item) return
    if (ttsRecord && ttsRecord.gen === gen) return
    const key = ttsKey(item)
    const v = ttsClient.get(key)
    if (v?.state !== 'ok' || !v.url) return
    const audio = new Audio(v.url)   // 朗读的 url 是服务端的接口路径（不是资源路径，不能走 url()）
    audio.volume = gainOf('tts')
    const record = { gen, key, audio, endedAt: 0, failed: false }
    ttsRecord = record
    clearTimeout(ttsWaitTimer)
    ttsWaitTimer = 0
    audio.addEventListener('ended', () => { record.endedAt = performance.now(); if (ttsRecord === record) scheduleAuto() })
    audio.addEventListener('error', () => { record.failed = true; if (ttsRecord === record) scheduleAuto() })
    audio.play().catch(() => { record.failed = true; if (ttsRecord === record) scheduleAuto() })   // 浏览器拒绝自动播放：按「没有朗读」处理，自动播放不再等它
  }
  function onTtsChange() {
    ttsTryPlay()
    if (ttsOn && !ttsClient.available) scheduleAuto()   // 朗读不可用了：自动播放别再等
  }
  function setTts(on) {
    ttsOn = Boolean(on) && Boolean(ttsClient)
    ttsBtn.classList.toggle('active', ttsOn)
    ttsBtn.setAttribute('aria-pressed', String(ttsOn))
    try { localStorage.setItem(GAL_SETTINGS.ttsOnKey, ttsOn ? '1' : '0') } catch { /* 同上 */ }
    ttsClient?.pause(!ttsOn || fast)
    stopTts()
    if (ttsOn) { focusTts(true); ttsTryPlay() }
    scheduleAuto()
  }
  ttsBtn.addEventListener('click', () => setTts(!ttsOn))
  ttsSourceSelect.addEventListener('change', () => {
    ttsSource = ttsSourceSelect.value === 'trans' ? 'trans' : 'orig'
    try { localStorage.setItem(GAL_SETTINGS.ttsSourceKey, ttsSource) } catch { /* 同上 */ }
    stopTts(); focusTts(true); ttsTryPlay()
  })
  ttsVoicedCtl.input.addEventListener('change', () => {
    ttsVoiced = ttsVoicedCtl.input.checked
    try { localStorage.setItem(GAL_SETTINGS.ttsVoicedKey, ttsVoiced ? '1' : '0') } catch { /* 同上 */ }
    stopTts(); focusTts(true); ttsTryPlay()
  })
  let animSpeed = loadNumber(GAL_SETTINGS.animSpeedKey, GAL_SETTINGS.animSpeedDefault, GAL_SETTINGS.animSpeedMin, GAL_SETTINGS.animSpeedMax)
  animInput.value = String(animSpeed)
  animInput.addEventListener('change', () => {
    const n = Number(animInput.value)
    animSpeed = Number.isFinite(n) && animInput.value !== '' ? Math.max(GAL_SETTINGS.animSpeedMin, Math.min(GAL_SETTINGS.animSpeedMax, n)) : GAL_SETTINGS.animSpeedDefault
    animInput.value = String(animSpeed)
    try { localStorage.setItem(GAL_SETTINGS.animSpeedKey, String(animSpeed)) } catch { /* 存不了就只在这一页生效 */ }
  })
  let frameFps = Math.round(loadNumber(GAL_SETTINGS.frameFpsKey, GAL_SETTINGS.frameFpsDefault, 1, GAL_SETTINGS.frameFpsMax))
  fpsInput.value = String(frameFps)
  let frameSeam = Math.round(loadNumber(GAL_SETTINGS.frameSeamKey, GAL_SETTINGS.frameSeamDefault, 0, GAL_SETTINGS.frameSeamMax))
  seamInput.value = String(frameSeam)
  seamInput.addEventListener('change', () => {
    const n = Math.round(Number(seamInput.value))
    frameSeam = Number.isFinite(n) ? Math.max(0, Math.min(GAL_SETTINGS.frameSeamMax, n)) : GAL_SETTINGS.frameSeamDefault
    seamInput.value = String(frameSeam)
    try { localStorage.setItem(GAL_SETTINGS.frameSeamKey, String(frameSeam)) } catch { /* 存不了就只在这一页生效 */ }
    startFrames(state.bg?.frames ? layers[frontLayer] : null)
  })
  const applyMovieFilter = () => {
    const b = loadNumber(GAL_SETTINGS.movieBrightnessKey, 100, GAL_SETTINGS.movieFilterMin, GAL_SETTINGS.movieFilterMax)
    const c = loadNumber(GAL_SETTINGS.movieContrastKey, 100, GAL_SETTINGS.movieFilterMin, GAL_SETTINGS.movieFilterMax)
    movieBrightnessCtl.input.value = String(b)
    movieContrastCtl.input.value = String(c)
    if (b === 100 && c === 100) world.style.removeProperty('--gal-movie-filter')
    else world.style.setProperty('--gal-movie-filter', `brightness(${b / 100}) contrast(${c / 100})`)
  }
  for (const [ctl, key] of [[movieBrightnessCtl, GAL_SETTINGS.movieBrightnessKey], [movieContrastCtl, GAL_SETTINGS.movieContrastKey]]) {
    ctl.input.addEventListener('change', () => {
      const n = Math.round(Number(ctl.input.value))
      const v = Number.isFinite(n) ? Math.max(GAL_SETTINGS.movieFilterMin, Math.min(GAL_SETTINGS.movieFilterMax, n)) : 100
      try { localStorage.setItem(key, String(v)) } catch { /* 存不了就只在这一页生效 */ }
      applyMovieFilter()
    })
  }
  applyMovieFilter()
  fpsInput.addEventListener('change', () => {
    const n = Math.round(Number(fpsInput.value))
    frameFps = Number.isFinite(n) ? Math.max(1, Math.min(GAL_SETTINGS.frameFpsMax, n)) : GAL_SETTINGS.frameFpsDefault
    fpsInput.value = String(frameFps)
    try { localStorage.setItem(GAL_SETTINGS.frameFpsKey, String(frameFps)) } catch { /* 存不了就只在这一页生效 */ }
    startFrames(state.bg?.frames ? layers[frontLayer] : null)
  })
  // 画面放大：倍率 + 中心，每个媒体（Gal 条目）各存一份，静态画面（still）和角色（actor）各一组；改了马上重画。
  // 当前画面里有静态画面就调静态画面，否则调角色。没按媒体存过的时候，静态画面沿用旧版的全局设置（只读）。
  const viewStorageKey = viewKey ? `${GAL_SETTINGS.viewKeyPrefix}${viewKey}` : ''
  const cleanView = (view) => {
    const unit = (value) => (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1 ? Number(value) : 0.5)
    const zoom = Number(view?.zoom)
    return { zoom: Number.isFinite(zoom) ? Math.max(GAL_SETTINGS.viewZoomMin, Math.min(GAL_SETTINGS.viewZoomMax, zoom)) : GAL_SETTINGS.viewZoomDefault, cx: unit(view?.cx), cy: unit(view?.cy) }
  }
  const cleanCamera = (camera) => {
    const num = (value, fallback, min, max) => (Number.isFinite(Number(value)) && value !== '' && value !== null && value !== undefined ? Math.max(min, Math.min(max, Number(value))) : fallback)
    return { mode: camera?.mode === 'fixed' ? 'fixed' : camera?.mode === 'widget' ? 'widget' : 'fit', width: num(camera?.width, 1920, 100, 20000), cx: num(camera?.cx, 0, -20000, 20000), cy: num(camera?.cy, 900, -20000, 20000) }
  }
  // 立绘整体缩放 / 偏移（这个媒体自己的设置）：scale 0.2~4（1 = 原样）、x / y 设计像素（1920×1080 里；绕画面底边中心缩放）
  const cleanStand = (v) => {
    const n = (value, fallback, min, max) => (Number.isFinite(Number(value)) && value !== '' && value !== null && value !== undefined ? Math.max(min, Math.min(max, Number(value))) : fallback)
    return { scale: n(v?.scale, 1, 0.2, 4), x: n(v?.x, 0, -1920, 1920), y: n(v?.y, 0, -1080, 1080) }
  }
  const loadViews = () => {
    let saved = {}
    try { saved = JSON.parse((viewStorageKey && localStorage.getItem(viewStorageKey)) || '{}') || {} } catch { saved = {} }
    const legacyCenter = String(localStorage.getItem(GAL_SETTINGS.stillCenterKey) || '').split(',').map(Number)
    const legacy = !saved.still && localStorage.getItem(GAL_SETTINGS.stillZoomKey) !== null ? { zoom: Number(localStorage.getItem(GAL_SETTINGS.stillZoomKey)), cx: legacyCenter[0], cy: legacyCenter[1] } : null
    const zoomDefault = pd.zoom !== undefined ? { zoom: pd.zoom } : undefined
    return { still: cleanView(saved.still || legacy || zoomDefault), actor: cleanView(saved.actor || zoomDefault), camera: cleanCamera(saved.camera || (pd.cameraMode ? { mode: pd.cameraMode } : undefined)), blend: ['noAdditive', 'allNormal'].includes(saved.blend) ? saved.blend : 'native', expressions: saved.expressions && typeof saved.expressions === 'object' ? saved.expressions : {}, confirmed: saved.confirmed && typeof saved.confirmed === 'object' ? saved.confirmed : {}, showMosaic: typeof saved.showMosaic === 'boolean' ? saved.showMosaic : undefined, emote: typeof saved.emote === 'boolean' ? saved.emote : undefined, stand: cleanStand(saved.stand), nekoShake: cleanNekoShake(saved.nekoShake) }
  }
  let views = loadViews()
  const loadGlobalNekoShake = () => {
    try { return cleanNekoShake(JSON.parse(localStorage.getItem(NEKO_SHAKE_GLOBAL_KEY) || '{}')) } catch { return cleanNekoShake() }
  }
  let globalNekoShake = loadGlobalNekoShake()
  // 表情预设表：内置初始值（gal-spine.js）← 服务端配置（adapterOptions['girlscreation-tag'].expressions）← 这个媒体自己调的（views.expressions）
  const configExpressions = reader.item?.config?.adapterOptions?.['girlscreation-tag']?.expressions || {}
  const expressionTable = (extra = null) => mergeExpressions(configExpressions, views.expressions, extra)
  mosaicInput.checked = views.showMosaic ?? Boolean(scene?.stats?.mosaic?.shown)
  mosaicInput.addEventListener('change', () => {
    views = { ...views, showMosaic: mosaicInput.checked }
    saveViews()
    live2dLayer?.setMosaic(mosaicInput.checked)
    if (scene?.stats?.mosaic?.total > 0) onReload?.()   // 脚本里的马赛克层要按新设置重取脚本；只有 Live2D 的不用
  })
  emoteInput.checked = views.emote ?? true
  emoteInput.addEventListener('change', () => {
    views = { ...views, emote: emoteInput.checked }
    saveViews()
    paintStand()
  })
  const viewKind = () => (spineLayer?.hasKind?.('still') ? 'still' : spineLayer?.hasKind?.('actor') ? 'actor' : 'still')
  const syncViewInputs = () => {
    const kind = viewKind()
    const view = views[kind]
    zoomLabel.textContent = '角色放大';zoomRow.hidden=kind!=='actor';cgZoomInput.value=String(Math.round(views.still.zoom*100)/100)
    centerLabel.textContent = kind === 'actor' ? '角色中心' : '静图中心'
    zoomInput.value = String(Math.round(view.zoom * 100) / 100)
    centerText.textContent = `${Math.round(view.cx * 100)}%, ${Math.round(view.cy * 100)}%`
    // 角色摆放只在有角色时显示；固定相机才显示三个数字
    const hasActor = Boolean(spineLayer?.hasKind?.('actor'))
    camModeRow.hidden = !hasActor
    camRow.hidden = !hasActor || views.camera.mode !== 'fixed'
    exprRow.hidden = !(spineLayer?.info?.() || []).some((item) => item.kind === 'actor' && item.loaded && (item.animations || []).some((name) => /^(?:eye|eyebrow|eyemain|eyepos|mouse|mouth|cheek|highlight)\//.test(name)))
    camModeSelect.value = views.camera.mode
    blendRow.hidden = !(spineLayer?.info?.() || []).some((item) => item.blends && Object.values(item.blends).some((n) => n > 0))
    blendSelect.value = views.blend
    camWidth.value = String(views.camera.width)
    camCx.value = String(views.camera.cx)
    camCy.value = String(views.camera.cy)
  }
  const applyCamera = () => {
    views = { ...views, camera: cleanCamera({ mode: camModeSelect.value, width: camWidth.value, cx: camCx.value, cy: camCy.value }) }
    syncViewInputs()
    saveViews()
    spineLayer?.setCamera(views.camera)
  }
  for (const input of [camModeSelect, camWidth, camCx, camCy]) input.addEventListener('change', applyCamera)
  blendSelect.addEventListener('change', () => { views = { ...views, blend: blendSelect.value }; saveViews(); spineLayer?.setBlend(views.blend); syncViewInputs(); if (!diagPanel.hidden) renderDiag() })
  const saveViews = () => {
    if (!viewStorageKey) return
    try { localStorage.setItem(viewStorageKey, JSON.stringify(views)) } catch { /* 存不了就只在这一页生效 */ }
  }
  const syncNekoShake = () => {
    const p = views.nekoShake, g = globalNekoShake, effective = combinedNekoShake(p, g)
    nekoGlobalCtl.input.checked = g.enabled
    nekoGlobalFrequency.value = String(g.frequency); nekoGlobalAmplitude.value = String(g.amplitude)
    nekoGlobalFrequencyValue.textContent = g.frequency + '%'; nekoGlobalAmplitudeValue.textContent = g.amplitude + '%'
    nekoGlobalFrequency.disabled = nekoGlobalAmplitude.disabled = !g.enabled
    nekoEffective.textContent = effective.enabled && effective.amplitude > 0 ? `频率 ${Number(effective.frequency.toFixed(2))}% / 幅度 ${Number(effective.amplitude.toFixed(2))}%` : '已关闭'
    nekoShakeCtl.input.checked = p.enabled
    nekoFrequency.value = String(p.frequency); nekoAmplitude.value = String(p.amplitude)
    nekoFrequencyValue.textContent = p.frequency + '%'; nekoAmplitudeValue.textContent = p.amplitude + '%'
    nekoFrequency.disabled = nekoAmplitude.disabled = !p.enabled || !g.enabled
  }
  const applyNekoShake = () => {
    views = { ...views, nekoShake: cleanNekoShake({ enabled: nekoShakeCtl.input.checked, frequency: nekoFrequency.value, amplitude: nekoAmplitude.value }) }
    syncNekoShake(); saveViews(); paintOverlays(true)
  }
  const applyGlobalNekoShake = () => {
    globalNekoShake = cleanNekoShake({ enabled: nekoGlobalCtl.input.checked, frequency: nekoGlobalFrequency.value, amplitude: nekoGlobalAmplitude.value })
    try { localStorage.setItem(NEKO_SHAKE_GLOBAL_KEY, JSON.stringify(globalNekoShake)) } catch { /* 当前页面仍生效 */ }
    syncNekoShake(); paintOverlays(true)
  }
  const onGlobalNekoShakeStorage = (event) => {
    if (event.key !== NEKO_SHAKE_GLOBAL_KEY && event.key !== null) return
    globalNekoShake = loadGlobalNekoShake()
    syncNekoShake(); paintOverlays(true)
  }
  window.addEventListener('storage', onGlobalNekoShakeStorage)
  nekoGlobalCtl.input.addEventListener('change', applyGlobalNekoShake)
  for (const input of [nekoGlobalFrequency, nekoGlobalAmplitude]) input.addEventListener('input', applyGlobalNekoShake)
  nekoShakeCtl.input.addEventListener('change', applyNekoShake)
  for (const input of [nekoFrequency, nekoAmplitude]) input.addEventListener('input', applyNekoShake)
  syncNekoShake()
  const syncStandInputs = () => { standScaleInput.value = String(Math.round(views.stand.scale * 100)); standXInput.value = String(Math.round(views.stand.x)); standYInput.value = String(Math.round(views.stand.y)) }
  const applyStand = () => {
    views = { ...views, stand: cleanStand({ scale: Number(standScaleInput.value) / 100, x: standXInput.value, y: standYInput.value }) }
    syncStandInputs()
    saveViews()
    standLayer?.setAdjust(views.stand)
  }
  for (const input of [standScaleInput, standXInput, standYInput]) input.addEventListener('change', applyStand)
  standResetBtn.addEventListener('click', () => { standScaleInput.value = '100'; standXInput.value = '0'; standYInput.value = '0'; applyStand() })
  syncStandInputs()
  const applyCgZoom=()=>{views={...views,still:cleanView({...views.still,zoom:Number(cgZoomInput.value)})};syncViewInputs();saveViews();spineLayer?.setView('still',views.still)}
  cgZoomInput.addEventListener('change',applyCgZoom);cgZoomReset.addEventListener('click',()=>{cgZoomInput.value='1';applyCgZoom()})
  zoomInput.addEventListener('change', () => {
    const kind = viewKind()
    views = { ...views, [kind]: cleanView({ ...views[kind], zoom: Math.round(Number(zoomInput.value) * 100) / 100 }) }
    syncViewInputs()
    saveViews()
    spineLayer?.setView(kind, views[kind])
  })
  let boxOpacity = loadNumber(GAL_SETTINGS.boxOpacityKey, pd.textOpacity ?? GAL_SETTINGS.boxOpacityDefault, 0, 1)
  let voiceDelay = loadNumber(GAL_SETTINGS.autoVoiceDelayKey, pd.autoDelay ?? GAL_SETTINGS.autoVoiceDelayDefault, 0, GAL_SETTINGS.autoVoiceDelayMax)
  let fontScale = loadNumber(GAL_SETTINGS.fontScaleKey, pd.fontScale ?? GAL_SETTINGS.fontScaleDefault, GAL_SETTINGS.fontScaleMin, GAL_SETTINGS.fontScaleMax)
  let autoChoice = Math.round(loadNumber(GAL_SETTINGS.autoChoiceKey, GAL_SETTINGS.autoChoiceDefault, -1, GAL_SETTINGS.autoChoiceMax))
  let autoChoiceLast = autoChoice >= 0 ? autoChoice : 0
  opacityRange.value = String(Math.round(boxOpacity * 100))
  delayInput.value = String(voiceDelay)
  autoChoiceInput.value = String(autoChoice)
  fontRange.value = String(Math.round(fontScale * 100))
  const applyFont = () => {
    root.style.setProperty('--gal-font-scale', String(fontScale))
    fontValue.textContent = `${Math.round(fontScale * 100)}%`
    fitText()
  }
  applyFont()
  const applyAutoChoiceButton = () => {
    autoSelBtn.classList.toggle('active', autoChoice >= 0)
    autoSelBtn.textContent = autoChoice < 0 ? '自选' : autoChoice === 0 ? '自选:随机' : `自选:${autoChoice}`
  }
  applyAutoChoiceButton()
  const applyOpacity = () => {
    root.style.setProperty('--gal-box-alpha', String(boxOpacity))
    opacityValue.textContent = `${Math.round(boxOpacity * 100)}%`
    // 背景很透明时文字直接压在画面上：加一层深色字影保证能读
    root.classList.toggle('gal-clear', boxOpacity < 0.45)
  }
  applyOpacity()
  let bgmPaused = false
  let bgmAudio = null
  let bgmSrc = ''
  let bgmLoopKey = ''
  let voiceAudio = null, voiceRecord = null
  let wantBgm = true   // 播放器不可见时暂停，可见了再恢复

  const markMissing = (src) => { missing.add(src); updateNote() }
  let bgseAudio = null
  let bgseSrc = ''
  function setBgse(spec) {
    const src = spec?.src || ''
    if (src === bgseSrc && (!spec || bgseAudio?.loop === Boolean(spec.loop))) return
    bgseAudio?.pause()
    bgseAudio = null
    bgseSrc = src
    if (!src) return
    const audio = new Audio(url(src))
    audio.loop = Boolean(spec.loop)
    audio.volume = gainOf('bgse')
    audio.addEventListener('error', () => markMissing(src))
    bgseAudio = audio
    if (wantBgm) audio.play().catch(() => {})
  }
  // 背景人声：多个槽同时循环播放（BG_VOICE / BG_VOICE_STOP）；状态里是 { 槽: { src, volume } }，这里让实际在播的和状态一致
  const bgVoices = new Map()   // 槽 → { src, audio, volume }
  function setBgVoices(spec = {}) {
    for (const [slot, voice] of [...bgVoices]) {
      if (spec[slot]?.src === voice.src && spec[slot]?.token === voice.token && (spec[slot]?.loop !== false) === voice.audio.loop) continue
      voice.audio.pause()
      bgVoices.delete(slot)
    }
    for (const [slot, want] of Object.entries(spec)) {
      if (bgVoices.has(slot) || !want?.src) continue
      const audio = new Audio(url(want.src))
      audio.loop = want.loop !== false
      audio.playbackRate = Math.max(.5,Math.min(2,Number(want.pitch)||1))
      audio.volume = Math.max(0, Math.min(1, gainOf(want.kind || 'bgvoice') * (Number.isFinite(Number(want.volume)) ? Number(want.volume) : 1)))
      audio.addEventListener('error', () => markMissing(want.src))
      bgVoices.set(slot, { src: want.src, token: want.token, kind: want.kind || 'bgvoice', audio, volume: want.volume })
      let record=null
      if(want.kind==='voice' && want.loop===false){
        record={step:gen,endedAt:0,failed:fast};stepVoice=record;bgVoices.get(slot).record=record
        audio.addEventListener('ended',()=>{record.endedAt=performance.now();if(stepVoice===record)scheduleAuto()})
        audio.addEventListener('error',()=>{record.failed=true;if(stepVoice===record)scheduleAuto()})
      }
      if (wantBgm && !(fast && record)) audio.play().catch(() => {if(record){record.failed=true;if(stepVoice===record)scheduleAuto()}})
    }
  }
  // 文本框显示 / 隐藏（UI_DISP）：隐藏时文本框透明且不挡点击
  function paintUi(instant, seconds = 0) {
    box.style.transition = instant || !seconds ? 'none' : `opacity ${seconds}s linear`
    box.style.opacity = state.ui ? '' : '0'
    box.style.pointerEvents = state.ui ? '' : 'none'
  }
  // 画面抖动（EFFECT_QUAKE / SCREEN_SHAKE）：纯装饰，不进状态
  let shakeAnimation = null
  function stopShake() { shakeAnimation?.cancel(); shakeAnimation = null }
  function playShake(command) {
    if (typeof world.animate !== 'function') return
    stopShake()
    if (command.native === 'rpgmaker') {
      const values = rpgShakeFrames(command.power, command.speed, command.frames)
      if (values.length < 2) return
      const size = command.stage || [816, 624], box = stage.getBoundingClientRect()
      const scale = Math.min(box.width / size[0], box.height / size[1])
      const frames = values.map(value => ({ translate: `${value * scale}px 0` }))
      const factor = command.frames > 0 ? command.seconds / (command.frames / 60) : 1
      shakeAnimation = world.animate(frames, { duration: (values.length - 1) / 60 * 1000 * factor, easing: 'linear' })
      return
    }
    const ms = Math.max(100, Math.min(5000, (command.seconds || 0.5) * 1000))
    const amp = Math.max(1, Math.min(30, (Number(command.strength) || 0.2) * 40))
    const axis = command.axis || 'horizontal'
    const frames = []
    for (let k = 0; k <= 10; k++) {
      const d = k === 10 ? 0 : (k % 2 ? -amp : amp) * (1 - k / 10)
      frames.push({ transform: axis === 'vertical' ? `translateY(${d}px)` : axis === 'overall' ? `translate(${d}px, ${-d}px)` : `translateX(${d}px)` })
    }
    shakeAnimation = world.animate(frames, { duration: ms, easing: 'steps(1)' })
  }
  const fadingBgm = new Map()
  function stopBgmFades() {
    for (const [audio, raf] of fadingBgm) { cancelAnimationFrame(raf); audio.pause() }
    fadingBgm.clear()
  }
  function setBgm(src, fade = 0, region = null, loopSrc = '', paused = false) {
    const pauseChanged = bgmPaused !== !!paused
    bgmPaused = !!paused
    // A previous fade already detached its Audio from bgmAudio. A later
    // immediate stop must still silence it, including when bgmSrc is empty.
    if (!src && !fade) stopBgmFades()
    const loopKey = JSON.stringify([region, loopSrc])
    if (src === bgmSrc && loopKey === bgmLoopKey) {
      if (pauseChanged && bgmAudio) {
        if (bgmPaused || !wantBgm) bgmAudio.pause()
        else bgmAudio.play().catch(() => {})
      }
      return
    }
    bgmLoopKey = loopKey
    const old = bgmAudio
    bgmSrc = src
    bgmAudio = null
    if (old) fadeOut(old, fade)
    if (!src) return
    const audio = new Audio(url(src))
    let playingSrc = src
    const interval = Array.isArray(region) && region.length === 2 && region.every(Number.isFinite) && region[0] >= 0 && region[1] > region[0] ? region : null
    audio.loop = !interval && !loopSrc
    if (loopSrc) {
      let body = false
      audio.addEventListener('ended', () => {
        if (body || audio !== bgmAudio || destroyed) return
        body = true; playingSrc = loopSrc; audio.src = url(loopSrc); audio.loop = true; audio.load()
        if (wantBgm && !bgmPaused) audio.play().catch(() => {})
      })
    }
    if (interval) {
      const repeat = () => {
        if (audio !== bgmAudio || destroyed || !wantBgm || bgmPaused) return
        if (audio.ended || audio.currentTime >= interval[1]) { audio.currentTime = interval[0]; audio.play().catch(() => {}) }
      }
      audio.addEventListener('timeupdate', repeat)
      audio.addEventListener('ended', repeat)
    }
    audio.volume = volumeGain(bgmVolume)
    audio.addEventListener('error', () => markMissing(playingSrc))
    bgmAudio = audio
    if (wantBgm && !bgmPaused) audio.play().catch(() => {})   // 没有用户手势时浏览器会拒绝，第一次点击后下一次切换就能响
  }
  function fadeOut(audio, seconds) {
    if (!seconds) { audio.pause(); return }
    const start = audio.volume
    const began = performance.now()
    fadingBgm.set(audio, 0)
    const tick = () => {
      if (!fadingBgm.has(audio)) return
      const t = Math.min(1, (performance.now() - began) / (seconds * 1000))
      audio.volume = start * (1 - t)
      if (t < 1 && !destroyed) fadingBgm.set(audio, requestAnimationFrame(tick))
      else { audio.pause(); fadingBgm.delete(audio) }
    }
    tick()
  }
  // 这一步触发的语音。自动播放要等它播完（再多等 voiceDelay 秒）；放不出来（缺文件 / 浏览器拒绝自动播放）就按没有语音处理
  let stepVoice = null   // { step, endedAt, failed }
  const sfxPlaying=new Set()
  function stopSe(){for(const a of sfxPlaying)a.pause();sfxPlaying.clear()}
  function playOnce(src, kind, spec = {}) {
    const audio = new Audio(url(src))
    audio.volume = gainOf(kind === 'voice' ? 'voice' : 'sfx') * Math.max(0,Math.min(1,Number(spec.volume??1)))
    if(spec.pitch){audio.playbackRate=Math.max(.25,Math.min(4,Number(spec.pitch)||1));audio.preservesPitch=false}
    audio.addEventListener('error', () => markMissing(src))
    let record = null
    if (kind === 'voice') {
      voiceAudio?.pause()
      voiceAudio = audio
      record = { step: gen, endedAt: 0, failed: false }
      voiceRecord = record
      stepVoice = record
      audio.addEventListener('ended', () => { record.endedAt = performance.now(); if (stepVoice === record) scheduleAuto() })
      audio.addEventListener('error', () => { record.failed = true; if (stepVoice === record) scheduleAuto() })
    }
    if(kind==='se'){if(sfxPlaying.size>=64){const old=sfxPlaying.values().next().value;old.pause();sfxPlaying.delete(old)}sfxPlaying.add(audio);const done=()=>sfxPlaying.delete(audio);audio.addEventListener('ended',done,{once:true});audio.addEventListener('error',done,{once:true})}
    audio.play().catch(() => { if(kind==='se')sfxPlaying.delete(audio);if (record) { record.failed = true; if (stepVoice === record) scheduleAuto() } })
    return audio
  }
  function stopVoice() {
    voiceAudio?.pause(); voiceAudio = null
    if (voiceRecord) {
      voiceRecord.endedAt = Math.max(Number.EPSILON, performance.now())
      if (stepVoice === voiceRecord) scheduleAuto()
      voiceRecord = null
    }
  }

  function currentVoiceCommands() {
    return activeCommandsAt(scene,index,choices).filter(c => (c.op === 'voice' || c.op === 'bgvoice' && c.kind === 'voice' && c.loop === false) && c.src)
  }
  function replayVoice() {
    if (destroyed) return
    setFast(false);stopAuto()
    for (const c of currentVoiceCommands()) {
      if (c.op === 'voice') playOnce(c.src,'voice')
      else {
        const voice = bgVoices.get(c.slot)
        if (voice && voice.src === c.src) { if(voice.record){Object.assign(voice.record,{step:gen,endedAt:0,failed:false});stepVoice=voice.record} voice.audio.currentTime=0; voice.audio.play().catch(()=>{if(voice.record){voice.record.failed=true;scheduleAuto()}}) }
        else setBgVoices({...state.bgvoices,[c.slot]:{src:c.src,volume:c.volume,loop:false,kind:'voice',pitch:c.pitch,token:`replay-${Date.now()}`}})
      }
    }
  }
  // ---------- 画面 ----------
  let state = stateAt(scene, -1, choices)
  let frontLayer = 0
  let skipping = false
  let running = false
  let index = -1
  let destroyed = false
  let gen = 0   // 每次重绘/新一步 +1：被取代的 runStep 醒来后看到不一致就直接退出，不再改画面
  let autoTimer = 0
  let auto = false

  // 背景缩放 / 模糊 / 整体缩放平移（BG_SCALE / EFFECT_BG_BLUR / ZOOM）：缩放平移的单位是场景像素（1280×720），按舞台高度折算
  function paintBgFx(live) {
    const k = stage.clientHeight / 720
    const zoom = state.bgZoom
    const fx = state.bgfx
    layers.forEach((layer, index) => {
      const front = index === frontLayer
      const scale = (zoom?.scale || 1) * (front && fx?.scale ? fx.scale : 1)
      const tx = zoom ? zoom.x * k : 0
      const ty = zoom ? zoom.y * k : 0
      const before = layer.style.transform || 'none'
      const after = scale !== 1 || tx || ty ? `translate(${tx.toFixed(2)}px, ${ty.toFixed(2)}px) scale(${scale.toFixed(4)})` : 'none'
      layer.style.transform = after === 'none' ? '' : after
      layer.style.filter = front && fx?.blur ? `blur(${(fx.blur * k).toFixed(2)}px)` : ''
      if (live && front && fx?.scale && fx.seconds > 0 && typeof layer.animate === 'function' && before !== after) {
        layer.animate([{ transform: before }, { transform: after }], { duration: Math.min(60, fx.seconds) * 1000, easing: /^[a-z-]+$/i.test(fx.easing || '') ? fx.easing : 'linear' })
      }
    })
  }
  // 逐帧背景（FRAME_ANIM）：在当前前台层上循环换图，换背景 / 退出时停掉
  let frameTimer = 0
  let frameRun = null   // canvas 帧播放：{ stop() }
  function stopFrames() { clearInterval(frameTimer); frameTimer = 0; frameRun?.stop(); frameRun = null }
  // 胶片背景（bg.film = { ratio, fps, loop, rotate? }）：src 是一张竖排的胶片（文件里每帧宽 × 高 = 1 : ratio，帧数 = 图高 / (图宽 × ratio)），整个舞台高度放一帧，按 fps 往下翻；
  // 帧数要等图加载完才知道。loop = false 播到最后一帧停住；fps <= 1 = 静图（只显示第一帧）。
  // rotate: 90 = 胶片是逆时针转了 90° 存的（Kamihime：原版 Rotozoom(文件, 90)，一帧显示出来是横版 ratio : 1，帧 0 在最左），显示时要转回来
  function paintFilm(layer, bg) {
    layer.querySelectorAll('.gal-film, .gal-frames').forEach((node) => node.remove())
    if (!bg?.film || !bg.src) return null
    const film = el('div', 'gal-film')
    const ratio = Number(bg.film.ratio) > 0 ? Number(bg.film.ratio) : 1
    const rotated = Number(bg.film.rotate) === 90
    film.dataset.rotate = rotated ? '90' : '0'
    film.style.cssText = `position:absolute;top:0;bottom:0;left:50%;transform:translateX(-50%);overflow:hidden;aspect-ratio:${rotated ? `${ratio} / 1` : `1 / ${ratio}`}`
    const strip = el('div', 'gal-film-strip')
    strip.style.cssText = `position:absolute;left:0;top:0;background:url("${url(bg.src)}") no-repeat 0 0 / 100% 100%`
    if (!rotated) strip.style.cssText += ';right:0;bottom:0'
    film.append(strip)
    layer.append(film)
    return film
  }
  function startFilm(layer, bg) {
    const film = layer?.querySelector?.('.gal-film')
    if (!film || !bg?.film) return
    const strip = film.firstElementChild
    const ratio = Number(bg.film.ratio) > 0 ? Number(bg.film.ratio) : 1
    const rotated = film.dataset.rotate === '90'
    const probe = new Image()
    probe.onload = () => {
      if (!film.isConnected) return
      const frames = Math.max(1, Math.round(probe.naturalHeight / (probe.naturalWidth * ratio)))
      let index = 0
      const at = (i) => {
        index = i
        if (rotated) {
          // 条带（宽 = 文件里一帧的宽 → 显示出来的高 bh，高 = 帧数 × 显示出来的帧宽 bw），绕左上角逆时针转 90° 再平移：帧 i 落在 [i × bw, (i + 1) × bw]
          const bw = film.clientWidth
          const bh = film.clientHeight
          strip.style.width = `${bh}px`
          strip.style.height = `${frames * bw}px`
          strip.style.transformOrigin = '0 0'
          strip.style.transform = `translate(${-i * bw}px, ${bh}px) rotate(-90deg)`
        } else {
          strip.style.backgroundSize = `100% ${frames * 100}%`
          strip.style.backgroundPosition = `0 ${frames > 1 ? (i / (frames - 1)) * 100 : 0}%`
        }
      }
      at(0)
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (film.isConnected) at(index) }).observe(film)
      const fps = Number(bg.film.fps)
      if (frames < 2 || !(fps > 1)) return
      clearInterval(frameTimer)
      frameTimer = setInterval(() => {
        let next = index + 1
        if (next >= frames) { if (bg.film.loop === false) { clearInterval(frameTimer); frameTimer = 0; return } next = 0 }
        at(next)
      }, 1000 / fps)
    }
    probe.src = url(bg.src)
  }
  // 逐帧循环（FRAME_ANIM / ANIM_PLAY）：用 canvas 播——每一帧只下载一次、解码成 ImageBitmap，之后只是 drawImage；下一帧没就绪就保持上一帧（canvas 里的像素不会丢），
  // 所以不会再露出背景层的底色（原来每 33ms 换一次 CSS background-image，缓存被禁用 / 被挤掉 / 主线程卡的那一刻新图没取到 = 闪黑）。
  // 首尾混合：第一遍从头播；之后在 [S, n) 里循环，最后 S 帧渐变到开头 S 帧，循环处接得上。
  // 不能用 canvas（没有 createImageBitmap / 位图总量超预算 / 只有一帧）就退回 startFramesCss。
  let frameImages = []
  function startFrames(layer) {
    stopFrames()
    const frames = state.bg?.frames
    if (!layer || !frames?.length) return
    layer.querySelectorAll('.gal-frames').forEach((node) => node.remove())
    if (frames.length < 2 || typeof createImageBitmap !== 'function') { startFramesCss(layer, frames); return }
    const n = frames.length
    const canvas = el('canvas', 'gal-frames')
    layer.append(canvas)
    const g = canvas.getContext('2d')
    const bitmaps = new Array(n).fill(null)   // ImageBitmap / false（取不到）
    let alive = true
    let raf = 0
    let sized = false
    let lastStep = -1
    const closeAll = () => { for (const b of bitmaps) if (b && b.close) b.close() }
    const fallback = () => { alive = false; cancelAnimationFrame(raf); closeAll(); canvas.remove(); frameRun = null; startFramesCss(layer, frames) }
    const load = async (i) => {
      try {
        const response = await fetch(url(frames[i]))
        if (!response.ok) throw new Error(String(response.status))
        const bitmap = await createImageBitmap(await response.blob())
        if (!alive) { bitmap.close?.(); return }
        if (!sized) {
          sized = true
          if (bitmap.width * bitmap.height * 4 * n > GAL_SETTINGS.frameBitmapBudget) { fallback(); return }
          canvas.width = bitmap.width
          canvas.height = bitmap.height
        }
        bitmaps[i] = bitmap
      } catch { if (alive) { bitmaps[i] = false; markMissing(frames[i]) } }
    }
    ;(async () => {   // 按顺序、6 路并发：先到的先能播
      let next = 0
      await Promise.all(Array.from({ length: Math.min(6, n) }, async () => { while (alive && next < n) await load(next++) }))
    })()
    const seam = Math.max(0, Math.min(frameSeam, Math.floor(n / 4)))
    const indexOf = (step) => (step < n ? step : seam + ((step - n) % (n - seam)))
    const draw = (idx) => {
      const bitmap = bitmaps[idx]
      if (!bitmap) return false   // 没就绪：保持上一帧
      g.globalAlpha = 1
      g.drawImage(bitmap, 0, 0)
      if (seam > 0 && idx >= n - seam) {
        const head = bitmaps[idx - (n - seam)]
        if (head) { g.globalAlpha = (idx - (n - seam) + 1) / (seam + 1); g.drawImage(head, 0, 0); g.globalAlpha = 1 }
      }
      return true
    }
    const t0 = performance.now()
    const tick = (now) => {
      if (!alive) return
      const step = Math.floor(((now - t0) * frameFps) / 1000)
      if (step !== lastStep && draw(indexOf(step))) lastStep = step
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    frameRun = { stop() { alive = false; cancelAnimationFrame(raf); closeAll() } }   // canvas 留在层里（淡出时还要看得见最后一帧），下次这一层重画时 paintFilm 会清掉
  }
  // 老办法（回退用）：每一帧的 Image 对象留着；下一帧还没加载 / 解码好就先留在当前这一帧，不换
  function startFramesCss(layer, frames) {
    const images = frames.map((src) => { const image = new Image(); image.src = url(src); image.decode?.().catch(() => {}); return image })
    frameImages = images
    let index = 0
    frameTimer = setInterval(() => {
      const next = (index + 1) % images.length
      if (!images[next].complete || !images[next].naturalWidth) return   // 还没好：这一拍不换
      index = next
      layer.style.backgroundImage = `url("${url(frames[index])}")`
    }, 1000 / frameFps)
  }
  // 背景按原尺寸摆（bg.pos = 左上角，舞台 1280×720 坐标，offset = 平移累计；AdvHD 的长背景图 / 平移）：背景层 CSS 用 background-size / position 的像素值，没有 pos / offset 的背景走样式表里原来的 cover 摆法
  const naturalSizes = new Map()
  const naturalOf = (src) => new Promise((resolve) => {
    if (naturalSizes.has(src)) return resolve(naturalSizes.get(src))
    const probe = new Image()
    probe.onload = () => { const size = { w: probe.naturalWidth, h: probe.naturalHeight }; naturalSizes.set(src, size); resolve(size) }
    probe.onerror = () => resolve(null)
    probe.src = url(src)
  })
  let panAnim = null
  const stopPan = () => { try { panAnim?.cancel() } catch { /* 没有 */ } panAnim = null }
  const nativeAt = (bg, offset) => {
    const k = stage.clientHeight / 720
    const [x, y] = bg.pos || [0, 0]
    return { k, at: (o) => `${((x + o[0]) * k).toFixed(2)}px ${((y + o[1]) * k).toFixed(2)}px` }
  }
  async function placeBg(layer, bg) {
    if (!bg?.src || bg.film || (!bg.pos && !bg.offset)) { layer.style.backgroundSize = ''; layer.style.backgroundPosition = ''; layer.style.backgroundRepeat = ''; return }
    const size = await naturalOf(bg.src)
    if (!size || bg !== state.bg) return
    const { k, at } = nativeAt(bg)
    layer.style.backgroundRepeat = 'no-repeat'
    layer.style.backgroundSize = `${(size.w * k).toFixed(2)}px ${(size.h * k).toFixed(2)}px`
    layer.style.backgroundPosition = at(bg.offset || [0, 0])
  }
  // 背景平移：从 pan.from 到 pan.to，seconds 秒、缓动 pan.ease、delay 秒之后开始；快进 / 瞬时渲染直接到终点
  async function paintBgPan(pan, instant) {
    stopPan()
    const bg = state.bg
    if (!pan || !bg?.src) return
    const layer = layers[frontLayer]
    const size = await naturalOf(bg.src)
    if (!size || bg !== state.bg) return
    const { k, at } = nativeAt(bg)
    layer.style.backgroundRepeat = 'no-repeat'
    layer.style.backgroundSize = `${(size.w * k).toFixed(2)}px ${(size.h * k).toFixed(2)}px`
    if (instant || skipping || !pan.seconds || typeof layer.animate !== 'function') { layer.style.backgroundPosition = at(pan.to); return }
    layer.style.backgroundPosition = at(pan.from)
    const steps = 48
    const frames = []
    for (let i = 0; i <= steps; i++) { const e = easeOf(pan.ease, i / steps); frames.push({ backgroundPosition: at([pan.from[0] + (pan.to[0] - pan.from[0]) * e, pan.from[1] + (pan.to[1] - pan.from[1]) * e]) }) }
    const animation = layer.animate(frames, { duration: pan.seconds * 1000, delay: (pan.delay || 0) * 1000, fill: 'both', easing: 'linear' })
    panAnim = animation
    animation.onfinish = () => { layer.style.backgroundPosition = at(pan.to); animation.cancel(); if (panAnim === animation) panAnim = null }
  }
  // 换背景：新图还没加载 + 解码好就先让旧画面留着（新层先放着不显示），好了再切 / 淡入——以前一设 background-image 就把旧层淡成透明，图没好中间闪一下黑（逐帧动画 / 一连串背景最明显）。
  // 样式（背景图 / 尺寸 / 位置）和 frontLayer 仍然同步设好，只有「显示出来」那一下等
  const readyImages = new Set()
  const decoding = new Map()
  const decodeImage = (src) => {
    if (readyImages.has(src)) return Promise.resolve()
    if (!decoding.has(src)) {
      const image = new Image()
      image.src = url(src)
      decoding.set(src, (image.decode ? image.decode() : new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject })).then(() => { readyImages.add(src); decoding.delete(src) }, () => { decoding.delete(src) }))
    }
    return decoding.get(src)
  }
  let bgToken = 0
  function paintBg(bg, fade, instant) {
    stopFrames()
    stopPan()
    const next = layers[1 - frontLayer]
    const prev = layers[frontLayer]
    const seconds = instant ? 0 : bg?.frames ? Math.max(fade || 0, GAL_SETTINGS.frameFadeSeconds) : fade   // 帧动画背景换进来 / 切到别的背景走交叉淡入（脚本没写渐变也至少 0.3 秒）
    const apply = (layer) => {
      paintFilm(layer, bg)
      layer.style.backgroundImage = bg?.film ? 'none' : bg?.src ? (bg.over ? `url("${url(bg.over)}"), url("${url(bg.src)}")` : `url("${url(bg.src)}")`) : 'none'
      layer.style.backgroundColor = bg?.color ? `rgb(${bg.color.join(',')})` : bg?.src ? '#0b0f17' : 'transparent'
      placeBg(layer, bg)
    }
    for (const src of [bg?.src, bg?.over]) {
      if (!src) continue
      const probe = new Image()
      probe.onerror = () => markMissing(src)
      probe.src = url(src)
    }
    apply(next)
    next.style.transition = 'none'
    const need = instant ? [] : [bg?.src, bg?.over].filter((src) => typeof src === 'string' && src && !readyImages.has(src))
    const token = ++bgToken
    const reveal = () => {
      if (!seconds) {
        next.style.opacity = bg ? '1' : '0'
        prev.style.transition = 'none'
        prev.style.opacity = '0'
        return
      }
      void next.offsetWidth
      next.style.transition = `opacity ${seconds}s linear`
      next.style.opacity = bg ? '1' : '0'
      prev.style.transition = `opacity ${seconds}s linear`
      prev.style.opacity = '0'   // bgoff 时旧层淡出、新层本来就是透明
    }
    next.style.opacity = '0'
    frontLayer = 1 - frontLayer
    if (bg?.frames) startFrames(layers[frontLayer])
    if (bg?.film) startFilm(layers[frontLayer], bg)
    if (!need.length) { reveal(); return }
    Promise.race([Promise.all(need.map(decodeImage)), new Promise((resolve) => setTimeout(resolve, 1200))]).then(() => { if (token === bgToken && !destroyed) reveal() })
  }

  function paintText() {
    renderSegments(nameplate, state.speaker)
    nameplate.classList.toggle('gal-name-empty', !segmentsText(state.speaker).trim())   // 不用 hidden：全局 [hidden] 是 display:none，名牌要继续占位
    renderSegments(textEl, state.text)
    const hasText = Boolean(segmentsText(state.text).trim())
    box.hidden = !hasText
    fitText()
    paintTrans()   // 译文在原文之后画（原文已经在上面画完了）
  }

  // 白屏（FADE_OUT2,white 淡到白并保持）：用闪屏那一层，保持时 opacity = 1；wash（白屏渐退）开始时先清掉它，让动画接手
  function paintWhite(instant, seconds = 0) {
    flashEl.style.backgroundColor = 'white'
    flashEl.style.transition = instant || !seconds ? 'none' : `opacity ${seconds}s linear`
    flashEl.style.opacity = state.white ? '1' : '0'
  }
  function paintBlack(instant, seconds = 0) {
    black.style.transition = instant || !seconds ? 'none' : `opacity ${seconds}s linear`
    black.style.opacity = state.black ? '1' : '0'
  }

  // 视频：同一个视频不重新设 src（以前每一步都重设 → 每步黑一下）；换视频时在另一个 <video> 里先加载到第一帧再换过去（旧的画面留着直到新的就绪，不再先黑后出）；
  // 预载的视频（preloadNext）直接拿来用
  const spareVideos = new Map()   // 资源路径 → 预载好的 <video>（没挂进页面）
  function paintMovie(instant) {
    if (!state.movie) { movie.pause(); movie.hidden = true; movie.removeAttribute('src'); delete movie.dataset.src; return }
    const { srcs, loop, rate, fade, poster } = state.movie
    const first = url(srcs[0])
    const configure = (video) => {
      let i = 0
      // Native fallback art remains visible while an on-demand video loads or fails.
      if (poster) video.poster = url(poster)
      else video.removeAttribute('poster')
      video.muted = false
      video.volume = gainOf('movie')
      video.loop = srcs.length === 1 && loop
      video.onerror = () => markMissing(srcs[i])
      video.onended = () => {
        i += 1
        if (i < srcs.length) { video.src = url(srcs[i]); video.dataset.src = url(srcs[i]); video.playbackRate = rate || 1; video.loop = i === srcs.length - 1 && loop; video.play().catch(() => {}) }
      }
    }
    if (movie.dataset.src === first && !movie.hidden) {   // 还是这个视频：不动（保留播放进度），只同步音量 / 循环 / 速度
      if (poster) { const src = url(poster); if (movie.poster !== src) movie.poster = src }
      else movie.removeAttribute('poster')
      movie.volume = gainOf('movie')
      movie.loop = srcs.length === 1 && loop
      if (movie.playbackRate !== (rate || 1)) movie.playbackRate = rate || 1
      if (movie.paused && !movie.ended) movie.play().catch(() => {})
      return
    }
    const old = movie
    const next = spareVideos.get(srcs[0]) || newVideo()
    spareVideos.delete(srcs[0])
    configure(next)
    if (next.dataset.src !== first) { next.src = first; next.dataset.src = first }
    next.preload = 'auto'
    next.playbackRate = rate || 1   // src 一换浏览器会把速度重置，所以每次设 src 之后都要再设
    let shown = false
    const show = () => {
      if (shown) return
      shown = true
      const crossfade = fade > 0 && !instant && !old.hidden && old.getAttribute('src') && old !== next   // 脚本的 time = 换视频的交叉淡入：新的从透明淡到不透明盖住旧的，旧的一直播到盖满
      if (crossfade) { next.style.transition = 'none'; next.style.opacity = '0' }
      next.hidden = false
      next.play().catch(() => {})
      if (!crossfade) { next.style.opacity = ''; next.style.transition = ''; if (old !== next) { old.pause(); old.removeAttribute('src'); old.remove() } return }
      // 必须强制重排一次再设过渡：元素刚从 display:none 出来，没有「之前的样式」可比，直接（含 rAF 里）设 opacity 1 不会触发过渡 = 硬切
      void next.offsetWidth
      next.style.transition = `opacity ${fade}s linear`
      next.style.opacity = '1'
      setTimeout(() => { old.pause(); old.removeAttribute('src'); old.remove(); next.style.transition = ''; next.style.opacity = '' }, fade * 1000 + 50)
    }
    old.after(next)
    movie = next
    if (instant || poster) { show(); return }   // 有原生备用图时先显示它，不等视频首帧才揭开黑底
    if (next.readyState >= 2) show()
    else { next.addEventListener('loadeddata', show, { once: true }); setTimeout(show, 3000) }   // 3 秒还没第一帧也换过去（别卡住）
  }

  // Spine：第一次要画骨骼时才建 canvas / 加载运行时；运行时不在就提示，不影响别的
  let spineLayer = null
  syncViewInputs()   // spineLayer 声明在这里，所以到这儿才能第一次刷新放大 / 中心的输入框
  let spineUnavailable = false
  const unavailableRuntimes = new Set()   // 缺哪几个版本的运行时
  const spineErrors = new Map()           // 骨骼路径 → { kind: version|parse, version, runtime, message }（文件都取到了但不能用）
  const spineEventAudio=createSpineEventAudio({url,gain:gainOf,onError:error=>{scene.stats||={};scene.stats.notes||=[];scene.stats.notes.push(error.message);updateNote()},onVoice:request=>{if(!request.valid()||!wantBgm||fast){request.done();return}const audio=playOnce(request.src,'voice'),done=()=>request.done();audio.addEventListener('ended',done,{once:true});audio.addEventListener('error',done,{once:true});return()=>{audio.pause();done()}}})
  function paintSpines(live) {
    spineEventAudio.sync(state.spines)
    const any = Object.keys(state.spines).length > 0
    if (!spineLayer && !any) return
    if (!spineLayer) {
      spineLayer = createSpineLayer({ parent: world, url, onEvent:event=>{if(wantBgm&&!fast)spineEventAudio.event(event)}, onMissing: markMissing, onUnavailable: (version) => { spineUnavailable = true; if (version) unavailableRuntimes.add(version); updateNote() }, onError: (error) => { spineErrors.set(error.src, error); updateNote() } })
      if (!wantBgm) spineLayer.setPaused(true)
    }
    spineLayer.set(state.spines, { live, slow: slowFactor, view: { still: views.still, actor: views.actor, camera: views.camera, blend: views.blend, expressions: expressionTable() } }).then(() => { if (!destroyed) { syncViewInputs(); updateNote() } })
  }
  let rpgUiLayer=null
  function paintRpgUi(){ if(!rpgUiLayer&&!Object.keys(state.rpgUi||{}).length)return; rpgUiLayer ||= createRpgUiLayer(world);const stage=Object.values(state.rpgUi||{}).find(s=>s.stage)?.stage||state.rpgMap?.stage||[816,624];rpgUiLayer.set(state,stage) }
  let rpgMapLayer=null
  function paintRpgMap(live=false){
    if(!rpgMapLayer&&!state.rpgMap)return Promise.resolve()
    if(!rpgMapLayer){rpgMapLayer=createRpgMakerMapLayer({parent:world,url,onMissing:markMissing});if(!wantBgm)rpgMapLayer.setPaused(true)}
    return rpgMapLayer.set(state.rpgMap,{live})
  }
  // Live2D（live2d 指令：KiriKiri 的 .l2d）：第一次要画时才建 canvas；在背景 / 视频之上、立绘 / 骨骼之下
  let live2dLayer = null
  const live2dLoading=new Set(),live2dErrors=new Map()
  function paintLive2d() {
    if (!live2dLayer && !state.live2d && !Object.keys(state.live2ds||{}).length) return
    if (!live2dLayer) {
      live2dLayer = createLive2dLayers({ parent: world, before: movie.nextSibling, url, onMissing: markMissing, onLoading:(src,active)=>{if(active){live2dLoading.add(src);live2dErrors.delete(src)}else live2dLoading.delete(src);updateNote()},onError:error=>{live2dErrors.set(error.src,error.message);updateNote()}, onUnavailable: () => { live2dUnavailable = true; updateNote() } })
      if (!wantBgm) live2dLayer.setPaused(true)
    }
    live2dLayer.setMosaic(views.showMosaic ?? false)   // Live2D 的马赛克网格：默认不显示，和「显示马赛克层」同一个开关
    live2dLayer.set({default:state.live2d,...state.live2ds})
  }
  let live2dUnavailable = false
  // 立绘（stand 指令，renpy-minashigo；带 slot / atlas 的按槽位立绘）：第一次要画时才建 canvas；放在背景和视频之上、Spine 之下
  // 叠加层（overlay 指令：静态图 / 矩形）：同样第一次要画时才建，画在立绘之上。两层共用一份图 / 图集缓存
  let standLayer = null
  let overlayLayer = null
  let stageMedia = null
  const media = () => stageMedia || (stageMedia = createStageMedia({ url, onMissing: markMissing }))
  // E-mote：stand 部件带 emote 规格（适配器写的）且开关开着 = 交给 E-mote 层播；还没加载好 / 加载失败 / 没有运行时的部件继续画静态图
  let emoteLayer = null
  function paintStand(live = false) {
    if (!standLayer && !state.stand && !state.stands.length) return
    if (!standLayer) { standLayer = createStandLayer({ parent: world, url, onMissing: markMissing, media: media() }); standLayer.setAdjust(views.stand) }
    const parts = state.stand?.parts || []
    const emoteParts = [...parts, ...state.stands.flatMap(s => s.parts || [])]
    const specs = (views.emote ?? true) ? emoteParts.filter((p) => p?.emote?.slot && p.emote.src).map((p) => p.emote) : []
    if (specs.length) {
      if (!emoteLayer) emoteLayer = createEmoteLayer({ parent: world, url, onChange: () => paintStand() })
      emoteLayer.set(specs)
    } else emoteLayer?.clear()
    const liveSlots = emoteLayer && specs.length ? emoteLayer.live() : new Set()
    const stand = state.stand && liveSlots.size ? { ...state.stand, parts: parts.filter((p) => !(p?.emote && liveSlots.has(String(p.emote.slot)))) } : state.stand
    const stands = liveSlots.size ? state.stands.map(s => ({ ...s, parts: (s.parts || []).filter(p => !(p?.emote && liveSlots.has(String(p.emote.slot)))) })) : state.stands
    standLayer.set(stand, stands, { live })
  }
  let underLayer = null   // spec.under 的叠加层：画在立绘 / 骨骼之下（背景的前景部件）
  function overlayEvent(event) {
    if(destroyed||fast)return null
    if(event.flash)playFlash(event.flash)
    const randomRange=(r,fallback)=>{r=Array.isArray(r)?r:[fallback,fallback];const a=Math.round(r[0]*100),b=Math.round(r[1]*100);return(a+Math.floor(Math.random()*(Math.max(0,b-a)+1)))/100}
    return [...(event.sounds?.length?[event]:[]),...(event.extraSounds||[])].filter(s=>s.sounds?.length).map(s=>playOnce(s.sounds[Math.floor(Math.random()*s.sounds.length)],'se',{volume:randomRange(s.volume,.9),pitch:randomRange(s.pitch,1)}))
  }
  function paintOverlays(live = false, reset = false) {
    const adjusted = state.overlays.map(o => withNekoShake(o, views.nekoShake, globalNekoShake))
    const over = adjusted.filter((o) => !o.under)
    const under = adjusted.filter((o) => o.under)
    if (overlayLayer || over.length) {
      if (!overlayLayer) overlayLayer = createOverlayLayer({ parent: world, url, onMissing: markMissing, onEvent: overlayEvent, media: media() })
      overlayLayer.set(over, { live, reset })
    }
    if (underLayer || under.length) {
      if (!underLayer) underLayer = createOverlayLayer({ parent: world, url, onMissing: markMissing, onEvent: overlayEvent, media: media(), under: true })
      underLayer.set(under, { live, reset })
    }
  }
  // 镜头：位置（x,y 取反，按舞台高度换算）+ 缩放（z 是千分比，放大系数 1.3）。live 且有时长：从 from 平滑移到 to
  const zoomOf = (z) => (z ? 1 + (z / 1000) * 1.3 : 1)
  const cameraTransform = (pos, ui) => {
    if (ui) return `translate(${((pos?.[0] || 0) * stage.clientHeight / 1080).toFixed(2)}px, ${(-(pos?.[1] || 0) * stage.clientHeight / 1080).toFixed(2)}px) scale(${(pos?.[2] || 1).toFixed(4)})`   // Unity UI 单位（1920×1080 画布，y 向上）+ 缩放倍数
    const unit = stage.clientHeight * 0.00165
    const turn = Number(pos?.[3]) ? ` rotate(${(-Number(pos[3])).toFixed(2)}deg)` : ''   // 第 4 项 = 旋转度数（逆时针为正，CSS 顺时针为正所以取反）；没有就不转
    return `translate(${(-(pos?.[0] || 0) * unit).toFixed(2)}px, ${((pos?.[1] || 0) * unit).toFixed(2)}px) scale(${zoomOf(pos?.[2]).toFixed(4)})${turn}`
  }
  function paintCamera(live) {
    const cam = state.camera
    world.dataset.camera = cam ? JSON.stringify(cam.to) : ''
    if (live && cam?.seconds > 0 && cam.from) {
      world.style.transition = 'none'
      world.style.transform = cameraTransform(cam.from, cam.ui)
      void world.offsetWidth
      world.style.transition = `transform ${cam.seconds}s linear`
    } else world.style.transition = 'none'
    world.style.transform = cam ? cameraTransform(cam.to, cam.ui) : 'none'
  }
  // 闪屏 / 整屏纯色渐退：纯装饰，不进状态
  function playFlash(command) {
    if (typeof flashEl.animate !== 'function') return
    flashEl.style.backgroundColor = /^[a-z]{3,20}$|^#[0-9a-f]{3,8}$/i.test(command.color || '') ? command.color : 'white'
    const ms = Math.max(50, Math.min(10000, (command.seconds || 0.3) * 1000))
    if (command.op === 'wash') { flashEl.style.transition = 'none'; flashEl.style.opacity = '0' }
    const peak=Math.max(0,Math.min(1,Number(command.peak??(command.op==='wash'?1:.9))))
    if (command.op === 'wash') flashEl.animate([{ opacity: peak }, { opacity: 0 }], { duration: ms, easing: 'linear' })
    else flashEl.animate([{ opacity: 0 }, { opacity: peak }, { opacity: 0 }], { duration: ms, iterations: Math.max(1, Math.min(5, command.count || 1)) })
  }

  // 一步到位渲染第 i 步之后的状态（后退 / 续播 / 开头）。不播语音和音效——那是一次性的
  function renderInstant(i) {
    singleInteractionContinue=false
    gen += 1
    stopShake()
    stopTts()
    stopVoice()
    cancelChoice()
    running = false
    skipping = false
    state = stateAt(scene, i, choices)
    index = i
    paintBg(state.bg, 0, true)
    paintBgFx(false)
    paintText()
    paintBlack(true)
    paintWhite(true)
    paintMovie(true)
    paintLive2d()
    paintSpines(false)
    paintRpgMap(false)
    paintRpgUi()
    paintStand()
    paintOverlays(false, true)
    paintCamera(false)
    setBgm(state.bgm, 0, state.bgmLoop, state.bgmLoopSrc, state.bgmPaused)
    setBgse(state.bgse)
    setBgVoices(state.bgvoices)
    paintUi(true)
    afterStep()
  }

  const sleep = (seconds) => new Promise((resolve) => {
    if (skipping || destroyed || !seconds) return resolve()
    const timer = setTimeout(done, seconds * 1000)
    const poll = setInterval(() => { if (skipping || destroyed) done() }, 30)
    function done() { clearTimeout(timer); clearInterval(poll); resolve() }
  })

  // 前进一步：指令按顺序执行，渐变/黑场/wait 会等够时间；点击（skipping）则直接跳到这一步结束
  async function runStep(i) {
    running = true
    skipping = fast   // 快进时每一步都按「已点击跳过」处理：渐变 / 等待 / 语音 / 音效都跳过
    const mine = ++gen
    stopTts()
    stopAuto()
    cancelChoice()
    index = i
    reportStep()
    updateCount()
    const step = scene.steps[i]
    singleInteractionContinue=false
    let flowChoice=false, flowText=false,flowInteraction=false
    if (step.flow) {
      // Hidden CFG control steps still affect state; restore the chosen path.
      state = stateAt(scene, i - 1, choices)
      paintBg(state.bg, 0, true); paintBgFx(false); paintBlack(true); paintWhite(true)
      paintStand(); paintOverlays(); paintCamera(false); paintUi(true)
      if (step.interactionChoice) paintSpines(false)
      setBgm(state.bgm, 0, state.bgmLoop, state.bgmLoopSrc, state.bgmPaused); setBgse(state.bgse); setBgVoices(state.bgvoices)
    }
    const replyChoice=sceneChoices.get(step.interactionReplyFor)
    singleInteractionContinue=Boolean(replyChoice?.autoSingle&&visibleChoiceOptions(replyChoice,state.vars).filter(o=>o.interaction).length===1)
    for (const st of state.stands) if (st.moves) delete st.moves   // 上一步的立绘动画已经开过了：这一步只放这一步新开的
    for (const command of step.commands) {
      if (destroyed || mine !== gen) return
      if (!condMet(command.when, state.vars)) continue   // 没选中的分支：整条跳过
      if (command.op === 'text') flowText=true
      if (command.op === 'choice') {
        flowChoice=true
        if (!visibleChoiceOptions(command,state.vars).length) continue
        let picked = choices[command.id]
        if (!visibleChoiceOptions(command,state.vars).some(o=>String(o.value)===String(picked))) picked = undefined
        if (picked === undefined) {
          skipping = false
          const previous = command.autoReuseVar && state.vars[command.autoReuseVar]
          const options = visibleChoiceOptions(command,state.vars)
          picked = command.autoPick === 'random' ? options[Math.floor(Math.random()*options.length)].value
            : command.autoSingle && (options.filter(o=>o.interaction).length===1 || options.length===1) ? (options.find(o=>o.interaction)||options[0]).value
            : (auto || fast || fastLatched) && options.some(o=>o.value===previous) ? previous : await askChoice(command)
          if (destroyed || mine !== gen || picked == null) return   // 等选择的时候用户后退/跳走了
          choices = { ...choices, [command.id]: picked }
          refreshNativeReading()
          path = activePath(scene, choices)
          onChoices({ ...choices })
          reportStep()
          updateCount()
        }
        applyCommand(state, command, choices)
        continue
      }
      if(command.op==='interaction'){
        if(!chapter?.loadInteraction){scene.stats||={};scene.stats.notes||=[];scene.stats.notes.push('互动加载入口不可用：'+command.node);updateNote();continue}
        interactionActive=true;flowInteraction=true;skipping=false;clearTimeout(fastTimer);altPure=false;fastLatched=false;setFast(false);stopAuto();stopTts();stopVoice();stopSe()
        wantBgm=false;bgmAudio?.pause();bgseAudio?.pause();for(const v of bgVoices.values())v.audio.pause();movie.pause()
        spineEventAudio.setPaused(true);spineLayer?.setPaused(true);live2dLayer?.setPaused(true);rpgMapLayer?.setPaused(true);overlayLayer?.setPaused(true);underLayer?.setPaused(true)
        saveInteractionReturn(interactionView,{node:interactionSource,step:i,choices:{...choices}})
        const suspended=[...root.children].map(node=>({node,hidden:node.hidden}));for(const item of suspended)item.node.hidden=true
        interactionCall=createInteractionCall({container:root,node:command.node,load:chapter.loadInteraction,render:createGalInteraction,chapter,viewKey,onEscape,onDetails,onToggleImmersive,immersive:root.classList.contains('is-immersive'),onError:e=>{scene.stats||={};scene.stats.notes||=[];scene.stats.notes.push('互动加载失败：'+e.message);updateNote()}})
        const completed=await interactionCall.done
        interactionCall=null;interactionActive=false;clearInteractionReturn(interactionView,interactionSource)
        if(destroyed||mine!==gen||!completed)return
        for(const item of suspended)item.node.hidden=item.hidden;flowText=false
        // Visibility restoration resumes the suspended story's layers and BGM.
        continue
      }
      if (command.op === 'goto') {
        // 选项跳到别的脚本（适配器的 goto，服务端找得到目标就补了 node）：直接接着播那个脚本，用户感觉不到换了文件；
        // 页面层不接（没有 chapter.jump）/ 找不到目标 / 连续跳得太快（死循环保护）= 忽略，后面的文字提示照常显示
        if (command.node && chapter?.jump) {
          let jumped = false
          if(command.preservePresentation){
            saveEntryPresentation(interactionView,command.node,reader.resourceVersion,state)
            saveGalTransitionFrame(interactionView,command.node,stage,spineLayer?.snapshot()||[])
          }
          try { jumped = await chapter.jump(command.node) } catch { jumped = false }
          if (jumped) { gen += 1; running = false; return }
        }
        continue
      }
      const scaled = scaleCommandTime(command, animSpeed)   // 动画速度：时长除以倍速（1 = 原样）
      const seconds = skipping ? 0 : commandDuration(scaled)
      applyCommand(state, scaled, choices)
      switch (command.op) {
        case 'entryPresentation':
          if(command.state){
            paintBg(state.bg,0,true);paintBgFx(false);paintBlack(true);paintWhite(true)
            paintStand();paintOverlays();paintCamera(false);paintSpines(false);paintMovie(true);paintLive2d()
            setBgm(state.bgm, 0, state.bgmLoop, state.bgmLoopSrc, state.bgmPaused);setBgse(state.bgse);setBgVoices(state.bgvoices);paintUi(true)
          }
          break
        case 'rpgText':
          paintRpgUi()
          break
        case 'set':
          paintRpgUi()
          if(state.rpgMap)paintRpgMap(!skipping)
          break
        case 'rpgMap':
        case 'rpgEvent':
        case 'rpgFocus':
          await paintRpgMap(!skipping)
          break
        case 'rpgRoute':
          await paintRpgMap(!skipping)
          if(command.wait&&!skipping)await sleep(state.rpgMap?.lastDuration||0)
          break
        case 'bg':
        case 'bgoff':
          paintBg(state.bg, seconds, false)
          paintBgFx(false)
          await sleep(seconds)
          break
        case 'bgScale':
        case 'bgBlur':
        case 'bgZoom':
          paintBgFx(!skipping)
          break
        case 'bgPan':
          paintBgPan(state.bgPan, false)
          break
        case 'speaker':
        case 'text':
          paintText()
          break
        case 'fade':
          paintBlack(skipping, seconds)
          paintWhite(skipping, seconds)
          await sleep(seconds)
          break
        case 'wait':
          await sleep(seconds)
          break
        case 'bgm':
          setBgm(command.src, 0, command.loopRegion, command.loopSrc)
          break
        case 'bgmPause':
          setBgm(state.bgm, 0, state.bgmLoop, state.bgmLoopSrc, command.paused)
          break
        case 'bgmStop':
          setBgm('', command.fade)
          break
        case 'voice':
          if (!skipping) playOnce(command.src, 'voice')
          break
        case 'voiceStop':
          stopVoice()
          break
        case 'seStop':
          stopSe()
          break
        case 'se':
          if (!skipping) playOnce(command.src, 'se')
          break
        case 'movie':
        case 'movieOff':
          paintMovie(false)
          break
        case 'live2d':
        case 'live2dOff':
          paintLive2d()
          break
        case 'spine':
        case 'spineOff':
          paintSpines(true)
          break
        case 'stand':
        case 'standOff':
        case 'standMove':
          paintStand(!skipping)
          break
        case 'overlayMove':
        case 'overlay':
        case 'overlayOff':
          paintOverlays(!skipping)
          break
        case 'camera':
          paintCamera(!skipping)
          break
        case 'bgse':
        case 'bgseStop':
          setBgse(state.bgse)
          break
        case 'bgvoice':
        case 'bgvoiceOff':
          setBgVoices(state.bgvoices)
          break
        case 'ui':
          paintUi(skipping, scaled.seconds || 0)
          break
        case 'shake':
          if (!skipping) playShake(scaled)
          await sleep(seconds)
          if (skipping) stopShake()
          break
        case 'flash':
        case 'wash':
          if (!skipping) playFlash(scaled)
          break
        default:
      }
    }
    if (destroyed || mine !== gen) return
    // 跳过时动画被截断，收尾把画面对齐到这一步该有的状态
    if (skipping) {
      paintRpgMap(false)
      paintBg(state.bg, 0, true)
      paintBgFx(false)
      paintBlack(true)
      paintWhite(true)
      paintCamera(false)
    }
    running = false
    skipping = false
    if(flowInteraction&&!flowText){const target=path[path.indexOf(i)+1];if(target!==undefined)await runStep(target);else await finish();return}
    if(step.flow&&flowChoice&&!flowText){const target=path[path.indexOf(i)+1];if(target!==undefined){await runStep(target);return}else if(step.commands.some(c=>c.op==='choice'&&c.autoPick)){await finish();return}}
    afterStep()
    preloadNext(path[path.indexOf(i) + 1])
  }

  // 预载：从下一步起往后看 PRELOAD_STEPS 步，把用到的图（bg / over / 立绘 / 叠加层）和下两步的语音先请求好（服务端会顺便把容器里的图解码进缓存）。
  // 请求过的不再请求（Map 里留着对象，防止被回收时取消请求；最多留 80 个）
  const PRELOAD_STEPS = 4
  const preloaded = new Map()
  function preloadNext(i) {
    let at = path.indexOf(i)
    if (at < 0) return
    const imageOf = (src) => {
      if (typeof src !== 'string' || !src || preloaded.has(src)) return
      const image = new Image()
      image.src = url(src)
      image.decode?.().then(() => readyImages.add(src), () => {})   // 解码好的记下来：换背景时不用再等
      preloaded.set(src, image)
    }
    const audioOf = (src) => {
      if (typeof src !== 'string' || !src || preloaded.has(src)) return
      const audio = new Audio()
      audio.preload = 'auto'
      audio.src = url(src)
      preloaded.set(src, audio)
    }
    const videoOf = (src) => {
      if (typeof src !== 'string' || !src || spareVideos.has(src) || movie.dataset.src === url(src)) return
      const video = newVideo()
      video.preload = 'auto'
      video.muted = true   // 预载的不出声；paintMovie 里换上去时会设音量
      video.src = url(src)
      video.dataset.src = url(src)
      video.load()
      spareVideos.set(src, video)
      while (spareVideos.size > 3) { const key = spareVideos.keys().next().value; const dropped = spareVideos.get(key); dropped.removeAttribute('src'); dropped.load?.(); spareVideos.delete(key) }
    }
    for (let k = 0; k < PRELOAD_STEPS && at + k < path.length; k++) {
      const step = scene.steps[path[at + k]]
      if (!step) continue
      for (const command of step.commands) {
        if (command.op === 'bg') { imageOf(command.src); imageOf(command.over) }
        else if (command.op === 'stand') for (const part of command.parts || []) imageOf(part?.src)
        else if (command.op === 'overlay') imageOf(command.src)
        else if (command.op === 'movie') { imageOf(command.poster); videoOf(command.srcs?.[0]) }
        else if (command.op === 'voice' && k < 2) audioOf(command.src)
      }
    }
    while (preloaded.size > 80) preloaded.delete(preloaded.keys().next().value)
  }

  const posNow = () => path.indexOf(index)
  // 进度按「第几步 / 当前会走到的总步数」报给页面（存成 scrollRatio）
  function reportStep() { onStep(Math.max(0, posNow()), path.length,{interaction:!!scene.steps[index]?.commands?.some(c=>c.op==='interaction')}) }
  function updateCount() {
    const pos = posNow()
    updateMarkerButtons()
    replayBtn.disabled = !currentVoiceCommands().length
    count.textContent = path.length ? `${Math.max(0, pos) + 1} / ${path.length}` : '0 / 0'
    prevBtn.disabled = pos <= 0
    updateContinue()
    nextBtn.disabled = !path.length || (pos >= path.length - 1 && !running)
    if (!logPanel.hidden) renderLog()
    focusTrans()
    focusTts()
    ttsTryPlay()
  }
  function updateNote() {
    const parts = []
    if (scene.stats?.previewMode) parts.push('诊断试播：未实现指令已跳过')
    if (scene.stats?.previewStopped) parts.push('诊断预览已停止，后续未解析（点开查看）')
    if (scene.stats?.opcodeWarnings?.length) parts.push(`跳过未确认指令 ${scene.stats.opcodeWarnings.length} 处（点开查看句子位置）`)
    if (rawIgnored) parts.push(`立绘/特效等 ${rawIgnored} 条指令暂未渲染`)
    if (spineUnavailable) parts.push('Spine 运行时缺失：立绘/动画未渲染')
    if(live2dLoading.size)parts.push('Live2D 加载中 '+live2dLoading.size+' 个')
    if(live2dErrors.size)parts.push('Live2D 加载/解析失败 '+live2dErrors.size+' 个')
    if (live2dUnavailable) parts.push('Live2D 需要 WebGL：模型未渲染')
    const badVersion = [...spineErrors.values()].filter((e) => e.kind === 'version').length
    const badParse = [...spineErrors.values()].filter((e) => e.kind === 'parse').length
    if (badVersion) parts.push(`Spine 版本不支持 ${badVersion} 个`)
    if (badParse) parts.push(`Spine 骨骼解析失败 ${badParse} 个`)
    if (missing.size) parts.push(`缺少资源 ${missing.size} 个`)
    const spineProblems = (spineLayer?.info?.() || []).reduce((n, item) => n + (item.problems?.length || 0), 0)
    if (spineProblems) parts.push(`骨骼渲染提示 ${spineProblems} 条`)
    if (nodeProblems.length) parts.push(`配置 / 索引提示 ${nodeProblems.length} 条`)
    const hasStatsInfo = Object.keys(scene.stats?.unresolved || {}).length || (scene.stats?.notes || []).length || scene.stats?.arrayGuess || scene.stats?.arrayUnknown || extraStats.some(([key]) => !STATS_STRUCTURE.has(key))
    if (!parts.length && (hasStatsInfo || rawTotal)) parts.push(hasStatsInfo ? '适配器诊断（点开查看）' : `未渲染指令 ${rawTotal} 条，均已被 rawIgnore 允许（点开查看）`)
    if (!parts.length && spineLayer?.info?.().length) parts.push(`骨骼 ${spineLayer.info().length} 个（点开看明细 / 复制日志）`)
    note.textContent = parts.join(' · ')
    note.title = parts.length ? '点击查看详情 / 复制日志' : ''
    note.classList.toggle('clickable', parts.length > 0)
    if (!diagPanel.hidden) renderDiag()
    cfgBtn.classList.toggle('warn', missing.size > 0)   // 工具栏很小，缺资源时在 ⚙ 上点个红点，别被忽略
  }
  // 看到这一章最后一句且有下一章：工具栏出现「继续下一章」（不管沉浸与否）
  function updateContinue() {
    contBtn.hidden = !(chapter?.canNext?.() && path.length && posNow() >= path.length - 1)
  }
  function updateChapterButtons() {
    chPrevBtn.disabled = !(chapter?.canPrev?.())
    chNextBtn.disabled = !(chapter?.canNext?.())
    chPrevBtn.hidden = chNextBtn.hidden = !chapter
    backBtn.hidden = !chapter
    upBtn.hidden = false   // 位置固定：没有上一级时禁用，不消失（别的按钮不会跟着左移）
    upBtn.disabled = !chapter?.up
    immBtn.hidden = !onToggleImmersive
    updateContinue()
  }
  function setImmersive(active) {
    interactionCall?.setImmersive(active)
    root.classList.toggle('is-immersive', Boolean(active))
    immBtn.textContent = active ? '退出沉浸' : '沉浸'
    updateChapterButtons()
  }
  function afterStep() {
    updateCount()
    updateNote()
    marker.hidden = posNow() >= path.length - 1
    updateContinue()
    scheduleAuto()
  }

  // ---------- 操作 ----------
  let singleInteractionContinue=false
  let autoToken = 0   // stopAuto 一次 +1：armAdvance 里等译文的那一段据此知道自己已经过期
  function stopAuto() { clearTimeout(autoTimer); autoTimer = 0; autoToken += 1 }
  function scheduleAuto() {
    stopAuto()
    if ((!auto && !singleInteractionContinue) || running || choiceState || destroyed) return
    // 最后一句：自动播放也要走完——一律回列表（想连着看下一章，在最后一句出现「继续下一章」时点它）
    const atEnd = posNow() >= path.length - 1
    if (atEnd && !path.length) return
    const advance = atEnd ? finish : next
    // 这一步有语音：等它播完，再多等 voiceDelay 秒。语音还在放时直接返回，播完（ended）会再调用本函数
    const voice = stepVoice && stepVoice.step === gen && !stepVoice.failed ? stepVoice : null
    const ttsItem = ttsCurrent()
    const ttsNowKey = ttsItem ? ttsKey(ttsItem) : ''
    const ttsRec = ttsNowKey && ttsRecord && ttsRecord.gen === gen && ttsRecord.key === ttsNowKey && !ttsRecord.failed ? ttsRecord : null
    if (voice) {
      if (!voice.endedAt) return
      if (ttsRec && !ttsRec.endedAt) return   // 也朗读有语音的句子：两个都播完才算
      const remaining = Math.max(0, voiceDelay * 1000 - (performance.now() - Math.max(voice.endedAt, ttsRec?.endedAt || 0)))
      armAdvance(remaining, advance)
      return
    }
    // 朗读：像语音一样等它播完再多等 voiceDelay 秒；声音还没合成好就等（最多 blockSec 秒，0 = 一直等；朗读失败 / 不可用 = 不等）
    if (ttsNowKey) {
      if (ttsRec) {
        if (!ttsRec.endedAt) return
        armAdvance(Math.max(0, voiceDelay * 1000 - (performance.now() - ttsRec.endedAt)), advance)
        return
      }
      const st = ttsClient.get(ttsNowKey)
      if (st?.state !== 'skipped' && st?.state !== 'error' && ttsClient.available && ttsGaveUp !== ttsNowKey && !(ttsRecord && ttsRecord.gen === gen && ttsRecord.failed)) {
        if (blockSec > 0 && !ttsWaitTimer) { const waitKey = ttsNowKey; ttsWaitTimer = setTimeout(() => { ttsWaitTimer = 0; ttsGaveUp = waitKey; scheduleAuto() }, blockSec * 1000) }
        return
      }
    }
    // 没有语音（或语音放不出来）：按台词长度估一个阅读时间
    const chars = segmentsText(state.text).length
    // 乘 voiceDelay / 默认值：默认（1）= 原来的估算；0 = 不等；设置对有语音和没语音的句子都生效
    const wait = Math.max(1.2, Math.min(8, 0.8 + chars * 0.12)) * (voiceDelay / GAL_SETTINGS.autoVoiceDelayDefault)
    armAdvance(wait * 1000, advance)
  }
  // 该翻页了：「自动翻译」开着、翻译开着、这一句的译文还没好 → 先等译文（最多 blockSec 秒，0 = 一直等；译文失败 / 翻译不可用 = 不再等），再翻页。
  // 原文早就显示了，这里只管「什么时候翻下一页」；等的时候用户翻页 / 暂停 / 关自动都会作废这次等待（autoToken）
  function armAdvance(ms, advance) {
    const token = autoToken
    autoTimer = setTimeout(async () => {
      autoTimer = 0
      const text = currentText()
      if (tr && transOn && autoTrans && text && !tr.ready(text) && tr.available) {
        const at = index
        const myGen = gen
        await tr.whenReady(text, blockSec * 1000)
        if (destroyed || token !== autoToken || (!auto && !singleInteractionContinue) || myGen !== gen || at !== index) return
      }
      advance()
    }, ms)
  }
  // 快进：按住 Ctrl（约 0.25 秒后进入，避免 Ctrl+F / Ctrl+C 误触）连续翻页——动画和语音 / 音效都跳过；遇到选项暂停（选完接着快进），到最后一步或松开 Ctrl 就停
  // 工具栏「快进」按钮是锁存开关（fastLatched）：点一下一直快进，不用按住 Ctrl；遇到选项 / 到结尾 / 再点一下 / 离开播放器都会关掉（引擎还是同一套 setFast / fastTick）
  let fast = false
  let fastLatched = false
  let fastTimer = 0
  let fastLoop = 0
  const fastBadge = el('div', 'gal-fast-badge', '⏩ 快进中')
  fastBadge.hidden = true
  stage.append(fastBadge)
  function setFast(on) {
    if (on === fast || destroyed) return
    fast = on
    maybeAutoChoose()
    if (!on) fastLatched = false
    fastBtn.classList.toggle('active', on)
    fastBtn.setAttribute('aria-pressed', String(on))
    fastBadge.hidden = !on
    root.classList.toggle('is-fast', on)
    tr?.pause(!transOn || on)   // 快进中不预加载译文（句子一晃而过），停下来再接着要
    ttsClient?.pause(!ttsOn || on)
    if (on) stopTts(); else if (ttsOn) { focusTts(true); ttsTryPlay() }
    if (on) {
      stopAuto()
      stopShake()
      voiceAudio?.pause()
      fastLoop = setInterval(fastTick, pd.fastInterval ?? 70)
    } else {
      clearInterval(fastLoop)
      fastLoop = 0
      scheduleAuto()
    }
  }
  function fastTick() {
    if (destroyed || interactionActive) return
    if (choiceState) { if (fastLatched && !fastResume) setFast(false); return }   // 按钮开的快进在选项处停下（「快进：选完选项后继续」勾上就只暂停，选完接着快进）；按住 Ctrl 的快进只暂停，选完接着走
    if (posNow() >= path.length - 1) {   // 快进到头：不是停在最后一句，而是和「看完」一样回列表（有下一章就停在「继续下一章」）
      setFast(false)
      if (!running || !fastLastKick) { fastLastKick = true; finishOrWait() }
      return
    }
    if (running) { skipping = true; return }
    next()
  }
  let fastLastKick = false
  // 在最后一步：这一步还在跑（渐变 / 等待）就先让它跳过，跑完（running 变 false）再收尾；别的情况直接收尾
  function finishOrWait() {
    if (interactionActive || !path.length) return
    if (running) { skipping = true; setTimeout(() => { if(destroyed||interactionActive)return; if (running) { gen += 1; running = false; skipping = false } finish() }, 400); return }
    finish()
  }
  async function next() {
    if (destroyed || interactionActive || !hasSteps || choiceState) return   // 选项开着：只能选，不能翻页
    if (posNow() >= path.length - 1 && path.length) { finishOrWait(); return }   // 最后一步上点击 / 按键 = 看完（running 卡住也不会吞掉）
    if (running) { skipping = true; return }
    const target = path[posNow() + 1]
    if (target === undefined) {   // 最后一句之后再「下一句」：没有下一章就回列表，不停在原地
      if (path.length) finish()
      return
    }
    await runStep(target)
  }
  // 整个脚本看完：交给页面层存进度（已看完）并回到上一级列表；没有页面层的 finish 就直接 up()
  let finishing = false
  async function finish() {
    if (destroyed || interactionActive || finishing || choiceState) return
    finishing = true
    stopAuto()
    const continueNext = autoNext && Boolean(chapter?.canNext?.())
    if (continueNext) carryOver = { at: Date.now(), auto, fast: fastLatched }   // 下一章的播放器接着自动 / 快进
    setFast(false)
    try { await (chapter?.finish ? chapter.finish({ continueNext }) : chapter?.up?.()) } finally { finishing = false }
  }
  // 跳到某一步（后退 / 回看记录 / 续播）。回到一个已经选过的选项那一步 = 重选：这一步起的选择全部作废，从选项开始重新走
  function enterStep(target, { backward = false } = {}) {
    if (target === undefined) return
    const pending = choiceIn(scene, target)
    if (pending && backward && choices[pending.id] !== undefined) {
      choices = dropChoicesFrom(choices, target, scene)
      refreshNativeReading()
      path = activePath(scene, choices)
      onChoices({ ...choices })
    }
    if ((pending && choices[pending.id] === undefined)||scene.steps[target]?.commands?.some(c=>c.op==='interaction')) {
      const k = path.indexOf(target)
      renderInstant(k > 0 ? path[k - 1] : -1)
      runStep(target)
    } else renderInstant(target)
    reportStep()
  }
  function prev() {
    if (destroyed || interactionActive || !hasSteps) return
    enterStep(path[Math.max(0, posNow() - 1)], { backward: true })
  }

  // ---------- 选项（画面正中、竖排；可以自动选） ----------
  let choiceState = null   // { resolve, command }
  let autoChoiceTimer = 0
  const pictureChoiceHits = new Set()
  const clearPictureChoices = () => { for(const hit of pictureChoiceHits) hit.remove(); pictureChoiceHits.clear() }
  function askChoice(command) {
    command = {...command, options: visibleChoiceOptions(command,state.vars)}
    if(!command.options.length)return Promise.resolve(null)
    return new Promise((resolve) => {
      cancelChoice()
      choiceBox.replaceChildren()
      for (const option of command.options) {
        const button = el('button', 'gal-choice')
        button.type = 'button'
        button.dataset.value = String(option.value)
        const text = el('span', 'gal-choice-text')
        renderSegments(text, option.segments)
        if (command.numbered !== false) button.append(el('span', 'gal-choice-num', String(option.value)))
        button.append(text)
        button.addEventListener('click', () => pickChoice(option.value))
        choiceBox.append(button)
        if(option.pictureSlot){
          const spec=state.overlays.find(p=>p.slot===option.pictureSlot)
          if(spec?.src&&spec.alpha!==0){
            const image=new Image();image.onload=()=>{
              if(choiceState?.command.id!==command.id)return
              const stage=spec.stage||[816,624],w=(spec.crop?.[2]??image.naturalWidth)*Math.abs(spec.scaleX??1),h=(spec.crop?.[3]??image.naturalHeight)*Math.abs(spec.scaleY??1),hit=el('button','gal-rpg-picture-choice')
              hit.type='button';hit.title=segmentsText(option.segments);hit.setAttribute('aria-label',hit.title);hit.dataset.value=String(option.value)
              Object.assign(hit.style,{left:`${((spec.x||0)+stage[0]/2-w*(spec.anchor?.[0]||0))/stage[0]*100}%`,top:`${((spec.y||0)+stage[1]/2-h*(spec.anchor?.[1]||0))/stage[1]*100}%`,width:`${w/stage[0]*100}%`,height:`${h/stage[1]*100}%`})
              hit.addEventListener('click',event=>{event.stopPropagation();pickChoice(option.value)});world.append(hit);pictureChoiceHits.add(hit)
              if(command.pictureOnly&&command.options.every(o=>o.pictureSlot)&&pictureChoiceHits.size===command.options.length)choiceBox.hidden=true
            };image.src=url(spec.src)
          }
        }
      }
      choiceBox.hidden = false
      choiceState = { resolve, command }
      maybeAutoChoose()
    })
  }
  function pickChoice(value) {
    if (!choiceState) return
    const state_ = choiceState
    choiceState = null
    clearPictureChoices()
    clearTimeout(autoChoiceTimer)
    choiceBox.hidden = true
    state_.resolve(value)
  }
  function cancelChoice() {
    if (!choiceState) return
    const state_ = choiceState
    choiceState = null
    clearPictureChoices()
    clearTimeout(autoChoiceTimer)
    choiceBox.hidden = true
    state_.resolve(null)
  }
  // 自动选择：-1 关；0 随机；n 选第 n 项（没有就随机）。选项出现后稍等一下再选
  function maybeAutoChoose() {
    clearTimeout(autoChoiceTimer)
    if (!choiceState || autoChoice < 0 || !(auto || fast || fastLatched)) return
    autoChoiceTimer = setTimeout(() => {
      if (!choiceState || !(auto || fast || fastLatched)) return
      const options = choiceState.command.options
      const chosen = options.find((option) => option.value === autoChoice) || options[Math.floor(Math.random() * options.length)]
      pickChoice(chosen.value)
    }, GAL_SETTINGS.autoChoiceDelayMs)
  }
  function toggleAuto() {
    auto = !auto
    autoBtn.classList.toggle('active', auto)
    autoBtn.textContent = auto ? '自动中' : '自动'
    maybeAutoChoose()
    scheduleAuto()
  }
  function renderLog() {
    logPanel.replaceChildren()
    const lines = backlog(scene, Math.max(0, index), choices)
    if (!lines.length) logPanel.append(el('div', 'muted', '还没有台词'))
    for (const line of lines) {
      const row = el('div', 'gal-log-row')
      const who = el('span', 'gal-log-who')
      renderSegments(who, line.speaker, { plain: true })
      const what = el('span', 'gal-log-text')
      renderSegments(what, line.text, { plain: true })
      row.append(who, what)
      row.addEventListener('click', () => { logPanel.hidden = true; enterStep(line.step, { backward: true }) })
      logPanel.append(row)
    }
    logPanel.scrollTop = logPanel.scrollHeight
  }
  // 诊断文本：面板里显示的就是它，「复制日志」复制的也是它
  function diagText() {
    const lines = [`脚本：${reader.node?.title || ''}（${reader.node?.id || ''}）`, `适配器：${scene.adapter || ''}，${scene.steps.length} 步`]
    lines.push(`未渲染指令：共 ${rawTotal} 条，其中 ${rawTotal - rawIgnored} 条已被 rawIgnore 允许，${rawIgnored} 条计入提示`)
    for (const g of [...rawGroups.values()].sort((a, b) => b.count - a.count)) {
      lines.push(`  ${g.cmd} ×${g.count}${g.allowed ? `（允许 ${g.allowed}）` : ''}`)
      for (const sample of g.samples) lines.push(`    步 ${sample.step}：${sample.args}`)
    }
    if (rawAllow.length) lines.push(`rawIgnore：${(reader.node.rawIgnore || []).join('  |  ')}`)
    for(const[src,message]of live2dErrors)lines.push('Live2D '+src+'：'+message)
    if (spineUnavailable) lines.push(`Spine 运行时缺失：立绘/动画未渲染${unavailableRuntimes.size ? `（缺 ${[...unavailableRuntimes].join(' / ')}）` : ''}`)
    const spineInfo = spineLayer?.info?.() || []
    if (spineInfo.length) {
      lines.push(`Spine 骨架 ${spineInfo.length} 个（当前画面）：`)
      for (const item of spineInfo) {
        lines.push(`  [${item.slot}] ${item.kind} ${item.skel}${item.loaded ? '' : item.error ? '（加载失败）' : '（还没加载好）'}`)
        for (const line of item.problems || []) lines.push(`    ⚠ ${line}`)   // 静默的问题：动画 / 皮肤 / 轨道 / 贴图页 / 包围盒（gal-spine.js 的 spineProblemLines）
        lines.push(`    识别：Spine ${item.version || '未知版本'} → ${item.runtime ? `运行时 ${item.runtime}` : item.error ? '没有对应的运行时' : '（加载中）'}`)
        if (item.error) lines.push(`    ${item.errorKind === 'version' ? '版本不对' : item.errorKind === 'parse' ? '解析失败' : '原因'}：${item.error}`)
        if (item.loaded) {
          // 名字对不上 = 脚本要的名字不在骨架的动画里（以前拿「0:Wait」这种带轨道号的串去比「Wait」，白报警）
          const absent = (item.requestedNames || []).filter((name) => !item.animations.includes(name))
          lines.push(`    动画：要 ${item.requested || '（未指定）'} → 实际 ${item.used || '（无）'}${absent.length ? '  ← 名字对不上，退到了别的' : ''}`)
          if (item.missingAnimations?.length) lines.push(`    骨架里没有这些动画（脚本要的）：${item.missingAnimations.join(', ')}  ← 这些轨道没播`)
          if (item.expression?.source === 'table') lines.push(`    表情预设「${item.expression.preset}」→ 预设表（范围 ${item.expression.scope}）：${item.faceDefaults.join(', ')}`)
          else if (item.faceDefaults?.length) lines.push(`    ${item.missingAnimations?.length ? `表情预设没有映射（原游戏用预设表把「${item.missingAnimations.join('、')}」展开成眼 / 眉 / 嘴等分层动画，这张表在加密的 castData 里）` : '分层脸骨架，脚本没给表情'}→ 先用默认脸顶上：${item.faceDefaults.join(', ')}`)
          lines.push(`    骨架里的动画（${item.animations.length}）：${item.animations.slice(0, 40).join(', ')}${item.animations.length > 40 ? ' …' : ''}`)
          for (const a of item.atlasAlign || []) lines.push(`    图集对齐：${a.page} PNG ${a.png.join('×')} 比 atlas 声明 ${a.declared.join('×')} 小、内容没缩 → 贴回声明大小（偏移 ${a.offset.join(', ')}）`)
          if (item.pmaInfo) {
            const blends = item.blends ? Object.entries(item.blends).filter(([, n]) => n > 0).map(([name, n]) => `${name} ${n} 个槽`).join('、') : ''
            if (item.blendOverride && item.blendOverride !== 'native') lines.push(`    混合模式覆盖：${item.blendOverride === 'allNormal' ? '全部按普通画' : 'additive 改按普通画'}（「更多 → 混合模式」）`)
            lines.push(`    预乘 alpha：图集标记 ${item.pmaInfo.atlas ? '是' : '无'} · 像素统计 ${item.pmaInfo.detected ? '是' : '否'} → ${item.pmaInfo.premultipliedOnUpload ? '直通贴图，上传时预乘' : '已经是预乘，原样上传'}，按预乘方式画${blends ? `；非 normal 混合：${blends}` : '；混合模式都是 normal'}`)
          }
          lines.push(`    皮肤：${item.skins.join(', ') || '（无）'}${item.skin ? `；默认皮肤是空的，改用 ${item.skin}` : ''}；版本 ${item.version || '?'}；边界 ${item.bounds ? `${item.bounds.join(' ')}${item.boundsSource === 'animation' ? '（按动画首帧算）' : item.boundsSource === 'header' ? '（按骨骼头宽高估算）' : ''}` : item.boundsEmpty ? '无（初始姿势下没有可见附件，由动画打开，不当参照层）' : '?'}`)
        }
      }
    }
    for (const info of spineLayer?.glInfo?.() || []) lines.push(`WebGL（Spine ${info.runtime}）：显卡 ${info.renderer} · 上下文${info.lost ? '【已丢失】' : '正常'} · 画布 ${info.canvas} · 最大贴图 ${info.maxTexture} · 最近 GL 错误 ${info.lastError}`)
    const extra = scene.stats || {}
    if (extra.opcodeWarnings?.length) {
      lines.push(`跳过未确认指令（${extra.opcodeWarnings.length} 处；不代表原生效果已实现）：`)
      for (const row of extra.opcodeWarnings) {
        const at = row.phase === 'initialization' ? '初始化（正文前）' : row.step === null ? '正文前（未生成句子）' : `第 ${row.step + 1} 句`
        lines.push(`  ${at}：${row.opcode} · ${row.script || 'BIN'} @${row.offset} · 参数 ${JSON.stringify(row.args)}${row.reason ? ' · ' + row.reason : ''}`)
      }
    }
    for (const note of extra.notes || []) lines.push(`提示：${note}`)
    if (extra.arrayGuess) lines.push(`数组形剧情：${extra.arrayGuess}`)
    if (extra.arrayUnknown) lines.push(`数组形里认不出的字符串位置：${JSON.stringify(extra.arrayUnknown).slice(0, 600)}`)
    if (extra.unresolved && Object.keys(extra.unresolved).length) lines.push(`没查到的资源名：${JSON.stringify(extra.unresolved).slice(0, 800)}`)
    if (extraStats.length) {
      lines.push('适配器统计（scene.stats，其余字段）：')
      for (const [key, value] of extraStats.slice(0, 40)) lines.push(`  ${key}：${typeof value === 'object' ? JSON.stringify(value).slice(0, 300) : value}`)
    }
    if (nodeProblems.length) {
      lines.push(`配置 / 索引提示（${nodeProblems.length}）：`)
      for (const item of nodeProblems) {
        lines.push(`  [${item.level === 'error' ? '错误' : '提示'}] ${item.code}：${item.message}`)
        for (const detail of item.details || []) lines.push(`    ${detail}`)
      }
    }
    if (missing.size) { lines.push(`缺少资源 ${missing.size} 个：`); for (const src of [...missing].slice(0, 100)) lines.push(`  ${src}`) }
    return lines.join('\n')
  }
  function renderDiag() {
    diagPanel.replaceChildren()
    const head = el('div', 'gal-diag-head')
    const copyBtn = el('button', 'gal-btn gal-diag-copy', '复制日志')
    copyBtn.type = 'button'
    copyBtn.addEventListener('click', async () => {
      const text = diagText()
      try { await navigator.clipboard.writeText(text) } catch {
        const area = el('textarea')
        area.value = text
        area.style.cssText = 'position:fixed;opacity:0'
        document.body.append(area)
        area.select()
        try { document.execCommand('copy') } catch { /* 剪贴板不可用：面板里的文字还能手动选 */ }
        area.remove()
      }
      copyBtn.textContent = '已复制'
      setTimeout(() => { copyBtn.textContent = '复制日志' }, 1500)
    })
    const closeBtn = el('button', 'gal-btn', '关闭')
    closeBtn.type = 'button'
    closeBtn.addEventListener('click', () => { diagPanel.hidden = true })
    head.append(el('strong', '', '渲染诊断'), copyBtn, closeBtn)
    const pre = el('pre', 'gal-diag-text', diagText())
    diagPanel.append(head, pre)
  }
  function toggleDiag() {
    if (!note.classList.contains('clickable') && diagPanel.hidden) return
    diagPanel.hidden = !diagPanel.hidden
    if (!diagPanel.hidden) { logPanel.hidden = true; renderDiag() }
  }
  function toggleLog() {
    logPanel.hidden = !logPanel.hidden
    if (!logPanel.hidden) renderLog()
  }
  // 全屏的是整个播放器（root）而不是舞台：这样工具栏、设置弹层在全屏里也在，16:9 的舞台在里面居中留黑边
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else root.requestFullscreen?.().catch(() => {})
  }
  const toggleSettings = (open = settings.hidden) => {
    settings.hidden = !open
    cfgBtn.classList.toggle('active', open)
  }

  // 选静图中心：和库页面「页面宽度」同一种操作——舞台上盖一层，拖十字线（点哪儿十字线就跳到哪儿），Enter / 确定 保存，Esc 取消，重置 = 回到正中。
  // 选的时候画面按「完整放进舞台」显示（放大 1、中心在正中），虚线框 = 整幅画面；确定后按设置的放大倍率显示，十字线指的那一点在舞台正中
  let centerCleanup = null
  function adjustCenter() {
    if (centerCleanup) { centerCleanup(false); return }
    const kind = viewKind()
    const rect = spineLayer?.viewRect?.(kind)
    if (!rect) { note.textContent = '当前画面没有 Spine 静态画面 / 角色，没法选中心'; return }
    toggleSettings(false)
    const layer = el('div', 'gal-center-layer')
    const frame = el('div', 'gal-center-frame')
    const vLine = el('div', 'gal-center-line gal-center-v')
    const hLine = el('div', 'gal-center-line gal-center-h')
    const tip = el('div', 'gal-center-tip')
    const tipText = el('span', '')
    const okBtn = btn('确定', '保存（Enter）', 'gal-center-ok')
    const resetBtn = btn('重置', '回到正中', 'gal-center-reset')
    const cancelBtn = btn('取消', '不保存（Esc）', 'gal-center-cancel')
    tip.append(tipText, okBtn, resetBtn, cancelBtn)
    layer.append(frame, vLine, hLine, tip)
    stage.append(layer)
    const original = { ...views[kind] }
    const pick = { cx: views[kind].cx, cy: views[kind].cy }
    spineLayer.setView(kind, { zoom: 1, cx: 0.5, cy: 0.5 })
    const paint = () => {
      frame.style.cssText = `left:${rect.x * 100}%;top:${rect.y * 100}%;width:${rect.w * 100}%;height:${rect.h * 100}%`
      vLine.style.left = `${(rect.x + pick.cx * rect.w) * 100}%`
      hLine.style.top = `${(rect.y + pick.cy * rect.h) * 100}%`
      tipText.textContent = `中心 ${Math.round(pick.cx * 100)}%, ${Math.round(pick.cy * 100)}%　${views[kind].zoom}×`
    }
    const move = (event) => {
      const box = stage.getBoundingClientRect()
      const fx = (event.clientX - box.left) / box.width
      const fy = (event.clientY - box.top) / box.height
      pick.cx = Math.max(0, Math.min(1, Math.round(((fx - rect.x) / rect.w) * 1000) / 1000))
      pick.cy = Math.max(0, Math.min(1, Math.round(((fy - rect.y) / rect.h) * 1000) / 1000))
      paint()
    }
    let dragging = false
    layer.addEventListener('pointerdown', (event) => {
      if (tip.contains(event.target)) return
      dragging = true
      layer.setPointerCapture?.(event.pointerId)
      move(event)
      event.preventDefault()
    })
    layer.addEventListener('pointermove', (event) => { if (dragging) move(event) })
    const stop = () => { dragging = false }
    layer.addEventListener('pointerup', stop)
    layer.addEventListener('pointercancel', stop)
    layer.addEventListener('click', (event) => event.stopPropagation())   // 不能顺带触发舞台的「下一句」
    const finish = (apply) => {
      centerCleanup = null
      document.removeEventListener('keydown', onCenterKey, true)
      layer.remove()
      if (apply) { views = { ...views, [kind]: { ...views[kind], cx: pick.cx, cy: pick.cy } }; saveViews() } else { views = { ...views, [kind]: original } }
      syncViewInputs()
      spineLayer?.setView(kind, views[kind])
    }
    const onCenterKey = (event) => {
      if (event.key !== 'Escape' && event.key !== 'Enter') return
      event.preventDefault()
      event.stopPropagation()
      finish(event.key === 'Enter')
    }
    document.addEventListener('keydown', onCenterKey, true)
    okBtn.addEventListener('click', () => finish(true))
    cancelBtn.addEventListener('click', () => finish(false))
    resetBtn.addEventListener('click', () => { pick.cx = 0.5; pick.cy = 0.5; paint() })
    centerCleanup = finish
    paint()
  }
  centerBtn.addEventListener('click', adjustCenter)

  // ---------- 表情预设面板（更多 → 表情…）----------
  // 选一个角色 + 一个预设名（默认是它现在正在用的），按部件挑第几号，改了马上预览；存到「这个角色」或「所有角色」，按媒体存在浏览器里，也可以复制成配置（adapterOptions['girlscreation-tag'].expressions）
  const FACE_GROUPS = [['eyemain', '眼珠'], ['eye', '眼'], ['eyebrow', '眉'], ['eyepos', '眼位'], ['mouse', '嘴'], ['cheek', '腮红'], ['highlight', '高光'], ['sweat', '汗'], ['tear', '泪']]
  const faceActors = () => (spineLayer?.info?.() || []).filter((item) => item.kind === 'actor' && item.loaded && (item.animations || []).some((name) => /^(?:eye|eyebrow|eyemain|eyepos|mouse|mouth|cheek|highlight)\//.test(name)))
  // 这个场景里脚本给过的、骨架里没有的名字 = 表情预设名
  const scenePresets = (item) => {
    const found = new Set()
    for (const step of scene?.steps || []) for (const command of step.commands) {
      if (command.op !== 'spine' || command.kind !== 'actor' || `Actor${command.slot?.replace(/^Actor/, '')}` !== item.slot) continue
      for (const track of command.tracks || []) if (track.anim && !item.animations.includes(track.anim)) found.add(track.anim)
    }
    return [...found]
  }
  function closeExpr() { exprPanel.hidden = true; spineLayer?.setExpressions(expressionTable()) }
  function openExpr() {
    const actors = faceActors()
    if (!actors.length) return
    toggleSettings(false)
    exprPanel.hidden = false
    logPanel.hidden = true
    diagPanel.hidden = true
    let actor = actors[0]
    const render = () => {
      exprPanel.replaceChildren()
      const { castKey, skelBase } = castKeysOf(actor.skel)
      const presets = scenePresets(actor)
      let preset = actor.expression?.preset || presets[0] || '通常'
      const head = el('div', 'gal-diag-head')
      const copy = btn('复制配置', '把这个媒体自己调的表情表复制成 JSON，可以放进服务端配置 adapterOptions[\'girlscreation-tag\'].expressions')
      const close = btn('关闭', '')
      head.append(el('strong', '', '表情预设'), copy, close)
      const body = el('div', 'gal-expr-body')
      // 每个下拉框左右各一个小按钮 = 上一项 / 下一项（点完照常触发 change，预览马上更新）；面板本身又小又能滚动，不挡着看效果
      const stepBtn = (label, title, onClick) => { const b = el('button', 'gal-step', label); b.type = 'button'; b.title = title; b.addEventListener('click', (event) => { event.stopPropagation(); onClick() }); return b }
      const stepSelect = (select) => {
        const go = (d) => { const n = select.options.length; if (!n) return; select.selectedIndex = Math.max(0, Math.min(n - 1, select.selectedIndex + d)); select.dispatchEvent(new Event('change')) }
        const wrap = el('span', 'gal-step-wrap')
        wrap.append(stepBtn('◀', '上一项', () => go(-1)), select, stepBtn('▶', '下一项', () => go(1)))
        return wrap
      }
      const field = (label, control) => { const row = el('label', 'gal-expr-field'); row.append(el('span', '', label), control); return row }
      const actorSelect = el('select', 'gal-more-select')
      for (const item of actors) { const option = el('option', '', `${item.slot} · ${castKeysOf(item.skel).skelBase}`); option.value = item.slot; option.selected = item.slot === actor.slot; actorSelect.append(option) }
      actorSelect.addEventListener('change', () => { actor = actors.find((item) => item.slot === actorSelect.value) || actor; render() })
      const presetInput = el('input', 'gal-more-number gal-expr-preset')
      presetInput.setAttribute('list', 'gal-expr-presets')
      presetInput.value = preset
      const list = el('datalist')
      list.id = 'gal-expr-presets'
      const presetNames = [...new Set([...presets, ...Object.keys(mergeExpressions(expressionTable()).default || {})])]
      for (const name of presetNames) { const option = el('option'); option.value = name; list.append(option) }
      const scopeSelect = el('select', 'gal-more-select')
      for (const [value, label] of [[castKey || skelBase, `这个角色（${castKey || skelBase}）`], ['default', '所有角色']]) { const option = el('option', '', label); option.value = value; scopeSelect.append(option) }
      const selects = new Map()
      const current = () => {
        const hit = resolveExpression({ table: mergeExpressions(expressionTable()), castKey, skelBase, preset: presetInput.value.trim(), names: actor.animations })
        const out = {}
        for (const anim of hit?.anims || []) { const [group, name] = anim.split('/'); out[group] = name.slice(group.length + 1) }
        return out
      }
      const values = current()
      const groupsHere = FACE_GROUPS.filter(([group]) => actor.animations.some((name) => name.startsWith(`${group}/`)))
      const groupRows = el('div', 'gal-expr-groups')
      for (const [group, label] of groupsHere) {
        const select = el('select', 'gal-more-select')
        const blank = el('option', '', '（默认）')
        blank.value = ''
        select.append(blank)
        for (const name of actor.animations.filter((n) => n.startsWith(`${group}/`))) { const suffix = name.slice(group.length + 1 + group.length + 1 - 1).replace(/^_/, ''); const option = el('option', '', suffix); option.value = suffix; option.selected = suffix === values[group]; select.append(option) }
        select.addEventListener('change', preview)
        selects.set(group, select)
        groupRows.append(field(`${label}（${group}）`, stepSelect(select)))
      }
      const specOf = () => Object.fromEntries([...selects].filter(([, select]) => select.value).map(([group, select]) => [group, select.value]))
      function preview() { spineLayer?.setExpressions(expressionTable({ [scopeSelect.value]: { [presetInput.value.trim()]: specOf() } })) }
      presetInput.addEventListener('change', () => { preset = presetInput.value.trim(); render() })
      const save = btn('应用并保存', '存到这个媒体（浏览器里），所有用到这个预设名的地方都生效')
      const clear = btn('清除这个预设', '删掉这个媒体里对这个预设名自己调的部分，回到配置 / 内置初始值')
      save.addEventListener('click', () => {
        const name = presetInput.value.trim()
        if (!name) return
        const scope = scopeSelect.value
        views = { ...views, expressions: { ...views.expressions, [scope]: { ...(views.expressions[scope] || {}), [name]: specOf() } } }
        saveViews()
        spineLayer?.setExpressions(expressionTable())
        save.textContent = '已保存'
        setTimeout(() => { save.textContent = '应用并保存' }, 1200)
      })
      clear.addEventListener('click', () => {
        const name = presetInput.value.trim()
        const scope = scopeSelect.value
        if (views.expressions[scope]?.[name]) { const rest = { ...views.expressions[scope] }; delete rest[name]; views = { ...views, expressions: { ...views.expressions, [scope]: rest } }; saveViews() }
        spineLayer?.setExpressions(expressionTable())
        render()
      })
      scopeSelect.addEventListener('change', preview)
      copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(JSON.stringify(views.expressions, null, 2)); copy.textContent = '已复制' } catch { copy.textContent = '复制失败' } setTimeout(() => { copy.textContent = '复制配置' }, 1500) })
      close.addEventListener('click', closeExpr)
      const hint = el('div', 'gal-expr-hint', `当前这句里 ${actor.slot} 用的预设：${actor.expression?.preset || '（脚本没给）'}${actor.expression ? `（${actor.expression.source === 'table' ? `来自预设表：${actor.expression.scope}` : '预设表里没有，用默认脸'}）` : ''}。改下面的选项马上预览；预设名改成别的是给别的预设建表（要走到用它的那一句才看得到）。`)
      const presetStep = el('span', 'gal-step-wrap')
      const goPreset = (d) => { if (!presetNames.length) return; const at = presetNames.indexOf(presetInput.value.trim()); presetInput.value = presetNames[Math.max(0, Math.min(presetNames.length - 1, (at < 0 ? (d > 0 ? -1 : presetNames.length) : at) + d))]; presetInput.dispatchEvent(new Event('change')) }
      presetStep.append(stepBtn('◀', '上一个预设名', () => goPreset(-1)), presetInput, stepBtn('▶', '下一个预设名', () => goPreset(1)))
      body.append(hint, field('角色', stepSelect(actorSelect)), field('预设名', presetStep), list, field('保存到', stepSelect(scopeSelect)), groupRows)
      const foot = el('div', 'gal-expr-foot')
      foot.append(save, clear)
      exprPanel.append(head, body, foot)
    }
    render()
  }
  exprBtn.addEventListener('click', openExpr)

  // 点舞台 = 下一句；设置弹层开着时，第一下只收弹层（不前进）
  stage.addEventListener('click', () => {
    if (choiceState) return
    if (!settings.hidden) { toggleSettings(false); return }
    if (!diagPanel.hidden) { diagPanel.hidden = true; return }
    if (!exprPanel.hidden) { closeExpr(); return }
    logPanel.hidden = true
    next()
  })
  // 工具栏和设置弹层上的点击不能冒泡到舞台（否则点个按钮就翻页）
  // 记录面板也在舞台里：点记录里的一行（跳转）不能顺带触发舞台的「下一句」
  for (const part of [barWrap, logPanel, diagPanel, exprPanel, choiceBox]) part.addEventListener('click', (event) => event.stopPropagation())
  nextBtn.addEventListener('click', next)
  prevBtn.addEventListener('click', prev)
  autoBtn.addEventListener('click', toggleAuto)
  logBtn.addEventListener('click', toggleLog)
  replayBtn.addEventListener('click', replayVoice)
  cfgBtn.addEventListener('click', () => toggleSettings())
  fsBtn.addEventListener('click', () => { toggleSettings(false); toggleFullscreen() })
  immBtn.addEventListener('click', () => { toggleSettings(false); onToggleImmersive?.() })
  markPrevBtn.addEventListener('click', () => jumpMarker(-1))
  markNextBtn.addEventListener('click', () => jumpMarker(1))
  fastBtn.addEventListener('click', () => { fastLatched = !fastLatched; setFast(fastLatched) })
  contBtn.addEventListener('click', () => chapter?.next?.())
  note.addEventListener('click', toggleDiag)
  note.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); toggleDiag() } })
  chPrevBtn.addEventListener('click', () => chapter?.prev?.())
  chNextBtn.addEventListener('click', () => chapter?.next?.())
  backBtn.addEventListener('click', () => chapter?.back?.())
  upBtn.addEventListener('click', () => chapter?.up?.())
  opacityRange.addEventListener('input', () => {
    boxOpacity = Math.max(0, Math.min(1, Number(opacityRange.value) / 100))
    localStorage.setItem(GAL_SETTINGS.boxOpacityKey, String(boxOpacity))
    applyOpacity()
  })
  delayInput.addEventListener('input', () => {
    const n = Number(delayInput.value)
    if (!Number.isFinite(n) || delayInput.value === '') return   // 输入到一半（空/负号）先不动
    voiceDelay = Math.max(0, Math.min(GAL_SETTINGS.autoVoiceDelayMax, n))
    localStorage.setItem(GAL_SETTINGS.autoVoiceDelayKey, String(voiceDelay))
    scheduleAuto()   // 正在等的话按新的时间重新算
  })
  delayInput.addEventListener('change', () => { delayInput.value = String(voiceDelay) })
  fontRange.addEventListener('input', () => {
    fontScale = Math.max(GAL_SETTINGS.fontScaleMin, Math.min(GAL_SETTINGS.fontScaleMax, Number(fontRange.value) / 100))
    localStorage.setItem(GAL_SETTINGS.fontScaleKey, String(fontScale))
    applyFont()
  })
  const setAutoChoice = (value) => {
    autoChoice = Math.max(-1, Math.min(GAL_SETTINGS.autoChoiceMax, Math.round(value)))
    if (autoChoice >= 0) autoChoiceLast = autoChoice
    localStorage.setItem(GAL_SETTINGS.autoChoiceKey, String(autoChoice))
    autoChoiceInput.value = String(autoChoice)
    applyAutoChoiceButton()
    maybeAutoChoose()   // 选项正开着的话，按新的设置立刻生效
  }
  autoChoiceInput.addEventListener('input', () => {
    const n = Number(autoChoiceInput.value)
    if (!Number.isFinite(n) || autoChoiceInput.value === '' || autoChoiceInput.value === '-') return
    autoChoice = Math.max(-1, Math.min(GAL_SETTINGS.autoChoiceMax, Math.round(n)))
    if (autoChoice >= 0) autoChoiceLast = autoChoice
    localStorage.setItem(GAL_SETTINGS.autoChoiceKey, String(autoChoice))
    applyAutoChoiceButton()
    maybeAutoChoose()
  })
  autoChoiceInput.addEventListener('change', () => { autoChoiceInput.value = String(autoChoice) })
  autoSelBtn.addEventListener('click', () => setAutoChoice(autoChoice >= 0 ? -1 : autoChoiceLast))   // 越界/空的值收回到有效值
  bgmRange.addEventListener('input', () => { bgmVolume = Number(bgmRange.value); bgmValue.textContent = pct(bgmVolume); localStorage.setItem(VOL_KEY.bgm, String(bgmVolume)); if (bgmAudio) bgmAudio.volume = volumeGain(bgmVolume) })
  // 每组音频一个滑块：改了就存、并让正在播的同组声音马上跟着变
  const applyGroupGain = (key) => {
    spineEventAudio.setVolume()
    const gain = gainOf(key)
    if (key === 'movie') movie.volume = gain
    else if (key === 'bgse') { if (bgseAudio) bgseAudio.volume = gain }
    else if (key === 'voice') { if (voiceAudio) voiceAudio.volume = gain }
    else if (key === 'tts') { if (ttsRecord?.audio) ttsRecord.audio.volume = gain }
    for (const v of bgVoices.values()) if((v.kind||'bgvoice')===key) v.audio.volume = Math.max(0, Math.min(1, gain * (Number.isFinite(Number(v.volume)) ? Number(v.volume) : 1)))
  }
  for (const g of AUDIO_GROUPS) {
    audioRanges[g.key].range.addEventListener('input', () => {
      vol[g.key] = Number(audioRanges[g.key].range.value)
      audioRanges[g.key].value.textContent = pct(vol[g.key])
      try { localStorage.setItem(VOL_KEY[g.key], String(vol[g.key])) } catch { /* 存不了就只在这一页生效 */ }
      applyGroupGain(g.key)
    })
  }

  const onKey = (event) => {
    if (destroyed || interactionActive || !root.isConnected || event.ctrlKey || event.metaKey || event.altKey) return
    // 播放器不可见（切到别的页了）才忽略按键。不能用 offsetParent：全屏时根节点是 position:fixed，offsetParent 恒为 null，会把全屏里的按键全吞掉
    if (!root.getClientRects().length) return
    const tag = event.target?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable) return
    const key = event.key
    if (choiceState && /^[1-9]$/.test(key)) {
      const option = choiceState.command.options.find((o) => o.value === Number(key))
      if (option) { pickChoice(option.value); event.preventDefault() }
      return
    }
    if (key === ' ' || key === 'Enter' || key === 'ArrowRight' || key === 'PageDown') next()
    else if (key === 'ArrowLeft' || key === 'PageUp' || key === 'Backspace') prev()
    else if (key === 'a' || key === 'A') toggleAuto()
    else if (key === 'x' || key === 'X') fastBtn.click()
    else if (key === 'l' || key === 'L') toggleLog()
    else if (key === 'f' || key === 'F') toggleFullscreen()
    else if (key === 'i' || key === 'I') onToggleImmersive?.()
    else if (key === 'Escape') {
      // 先收面板；都没开才交给页面（退出沉浸）。全屏下的 Esc 浏览器自己会退全屏，不会到这里
      if (!settings.hidden) toggleSettings(false)
      else if (!exprPanel.hidden) closeExpr()
      else if (!diagPanel.hidden) diagPanel.hidden = true
      else if (!logPanel.hidden) logPanel.hidden = true
      else if (onEscape) onEscape()
      else return
    } else return
    event.preventDefault()
  }
  document.addEventListener('keydown', onKey)
  // 修饰键：Ctrl 按住 = 快进；Alt（单按一下）= 切换自动播放。onKey 对带修饰键的组合键一律忽略，所以单独处理
  let altPure = false
  const typing = (event) => { const tag = event.target?.tagName; return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || event.target?.isContentEditable }
  const onModDown = (event) => {
    if (destroyed || interactionActive || !root.isConnected || !root.getClientRects().length || typing(event)) return
    if (event.key === 'Control') {
      if (!event.repeat) { clearTimeout(fastTimer); fastTimer = setTimeout(() => setFast(true), 250) }
    } else {
      clearTimeout(fastTimer)   // Ctrl + 别的键（查找 / 复制…）：不是快进
      if (event.key === 'Alt') { if (!event.repeat) altPure = true } else altPure = false
    }
  }
  const onModUp = (event) => {
    if(interactionActive)return
    if (event.key === 'Control') { clearTimeout(fastTimer); if (!fastLatched) setFast(false) }
    else if (event.key === 'Alt') {
      if (altPure && !destroyed && root.isConnected && root.getClientRects().length && !typing(event)) toggleAuto()
      altPure = false
      event.preventDefault()   // Windows 上单按 Alt 会把焦点给浏览器菜单栏
    }
  }
  const onBlur = () => { clearTimeout(fastTimer); if (!fastLatched) setFast(false); altPure = false }
  document.addEventListener('keydown', onModDown)
  document.addEventListener('keyup', onModUp)
  window.addEventListener('blur', onBlur)

  // 播放器不在屏幕上（切走了 / 被隐藏）：BGM 和视频先停，回来再继续
  const visibility = new IntersectionObserver((entries) => {
    const visible = !interactionActive&&entries.some((entry) => entry.isIntersecting)
    wantBgm = visible
    spineEventAudio.setPaused(!visible)
    rpgMapLayer?.setPaused(!visible)
    if (visible) { tr?.pause(!transOn || fast); ttsClient?.pause(!ttsOn || fast); spineLayer?.setPaused(false); live2dLayer?.setPaused(false); overlayLayer?.setPaused(false); underLayer?.setPaused(false); for (const v of bgVoices.values()) v.audio.play().catch(() => {}); bgseAudio?.play().catch(() => {}); if (!bgmPaused) bgmAudio?.play().catch(() => {}); if (!movie.hidden) movie.play().catch(() => {}); if (voiceAudio && !voiceAudio.ended && voiceAudio.paused) voiceAudio.play().catch(() => {}); scheduleAuto() }
    else { tr?.pause(true); ttsClient?.pause(true); ttsRecord?.audio?.pause(); spineLayer?.setPaused(true); live2dLayer?.setPaused(true); overlayLayer?.setPaused(true); underLayer?.setPaused(true); for (const v of bgVoices.values()) v.audio.pause(); bgseAudio?.pause(); bgmAudio?.pause(); voiceAudio?.pause(); movie.pause(); stopAuto() }
  })
  visibility.observe(stage)

  function destroy() {
    releaseTransitionFrame()
    interactionCall?.destroy();interactionCall=null;clearInteractionReturn(interactionView,interactionSource)
    stopSe()
    destroyed = true
    stopShake()
    fontCleanup()
    stopAuto()
    cancelChoice()
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('keydown', onModDown)
    document.removeEventListener('keyup', onModUp)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('storage', onGlobalNekoShakeStorage)
    clearTimeout(fastTimer)
    cancelAnimationFrame(fitRaf)
    stopFrames()
    fastLatched = false
    clearInterval(fastLoop)
    visibility.disconnect()
    bgmAudio?.pause()
    stopBgmFades()
    bgseAudio?.pause()
    for (const v of bgVoices.values()) v.audio.pause()
    voiceAudio?.pause()
    movie.pause()
    movie.removeAttribute('src')
    for (const video of spareVideos.values()) { video.removeAttribute('src'); video.load?.() }
    spareVideos.clear()
    spineEventAudio.destroy()
    spineLayer?.destroy()
    rpgMapLayer?.destroy()
    rpgUiLayer?.destroy()
    live2dLayer?.destroy()
    tr?.destroy()
    stopTts()
    ttsClient?.destroy()
    standLayer?.destroy()
    emoteLayer?.destroy()
    overlayLayer?.destroy()
    underLayer?.destroy()
    if (document.fullscreenElement === root) document.exitFullscreen?.()
  }

  // ---------- 启动 ----------
  const fontCleanup = mountSceneFonts(root, scene.fonts, url, (src, error) => {
    scene.stats ||= {}; scene.stats.notes ||= []
    scene.stats.notes.push(`原始字体加载失败：${src}；${error.message}`)
    updateNote()
  })
  // startStep（场景跳转点）：路径里第一个步号 >= startStep 的位置（那一步在没选的分支上就取后面最近的）；没有就用进度比例
  const posOfStep = (step) => { const at = path.findIndex((n) => n >= step); return at < 0 ? Math.max(0, path.length - 1) : at }
  const startPos = Number.isInteger(startStep) && startStep > 0 ? posOfStep(startStep) : stepOfRatio(startRatio, path.length)
  updateCount()
  updateNote()
  updateChapterButtons()
  if (hasSteps && path.length) {
    if (startPos > 0) enterStep(path[startPos])
    else runStep(path[0])
  }
  if(transitionFrame){
    Promise.resolve().then(async()=>{
      await spineLayer?.ready()
      const bg=state.bg
      await Promise.all([bg?.src,bg?.over].filter(Boolean).map(src=>new Promise(resolve=>{const image=new Image();image.onload=image.onerror=resolve;image.src=url(src);if(image.complete)resolve()})))
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    }).catch(()=>{}).finally(releaseTransitionFrame)
  }
  // 上一章自动进入这一章：接着自动播放 / 快进
  if (carryOver && Date.now() - carryOver.at < 20000) {
    const c = carryOver
    carryOver = null
    if (c.auto) { auto = true; autoBtn.classList.add('active'); autoBtn.textContent = '自动中' }
    if (c.fast) { fastLatched = true; setFast(true) }
  }
  if (tr && loadFlag(GAL_SETTINGS.translateOnKey)) setTranslate(true)   // 上次开着翻译：这次接着开
  if (ttsClient && loadFlag(GAL_SETTINGS.ttsOnKey)) setTts(true)
  return { destroy, next, prev, setImmersive, get index() { return index }, get total() { return path.length }, get choices() { return { ...choices } }, ratio: () => ratioOfStep(Math.max(0, posNow()), path.length) }
}
