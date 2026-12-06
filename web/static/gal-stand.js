// 立绘层（renpy-minashigo / renpy-legeclo 的 stand 指令）：画在一个 1920x1080 的 canvas 上（CSS 缩放到舞台大小）。
//   part = { src, crop?: [x, y, w, h], zoom, x, y, align?, dim? }   dim = 0~1 的亮度（压暗）
//   minashigo：一组「立绘图集上裁出的一块」叠成一个立绘，part 画在 (x, y)（相对立绘左上角），整体按 Ren'Py 的默认摆法放（底边对齐画面底边、水平居中）。
//   legeclo：每个部件是一整张立绘图（没有 crop），可以带 align: 'left' | 'center' | 'right'（show xxx at left）——有 align 的部件各自独立摆放，
//   底边对齐画面底边，水平按 align 贴左 / 居中 / 贴右（和 Ren'Py 的 xalign 0 / 0.5 / 1 一样）；没有 align 的还是上面那种整体摆法。
//   不带 align 的整组立绘（legacy）：部件也可以带 shiftX / shiftY（整组平移，设计像素，每个部件写同一个值）和 vcenter（第一个部件写了 = 整组以中心为准竖直居中，否则底边对齐）；x / y 是缩放之后的画布内偏移（调用方自己乘 zoom）。
//   attach: true 的部件（立绘的表情 / 嘴 / 眼）跟着前面最近一个带 align 的部件：左上角对齐它的左上角（大小各自，缩放同本体；不再自己摆）。
//   带 align 的部件还可以带 shiftX / shiftY（设计像素）：对齐之后再平移；vcenter: true = 竖直方向以图的中心为准（不是底边对齐）。
//   grenze：同 legeclo（整张图 + align），另带 fit: 1（图比画面高就缩到画面高度）。
// 图缺了就报 onMissing（顶部提示「缺少资源」），别的部件照画。
//
// 按槽位的立绘（stand 指令带 slot）和图集帧（part.atlas，Cocos2d plist）：画在同一个 canvas 上（先画上面的整体立绘，再按槽位顺序叠）。
//   slot 立绘 = { slot, parts: [part], fade?, stage?: [w, h] }；part = { atlas | src, x?, y?, scale?, dim?, alpha?, blend?: 'multiply' | 'screen' | 'add' | 'subtract' }
//     坐标是「舞台像素」（stage 默认 1280x720，整个舞台按比例铺满 1920x1080 的 canvas）：x / y = 原图画布（图集里就是 spriteSourceSize 那块；整张图就是图本身）的中心相对舞台中心的偏移，y 向下为正（适配器负责把「y 向上」的游戏换算过来）；scale 默认 1；scale <= 0 = 隐藏（不加载）
//     atlas = { plist, frame | frames, texture?, base? }：plist / texture 是资源路径（texture 缺省 = plist 换成 .png）；frames = 候选帧名（第一个在 plist 里存在的）；base = 底图帧名（存在才画，先画）。plist 由这里拉取、解析（gal-atlas.js），按 URL 缓存
//     fade：槽位第一次出现时淡入（秒，只在实时播放时；消失是立即的）
//   plist 取不到 / 解析失败 / 找不到帧 / 贴图取不到 = 报 onMissing（plist 路径 / 「plist#帧名」/ 贴图路径），别的照画。
// 叠加层（overlay 指令）在 createOverlayLayer：静态图 / 矩形，见该函数上面的注释。
import { atlasFrames, framePlacement, parsePlist, resolveAtlasFrames } from '/gal-atlas.js'
import { easeOf } from '/gal-engine.js'
import { animationFrame, cyclePose, transformPose } from '/gal-overlay-animation.js'

const DESIGN_W = 1920
const DESIGN_H = 1080
const DEFAULT_STAGE = [1280, 720]
const COLOR_RE = /^(?:#[0-9a-f]{3,8}|[a-z]{3,20}|rgba?\([\d\s.,%]+\))$/i
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? Math.max(-20000, Math.min(20000, n)) : d }
const clamp01 = (v, d = 1) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : d }

// 舞台像素 → canvas 像素：舞台等比放进 1920x1080（中心对齐）
function geometry(stage) {
  const [sw, sh] = Array.isArray(stage) && stage.length >= 2 && Number(stage[0]) > 0 && Number(stage[1]) > 0 ? [Number(stage[0]), Number(stage[1])] : DEFAULT_STAGE
  const k = Math.min(DESIGN_W / sw, DESIGN_H / sh)
  return { k, cx: DESIGN_W / 2, cy: DESIGN_H / 2, sw, sh }
}

// 图 / 图集的加载和缓存（立绘层和叠加层共用一份；失败报 onMissing，同一个路径只报一次）
export function createStageMedia({ url, onMissing = () => {} }) {
  const images = new Map()   // src → Promise<HTMLImageElement | null>
  const atlases = new Map()  // plist 路径|贴图路径 → Promise<{ frames, image } | null>
  const reported = new Set()
  const missing = (key) => { if (!reported.has(key)) { reported.add(key); onMissing(key) } }
  const image = (src) => {
    if (!src) return Promise.resolve(null)
    if (!images.has(src)) {
      images.set(src, new Promise((resolve) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => { missing(src); resolve(null) }
        img.src = url(src)
      }))
    }
    return images.get(src)
  }
  const atlas = (spec) => {
    const plist = String(spec?.plist || '')
    if (!plist) return Promise.resolve(null)
    const texture = String(spec.texture || plist.replace(/\.plist$/i, '.png'))
    const key = `${plist}|${texture}`
    if (!atlases.has(key)) {
      atlases.set(key, (async () => {
        let frames
        try {
          const response = await fetch(url(plist))
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          frames = atlasFrames(parsePlist(await response.text())).frames
        } catch { missing(plist); return null }
        const img = await image(texture)
        return img ? { frames, image: img } : null
      })())
    }
    return atlases.get(key)
  }
  return { image, atlas, missing, release:src=>images.delete(src) }
}

// 一个槽位部件 → 可画的东西（加载 + 找帧）；失败 / 隐藏返回 null
async function resolvePart(media, part) {
  if (!part || typeof part !== 'object' || !(num(part.scale, 1) > 0)) return null
  if (part.atlas) {
    const loaded = await media.atlas(part.atlas)
    if (!loaded) return null
    const frames = resolveAtlasFrames(loaded.frames, part.atlas)
    if (!frames) { media.missing(`${part.atlas.plist}#${[part.atlas.frames ?? part.atlas.frame].flat().join('|')}`); return null }
    return { part, image: loaded.image, frames }
  }
  if (part.src) {
    const img = await media.image(part.src)
    if(img&&part.crop){const c=part.crop;if(!Array.isArray(c)||c.length!==4||!c.every(Number.isFinite)||c[0]<0||c[1]<0||c[2]<=0||c[3]<=0||c[0]+c[2]>img.naturalWidth||c[1]+c[3]>img.naturalHeight){media.missing(part.src+'#crop');return null}}
    return img ? { part, image: img, frames: null } : null
  }
  return null
}

// 混合方式 → canvas 的合成方式（减色没有对应的：用 difference 近似，暗处结果一样、亮处不同）
const BLEND_OPS = { multiply: 'multiply', screen: 'screen', add: 'lighter', subtract: 'difference' }
function drawResolved(ctx, geo, item, alpha, off = [0, 0]) {
  const { part, image, frames } = item
  const scale = num(part.scale, 1)
  const s = geo.k * scale
  const px = geo.cx + geo.k * (num(part.x) + off[0])
  const py = geo.cy + geo.k * (num(part.y) + off[1])
  ctx.globalCompositeOperation = BLEND_OPS[part.blend] || 'source-over'   // part.blend：AdvHD 的 PNA 帧用的混合方式（腮红 / 阴影 / 高光层，普通叠加会变成黑斑）
  ctx.globalAlpha = alpha * (Number(part.alpha) > 0 && Number(part.alpha) < 1 ? Number(part.alpha) : 1)   // part.alpha：这一部件自己的透明度（AdvHD 的 PNA 帧记录里有）
  ctx.filter = Number(part.dim) > 0 && Number(part.dim) < 1 ? `brightness(${Number(part.dim)})` : 'none'
  if (!frames&&part.crop) {
    const [x,y,w,h]=part.crop;ctx.drawImage(image,x,y,w,h,px-w*s/2,py-h*s/2,w*s,h*s)
  } else if (!frames) {
    ctx.drawImage(image, px - (image.naturalWidth * s) / 2, py - (image.naturalHeight * s) / 2, image.naturalWidth * s, image.naturalHeight * s)
  } else {
    for (const frame of frames) {
      const f = framePlacement(frame)
      const cx = px + f.dx * s
      const cy = py + f.dy * s
      if (f.rotated) {   // 贴图里是顺时针转了 90° 存的：逆时针转回来画
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(-Math.PI / 2)
        ctx.drawImage(image, f.sx, f.sy, f.sw, f.sh, (-f.sw * s) / 2, (-f.sh * s) / 2, f.sw * s, f.sh * s)
        ctx.restore()
      } else ctx.drawImage(image, f.sx, f.sy, f.sw, f.sh, cx - (f.w * s) / 2, cy - (f.h * s) / 2, f.w * s, f.h * s)
    }
  }
  ctx.filter = 'none'
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

// 第一次出现的槽位淡入：key → { born, seconds }；消失的从表里去掉（再出现又淡入）
function fadeTracker() {
  const born = new Map()
  return {
    sync(keys, live, fadeOf, now) {
      for (const key of [...born.keys()]) if (!keys.includes(key)) born.delete(key)
      for (const key of keys) if (!born.has(key)) born.set(key, live && fadeOf(key) > 0 ? { at: now, seconds: Math.min(10, fadeOf(key)) } : null)
    },
    alpha(key, now) {
      const f = born.get(key)
      if (!f) return 1
      return Math.max(0, Math.min(1, (now - f.at) / (f.seconds * 1000)))
    },
    active(now) { return [...born.values()].some((f) => f && now - f.at < f.seconds * 1000) },
    clear() { born.clear() },
  }
}

// 槽位当前的位置偏移（舞台像素）：offset 是动画都播完之后的累计偏移；这一步新开的 moves（实时播放才有）各自从 0 走到 to（缓动 ease、delay 秒后开始、seconds 秒），多个同时叠加（立绘抖动是十几个小动画一起跑）
function slotOffset(slot, now) {
  const final = slot.offset || [0, 0]
  if (!slot.moves?.length || slot.startAt === undefined) return { at: final, moving: false }
  let dx = final[0]
  let dy = final[1]
  let moving = false
  for (const move of slot.moves) {
    const elapsed = (now - slot.startAt) / 1000 - (move.delay || 0)
    const progress = move.seconds > 0 ? Math.max(0, Math.min(1, elapsed / move.seconds)) : 1
    if (progress < 1) moving = true
    const rest = 1 - easeOf(move.ease, progress)   // 还差多少没走完
    dx -= move.to[0] * rest
    dy -= move.to[1] * rest
  }
  return { at: [dx, dy], moving }
}

export function createStandLayer({ parent, url, onMissing = () => {}, media = null }) {
  const canvas = document.createElement('canvas')
  canvas.className = 'gal-stand'
  canvas.width = DESIGN_W
  canvas.height = DESIGN_H
  parent.append(canvas)
  const ctx = canvas.getContext('2d')
  const shared = media || createStageMedia({ url, onMissing })
  const images = new Map()   // src → Promise<HTMLImageElement | null>（整体立绘用；失败报 onMissing）
  let seq = 0
  let adjust = { scale: 1, x: 0, y: 0 }   // 用户在「设置 → 画面」里调的立绘整体缩放 / 偏移（绕画面底边中心缩放，x / y 是设计像素）；对所有立绘生效
  let frameRaf = 0
  const fades = fadeTracker()
  let drawn = null   // { legacy, slots: [{ slot, geo, items }] }：最近一次解析好的内容（淡入时按帧重画）

  const load = (src) => {
    if (!images.has(src)) {
      images.set(src, new Promise((resolve) => {
        const img = new Image()
        img.onload = () => resolve(img)
        img.onerror = () => { onMissing(src); resolve(null) }
        img.src = url(src)
      }))
    }
    return images.get(src)
  }

  // 布局：每个部件画出来的大小 = crop（没有 crop 就是整张图）× zoom；整体包围盒决定摆放
  function layout(parts, loaded) {
    const items = parts.map((part, i) => {
      const img = loaded[i]
      if (!img) return null
      const [sx, sy, sw, sh] = part.crop || [0, 0, img.naturalWidth, img.naturalHeight]
      const zoom = part.fit && sh * (Number(part.zoom) || 1) > DESIGN_H ? DESIGN_H / sh : Number(part.zoom) || 1   // fit：比画面还高的整张立绘（grenze 的 body 有 1426×1580）缩到画面高度，矮的不放大
      return { img, sx, sy, sw, sh, dx: Number(part.x) || 0, dy: Number(part.y) || 0, dw: sw * zoom, dh: sh * zoom, align: ['left', 'center', 'right'].includes(part.align) ? part.align : '', shiftX: Number(part.shiftX) || 0, shiftY: Number(part.shiftY) || 0, vcenter: part.vcenter === true, attach: part.attach === true, dim: Number(part.dim) > 0 && Number(part.dim) < 1 ? Number(part.dim) : 0 }
    }).filter(Boolean)
    const grouped = items.filter((it) => !it.align)
    const width = Math.max(0, ...grouped.map((it) => it.dx + it.dw))
    const height = Math.max(0, ...grouped.map((it) => it.dy + it.dh))
    const ox = (DESIGN_W - width) / 2
    const oy = grouped[0]?.vcenter ? (DESIGN_H - height) / 2 : DESIGN_H - height   // 整组的竖直基准看第一个部件的 vcenter（eomaia 立绘：以图的中心为准，位置由 shiftX / shiftY 平移）
    // 有 align 的部件：各自的位置（左上角）算好，画的时候不再加整体的偏移
    let base = null   // attach 部件的参照：前面最近一个没有 attach 的、带 align 的部件
    for (const it of items) {
      if (it.attach && base) { it.fixedX = base.fixedX; it.fixedY = base.fixedY; it.align = it.align || 'center'; continue }   // 表情 / 嘴 / 眼：左上角对齐本体的左上角（bgi：部件是同一张画布的一块，比本体小的也从 (0, 0) 起；真实立绘 f / l / m / n 变体核对过）
      if (!it.align) continue
      base = it
      it.fixedX = it.align === 'left' ? 0 : it.align === 'right' ? DESIGN_W - it.dw : (DESIGN_W - it.dw) / 2
      it.fixedX += it.shiftX   // 对齐之后再整体平移（bgi：_DrawBS 的 x / y）
      it.fixedY = (it.vcenter ? (DESIGN_H - it.dh) / 2 : DESIGN_H - it.dh) + it.shiftY   // vcenter：以图的中心为准（bgi），否则底边对齐
    }
    return { items, ox, oy }
  }

  function paint(now = performance.now()) {
    frameRaf = 0
    ctx.clearRect(0, 0, DESIGN_W, DESIGN_H)
    if (!drawn) return
    ctx.save()
    ctx.translate(adjust.x + DESIGN_W / 2, adjust.y + DESIGN_H)
    ctx.scale(adjust.scale, adjust.scale)
    ctx.translate(-DESIGN_W / 2, -DESIGN_H)
    if (drawn.legacy) {
      const { items, ox, oy } = drawn.legacy
      for (const it of items) {
        ctx.filter = it.dim ? `brightness(${it.dim})` : 'none'   // dim：不说话的角色压暗（Fruits 的 ACTOR_COLOR_FILTER dark）
        ctx.drawImage(it.img, it.sx, it.sy, it.sw, it.sh, it.align ? it.fixedX : ox + it.dx + it.shiftX, it.align ? it.fixedY : oy + it.dy + it.shiftY, it.dw, it.dh)
      }
      ctx.filter = 'none'
    }
    let moving = false
    for (const slot of drawn.slots) {
      const off = slotOffset(slot, now)
      if (off.moving) moving = true
      for (const item of slot.items) drawResolved(ctx, slot.geo, item, fades.alpha(slot.slot, now), off.at)
    }
    ctx.restore()
    if (moving || fades.active(now)) frameRaf = requestAnimationFrame(paint)
  }

  // stand：整体立绘（旧行为，{ parts: [{ src, crop?, zoom, … }] }）；stands：按槽位的立绘 [{ slot, parts, fade?, stage? }]；live：实时播放（槽位第一次出现时才淡入）
  async function set(stand, stands = null, { live = false } = {}) {
    const mine = ++seq
    cancelAnimationFrame(frameRaf)
    frameRaf = 0
    const parts = stand?.parts || []
    const slots = Array.isArray(stands) ? stands.filter((s) => s && typeof s === 'object' && Array.isArray(s.parts)) : []
    if (!parts.length && !slots.length) { drawn = null; fades.clear(); ctx.clearRect(0, 0, DESIGN_W, DESIGN_H); canvas.dataset.parts = '0'; canvas.dataset.slots = '[]'; return }
    const [loaded, resolved] = await Promise.all([
      Promise.all(parts.map((part) => load(part.src))),
      Promise.all(slots.map((slot) => Promise.all(slot.parts.map((part) => resolvePart(shared, part))))),
    ])
    if (mine !== seq) return   // 加载期间又换了立绘：丢掉这次
    const legacy = parts.length ? layout(parts, loaded) : null
    const now = performance.now()
    const drawnSlots = slots.map((slot, i) => ({ slot: String(slot.slot), geo: geometry(slot.stage), items: resolved[i].filter(Boolean), offset: Array.isArray(slot.offset) ? [num(slot.offset[0]), num(slot.offset[1])] : null, ...(live && Array.isArray(slot.moves) && slot.moves.length ? { moves: slot.moves.filter((m) => m && Array.isArray(m.to)).map((m) => ({ to: [num(m.to[0]), num(m.to[1])], seconds: Math.max(0, num(m.seconds)), ease: Math.trunc(num(m.ease)), delay: Math.max(0, num(m.delay)) })), startAt: now } : {}) }))
    drawn = { legacy, slots: drawnSlots }
    fades.sync(drawnSlots.map((s) => s.slot), live, (key) => num(slots.find((s) => String(s.slot) === key)?.fade), now)
    paint(now)
    canvas.dataset.parts = String((legacy?.items.length || 0) + drawnSlots.reduce((n, s) => n + s.items.length, 0))
    canvas.dataset.slots = JSON.stringify(slots.map((s) => String(s.slot)))
  }

  // 整体缩放 / 偏移（播放器「设置 → 画面 → 立绘」）：scale 0.2~4，x / y 设计像素；马上重画
  function setAdjust(next) {
    const n = (v, d) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : d)
    adjust = { scale: Math.max(0.2, Math.min(4, n(next?.scale, 1))), x: Math.max(-DESIGN_W, Math.min(DESIGN_W, n(next?.x, 0))), y: Math.max(-DESIGN_H, Math.min(DESIGN_H, n(next?.y, 0))) }
    canvas.dataset.adjust = JSON.stringify(adjust)
    if (drawn) { cancelAnimationFrame(frameRaf); paint(performance.now()) }
  }
  return { set, setAdjust, canvas, destroy: () => { seq += 1; cancelAnimationFrame(frameRaf); canvas.remove(); images.clear() } }
}

// ---------- 叠加层（overlay 指令）：静态图 / 矩形，画在立绘之上 ----------
//   overlay = { slot, src?, rect?: [x, y, w, h], color?, alpha?, x?, y?, scaleX?, scaleY?, fit?, fade?, z?, stage? }（同 slot 再来一条 = 引擎已经合并好了，这里只管画）
//   src：图（资源路径），以「舞台中心 + (x, y)」为中心画（y 向下为正），大小 = 原图 × fit 系数 × (scaleX, scaleY)；fit：none（默认）| contain | cover（先把图缩放到舞台大小再乘 scale）
//   rect：舞台像素里的矩形（左上角 + 宽高，y 向下；再加上 x / y 偏移、宽高乘 scaleX / scaleY）。没有 src 时用 color 填它（color 缺省黑色；rect 缺省整个舞台）；有 src 时 rect 是裁剪窗口（图只在它里面可见）
//   tint：[R,G,B]（各0~255），乘原图RGB、保留原透明度；不改变无tint的绘制。
//   alpha：0~1（默认 1）；alpha / scaleX / scaleY <= 0 = 隐藏；z：越大越靠上（同 z 按出现顺序）；fade：第一次出现淡入（秒，实时播放时）。crossfade:true 还对换图/视频及清除执行交叉渐变。图缺了报 onMissing。
export function createOverlayLayer({ parent, url, onMissing = () => {}, media = null, under = false, animated = true, onEvent = () => null }) {
  // Explicit video overlays use the same canvas geometry as static parts.
  // They are muted; dialogue/BGM keep their existing independent channels.
  const videos = new Map()
  const disposeVideo = (record) => { record.resolve(null); record.element.pause(); record.element.removeAttribute('src'); record.element.load() }
  const videoImage = (spec) => {
    let record = videos.get(spec.src)
    if (!record) {
      const element = document.createElement('video')
      element.muted = true; element.playsInline = true; element.preload = 'auto'
      Object.defineProperties(element, { naturalWidth: { get: () => element.videoWidth }, naturalHeight: { get: () => element.videoHeight } })
      let settle
      const promise = new Promise(resolve => { settle=resolve; element.onloadeddata = () => resolve(element); element.onerror = () => { onMissing(spec.src); resolve(null) }; element.src = url(spec.src); element.load() })
      record = { element, promise, resolve:settle }; videos.set(spec.src, record)
    }
    record.element.loop = spec.loop !== false
    return record.promise
  }
  const canvas = document.createElement('canvas')
  canvas.className = under ? 'gal-overlay gal-overlay-under' : 'gal-overlay'   // under：画在立绘 / 骨骼之下（背景的前景部件）
  canvas.width = DESIGN_W
  canvas.height = DESIGN_H
  parent.append(canvas)
  const ctx = canvas.getContext('2d')
  const shared = media || createStageMedia({ url, onMissing })
  const fades = fadeTracker()
  let seq = 0
  let frameRaf = 0
  let drawn = []   // [{ spec, geo, img }]
  let crossfade = null // One bounded snapshot of the displayed layer, including an interrupted blend.
  const cgSources = specs => JSON.stringify(specs.filter(s => s.crossfade).map(s => [s.slot, s.src, Boolean(s.video)]))
  const motions = new Map()
  const clocks = new Map()
  const seenFrames = new Map(), effectAudio = new Set();let heldAnimationImages=new Set()
  let paused = !animated, pausedAt = 0
  const pose = (m, now) => {
    return m ? transformPose(m, (now - m.at) / 1000) : null
  }

  // Multiply RGB while preserving original transparency; keep at most four variants per image.
  const tinted = new WeakMap()
  function tintImage(img, tint, fadeRight) {
    const tintValid=Array.isArray(tint)&&tint.length===3&&tint.every(v=>Number.isInteger(v)&&v>=0&&v<=255)&&!tint.every(v=>v===255)
    const maskValid=Array.isArray(fadeRight)&&fadeRight.length===2&&fadeRight.every(Number.isFinite)&&fadeRight[1]>fadeRight[0]
    if(!tintValid&&!maskValid)return img
    let variants = tinted.get(img)
    if (!variants) { variants = new Map(); tinted.set(img, variants) }
    const key = (tintValid?tint.join(','):'')+':'+(maskValid?fadeRight.join(','):'')
    if (variants.has(key)) return variants.get(key)
    const surface = document.createElement('canvas'); surface.width = img.naturalWidth; surface.height = img.naturalHeight
    const paint = surface.getContext('2d'); paint.drawImage(img, 0, 0)
    if(tintValid){const pixels = paint.getImageData(0, 0, surface.width, surface.height)
      for (let i = 0; i < pixels.data.length; i += 4) for (let c = 0; c < 3; c++) pixels.data[i+c] = Math.round(pixels.data[i+c] * tint[c] / 255)
      paint.putImageData(pixels, 0, 0)}
    if(maskValid){const gradient=paint.createLinearGradient(fadeRight[0],0,fadeRight[1],0);gradient.addColorStop(0,'rgba(0,0,0,1)');gradient.addColorStop(1,'rgba(0,0,0,0)');paint.globalCompositeOperation='destination-in';paint.fillStyle=gradient;paint.fillRect(0,0,surface.width,surface.height)}
    if (variants.size >= 4) variants.delete(variants.keys().next().value)
    variants.set(key, surface); return surface
  }

  function drawOne({ spec, geo, img }, fade) {
    const alpha = clamp01(spec.alpha) * fade
    const sx = num(spec.scaleX, 1)
    const sy = num(spec.scaleY, 1)
    if (!(alpha > 0) || !(sx > 0) || !(sy > 0)) return false
    const k = geo.k
    const rect = Array.isArray(spec.rect) && spec.rect.length >= 4 ? spec.rect.slice(0, 4).map((v) => num(v)) : null
    if(!img&&!rect&&!spec.color)return false   // Geometry-only slots have no visible surface yet.
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.globalCompositeOperation = BLEND_OPS[spec.blend] || 'source-over'
    ctx.imageSmoothingEnabled = !spec.pixelated
    if (img) {
      if (rect) {   // 有图又有 rect：rect 是裁剪窗口
        ctx.beginPath()
        ctx.rect(geo.cx - (k * geo.sw) / 2 + k * rect[0], geo.cy - (k * geo.sh) / 2 + k * rect[1], k * rect[2], k * rect[3])
        ctx.clip()
      }
      const f = spec.fit === 'contain' ? Math.min(geo.sw / img.naturalWidth, geo.sh / img.naturalHeight) : spec.fit === 'cover' ? Math.max(geo.sw / img.naturalWidth, geo.sh / img.naturalHeight) : 1
      const crop=Array.isArray(spec.crop)&&spec.crop.length===4?spec.crop:null
      if(crop&&(!crop.every(Number.isFinite)||crop[0]<0||crop[1]<0||crop[2]<=0||crop[3]<=0||crop[0]+crop[2]>img.naturalWidth||crop[1]+crop[3]>img.naturalHeight)){ctx.restore();return false}
      const w = (crop?crop[2]:img.naturalWidth) * f * sx * k
      const h = (crop?crop[3]:img.naturalHeight) * f * sy * k
      const ax = Array.isArray(spec.origin)&&spec.origin.length===2&&spec.origin.every(Number.isFinite)?num(spec.origin[0])/img.naturalWidth:Array.isArray(spec.anchor) ? Math.max(0, Math.min(1, num(spec.anchor[0], 0.5))) : 0.5
      const ay = Array.isArray(spec.origin)&&spec.origin.length===2&&spec.origin.every(Number.isFinite)?num(spec.origin[1])/img.naturalHeight:Array.isArray(spec.anchor) ? Math.max(0, Math.min(1, num(spec.anchor[1], 0.5))) : 0.5
      const left = geo.cx + k * num(spec.x) - w * (spec.flipX ? 1 - ax : ax), top = geo.cy + k * num(spec.y) - h * ay
      if(Number.isFinite(spec.rotation)&&spec.rotation){const px=geo.cx+k*num(spec.x),py=geo.cy+k*num(spec.y);ctx.translate(px,py);ctx.rotate(spec.rotation*Math.PI/180);ctx.translate(-px,-py)}
      if (spec.flipX) { ctx.translate(left * 2 + w, 0); ctx.scale(-1, 1) }
      const bitmap = tintImage(img, spec.tint, spec.fadeRight)
      if(crop)ctx.drawImage(bitmap,...crop,left,top,w,h)
      else ctx.drawImage(bitmap, left, top, w, h)
    } else {
      const r = rect || [0, 0, geo.sw, geo.sh]
      ctx.fillStyle = typeof spec.color === 'string' && COLOR_RE.test(spec.color) ? spec.color : '#000'
      ctx.fillRect(geo.cx - (k * geo.sw) / 2 + k * (r[0] + num(spec.x)), geo.cy - (k * geo.sh) / 2 + k * (r[1] + num(spec.y)), k * r[2] * sx, k * r[3] * sy)
    }
    ctx.restore()
    return true
  }

  function paint(now = performance.now()) {
    frameRaf = 0
    ctx.clearRect(0, 0, DESIGN_W, DESIGN_H)
    let count = 0
    let moving = false
    for (const item of drawn) {
      const at = pose(motions.get(String(item.spec.slot)), paused ? pausedAt : now)
      if (at?.moving && !paused && animated) moving = true
      let paintItem = at ? { ...item, spec: { ...item.spec, ...at } } : item
      const a = item.spec.animation, c = item.spec.cycle, clock = clocks.get(String(a?.key || c?.key || item.spec.slot)), cycleClock=clocks.get(String(c?.key||item.spec.slot))
      if (clock != null && (a || c)) {
        const time = ((paused ? pausedAt : now) - clock) / 1000
        const frame = animationFrame(a, time), pose = cyclePose(c,cycleClock==null?time:((paused?pausedAt:now)-cycleClock)/1000),frameSpec={...paintItem.spec,...(frame?.placement||{})}
        paintItem = {...paintItem, img: frame ? item.frames?.get(frame.src) : item.img, spec: {...frameSpec, x:num(frameSpec.x)+(pose.x||0),y:num(frameSpec.y)+(pose.y||0),pixelated: frame?.pixelated ?? item.spec.pixelated, scaleX: num(frameSpec.scaleX,1)*pose.scale*(pose.scaleX??1), scaleY: num(frameSpec.scaleY,1)*pose.scale*(pose.scaleY??1), alpha: clamp01(frameSpec.alpha)*pose.alpha}}
        if (frame) {
          canvas.dataset.animationFrame = String(frame.index)
          const key=String(item.spec.slot),token=String(a.key)+':'+frame.token,old=seenFrames.get(key)
          if(animated&&!paused&&old&&old!==token&&frame.event){for(const audio of [onEvent(frame.event)].flat().filter(Boolean)){if(effectAudio.size>=32){const old=effectAudio.values().next().value;old.pause();effectAudio.delete(old)}effectAudio.add(audio);const done=()=>effectAudio.delete(audio);audio.addEventListener('ended',done,{once:true});audio.addEventListener('error',done,{once:true})}}
          seenFrames.set(key,token)
        }
        if (!paused && animated && (c&&!pose.finished||a&&!frame?.finished)) moving = true
      }
      if (drawOne(paintItem, fades.alpha(String(item.spec.slot), now))) count += 1
      if (item.spec.video && item.img && !paused && animated && !item.img.ended) moving = true
    }
    if (crossfade) {
      const t = Math.max(0, Math.min(1, ((paused ? pausedAt : now) - crossfade.at) / crossfade.ms))
      if (t < 1) {
        // Interpolate premultiplied pixels, retaining transparency without a dark dip.
        ctx.save()
        ctx.globalCompositeOperation = 'destination-in'
        ctx.globalAlpha = t
        ctx.fillStyle = '#000'
        ctx.fillRect(0, 0, DESIGN_W, DESIGN_H)
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = 1 - t
        ctx.drawImage(crossfade.frame, 0, 0)
        ctx.restore()
        if (!paused) moving = true
      } else crossfade = null
    }
    canvas.dataset.parts = String(count)
    if (moving || fades.active(now)) frameRaf = requestAnimationFrame(paint)
  }

  async function set(overlays, { live = false, reset = false } = {}) {
    const mine = ++seq
    // Opted-in CG keeps painting until its replacement is ready.
    const pendingCg = drawn.some(item => item.spec.crossfade) || (Array.isArray(overlays) && overlays.some(spec => spec?.crossfade))
    if (!live || reset || !pendingCg) { cancelAnimationFrame(frameRaf); frameRaf = 0 }
    if (!live || reset) crossfade = null
    const specs = (Array.isArray(overlays) ? overlays : []).filter((o) => {
      if (!o || typeof o !== 'object' || !(o.src || o.rect || o.color)) return false
      const m = live && animated ? o.motion : null
      return (clamp01(o.alpha) > 0 || Number(m?.fromAlpha) > 0) &&
        (num(o.scaleX, 1) > 0 || Number(m?.fromScale?.[0]) > 0) &&
        (num(o.scaleY, 1) > 0 || Number(m?.fromScale?.[1]) > 0)
    }) // Hidden final poses still need their source image while fading/scaling out.
    const images = await Promise.all(specs.map((spec) => (spec.src ? spec.video ? videoImage(spec) : shared.image(String(spec.src)) : null)))
    const animationImages = await Promise.all(specs.map(async spec => {
      const names = [...new Set((spec.animation?.frames || []).slice(0,10000).map(f => f.src).filter(Boolean))]
      return new Map(await Promise.all(names.map(async src => [src, await shared.image(String(src))])))
    }))
    if (mine !== seq) {for(const frames of animationImages)for(const src of frames.keys())if(!heldAnimationImages.has(src))shared.release?.(src);return}
    cancelAnimationFrame(frameRaf)
    frameRaf = 0
    const oldSpecs = drawn.map(item => item.spec)
    if (live && !reset && animated && !paused && cgSources(oldSpecs) !== cgSources(specs)) {
      const seconds = Math.min(10, Math.max(0, ...[...oldSpecs, ...specs].filter(s => s.crossfade).map(s => num(s.fade))))
      if (seconds > 0) {
        const frame = document.createElement('canvas')
        frame.width = DESIGN_W; frame.height = DESIGN_H
        frame.getContext('2d').drawImage(canvas, 0, 0)
        crossfade = { frame, at: performance.now(), ms: seconds * 1000 }
        fades.clear()
      } else crossfade = null
    }
    for (const [src, record] of videos) {
      if (!specs.some(spec => spec.video && spec.src === src)) { disposeVideo(record); videos.delete(src) }
      else if (!paused && animated) record.element.play().catch(() => {})
    }
    const nextAnimationImages=new Set(animationImages.flatMap(frames=>[...frames.keys()]));for(const src of heldAnimationImages)if(!nextAnimationImages.has(src)&&!specs.some(spec=>spec.src===src))shared.release?.(src);heldAnimationImages=nextAnimationImages
    const now = performance.now(), previous = new Map(drawn.map(item => [String(item.spec.slot), item]))
    if (reset) { motions.clear(); clocks.clear(); seenFrames.clear() }
    const clockKeys = new Set()
    for(const spec of specs)for(const timeline of[spec.animation,spec.cycle].filter(Boolean)){const key=String(timeline.key||spec.slot);clockKeys.add(key);if(!clocks.has(key))clocks.set(key,paused?pausedAt:now)}
    for (const key of clocks.keys()) if (!clockKeys.has(key)) clocks.delete(key)
    const keep = new Set()
    for (const spec of specs) {
      const key = String(spec.slot), m = spec.motion, old = motions.get(key)
      if (!m || typeof m.key !== 'string' || !Array.isArray(m.from) || !Array.isArray(m.to) || m.from.length !== 2 || m.to.length !== 2 || ![...m.from, ...m.to].every(Number.isFinite)) { motions.delete(key); continue }
      keep.add(key)
      if (old?.key === m.key) continue // Repaint/next sentence must not restart a long pan.
      const prev = previous.get(key), current = old && prev?.spec.src === spec.src ? pose(old, paused ? pausedAt : now) : null
      motions.set(key, { ...m, key: m.key, from: current ? [current.x, current.y] : [...m.from], to: [...m.to],
        ...(current && Array.isArray(m.fromScale) && Number.isFinite(current.scaleX) && Number.isFinite(current.scaleY) ? { fromScale: [current.scaleX, current.scaleY] } : {}),
        ...(current && Number.isFinite(m.fromAlpha) && Number.isFinite(current.alpha) ? { fromAlpha: current.alpha } : {}),
        ...(current && Number.isFinite(m.fromRotation) && Number.isFinite(current.rotation) ? { fromRotation: current.rotation } : {}),
        seconds: Math.max(0, Math.min(120, num(m.seconds))), delay: Math.max(0, Math.min(120, num(m.delay))), at: paused ? pausedAt : now, done: !live })
    }
    for (const key of motions.keys()) if (!keep.has(key)) motions.delete(key)
    drawn = specs.map((spec, i) => ({ spec, geo: geometry(spec.stage), img: images[i], frames: animationImages[i] })).filter((item) => !item.spec.src || item.img)
      .map((item, i) => ({ ...item, order: i })).sort((a, b) => num(a.spec.z) - num(b.spec.z) || a.order - b.order)
    fades.sync(drawn.map((d) => String(d.spec.slot)), live && !crossfade, (key) => num(drawn.find((d) => String(d.spec.slot) === key)?.spec.fade), now)
    canvas.dataset.slots = JSON.stringify(specs.map((o) => String(o.slot)))
    paint(now)
  }

  function setPaused(value) {
    value=Boolean(value)||!animated
    if (value===paused) return
    const now=performance.now()
    if(value) pausedAt=now
    else {for(const [key,at]of clocks) clocks.set(key,at+now-pausedAt); for(const m of motions.values())m.at+=now-pausedAt; if(crossfade)crossfade.at+=now-pausedAt}
    paused=value; for(const audio of effectAudio) { if(value)audio.pause();else audio.play().catch(()=>{}) }
    for (const { element } of videos.values()) { if (value) element.pause(); else element.play().catch(() => {}) }
    cancelAnimationFrame(frameRaf);paint(now)
  }
  return { set, canvas, setPaused, destroy: () => { seq += 1; crossfade = null; cancelAnimationFrame(frameRaf); motions.clear(); clocks.clear(); seenFrames.clear(); for(const src of heldAnimationImages)shared.release?.(src);heldAnimationImages.clear();drawn=[]; for(const audio of effectAudio)audio.pause();effectAudio.clear(); for(const record of videos.values())disposeVideo(record);videos.clear(); canvas.remove() } }
}
