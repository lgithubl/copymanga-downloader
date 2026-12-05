import { createOptionsReader } from './options-merge.mjs'
import { kagTokens } from '../kag-data.mjs'
import {
  contextFiles,
  contextDirs,
  contextTextFilter,
  prepareContext,
  catalog,
  scriptBuilder,
} from './jitaku-common.mjs'
export const ADAPTER_ID = 'kag::ks'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  encryption: 'neko-hash',
  stage: [1280, 720],
  maxWait: 5,
  characterZoom: 0.5,
  thoughtVoices: true,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  pairMap = (a) =>
    Object.fromEntries(Array.from({ length: Math.floor((a?.length || 0) / 2) }, (_, i) => [a[i * 2], a[i * 2 + 1]])),
  num = (v, f = 0) => (Number.isFinite(Number(v)) ? Number(v) : f)
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"kag-ks\/1"/.test(String(t))
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'kag')
export { contextFiles, contextDirs, contextTextFilter, catalog }

function portrait(ctx, state, find, missing, line, stage) {
  const character = ctx.characters.find((c) => c.name === state.name),
    pose = character?.poses.find((p) => p.name === state.pose) || character?.poses[0],
    model = ctx.portraits[pose?.filename]
  if (!model) {
    missing('portrait:' + state.name + ':' + (state.pose || ''), line)
    return []
  }
  const selected = new Set(),
    byPath = new Map(model.layers.map((l) => [l.path, l])),
    choose = (path) => {
      if (!path || path === 'ダミー') return
      const layer = byPath.get(path) || model.layers.find((l) => l.kind === 0 && l.name === path)
      if (layer) selected.add(layer.id)
      else missing('portrait-layer:' + pose.filename + ':' + path, line)
    }
  const dress = state.dress || model.rules.find((r) => r[0] === 'dress')?.[1]
  for (const r of model.rules.filter((r) => r[0] === 'dress' && r[1] === dress)) {
    if (r[2] === 'base') choose(r[3])
    else if (r[2] === 'diff' && r[3] === (state.pose || pose.name)) choose(r[4])
  }
  for (const [group, value] of Object.entries(state.faces || {})) {
    const rules = model.rules.filter((r) => r[0] === 'fgname' && r[1] === value),
      rule = rules.find((r) => !r[3] || r[3] === 'eye2' || r[3] === 'lip0')
    if (rule) {
      choose(rule[2])
      continue
    }
    const fallback = model.layers.find((l) => l.kind === 0 && l.name === value.replace(group + '_', ''))
    if (fallback) selected.add(fallback.id)
    else if (!/無し|なし|off$/i.test(value)) missing('expression:' + value, line)
  }
  for (const layer of model.layers) {
    if (layer.kind !== 0 || !layer.visible || selected.has(layer.id)) continue
    const group = layer.path.split('/').slice(-2, -1)[0]
    if (layer.path.startsWith('服装/')) continue
    const requested = state.faces?.[group],
      hidden = requested && model.rules.some((r) => r[0] === 'fgname' && r[1] === requested && !r[2]),
      hasGroup = model.layers.some((l) => selected.has(l.id) && l.path.split('/').slice(-2, -1)[0] === group)
    if (!hidden && !hasGroup) selected.add(layer.id)
  }
  const scale =
      (num(state.zoom, 100) / 100) *
      (state.zorder !== undefined ? num(state.zorder, 50) / 100 : ctx.opts.characterZoom),
    x = num(state.xpos) + num(pose.xoffset),
    y = num(state.ypos) + num(pose.yoffset)
  return model.layers
    .filter((l) => selected.has(l.id))
    .reverse()
    .map((layer) => {
      const src = find(layer.file)
      if (!src) {
        missing(layer.file, line)
        return null
      }
      return {
        src,
        x: (x + layer.x + layer.width / 2 - model.width / 2) * scale,
        y: (y + layer.y + layer.height / 2 - model.height / 2) * scale,
        scale,
        alpha: layer.opacity,
      }
    })
    .filter(Boolean)
}

export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'kag-ks/1') throw Error('KAG script format')
  const o = optionsOf(ctx.opts),
    stage = o.stage,
    b = scriptBuilder(d, ctx),
    { emit, raw, find, missing } = b,
    tokens = kagTokens(d.text),
    actors = new Map(),
    audio = new Map(),
    objects = new Map((ctx.environment.objectList || []).map((v) => [v.name, { ...v, ...pairMap(v.init) }])),
    stageDefs = ctx.stageInfo?.stages || {},
    characterNames = new Set(ctx.characters.map((c) => c.name))
  let speaker = '',
    voice = '',
    paragraph = [],
    line = 0,
    selected = !meta.scene,
    transition = 0.3,
    ignoreDepth = 0,
    choice = [],
    activeBranch = false
  const branches = new Map(),
    joins = new Set()
  let currentStage = ''
  const flush = () => {
    if (paragraph.length) {
      b.text(paragraph.join('\n'), speaker, voice, line)
      paragraph = []
      speaker = ''
      voice = ''
    }
  }
  const image = (slot, file, args = {}) => {
    const definition = ctx.environment.motions?.[file],
      name = definition?.storage || file,
      src =
        (slot === 'bg' ? find('bgimage/' + name, ['png', 'tlg', 'jpg']) : '') ||
        find(name, ['png', 'tlg', 'jpg', 'mpg', 'mp4']),
      spec = { ...objects.get(slot), ...args },
      isMovie = /\.(?:mpg|avi|wmv|mp4)$/.test(name)
    if (!src) {
      missing(name, line)
      return
    }
    const scale = num(spec.zoom, 100) / 100
    if (slot === 'bg') {
      emit({ op: 'bg', src, fade: transition })
      emit({ op: 'fade', to: 'clear', seconds: transition })
    } else
      emit({
        op: 'overlay',
        slot: 'kag:' + slot,
        src,
        stage,
        fit: 'none',
        under: true,
        z: num(spec.zorder, 150),
        x: num(spec.xpos),
        y: num(spec.ypos),
        scaleX: scale,
        scaleY: scale,
        fade: transition,
        ...(isMovie ? { video: true, loop: args.loop === 'false' ? false : definition?.loop !== false } : {}),
        ...(args.opacity !== undefined ? { alpha: num(args.opacity, 255) / 255 } : {}),
      })
    b.stats.images++
  }
  const clear = () => {
    emit({ op: 'standOff' })
    emit({ op: 'overlayOff' })
    emit({ op: 'movieOff' })
    actors.clear()
  }
  const actor = (name, args, bare) => {
    const state = actors.get(name) || {
      name,
      faces: {},
      pose: ctx.characters.find((c) => c.name === name)?.poses[0]?.name,
    }
    if (bare.some((v) => v === 'delete' || v === 'hide' || v === '消' || v === '無')) {
      emit({ op: 'standOff', slot: 'kag:' + name })
      actors.delete(name)
      return
    }
    Object.assign(state, args)
    const expanded = bare.flatMap((token) => {
      const pose = ctx.characters.find((c) => c.name === name)?.poses.find((p) => p.name === state.pose),
        model = ctx.portraits[pose?.filename],
        alias = model?.rules.find((r) => r[0] === 'fgalias' && r[1] === token)
      return alias ? alias.slice(2) : [token]
    })
    for (const token of expanded) {
      const position = ctx.environment.positions?.[token]
      if (position) Object.assign(state, position)
      if (ctx.characters.find((c) => c.name === name)?.poses.some((p) => p.name === token)) state.pose = token
      if (/^(?:涙|目|眉|口|頬|他|汗|顔|傷)_/.test(token)) state.faces[token.split('_')[0]] = token
      else if (Object.values(ctx.portraits).some((p) => p.rules.some((r) => r[0] === 'dress' && r[1] === token)))
        state.dress = token
    }
    if (state.disp === 0 || state.disp === 1) {
      emit({ op: 'standOff', slot: 'kag:' + name })
      actors.set(name, state)
      return
    }
    const parts = portrait(ctx, state, (n) => find(n), missing, line, stage)
    if (parts.length) emit({ op: 'stand', slot: 'kag:' + name, stage, parts, fade: transition })
    else emit({ op: 'standOff', slot: 'kag:' + name })
    actors.set(name, state)
  }
  const go = (target) => {
    const [name, label] = String(target).split('*'),
      base = name.replace(/\.ks$/i, ''),
      s = ctx.scenes.find((s) => s.id.toLowerCase() === base.toLowerCase())
    if (s) emit({ op: 'goto', script: s.script + (label ? '::' + label : '') })
    else raw('jump-target:' + target, line)
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    line = t.line
    if (t.label) {
      flush()
      if (!selected && t.label === meta.scene) selected = true
      if (joins.has(t.label)) {
        b.setWhen([])
        activeBranch = false
      } else if (branches.has(t.label)) {
        b.setWhen(branches.get(t.label))
        activeBranch = true
      }
      continue
    }
    if (!selected) continue
    if (t.newline) {
      flush()
      continue
    }
    if (t.text !== undefined) {
      const s = t.text.trim()
      if (!s) continue
      if (/^【[^】]+】$/.test(s)) {
        flush()
        speaker = s.slice(1, -1)
      } else paragraph.push(s)
      continue
    }
    flush()
    const { tag, args = {}, bare = [] } = t,
      lower = tag.toLowerCase()
    if (lower === 'ignore') {
      if (String(args.exp || '').includes('HeartVoiceClicked') && o.thoughtVoices) continue
      ignoreDepth++
      raw('ignore-condition:' + String(args.exp || ''), line)
      continue
    }
    if (lower === 'endignore') {
      ignoreDepth = Math.max(0, ignoreDepth - 1)
      continue
    }
    if (ignoreDepth) continue
    if (args.voice && !characterNames.has(tag)) {
      const src = find(args.voice, ['ogg'])
      if (src) voice = src
      else missing('voice:' + args.voice, line)
      if (!bare.length && Object.keys(args).every((k) => k === 'voice')) continue
    }
    if (characterNames.has(tag)) {
      if (args.voice) {
        const src = find(args.voice, ['ogg'])
        if (src) voice = src
        else missing('voice:' + args.voice, line)
      }
      if (Object.keys(args).some((k) => k !== 'voice') || bare.length) actor(tag, args, bare)
      continue
    }
    if (stageDefs[tag]) {
      currentStage = tag
      const time = bare.find((v) => ctx.stageInfo.times?.[v]) || ctx.stageInfo.defaultTime,
        definition = stageDefs[tag],
        name = definition.image.replace('TIME', ctx.stageInfo.times?.[time]?.prefix || time)
      if (name === 'black' || name === 'white')
        emit({ op: 'bg', color: name === 'black' ? [0, 0, 0] : [255, 255, 255] })
      else {
        const fallback = definition.image.replace(
          'TIME',
          ctx.stageInfo.times?.[ctx.stageInfo.defaultTime]?.prefix || ctx.stageInfo.defaultTime,
        )
        if (find('bgimage/' + name, ['png', 'tlg']) || find(name, ['png', 'tlg'])) image('bg', name, args)
        else if (fallback !== name) {
          b.stats.stageFallbacks = (b.stats.stageFallbacks || 0) + 1
          image('bg', fallback, args)
        } else image('bg', name, args)
      }
      continue
    }
    if (lower === 'initscene') {
      clear()
      emit({ op: 'bgmStop' })
      continue
    }
    if (lower === 'clearlayers' || (lower === 'allimage' && bare.includes('delete'))) {
      clear()
      continue
    }
    if (lower === 'all' && bare.some((v) => v === 'hide' || v === 'delete')) {
      clear()
      continue
    }
    if (lower === 'begintrans') continue
    if (lower === 'endtrans') {
      transition = Math.min(3, Math.max(0, num(args.time, 300) / 1000))
      continue
    }
    if (lower === 'setev' || lower === 'setev_old') {
      image('evbase', args.base)
      if (args.face) image('evface', lower === 'setev_old' ? args.face : args.base + '_' + args.face)
      if (args.face2) image('evface2', args.base + '_' + args.face2)
      else emit({ op: 'overlayOff', slot: 'kag:evface2' })
      if (args.mode) image('hani', args.base + '_' + args.face + '_' + args.mode)
      continue
    }
    if (lower === 'delev') {
      for (const slot of ['evbase', 'evface', 'evface2', 'hani', 'hsec', 'hon', 'hon1', 'hon2', 'hon3'])
        emit({ op: 'overlayOff', slot: 'kag:' + slot })
      continue
    }
    if (['Hアニメ', 'H断面図', 'H擬音', 'H擬音1', 'H擬音2', 'H擬音3'].includes(tag)) {
      const slot = { Hアニメ: 'hani', H断面図: 'hsec', H擬音: 'hon', H擬音1: 'hon1', H擬音2: 'hon2', H擬音3: 'hon3' }[
        tag
      ]
      if (bare.includes('delete') || bare.includes('hide')) emit({ op: 'overlayOff', slot: 'kag:' + slot })
      else if (args.file) image(slot, args.file, args)
      else raw(tag, line)
      continue
    }
    if (lower === 'setmv') {
      if (args.file) image('hani', args.file, args)
      else raw(tag, line)
      continue
    }
    if (
      (objects.has(tag) ||
        ['evbase', 'evface', 'evface2', 'hani', 'hsec', 'hon', 'hon1', 'hon2', 'hon3'].includes(tag)) &&
      !['bgm', 'se', 'lse', 'lse2', 'bgv', 'bgv2'].includes(lower)
    ) {
      if (bare.includes('delete') || bare.includes('hide')) {
        emit(tag === 'bg' ? { op: 'bgoff' } : { op: 'overlayOff', slot: 'kag:' + tag })
        continue
      }
      if (tag === 'bg' && (args.stage || args.stagename || args.stime)) {
        currentStage = args.stage || args.stagename || currentStage
        const def = stageDefs[currentStage]
        if (def) {
          const time = args.stime || ctx.stageInfo.defaultTime
          const wanted = def.image.replace('TIME', ctx.stageInfo.times?.[time]?.prefix || time),
            fallback = def.image.replace(
              'TIME',
              ctx.stageInfo.times?.[ctx.stageInfo.defaultTime]?.prefix || ctx.stageInfo.defaultTime,
            )
          image('bg', find('bgimage/' + wanted, ['png', 'tlg']) ? wanted : fallback, args)
        } else raw('stage:' + currentStage, line)
        continue
      }
      if (args.file || bare.some((v) => ctx.environment.motions?.[v] || find(v, ['png', 'tlg', 'mpg'])))
        image(tag, args.file || bare.find((v) => ctx.environment.motions?.[v] || find(v, ['png', 'tlg', 'mpg'])), args)
      else if (args.reset || bare.includes('reset')) {
        if (tag === 'env') clear()
      } else if (args.xpos || args.ypos || args.zoom)
        emit({
          op: 'overlay',
          slot: 'kag:' + tag,
          x: num(args.xpos),
          y: num(args.ypos),
          scaleX: num(args.zoom, 100) / 100,
          scaleY: num(args.zoom, 100) / 100,
        })
      else raw(tag, line)
      continue
    }
    if (/^bgm\d+$/i.test(tag) || lower === 'bgm') {
      if (bare.includes('stop') || lower === 'stopbgm') emit({ op: 'bgmStop' })
      else if (bare.includes('wait')) {
      } else {
        const name = lower === 'bgm' ? args.file || args.storage : tag,
          src = find(name, ['ogg'])
        if (src) emit({ op: 'bgm', src })
        else if (name) missing(name, line)
      }
      continue
    }
    if (['se', 'lse', 'lse2', 'bgv', 'bgv2', 'playse', 'playvoice'].includes(lower)) {
      if (bare.includes('stop')) {
        audio.delete(lower)
        emit({ op: 'bgvoiceOff', slot: 'kag:' + lower })
        continue
      }
      const name = args.file || args.storage || bare.find((v) => find(v, ['ogg', 'wav'])),
        src = find(name, ['ogg', 'wav'])
      const loop = ['bgv', 'bgv2', 'lse', 'lse2'].includes(lower),
        volume = Math.min(1, Math.max(0, num(args.fade ?? args.volume, 100) / 100))
      if (src) {
        if (loop) {
          audio.set(lower, src)
          emit({ op: 'bgvoice', slot: 'kag:' + lower, src, volume })
        } else emit({ op: lower === 'playvoice' ? 'voice' : 'se', src })
      } else if (name) missing(name, line)
      else if (loop && audio.has(lower) && args.fade !== undefined)
        emit({ op: 'bgvoice', slot: 'kag:' + lower, src: audio.get(lower), volume })
      else raw(tag, line)
      continue
    }
    if (tag === '白フラッシュ') {
      emit({ op: 'flash', color: [255, 255, 255], seconds: 0.3 })
      continue
    }
    if (tag === '心の声') continue
    if (lower === 'stopbgm') {
      emit({ op: 'bgmStop' })
      continue
    }
    if (lower === 'stopse') {
      emit({ op: 'bgseStop' })
      emit({ op: 'bgvoiceOff', slot: 'kag:bgv' })
      emit({ op: 'bgvoiceOff', slot: 'kag:bgv2' })
      emit({ op: 'bgvoiceOff', slot: 'kag:lse' })
      emit({ op: 'bgvoiceOff', slot: 'kag:lse2' })
      audio.clear()
      continue
    }
    if (lower === 'next' && args.cond) {
      b.stats.savedChoicesDeferred = (b.stats.savedChoicesDeferred || 0) + 1
      continue
    }
    if ((lower === 'next' || tag === '次のシナリオへ') && (args.storage || args.file)) {
      go((args.storage || args.file) + (args.target || ''))
      b.flush(line)
      break
    }
    if (lower === 'jump' || lower === 'call' || lower === 'next') {
      if (!args.storage && args.target) {
        if (activeBranch) {
          joins.add(args.target.replace(/^\*/, ''))
          continue
        }
        const at = tokens.findIndex((t) => t.label === args.target.replace(/^\*/, ''))
        if (at >= 0 && at > i) {
          i = at - 1
          continue
        }
      }
      if (args.storage) {
        go(args.storage + (args.target || ''))
        b.flush(line)
        break
      }
      raw(tag, line)
      continue
    }
    if (lower === 'seladd') {
      choice.push({
        text: args.text || args.caption || args.target,
        target: args.storage ? args.storage + (args.target || '') : args.target,
      })
      continue
    }
    if (lower === 'select' && choice.length) {
      const variable = 'kag:choice:' + line
      emit({
        op: 'choice',
        var: variable,
        options: choice.map((x, i) => ({ value: i + 1, segments: [{ text: x.text || String(i + 1) }] })),
      })
      for (const [i, x] of choice.entries()) {
        const [name, label] = String(x.target || '').split('*')
        if (!name && label) {
          branches.set(label, [{ var: variable, op: '==', value: i + 1 }])
          continue
        }
        const target = ctx.scenes.find((s) => s.id.toLowerCase() === name.replace(/\.ks$/i, '').toLowerCase())
        if (target)
          emit({
            op: 'goto',
            script: target.script + (label ? '::' + label : ''),
            when: [{ var: variable, op: '==', value: i + 1 }],
          })
        else raw('choice-target:' + x.target, line)
      }
      choice = []
      b.flush(line)
      continue
    }
    if (['wait', 'wa'].includes(lower)) {
      const seconds = Math.min(o.maxWait, num(args.time) / 1000)
      if (seconds > 0) emit({ op: 'wait', seconds })
      continue
    }
    if (lower === 's' && activeBranch) continue
    if (lower === 'endscene') {
      if (meta.scene) break
      continue
    }
    if (['endrecollection', 'return', 's'].includes(lower)) break
    if (
      [
        'r',
        'p',
        'l',
        'er',
        'cm',
        'ct',
        'rclick',
        'msgoff',
        'msgon',
        'env',
        'waitclick',
        'bgmwait',
        'stopquake',
        'fadeinbgm',
        'fadeoutbgm',
        'history',
        'if',
        'else',
        'elsif',
        'endif',
        'eval',
        'sflag',
        'シーン回想終了',
      ].includes(lower)
    ) {
      if (['if', 'else', 'elsif', 'endif', 'eval'].includes(lower)) raw(tag, line)
      continue
    }
    if (['code', 'malformed', 'unknown'].includes(lower) || tag) raw(tag, line)
  }
  flush()
  if (meta.scene && !selected) throw Error('KAG label missing: ' + meta.scene)
  return b.result()
}
export const kagKsAdapter = {
  id: ADAPTER_ID,
  label: 'KiriKiri KAG named XP3 / KS',
  sniff,
  prepare,
  parse,
  catalog,
  contextFiles,
  contextDirs,
  contextTextFilter,
  sceneInPath: true,
  sceneThumbs: true,
}
