// CROWD / ANIM scenario adapter: data-only interpreter over the decoded *_sce.dat program (crowd-native.mjs).
// Replay scenes run from MemNN to the first VideoEnd (or a jump into the native ViewEnd block); story chapters run
// from their first NNN-xxx label to the next chapter label. Choices compile into a bounded read graph.
// Unsupported native presentation (shakes, colour layers, blur, zoom) is counted in stats.raw, not approximated.
import { createOptionsReader } from './options-merge.mjs'
import { compileReadGraph } from '../read-graph.mjs'

export const ADAPTER_ID = 'crowd::sce'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  stage: [1280, 720],
  heroNames: {},
  emoteSeed: null,
  // keyword → opcode table chosen by gal-layout ({ source: exe|inferred, profile, repairs, table }); the server only decodes with it
  opcodes: null,
  emoteOffset: [0, 0],
  initLabels: ['SetPosInit'],
  maxInstructions: 2000000,
  maxSteps: 20000,
  maxBranches: 16,
  maxPasses: 8,
  maxCommands: 200000,
  maxWait: 3,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS)
export const contextFiles = (o) => [(o?.dir || 'arc') + '/native.json']
export const contextDirs = (o) => [(o?.dir || 'arc') + '/res']
export const contextTextFilter = () => () => false
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"crowd-scene\/1"/.test(String(t))

export function prepare({ texts = {}, options = {} }) {
  const opts = optionsOf(options), data = JSON.parse(texts[contextFiles(opts)[0]] || 'null')
  if (data?.format !== 'crowd-context/1') throw Error('CROWD context missing; run gal-layout')
  return { ...data, opts }
}

export function catalog(ctx) {
  const group = (id, title, rows) => {
    const children = rows.map((s) => ({ id: s.id, title: s.title, script: s.script, ...(s.thumbnail ? { thumb: s.thumbnail } : {}) }))
    const thumbs = [...new Set(children.map((c) => c.thumb).filter(Boolean))].slice(0, 6)
    return children.length ? { id, title, children, thumb: thumbs[0] || '', thumbs } : null
  }
  const chapters = new Map()
  // nodes without dialogue are routing points: kept as goto targets, hidden from the list
  for (const s of (ctx.scenes || []).filter((x) => !x.empty)) { if (!chapters.has(s.chapter)) chapters.set(s.chapter, []); chapters.get(s.chapter).push(s) }
  const story = [...chapters].map(([c, rows]) => group('chapter:' + c, c, rows)).filter(Boolean)
  const storyThumbs = [...new Set(story.map((g) => g.thumb).filter(Boolean))].slice(0, 6)
  return { children: [group('special', '回想', ctx.special || []), story.length ? { id: 'story', title: '剧情', children: story, thumb: storyThumbs[0] || '', thumbs: storyThumbs } : null].filter(Boolean) }
}

const pad2 = (n) => String(n).padStart(2, '0')
const NODE = /^\d{3}-\d{3}[a-z]*$/   // flow-chart node labels; each is its own story script
function segmentsOf(raw, heroes) {
  // @k = protagonist name, @gn01 / @gn02 = addressed / narrated forms (define.dat hero entries)
  const text = String(raw).replace(/@k/g, heroes.gn00 ?? '').replace(/@n/g, '\n').replace(/@g(n\d\d)/g, (_, k) => heroes['g' + k] ?? '')
  const out = []
  let last = 0
  for (const m of text.matchAll(/@\[([^:\]]+):([^\]]*)\]/g)) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) })
    out.push({ text: m[1], ruby: m[2] })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out.length ? out : [{ text: '' }]
}
const plainName = (raw, heroes) => segmentsOf(raw, heroes).map((s) => s.text).join('')

// One deterministic run. decisions: chosen values for successive Select instructions.
function run(ctx, scene, cfg, decisions) {
  const { ops, strings, labels } = ctx.program, media = ctx.media || {}, stage = cfg.stage
  if (!ctx._index) Object.defineProperty(ctx, '_index', { value: new Map(ops.map((o, i) => [o[0], i])), enumerable: false })
  const index = ctx._index
  const heroes = { ...(ctx.heroNames || {}), ...(cfg.heroNames || {}) }
  // Native end block: ViewEnd / AnotherViewEnd ("next scenario not unlocked") / FlowEndFlow return to the flow chart.
  const viewEnd = (() => {
    const own = ['ViewEnd', 'AnotherViewEnd', 'FlowEndFlow'].map((l) => labels[l]).filter((v) => v !== undefined)
    if (!own.length) return null
    const lo = Math.min(...own), hi = Math.max(...own), after = Object.values(labels).filter((v) => v > hi).sort((a, b) => a - b)[0]
    return [lo, after ?? Infinity]
  })()
  const inViewEnd = (target) => viewEnd && target >= viewEnd[0] && target < viewEnd[1]
  const memoryVar = ops.find((o) => o[1] === 'MemoryGet')?.[2]?.[0]
  const vars = new Map(), events = [], stats = { raw: {}, rawAt: {}, unresolved: {}, messages: 0 }
  const varKey = (v) => v[1] + v[2]
  const get = (v) => (Array.isArray(v) ? vars.get(varKey(v)) ?? 0 : v)
  const set = (v, value) => { if (Array.isArray(v)) vars.set(varKey(v), value | 0) }
  if (scene.mode === 'replay' && memoryVar) set(memoryVar, scene.number)
  // unsupported presentation: count + first source offsets (script byte offset, opcode name)
  const raw = (name, at) => { stats.raw[name] = (stats.raw[name] || 0) + 1; const list = (stats.rawAt[name] ||= []); if (at !== undefined && list.length < 8) list.push(at) }
  const find = (kind, name, optional = false) => {
    const hit = media[kind + '/' + String(name).toLowerCase()]
    if (!hit && !optional) stats.unresolved[kind + '/' + name] = (stats.unresolved[kind + '/' + name] || 0) + 1
    return hit || ''
  }
  // native wait loops poll TimeGet against a deadline; a monotonic clock lets them finish
  let commands = [], pendingBg = null, emoteScale = 0.53, clock = 0
  const slots = new Map(), positions = new Map(), bgv = new Set()
  const emit = (c) => commands.push(c)
  const endStep = (source) => { if (commands.length) { events.push({ commands, source }); commands = [] } }
  const flushBg = (fade = 0) => { if (pendingBg) { emit({ op: 'bg', src: pendingBg, ...(fade ? { fade } : {}) }); pendingBg = null } }
  const slotId = (n) => 'crowd:' + n
  const drawSlot = (n) => {
    const s = slots.get(n)
    if (!s) return
    const p = positions.get(n) || { x: stage[0] / 2, y: 0 }, x = p.x + (s.dx || 0), y = p.y + (s.dy || 0)
    if (s.kind === 'emote') {
      const [ox, oy] = cfg.emoteOffset || [0, 0], native = { stage, x, y, scale: (s.scale ?? emoteScale), origin: [-stage[0] / 2 + ox, oy] }
      const parts = [{ src: '', emote: { slot: slotId(n), src: s.src, main: s.main || '', diff: s.diff || '', native } }]
      if (s.union) parts.push({ src: '', emote: { slot: slotId(n) + ':union', src: s.union, main: '', diff: s.unionDiff || '', native } })
      emit({ op: 'stand', slot: slotId(n), parts })
    } else emit({ op: 'overlay', slot: slotId(n), src: s.src, x: x - stage[0] / 2, y, z: n, stage })
  }
  const clearSlot = (n) => {
    const s = slots.get(n)
    if (!s) return
    emit(s.kind === 'emote' ? { op: 'standOff', slot: slotId(n) } : { op: 'overlayOff', slot: slotId(n) })
    slots.delete(n)
  }
  let pc = index.get(labels[scene.start])
  if (pc === undefined) throw Error('CROWD scene start label absent: ' + scene.start)
  const stack = [], startPc = pc
  // establish native stage defaults (positions, E-mote scale) the way the title flow does before any scene
  const initCalls = (cfg.initLabels || []).filter((l) => labels[l] !== undefined).map((l) => index.get(labels[l]))
  let pending = null, blocked = null, next = '', steps = 0, executed = 0, decisionAt = 0
  const queue = [...initCalls]
  const call = (target) => { stack.push(pc); pc = target }
  if (queue.length) { stack.push(-1); pc = queue.shift() }
  while (pc !== undefined && pc >= 0 && pc < ops.length) {
    if (++executed > cfg.maxInstructions) { blocked = { reason: 'instruction-limit', at: ops[pc][0] }; break }
    if (events.length > cfg.maxSteps) { blocked = { reason: 'step-limit', at: ops[pc][0] }; break }
    const [at, name, args, extra] = ops[pc]
    pc++
    switch (name) {
      case 'Nop': break
      case 'Label':
        if (scene.mode === 'story' && pc - 1 !== startPc && NODE.test(args[0]) && !stack.length) { next = args[0]; pc = -1 }
        break
      case 'VideoEnd': if (scene.mode === 'replay' && !stack.length) pc = -1; break
      case 'FlowChartEnd': case 'EndingEnd': if (!stack.length) pc = -1; break
      case 'Return':
        if (!stack.length) { pc = -1; break }
        pc = stack.pop()
        if (pc === -1) {
          // an init routine finished: run the next one, then enter the scene itself
          if (queue.length) { pc = queue.shift(); stack.push(-1) } else pc = startPc
        }
        break
      case 'Goto': {
        const t = args[0]
        if (inViewEnd(t)) { pc = -1; break }
        pc = index.get(t)
        break
      }
      case 'Gosub': call(index.get(args[0])); break
      case 'If': {
        const [a, b, t] = args, x = get(a), y = get(b)
        const ok = extra === '==' ? x === y : extra === '!=' ? x !== y : extra === '<' ? x < y : extra === '>' ? x > y : extra === '<=' ? x <= y : x >= y
        if (inViewEnd(t)) { if (scene.mode === 'replay' && ok && !stack.length) pc = -1; break }
        if (ok) pc = index.get(t)
        break
      }
      case 'FlagSet': set(args[0], get(args[1])); break
      case 'FlagAdd': set(args[0], get(args[0]) + get(args[1])); break
      case 'FlagSub': set(args[0], get(args[0]) - get(args[1])); break
      case 'FlagMul': set(args[0], get(args[0]) * get(args[1])); break
      case 'FlagDiv': { const d = get(args[1]); set(args[0], d ? Math.trunc(get(args[0]) / d) : 0); break }
      case 'FlagExc': { const d = get(args[1]); set(args[0], d ? get(args[0]) % d : 0); break }
      case 'FlagRand': set(args[0], args[1]); break
      case 'F2FRand': set(args[0], args[1]); break
      case 'MemoryGet': set(args[0], scene.mode === 'replay' ? scene.number : 0); break
      case 'TimeGet': clock += 1000; set(args[0], clock); break
      // ClickWait polls ClickGet until the player clicks: treat it as an answered click (one step boundary)
      case 'ClickGet': set(args[0], 1); endStep(at); break
      case 'SkipGet': case 'CtrlGet': case 'EndingListNoGet': set(args[0], 0); break
      case 'GSEPN': set(args[1], 0); break
      case 'ScriptFind': set(args[1], 0); break
      case 'CycloneGet': set(args[0], 0); set(args[1], 0); break
      case 'Text': {
        flushBg()
        let voice = '', speaker = '', text
        if (extra === 'voice') { voice = strings[args[0]]; speaker = strings[args[1]]; text = strings[args[2]] }
        else if (extra === 'name') { speaker = strings[args[0]]; text = strings[args[1]] }
        else if (extra === 'name2') { voice = strings[args[0]]; text = strings[args[1]] }
        else text = strings[args[0]]
        const src = voice ? find('voice', voice) : ''
        if (src) emit({ op: 'voice', src })
        emit({ op: 'speaker', segments: speaker ? [{ text: plainName(speaker, heroes) }] : [] })
        emit({ op: 'text', segments: segmentsOf(text, heroes) })
        stats.messages++
        endStep(at)
        break
      }
      case 'KeyWait': case 'KeyWaitMovie': endStep(at); break
      case 'CgFull': case 'CgFullRep': { const src = find('cg', strings[args[0]]); if (src) pendingBg = src; break }
      case 'Effect': {
        const [type, ms] = args
        if (type === 0x28) { flushBg(); emit({ op: 'flash', color: [args[2], args[3], args[4]], count: 1, seconds: ms / 1000 }) }
        else flushBg(ms / 1000)
        if (extra !== 'nowait' && ms > 0) emit({ op: 'wait', seconds: Math.min(cfg.maxWait, ms / 1000) })
        break
      }
      case 'CgMidAuto': {
        const n = get(args[0]), file = strings[args[1]]
        if (/\.psb$/i.test(file)) {
          const src = find('emote', file.replace(/\.psb$/i, ''))
          if (src) { const old = slots.get(n); slots.set(n, { kind: 'emote', src, diff: old?.src === src ? old.diff : '', main: old?.src === src ? old.main : '', scale: old?.src === src ? old.scale : undefined }); drawSlot(n) }
        } else {
          const src = find('cg', file)
          if (src) { slots.set(n, { kind: 'image', src }); drawSlot(n) }
        }
        break
      }
      case 'CgMidReplace': { const n = args[0], src = find('cg', strings[args[1]]); if (src) { slots.set(n, { kind: 'image', src }); drawSlot(n) } break }
      case 'CgEmoteAnimSet': { const n = get(args[0]), s = slots.get(n); if (s?.kind === 'emote') { s.diff = strings[args[1]]; drawSlot(n) } break }
      case 'CgEmoteWaitAnimSet': { const n = get(args[0]), s = slots.get(n); if (s?.kind === 'emote') { s.main = strings[args[1]]; drawSlot(n) } break }
      case 'CgEmoteUnion': { const n = get(args[0]), s = slots.get(n), src = find('emote', strings[args[1]].replace(/\.psb$/i, '')); if (s?.kind === 'emote' && src) { s.union = src; drawSlot(n) } break }
      case 'CgEmoteUnionAnimSet': { const n = get(args[0]), s = slots.get(n); if (s?.union) { s.unionDiff = strings[args[1]]; drawSlot(n) } break }
      case 'CgMidPos': case 'EmoteCgMidPos': positions.set(args[0], { x: get(args[1]), y: get(args[2]) }); if (name === 'CgMidPos') drawSlot(args[0]); break
      case 'CgMidMove': case 'EmoteCgMidMove': {
        const n = get(args[0]), s = slots.get(n)
        if (s) { s.dx = get(args[1]); s.dy = get(args[2]); drawSlot(n) }
        break
      }
      case 'CgMidClear': { const n = get(args[0]); if (slots.has(n)) clearSlot(n); else if (n < 0 || n > 64) for (const k of [...slots.keys()]) clearSlot(k); break }
      case 'EMOTESizeSetLocal': emoteScale = args[0]; break
      case 'EmoteSizeChange': { const n = get(args[0]), s = slots.get(n); if (s?.kind === 'emote') { s.scale = emoteScale * get(args[1]) / 1000; drawSlot(n) } break }
      case 'MusicPlay': { const src = find('bgm', pad2(args[0])); if (src) emit({ op: 'bgm', src }); break }
      case 'MusicStop': emit({ op: 'bgmStop' }); break
      case 'MusicStopFade': emit({ op: 'bgmStop', fade: args[0] / 1000 }); break
      case 'WPD': { const src = find('voice', strings[args[1]]); if (src) emit({ op: 'se', src }); break }
      case 'SoundEffectPlayLoopABCD': case 'SEPLADTalk': {
        const src = find('voice', strings[args[1]])
        if (src) { bgv.add(args[0]); emit({ op: 'bgvoice', slot: 'crowd:' + args[0], src, volume: 1 }) }
        break
      }
      case 'SoundEffectPlayLoopStopABCD': if (bgv.delete(args[0])) emit({ op: 'bgvoiceOff', slot: 'crowd:' + args[0] }); break
      case 'SoundEffectPlayLoopStopABCDALL': for (const c of bgv) emit({ op: 'bgvoiceOff', slot: 'crowd:' + c }); bgv.clear(); break
      case 'VOICEPLAY': { const src = find('voice', strings[args[0]]); if (src) emit({ op: 'voice', src }); break }
      case 'VOICESTOP': emit({ op: 'voiceStop' }); break
      case 'MoviePlay': case 'MoviePlayLoop': case 'MoviePlayLoopFade': {
        flushBg()
        const src = find('movie', strings[args[1]].replace(/\.mpg$/i, ''))
        if (src) emit({ op: 'movie', srcs: [src], loop: name !== 'MoviePlay', ...(name === 'MoviePlayLoopFade' ? { fade: get(args[2]) / 1000 } : {}) })
        break
      }
      case 'MovieStop': case 'MovieStopFade': emit({ op: 'movieOff' }); break
      case 'ShowWindow': emit({ op: 'ui', visible: args[0] !== 0 }); break
      case 'Wait': if (args[0] > 0) emit({ op: 'wait', seconds: Math.min(cfg.maxWait, args[0] / 1000) }); break
      case 'Stack':
        for (const [, sub, a] of args[1]) {
          if (sub === 'EMT') { const n = get(a[0]), s = slots.get(n); if (s?.kind === 'emote') s.diff = strings[a[1]] }
          else if (sub === 'FlagSet') set(a[0], get(a[1]))
          else raw('Stack:' + sub, at)
        }
        for (const [, sub, a] of args[1]) if (sub === 'EMT') drawSlot(get(a[0]))
        break
      case 'Select': {
        flushBg()
        // SelectPrint stores global choice ids; the native case table that follows numbers options from 1
        // (SelectDefault N), and execution continues at the instruction after the matching case.
        const options = args.map(([, s], i) => ({ value: i + 1, segments: segmentsOf(strings[s], heroes) }))
        const cases = new Map()
        for (let i = pc; i < Math.min(ops.length, pc + options.length * 6 + 2); i++) if (ops[i][1] === 'SelectDefault' && !cases.has(ops[i][2][0])) cases.set(ops[i][2][0], i + 1)
        if (decisionAt >= decisions.length) {
          endStep(at)
          pending = { key: 'crowd:select:' + at, options, source: at }
          pc = -1
          break
        }
        const chosen = decisions[decisionAt++], target = cases.get(chosen)
        if (target === undefined) { blocked = { reason: 'select-case-missing', at, value: chosen }; pc = -1; break }
        pc = target
        break
      }
      // state / system bookkeeping with no presentation (save points, unlock lists, flow chart, debug menus)
      case 'VideoStart': case 'FlagListOn': case 'FlagCg': case 'FlagDic': case 'FlagAnime': case 'FlagGetMovie': case 'SaveStatus': case 'AutoSave': case 'FlowAutoSave':
      case 'SelectSwitch': case 'SkipStop': case 'AutoStop': case 'CgMidShow': case 'CgMidRow': case 'SelectDefault': case 'MessageWindowChange': case 'StackCommandLoopCount':
      case 'StackCommandStop': case 'StackCommandLoopStop': case 'StackCommandPlayStop': case 'TextEnd': case 'ClearT': case 'WordInit': case 'DebugCgListOn': case 'DebugMovieListOn': case 'DebugMemoryListOn':
        break
      default: raw(name, at)
    }
    if (steps++ > cfg.maxInstructions) break
  }
  flushBg()
  endStep(-1)
  return { events, pending, blocked, next, stats }
}

export function parse(text, ctx, meta = {}) {
  const scene = JSON.parse(text)
  if (scene.format !== 'crowd-scene/1') throw Error('不是 CROWD 场景')
  if (ctx?.format !== 'crowd-context/1') throw Error('CROWD context missing; run gal-layout')
  const cfg = optionsOf({ ...(ctx.opts || {}), ...(meta.options || {}) })
  const nodes = [], stats = { script: scene.start, messages: 0, choices: 0, raw: {}, unresolved: {}, notes: ['CROWD 原生剧本只读解释；回想从 MemNN 播到 VideoEnd，剧情按 NNN- 章节标签分段。未实现的原生演出只计入 raw。'] }
  if (ctx.warnings?.length) stats.warnings = [...ctx.warnings]
  let branches = 0
  const leaves = []
  stats.rawAt = {}
  const merge = (s) => {
    for (const k of ['raw', 'unresolved']) for (const [n, c] of Object.entries(s[k])) stats[k][n] = (stats[k][n] || 0) + c
    for (const [n, list] of Object.entries(s.rawAt)) stats.rawAt[n] = [...new Set([...(stats.rawAt[n] || []), ...list])].slice(0, 8)
  }
  const compile = (decisions, prefix = 0) => {
    if (++branches > cfg.maxBranches) throw Error('CROWD choice branch limit')
    const r = run(ctx, scene, cfg, decisions)
    merge(r.stats)
    if (r.blocked) (stats.incomplete ||= []).push(r.blocked)
    const start = nodes.length
    for (const e of r.events.slice(prefix)) {
      nodes.push({ commands: e.commands, source: e.source, endStep: e.commands.some((c) => c.op === 'text'), next: nodes.length + 1 })
      for (const c of e.commands) if (c.op === 'text') stats.messages++
    }
    if (r.pending) {
      const c = r.pending, choiceNode = nodes.length
      stats.choices++
      nodes.push({ commands: [{ op: 'choice', var: c.key, options: c.options }], source: c.source, endStep: true, next: choiceNode + 1 })
      const tests = c.options.slice(0, -1).map((o) => { const i = nodes.length; nodes.push({ test: { var: c.key, op: '==', value: o.value }, yes: -1, no: -1, commands: [], source: c.source }); return i })
      const children = c.options.map((o) => compile([...decisions, o.value], r.events.length))
      if (!tests.length) nodes[choiceNode].next = children[0]
      for (let i = 0; i < tests.length; i++) { nodes[tests[i]].yes = children[i]; nodes[tests[i]].no = tests[i + 1] ?? children.at(-1) }
    } else {
      if (nodes.length === start) nodes.push({ commands: [], source: 0, next: -1 })
      nodes.at(-1).next = -1
      leaves.push({ node: nodes.length - 1, next: r.next })
    }
    return nodes.length === start ? -1 : start
  }
  compile([])
  const next = leaves.length && leaves[0].next && leaves.every((l) => l.next === leaves[0].next) ? leaves[0].next : ''
  if (!next) for (const l of leaves) if (l.next) nodes[l.node].commands.push({ op: 'goto', script: l.next })
  const result = compileReadGraph(nodes, { maxPasses: cfg.maxPasses, maxCommands: cfg.maxCommands, stats })
  if (next) result.next = { script: next }
  return result
}

export const crowdSceAdapter = {
  id: ADAPTER_ID,
  DEFAULT_OPTIONS,
  label: 'CROWD / ANIM',
  catalogViews: true,
  sniff,
  prepare,
  parse,
  catalog,
  contextFiles,
  contextDirs,
  contextTextFilter,
}
