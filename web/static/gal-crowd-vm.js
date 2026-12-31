import {crowdStoryMatch} from './gal-crowd-labels.js'
const pad2 = (n) => String(n).padStart(2, '0')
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

// Run one native segment until a menu or endpoint, resuming an independent execution snapshot when supplied.
export function runCrowd(ctx, scene, cfg, resume) {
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
  const vars = new Map(resume?.vars || []), events = [], stats = { raw: {}, rawAt: {}, unresolved: {}, unresolvedAt: {}, messages: 0 }
  const varKey = (v) => v[1] + v[2]
  const get = (v) => (Array.isArray(v) ? vars.get(varKey(v)) ?? 0 : v)
  const set = (v, value) => { if (Array.isArray(v)) vars.set(varKey(v), value | 0) }
  if (!resume && scene.mode === 'replay' && memoryVar) set(memoryVar, scene.number)
  // unsupported presentation: count + first source offsets (script byte offset, opcode name)
  const raw = (name, at) => { stats.raw[name] = (stats.raw[name] || 0) + 1; const list = (stats.rawAt[name] ||= []); if (at !== undefined && list.length < 8) list.push(at) }
  let sourceAt=0
  const find = (kind, name, optional = false) => {
    const key=kind+'/'+String(name).toLowerCase(), alias=cfg.mediaAliases?.[key]
    const candidate=media[typeof alias==='string'?alias.toLowerCase():key],hit=typeof candidate==='string'?candidate:''
    if (!hit && !optional) { const k=kind+'/'+name;stats.unresolved[k]=(stats.unresolved[k]||0)+1;const ats=stats.unresolvedAt[k]||=[];if(ats.length<8)ats.push(sourceAt) }
    return hit || ''
  }
  // native wait loops poll TimeGet against a deadline; a monotonic clock lets them finish
  let commands = [], pendingBg = resume?.pendingBg || null, emoteScale = resume?.emoteScale ?? 0.53, clock = resume?.clock || 0
  const switches = new Map(resume?.switches || [])
  const slots = new Map(structuredClone(resume?.slots || [])), positions = new Map(structuredClone(resume?.positions || [])), bgv = new Set(resume?.bgv || [])
  const emit = (c) => commands.push(c)
  const endStep = (source) => { if (commands.length) { events.push({ commands, source }); commands = [] } }
  const flushBg = (fade = 0) => { if (pendingBg) { emit({ op: 'bg', src: pendingBg, ...(fade ? { fade } : {}) }); pendingBg = null } }
  const slotId = (n) => 'crowd:' + n
  const drawSlot = (n) => {
    const s = slots.get(n)
    if (!s) return
    const p = positions.get(n) || { x: stage[0] / 2, y: 0 }, x = p.x + (s.dx || 0), y = p.y + (s.dy || 0)
    if (s.kind === 'emote') {
      const [ox, oy] = cfg.emoteOffset || [0, 0], native = { stage, x, y, rotation:s.rotation||0, scale: (s.scale ?? emoteScale), origin: [-stage[0] / 2 + ox, oy] }
      const parts = [{ src: '', emote: { opacity:s.scale===0?0:1, slot: slotId(n), src: s.src, main: s.main || '', diff: s.diff || '', native } }]
      if (s.union) parts.push({ src: '', emote: { opacity:s.unionScale===0||s.scale===0?0:1, slot: slotId(n) + ':union', src: s.union, main: '', diff: s.unionDiff || '', native:{...native,x:x+(s.unionX||0),y:y+(s.unionY||0),scale:native.scale*(s.unionScale??1)} } })
      emit({ op: 'stand', slot: slotId(n), parts })
    } else emit({ op: 'overlay', slot: slotId(n), src: s.src, x: x - stage[0] / 2, y, z: n, stage })
  }
  const clearSlot = (n) => {
    const s = slots.get(n)
    if (!s) return
    emit(s.kind === 'emote' ? { op: 'standOff', slot: slotId(n) } : { op: 'overlayOff', slot: slotId(n) })
    slots.delete(n)
  }
  let pc = resume?.pc ?? index.get(labels[scene.start])
  if (pc === undefined) throw Error('CROWD scene start label absent: ' + scene.start)
  const stack = [...(resume?.stack || [])], startPc = index.get(labels[scene.start])
  // establish native stage defaults (positions, E-mote scale) the way the title flow does before any scene
  const initCalls = (cfg.initLabels || []).filter((l) => labels[l] !== undefined).map((l) => index.get(labels[l]))
  let pending = null, blocked = null, next = '', steps = 0, executed = 0
  const queue = resume ? [...resume.queue] : [...initCalls]
  const call = (target) => { stack.push(pc); pc = target }
  if (!resume && queue.length) { stack.push(-1); pc = queue.shift() }
  while (pc !== undefined && pc >= 0 && pc < ops.length) {
    if (++executed > cfg.maxInstructions) { blocked = { reason: 'instruction-limit', at: ops[pc][0] }; break }
    if (events.length > cfg.maxSteps) { blocked = { reason: 'step-limit', at: ops[pc][0] }; break }
    const [at, name, args, extra] = ops[pc]
    pc++;sourceAt=at
    switch (name) {
      case 'Nop': break
      case 'Label':
        if (scene.mode === 'story' && pc - 1 !== startPc && crowdStoryMatch(args[0], cfg.storyLabels) && !stack.length) { next = args[0]; pc = -1 }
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
          if (src) { const old = slots.get(n);if(old?.kind==='image')clearSlot(n); slots.set(n, { ...(old?.src===src?old:{}), kind: 'emote', src, diff: old?.src === src ? old.diff : '', main: old?.src === src ? old.main : '', scale: old?.src === src ? old.scale : undefined }); drawSlot(n) }
        } else {
          const src = find('cg', file)
          if (src) { if(slots.get(n)?.kind==='emote')clearSlot(n);slots.set(n, { kind: 'image', src }); drawSlot(n) }
        }
        break
      }
      case 'CgMidReplace': { const n = args[0], src = find('cg', strings[args[1]]); if (src) { if(slots.get(n)?.kind==='emote')clearSlot(n);slots.set(n, { kind: 'image', src }); drawSlot(n) } break }
      case 'CgEmoteAnimSet': { const n = get(args[0]), s = slots.get(n); if (s?.kind === 'emote') { s.diff = strings[args[1]]; drawSlot(n) } break }
      case 'CgEmoteWaitAnimSet': { const n = get(args[0]), s = slots.get(n); if (s?.kind === 'emote') { s.main = strings[args[1]]; drawSlot(n) } break }
      case 'CgEmoteUnion': { const n = get(args[0]), s = slots.get(n), src = find('emote', strings[args[1]].replace(/\.psb$/i, '')); if (s?.kind === 'emote' && src) { if(s.union!==src)s.unionDiff='';s.union = src; drawSlot(n) } break }
      case 'CgEmoteUnionAnimSet': { const n = get(args[0]), s = slots.get(n); if (s?.union) { s.unionDiff = strings[args[1]]; drawSlot(n) } break }
      case 'CgMidShow': for(const n of slots.keys())drawSlot(n);break
      case 'EmoteRotSet': {const n=get(args[0]),s=slots.get(n);if(s){s.rotation=get(args[1]);drawSlot(n)}if(get(args[2])>0)raw('EmoteRotSet:transition',at);break}
      case 'CgEmoteUnionSize': {const n=get(args[0]),s=slots.get(n);if(s){s.unionScale=get(args[1])/1000;drawSlot(n)}if(get(args[2])>0)raw('CgEmoteUnionSize:transition',at);break}
      case 'CgEmoteUnionMove': {const n=get(args[0]),s=slots.get(n);if(s){s.unionX=get(args[1]);s.unionY=get(args[2]);drawSlot(n)}if(args.slice(3).some(x=>get(x)>0))raw('CgEmoteUnionMove:transition',at);break}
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
          else if (sub === 'CEUEMT') { const s = slots.get(get(a[0])); if (s?.union) s.unionDiff = strings[a[1]] }
          else if (sub === 'FlagSet') set(a[0], get(a[1]))
          else raw('Stack:' + sub, at)
        }
        for (const [, sub, a] of args[1]) if (sub === 'EMT' || sub === 'CEUEMT') drawSlot(get(a[0]))
        break
      case 'SelectSwitch': switches.set(args[0], args[1] !== 0); break
      case 'Select': {
        flushBg()
        // SelectPrint stores global choice ids; the native case table that follows numbers options from 1
        // (SelectDefault N), and execution continues at the instruction after the matching case.
        const allOptions = args.map(([, s], i) => ({ value: i + 1, segments: segmentsOf(strings[s], heroes) }))
        let options = allOptions.filter(o=>switches.get(o.value)!==false)
        // Direct reading does not carry the game's unlock save. Preserve every available native case and diagnose this fallback.
        if(!options.length){raw('choice-locked-without-save',at);options=allOptions}
        const cases = new Map()
        for (let i = pc; i < Math.min(ops.length, pc + args.length * 6 + 2); i++) if (ops[i][1] === 'SelectDefault' && !cases.has(ops[i][2][0])) cases.set(ops[i][2][0], i + 1)
        endStep(at)
        if (!options.length || options.some(o=>!cases.has(o.value))) { blocked = { reason: 'select-case-missing', at }; pc = -1; break }
        pending = { key: 'crowd:select:' + at, options, source: at, cases: [...cases] }
        // Paused execution state is independent from the rendered command graph. No branch is re-run from the entry.
        pending.snapshot = { pc, vars:[...vars], slots:[...slots], positions:[...positions], bgv:[...bgv], pendingBg, emoteScale, clock, switches:[...switches], stack:[...stack], queue:[...queue] }
        pc = -1

        break
      }
      // state / system bookkeeping with no presentation (save points, unlock lists, flow chart, debug menus)
      case 'VideoStart': case 'FlagListOn': case 'FlagCg': case 'FlagDic': case 'FlagAnime': case 'FlagGetMovie': case 'SaveStatus': case 'AutoSave': case 'FlowAutoSave':
      case 'SkipStop': case 'AutoStop': case 'CgMidRow': case 'SelectDefault': case 'MessageWindowChange': case 'StackCommandLoopCount':
      case 'StackCommandStop': case 'StackCommandLoopStop': case 'StackCommandPlayStop': case 'TextEnd': case 'ClearT': case 'WordInit': case 'DebugCgListOn': case 'DebugMovieListOn': case 'DebugMemoryListOn':
        break
      default: raw(name, at)
    }
    if (steps++ > cfg.maxInstructions) break
  }
  flushBg()
  endStep(-1)
  return { events, pending, blocked, next, stats, executed }
}
