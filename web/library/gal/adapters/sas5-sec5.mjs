// SAS5 native story adapter. Library signatures/parameter names come from DTDE;
// no game IDs, addresses or numbered resource filenames are hard-coded.
import { createOptionsReader } from './options-merge.mjs'
import {
  contextFiles,
  contextDirs,
  contextTextFilter,
  prepareContext,
  scriptBuilder,
} from './jitaku-common.mjs'
import { sasValue } from '../sas5-data.mjs'
export const ADAPTER_ID = 'sas5::sec5'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  mainScript: '',
  maxCommands: 200000,
  maxBranches: 64,
  maxWait: 3,
  fade: 0.25,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS)
export { contextFiles, contextDirs, contextTextFilter }
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'sas5')
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"sas5-scene\/1"/.test(String(t))
export function catalog(ctx) {
  const groups = new Map(),
    leaf = (s) => ({
      id: s.id,
      title: s.title,
      script: s.script,
      ...(s.thumbnail ? { thumb: s.thumbnail } : {}),
    })
  for (const s of ctx.special) {
    if (!groups.has(s.group)) groups.set(s.group, [])
    groups.get(s.group).push(leaf(s))
  }
  return {
    children: [
      {
        id: 'special',
        title: '特殊场景',
        children: [...groups].map(([title, children]) => ({ id: title, title, children })),
      },
      { id: 'story', title: '剧情', children: ctx.scenes.filter((s) => s.category !== 'calendar').map(leaf) },
      ...(ctx.scenes.some((s) => s.category === 'calendar')
        ? [
            {
              id: 'calendar',
              title: '日历 / DLC',
              children: [
                ...new Set(ctx.scenes.filter((s) => s.category === 'calendar').map((s) => s.group || '其他')),
              ].map((group) => ({
                id: group,
                title: group,
                children: ctx.scenes
                  .filter((s) => s.category === 'calendar' && (s.group || '其他') === group)
                  .map(leaf),
              })),
            },
          ]
        : []),
    ],
  }
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'sas5-scene/1') throw Error('SAS5 scene format')
  const o = optionsOf(ctx.opts),
    b = scriptBuilder(d, ctx),
    stage = ctx.stage,
    drawn = new Map(),
    rows = new Map(d.rows.map((r, i) => [r.at, i])),
    variables = {},
    choices = [],
    conditions = [],
    forks = []
  let pc = meta.scene ? rows.get(Number(meta.scene.replace(/^@/, ''))) : 0,
    line = 0,
    count = 0,
    speaker = '',
    voice = '',
    body = '',
    segments = [],
    depth = 0,
    cut = 0,
    stopped = false,
    selectedSpeaker = false
  const budget = meta._budget || { commands: 0 },
    visits = new Map()
  if (pc === undefined) throw Error('SAS5 entry offset absent: ' + meta.scene)
  for (const [id, name] of [
    [0, '___GlobalStaticVariable'],
    [1, '___GlobalPersistentVariable'],
  ]) {
    const type = ctx.types.findIndex((t) => t.name === name)
    variables[id] = { __type: type }
    if (id === 0)
      for (const f of ctx.types[type]?.type.fields || [])
        if (/(?:story_playback_mode|playback_mode)$/.test(f.name))
          variables[id][f.name.split('::').pop()] = meta.scene ? 1 : 0
  }
  const raw = (name) => b.raw('sas5:' + name, line),
    value = (ops) => sasValue(ops, ctx.types, variables, null, ctx.functions),
    resource = (id) => ctx.resources[Number(id)],
    flush = () => {
      if (body) {
        if (voice) {
          b.emit({ op: 'voice', src: voice })
          b.stats.voices++
        } else b.emit({ op: 'voiceStop' })
        b.emit({ op: 'speaker', segments: speaker ? [{ text: speaker }] : [] })
        b.emit({ op: 'text', segments: segments.length ? segments : [{ text: body }] })
        b.stats.messages++
        b.flush(line)
        body = ''
        segments = []
        speaker = ''
        voice = ''
        selectedSpeaker = false
      }
    },
    emit = (key) => {
      const s = drawn.get(key)
      if (!s) return
      const r = resource(s.id)
      if (!r || r.type !== 'image') {
        b.missing('image:' + s.id, line)
        return
      }
      const recipe = {
          id: s.id,
          x: s.x + (s.sox ?? 0) * (1 - s.sx),
          y: s.y + (s.soy ?? 0) * (1 - s.sy),
          scaleX: s.sx,
          scaleY: s.sy,
        },
        src = ctx.renderPrefix + Buffer.from(JSON.stringify(recipe)).toString('base64url') + '.png'
      b.emit({
        op: 'overlay',
        slot: 'sas5:' + key,
        src,
        stage,
        anchor: [0, 0],
        fit: 'none',
        x: -stage[0] / 2,
        y: -stage[1] / 2,
        z: s.z,
        alpha: s.opacity,
        fade: s.fade ?? o.fade,
        crossfade: true,
        kind: s.kind,
        cg: s.kind === 'cg',
      })
      b.stats.images++
    },
    off = (key) => {
      drawn.delete(key)
      b.emit({ op: 'overlayOff', slot: 'sas5:' + key })
    },
    place = (key, a, kind, change = false) => {
      const old = change ? drawn.get(key) : null,
        rid = a.v_src ?? a.v_s ?? old?.id
      if (rid === undefined) {
        raw('image-source:' + key)
        return
      }
      const portrait = kind === 'character',
        x = a.v_x ?? old?.x ?? 0,
        y = a.v_y ?? old?.y ?? 0,
        s = {
          id: rid,
          x,
          y,
          sox: a.v_sox ?? old?.sox ?? 0,
          soy: a.v_soy ?? old?.soy ?? 0,
          sx:
            a.v_scale !== undefined || a.v_sx !== undefined
              ? (a.v_scale ?? 1) * (a.v_sx ?? 1)
              : (old?.sx ?? 1),
          sy:
            a.v_scale !== undefined || a.v_sy !== undefined
              ? (a.v_scale ?? 1) * (a.v_sy ?? 1)
              : (old?.sy ?? 1),
          opacity: a.v_opacity ?? old?.opacity ?? 1,
          z: a.v_paintorder ?? old?.z ?? (portrait ? 100 : 0),
          kind,
          fade: Math.min(o.maxWait, Math.max(0, (a.v_dur ?? o.fade * 1000) / 1000)),
        }
      drawn.set(key, s)
      b.emit({ op: 'movieOff' })
      emit(key)
      b.emit({ op: 'fade', to: 'clear', seconds: s.fade })
    },
    sound = (op, id, extra = {}) => {
      const r = resource(id)
      if (r?.type !== 'audio') {
        b.missing(op + ':' + id, line)
        return
      }
      b.emit({ op, src: r.src, ...extra })
      if (op === 'voice') b.stats.voices++
    },
    jump = (target) => {
      if (rows.has(target)) {
        pc = rows.get(target)
        return
      }
      const dest = ctx.scenes.find((s) => target >= s.start && target < s.end)
      if (dest) {
        flush()
        b.emit({ op: 'goto', script: dest.script + '::@' + target })
        b.flush(line)
        stopped = true
      } else {
        if (!(ctx.endpoints || []).some((s) => target >= s.start && target < s.end))
          raw('jump-outside-story:' + target)
        stopped = true
      }
    }
  try {
    while (pc < d.rows.length && !stopped) {
      if (++count > o.maxCommands || ++budget.commands > o.maxCommands || b.steps.length > 10000)
        throw Error('SAS5 instruction/step budget reached')
      const r = d.rows[pc++]
      line = r.at
      visits.set(line, (visits.get(line) || 0) + 1)
      if (visits.get(line) > 32) throw Error('SAS5 stateful loop requires interaction @' + line)
      if (r.error && r.executor === undefined) throw Error('SAS5 source decode stopped: ' + r.error)
      if (r.expression) {
        raw('orphan-expression-execution')
        continue
      }
      if (r.text !== undefined) {
        body += r.text
        segments.push({ text: r.text })
        continue
      }
      if (r.checkpoint !== undefined) continue
      if (r.fn) {
        if (r.condition && !value(r.condition)) continue
        const fn = r.fn.split('::').at(-2)?.replace(/^\//, '')
        let a = r.record || {}
        if (r.dynamicArgs) a = { ...a, ...value(r.dynamicArgs) }
        if (fn === 'scene') {
          flush()
          b.emit({ op: 'label', name: a.v_name || String(r.at) })
          continue
        }
        if (fn === 'name') {
          flush()
          speaker = String(a.v_dname ?? a.v_name ?? '')
          selectedSpeaker = true
          voice = a.v_voice !== undefined ? resource(a.v_voice)?.src || '' : ''
          if (a.v_voice !== undefined && !voice) b.missing('voice:' + a.v_voice, line)
          continue
        }
        if (fn === 'msg') {
          flush()
          if (!selectedSpeaker) {
            speaker = String(a.v_dname ?? '')
            voice = a.v_voice !== undefined ? resource(a.v_voice)?.src || '' : ''
          }
          continue
        }
        flush()
        if (/^bg0?(?:_3d)?$/.test(fn)) {
          place('bg:' + (a.v_layer ?? 0), a, /^(?:ev|cg)/i.test(resource(a.v_src)?.name || '') ? 'cg' : 'bg')
          continue
        }
        if (/^bgout0?$/.test(fn)) {
          off('bg:' + (a.v_layer ?? 0))
          continue
        }
        if (/^stin0?(?:_3d)?$/.test(fn) || /^stchg0?$/.test(fn)) {
          place('actor:' + (a.v_name ?? a.v_layer ?? 'default'), a, 'character', fn.startsWith('stchg'))
          continue
        }
        if (/^stout0?$/.test(fn)) {
          off('actor:' + (a.v_name ?? a.v_layer ?? 'default'))
          continue
        }
        if (/^ev(?:chg)?0?$/.test(fn)) {
          place('ev:' + (a.v_layer ?? 0), a, 'cg', fn.includes('chg'))
          continue
        }
        if (/^evout0?$/.test(fn)) {
          off('ev:' + (a.v_layer ?? 0))
          continue
        }
        if (/^sd(?:chg)?$/.test(fn)) {
          place('sd:' + (a.v_layer ?? 0), a, 'cg', fn.includes('chg'))
          continue
        }
        if (/^imgin0?(?:_3d)?$/.test(fn)) {
          place('image:' + (a.v_layer ?? 0), a, 'cg')
          continue
        }
        if (/^imgout0?$/.test(fn)) {
          off('image:' + (a.v_layer ?? 0))
          continue
        }
        if (fn === 'lchg' || fn === 'lchg0') {
          const key = 'image:' + (a.v_layer ?? a.v_l ?? 0)
          if (drawn.has(key)) place(key, a, drawn.get(key).kind, true)
          else raw('layer-change-absent:' + key)
          continue
        }
        if (fn === 'bgm' || fn === 'bgmcross') {
          sound('bgm', a.v_src)
          continue
        }
        if (fn === 'bgmstop') {
          b.emit({ op: 'bgmStop' })
          continue
        }
        if (fn === 'se' || fn === 'voicese') {
          sound(fn === 'voicese' ? 'bgvoice' : 'se', a.v_src, {
            slot: 'sas5:' + String(a.v_ch ?? a.v_n ?? 0),
            loop: false,
            token: line,
            volume: Math.max(0, Math.min(1, (a.v_vol ?? 10000) / 10000)),
          })
          continue
        }
        if (fn === 'sestop' || fn === 'voicese_stop') {
          b.emit(
            fn === 'voicese_stop'
              ? { op: 'bgvoiceOff', slot: 'sas5:' + String(a.v_ch ?? a.v_n ?? 0) }
              : { op: 'seStop' },
          )
          continue
        }
        if (fn === 'fadeout' || fn === 'fadein') {
          b.emit({
            op: 'fade',
            to: fn === 'fadeout' ? 'black' : 'clear',
            seconds: Math.min(o.maxWait, (a.v_dur ?? 250) / 1000),
          })
          continue
        }
        if (fn === 'sel_option') {
          if (a.v_cond === undefined || a.v_cond)
            choices.push({ text: String(a.v_item ?? ''), value: a.v_value ?? choices.length })
          continue
        }
        if (fn === 'sel_select') {
          if (!choices.length) {
            raw('empty-selection')
            continue
          }
          const items = choices.splice(0),
            level = depth++,
            key = 'sas5:' + d.id + ':' + level,
            chosen = Math.max(0, Math.min(items.length - 1, meta._choices?.[level] ?? 0))
          if (items.length > 1) {
            b.emit({
              op: 'choice',
              id: key,
              var: key,
              options: items.map((v, i) => ({ value: i, segments: [{ text: v.text }] })),
            })
            b.flush(line)
          }
          if (level === meta._cutDepth) cut = b.steps.length
          if (items.length > 1) {
            if (meta._choices?.[level] === undefined)
              for (let i = 1; i < items.length; i++)
                forks.push({
                  path: [...Array.from({ length: level }, (_, i) => meta._choices?.[i] ?? 0), i],
                  depth: level,
                })
            conditions.push({ var: key, op: '==', value: chosen })
            b.setWhen(conditions)
          }
          const ref = a.v_result
          if (ref?.ref) ref.obj[ref.key] = items[chosen].value
          else if (a.c_result) raw('selection-result-reference')
          continue
        }
        if (fn === 'movie') {
          const id = a.v_src ?? a.v_s,
            src = resource(id)?.src
          if (src) b.emit({ op: 'movie', srcs: [src], loop: false })
          else b.missing('movie:' + id, line)
          continue
        }
        if (['translock', 'sesync', 'sevolume', 'bgmvolume'].includes(fn)) {
          if (fn.endsWith('volume')) raw(fn)
          continue
        }
        // State/menu commands do not draw; their effects remain visible as diagnostics.
        raw('library:' + fn)
        continue
      }
      const op = r.executor
      if (op === 3) {
        if (r.args[0] && !value(r.args[0])) continue
        flush()
        const target = value(r.args[1])
        if (rows.has(target)) jump(target)
        else if (ctx.scenes.some((s) => s.start === target)) jump(target)
        continue
      }
      if (op === 2) {
        if (!r.args[0] || value(r.args[0])) jump(value(r.args[1]))
        continue
      }
      if (op === 4) {
        if (!r.args[0] || value(r.args[0])) break
        continue
      }
      if (op === 16) {
        let cond = true
        for (const arg of r.arguments ||
          Object.entries(r.args).map(([id, ops]) => ({ id: Number(id), ops }))) {
          if (arg.id === 0) cond = !!value(arg.ops)
          else if (cond) value(arg.ops)
        }
        continue
      }
      if (op === 504) {
        body += '\n'
        segments.push({ text: '\n' })
        continue
      }
      if (op === 505) {
        const base = String(value(r.args[1]) ?? ''),
          ruby = String(value(r.args[2]) ?? '')
        body += base
        segments.push({ text: base, ...(ruby ? { ruby } : {}) })
        continue
      }
      if (op === 60) {
        b.emit({
          op: 'wait',
          seconds: Math.min(o.maxWait, Math.max(0, Number(value(r.args[0] || r.args[1])) / 1000 || 0)),
        })
        continue
      }
      if (op === 18 || r.error) {
        raw(r.error || 'dynamic-library-call')
        continue
      }
      if ([1, 19, 26, 56, 57, 82, 105].includes(op) || r.control !== undefined) continue
      raw('executor:0x' + Number(op).toString(16))
    }
  } catch (error) {
    raw(error.message)
    b.stats.warnings.push(d.source + ' @' + line + ': ' + error.message)
    stopped = true
  }
  flush()
  const result = b.result()
  if (result.stats.warnings.some((w) => w.includes(d.source + ' @'))) result.stats.partial = true
  if (meta._internal) {
    result.steps = result.steps.slice(cut)
    result._forks = forks
    return result
  }
  const pending = [...forks],
    seen = new Set()
  let branches = 0
  while (pending.length) {
    if (budget.commands >= o.maxCommands) {
      result.stats.warnings.push('SAS5 total branch instruction budget reached')
      break
    }
    const f = pending.shift(),
      key = f.path.join(',')
    if (seen.has(key)) continue
    seen.add(key)
    if (++branches > o.maxBranches) {
      result.stats.warnings.push('SAS5 branch budget reached')
      break
    }
    const branch = parse(text, ctx, {
      ...meta,
      _budget: budget,
      _internal: true,
      _choices: f.path,
      _cutDepth: f.depth,
    })
    result.steps.push(...branch.steps)
    pending.push(...branch._forks)
    for (const [k, v] of Object.entries(branch.stats.raw))
      result.stats.raw[k] = (result.stats.raw[k] || 0) + v
    for (const [k, v] of Object.entries(branch.stats.unresolved || {}))
      result.stats.unresolved[k] = (result.stats.unresolved[k] || 0) + v
    result.stats.warnings.push(...branch.stats.warnings)
    if (branch.stats.partial) result.stats.partial = true
  }
  result.steps.forEach((s, i) => (s.index = i))
  return result
}
export const sas5Sec5Adapter = {
  id: ADAPTER_ID,
  label: 'SAS5 SEC5 110000（演出支持开发中）',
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
