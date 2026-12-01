import { nativeVoiceCommands } from '../native-vn-scene.mjs'
import { completeJsonSamples } from '../context-complete-json.mjs'
import { createIndexResolver } from '../resolve.mjs'
import { createOptionsReader } from './options-merge.mjs'
import { yurisExpr } from '../yuris.mjs'
export const ADAPTER_ID = 'yuris::ystb'
export const DEFAULT_OPTIONS = {
  resDir: 'arc/res',
  stage: [1280, 720],
  maxInstructions: 200000,
  maxWait: 5,
  runtime: 'eris',
  imageExts: ['png', 'jpg', 'bmp'],
  audioExts: ['ogg', 'wav'],
  aliases: {},
  initialVariables: {},
}
const opts = createOptionsReader(DEFAULT_OPTIONS),
  sjis = new TextDecoder('shift-jis')
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"yuris-ystb\/1"/.test(String(t))
export const contextDirs = (o) => [opts(o).resDir]
export async function prepare({ options, files = [], texts = {}, toResourcePath = String, resourceResolve, mediaDir }) {
  if (mediaDir) texts = await completeJsonSamples({ texts, files, mediaDir }, (r) => /native-catalog\.json$/i.test(r))
  let metadata = null
  for (const text of Object.values(texts)) {
    try {
      const d = JSON.parse(text)
      if (d.format === 'yuris-catalog/1') metadata = d
    } catch {}
  }
  const story = (metadata?.programs || []).map((p) => ({
      id: p.rel,
      title: p.name
        .split('/')
        .at(-1)
        .replace(/\.[^.]+$/, ''),
      script: p.rel,
    })),
    special = []
  for (const r of metadata?.replay || []) {
    const p = metadata.programs.find((p) => p.id === r.target.script)
    if (p) special.push({ id: p.rel + '::' + r.label, title: r.label, script: p.rel + '::' + r.label })
  }
  return {
    catalogTree: metadata
      ? {
          children: [
            { id: 'special', title: '特殊场景', children: special },
            { id: 'story', title: '剧情', children: story },
          ],
        }
      : null,
    initialVariables: metadata?.initialVariables || {},
    forwarders: metadata?.forwarders || {},
    imageOrigins: metadata?.origins || {},
    imageAliases: metadata?.aliases || {},
    opts: opts(options),
    resolver: createIndexResolver({
      index: new Set(files.map(toResourcePath)),
      cfg: { ...resourceResolve, caseInsensitive: true },
    }),
    hasIndex: files.length > 0,
  }
}
export const contextTextFilter = () => (rel) => /native-catalog\.json$/i.test(rel)
export const catalog = (ctx) => ctx?.catalogTree
export function parse(text, ctx = {}, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'yuris-ystb/1') throw Error('Not YU-RIS YSTB')
  const o = ctx.opts || opts(meta.options),
    stage = d.stage || o.stage,
    steps = [],
    stats = { messages: 0, raw: {}, unresolved: {}, warnings: [] }
  let pending = [],
    imageRequest = null,
    speaker = '',
    selected = 'BG',
    pc = meta.scene ? (d.labels?.find((l) => l.name === meta.scene)?.pc ?? -1) : 0,
    variables = { ...ctx.initialVariables, ...o.initialVariables }
  const state = new Map(),
    bodies = new Map(),
    properties = {},
    stack = [],
    branches = []
  const emit = (c) => pending.push(c),
    finish = () => {
      if (pending.length) {
        steps.push({ index: steps.length, commands: nativeVoiceCommands(pending, 'yuris:line:', steps.length) })
        pending = []
      }
    },
    raw = (c, what) => {
      stats.raw[what] = (stats.raw[what] || 0) + 1
      emit({ op: 'raw', cmd: 'yuris:' + what, args: `${d.name} @${c.at} line ${c.line} opcode ${c.op}` })
      if (stats.warnings.length < 200)
        stats.warnings.push({
          script: d.name,
          offset: c.at,
          line: c.line,
          opcode: c.op,
          step: steps.length,
          reason: what,
        })
    }
  const find = (file, exts) => {
    file = String(file || '').replace(/\\/g, '/')
    if (!file) return ''
    const alias = o.aliases[file] || ctx.imageAliases?.[file] || file
    for (const n of [alias, ...exts.map((e) => alias + '.' + e)]) {
      const hit = ctx.resolver?.resolve(n) || ctx.resolver?.resolveByName(n)
      if (hit) return hit
    }
    if (ctx.hasIndex) stats.unresolved[file] = (stats.unresolved[file] || 0) + 1
    return ctx.hasIndex ? '' : file
  }
  const emitLayer = (slot, spec) => {
    const body = bodies.get(slot)
    if (body) emit({ ...spec, ...body, slot: spec.slot + ':body', z: spec.z - 0.001 })
    emit(spec)
  }
  const removeLayer = (slot) => {
    emit({ op: 'overlayOff', slot: 'yuris:' + slot })
    emit({ op: 'overlayOff', prefix: 'yuris:' + slot + ':' })
    state.delete(slot)
    bodies.delete(slot)
  }
  const clearProperties = () => {
    for (const key of Object.keys(properties)) delete properties[key]
    imageRequest = null
  }
  const layer = (slot, file, kind, placement = {}) => {
    const src = find(file, o.imageExts)
    if (!src) return
    const previous = state.get(slot),
      spec = {
        ...previous,
        op: 'overlay',
        slot: 'yuris:' + slot,
        src,
        stage,
        fit: 'none',
        ...(() => {
          const origins = ctx.imageOrigins || {},
            key = Object.keys(origins)
              .filter((k) => file === k || file.startsWith(k + '_'))
              .sort((a, b) => b.length - a.length)[0]
          return { origin: key ? origins[key] : undefined }
        })(),
        x: previous?.x ?? 0,
        y: previous?.y ?? 0,
        z: previous?.z ?? (kind === 'stand' ? 10 + state.size : 1),
        ...placement,
        kind,
        cg: kind === 'cg',
      }
    // E-ris registers the body with SPC.DEF.SET. The longer expression name
    // names a separate transparent overlay, not a complete standing portrait.
    const base =
      kind === 'stand' &&
      Object.keys(ctx.imageAliases || {})
        .filter((key) =>
          String(file)
            .toLowerCase()
            .startsWith(key.toLowerCase() + '_'),
        )
        .sort((a, b) => b.length - a.length)[0]
    const bodySrc = base ? find(base, o.imageExts) : ''
    if (bodySrc && bodySrc !== src) {
      bodies.set(slot, { src: bodySrc, origin: ctx.imageOrigins?.[base] || spec.origin })
    } else {
      if (bodies.has(slot)) emit({ op: 'overlayOff', slot: spec.slot + ':body' })
      bodies.delete(slot)
    }
    state.set(slot, spec)
    emitLayer(slot, spec)
  }
  let end = 0
  if (pc < 0) throw Error('YU-RIS label missing: ' + meta.scene)
  for (; pc < d.commands.length && end++ < o.maxInstructions; pc++) {
    const c = d.commands[pc]
    let args = {}
    for (const a of c.args) {
      if (c.name === 'WORD') {
        args[a.name] = sjis.decode(Buffer.from(a.hex, 'hex'))
        continue
      }
      try {
        args[a.name] = yurisExpr(a.hex, variables)
      } catch {
        args[a.name] = undefined
      }
    }
    if (c.name === 'WORD') {
      let body = Object.values(args).join('')
      const m = /^【([^】]+)】/.exec(body)
      speaker = m ? m[1] : ''
      if (m) body = body.slice(m[0].length)
      emit({ op: 'speaker', segments: speaker ? [{ text: speaker }] : [] })
      emit({ op: 'text', segments: [{ text: body }] })
      stats.messages++
      finish()
    } else if (c.name === 'LET') {
      try {
        if (c.args.length % 2) throw Error('odd assignment operands')
        for (let i = 0; i < c.args.length; i += 2) {
          const a = c.args[i],
            key = yurisExpr(a.hex, variables, { reference: true }),
            value = yurisExpr(c.args[i + 1].hex, variables),
            old = variables[key] ?? 0
          if (!key) throw Error('invalid assignment target')
          const operations = [
            () => value,
            () => old + value,
            () => old - value,
            () => old * value,
            () => old / value,
            () => old % value,
            () => old & value,
            () => old | value,
            () => old ^ value,
          ]
          if (!operations[a.assign]) throw Error('unknown assignment')
          variables[key] = operations[a.assign]()
        }
      } catch (error) {
        raw(c, 'assignment:' + error.message)
        break
      }
    } else if (c.name === 'IF') {
      let condition
      try {
        condition = yurisExpr(c.args[0].hex, variables)
      } catch {
        raw(c, 'unresolved-condition')
        break
      }
      const otherwise = c.args[1]?.size,
        stop = c.args[2]?.size
      if (!Number.isInteger(stop) || stop <= pc || stop >= d.commands.length) {
        raw(c, 'invalid-if-target')
        break
      }
      if (condition) branches.push(stop)
      else if (otherwise) {
        branches.push(stop)
        pc = otherwise
      } else pc = stop
    } else if (c.name === 'ELSE') {
      const stop = branches.pop()
      if (!Number.isInteger(stop)) {
        raw(c, 'unmatched-else')
        break
      }
      pc = stop
    } else if (c.name === 'IFEND') {
      if (branches.at(-1) === pc) branches.pop()
    } else if (['LABEL', 'RETURNCODE', 'PREP'].includes(c.name)) continue
    else if (c.name === 'RETURN') {
      if (stack.length) pc = stack.pop()
      else break
    } else if (c.name === 'GOSUB' || c.name === 'GO') {
      let label = args['#']
      const wrapper = ctx.forwarders?.[label]
      if (wrapper) {
        try {
          const scope = { ...variables }
          for (const [key, value] of Object.entries(args)) {
            const m = /^P(INT|FLT|STR)(\d*)$/.exec(key)
            if (m) scope[(m[1] === 'STR' ? '36:55' : '64:53') + '[' + (m[2] || '1') + ']'] = value
          }
          const mapped = Object.fromEntries(wrapper[0].args.map((a) => [a.name, yurisExpr(a.hex, scope)]))
          for (const assignment of wrapper.slice(1)) {
            if (assignment.name !== 'LET' || assignment.args.length % 2) throw Error('unsafe forwarding macro')
            for (let i = 0; i < assignment.args.length; i += 2) {
              const a = assignment.args[i]
              if (a.assign !== 0) throw Error('unsupported forwarding assignment')
              const key = yurisExpr(a.hex, scope, { reference: true })
              if (!key) throw Error('invalid forwarding assignment')
              variables[key] = scope[key] = yurisExpr(assignment.args[i + 1].hex, scope)
            }
          }
          args = mapped
          label = args['#']
        } catch (error) {
          raw(c, 'forwarding-call:' + label + ':' + error.message)
          continue
        }
      }
      const v = (n) =>
        Object.entries(args).find(([key]) => new RegExp('^P(?:INT|FLT|STR)' + (n === 1 ? '' : n) + '$').test(key))?.[1]
      if (typeof label !== 'string') {
        raw(c, 'dynamic-call')
        continue
      }
      if (o.runtime === 'eris' && ['MAC.BG', 'MAC.EV'].includes(label)) {
        const f = v(1)
        // The native scene macro replaces scene surfaces, including temporary
        // CG/zoom layers. Keep character slots independent of this operation.
        for (const [slot, spec] of state) if (spec.kind === 'bg' || spec.kind === 'cg') removeLayer(slot)
        clearProperties()
        if (typeof f === 'string' && /black|white/i.test(f) && !find(f, o.imageExts)) {
          emit({ op: 'bg', color: /white/i.test(f) ? [255, 255, 255] : [0, 0, 0] })
        } else if (f) {
          const src = find(f, o.imageExts)
          if (src) emit({ op: 'bg', src, cg: label === 'MAC.EV' })
        }
      } else if (o.runtime === 'eris' && label === 'es.SND') {
        const mode = Number(v(1)),
          file = v(2)
        if (file) {
          const src = find(file, o.audioExts)
          if (src) emit({ op: mode >= 20 && mode < 30 ? 'voice' : mode >= 10 && mode < 20 ? 'se' : 'bgm', src })
        } else if (mode < 10) emit({ op: 'bgmStop' })
      } else if (o.runtime === 'eris' && ['MAC.FIN', 'MAC.FOUT'].includes(label)) {
        emit({
          op: 'fade',
          to: label === 'MAC.FIN' ? 'clear' : /white/i.test(String(v(3))) ? 'white' : 'black',
          seconds: Math.min(o.maxWait, Number(v(1) || 0) / 1000),
        })
      } else if (o.runtime === 'eris' && label === 'es.STEXEC') {
        selected = String(v(1) || 'character')
        // TIME is argument 3; X/Y/Z are optional arguments 4/5/6. Omitting
        // them on a new expression keeps the sprite's current placement.
        const placement = { ...properties }
        clearProperties()
        for (const [n, key] of [
          [4, 'x'],
          [5, 'y'],
          [6, 'z'],
        ])
          if (Number.isFinite(v(n))) placement[key] = v(n)
        layer(selected, v(2), 'stand', placement)
      } else if (o.runtime === 'eris' && label === 'es.SP.SET.SET') {
        selected = String(v(1) || 'BG')
        // SP property setters build a transaction; SET.SET chooses its target.
        // Applying them to the previous STEXEC target can fade/move the wrong
        // person when two characters are present (RP_012 line 786 onward).
        const old = state.get(selected)
        if (imageRequest) {
          const kind = /^char/i.test(selected) ? 'stand' : /^BG(?:F)?$/i.test(selected) ? 'bg' : 'cg'
          layer(selected, imageRequest.file, kind, properties)
        } else if (old && Object.keys(properties).length) {
          const spec = { ...old, ...properties }
          state.set(selected, spec)
          emitLayer(selected, spec)
        }
        clearProperties()
      } else if (o.runtime === 'eris' && label === 'es.SP.CG.SET') {
        imageRequest = { file: v(2) }
      } else if (o.runtime === 'eris' && label === 'es.SP.DEL.SET') {
        const slot = String(v(1) || selected)
        removeLayer(slot)
      } else if (o.runtime === 'eris' && label === 'es.SP.DELALL.SET') {
        const keep = new Set([v(1), v(2), v(3), v(4)].filter((x) => typeof x === 'string' && x))
        for (const slot of state.keys()) if (!keep.has(slot)) removeLayer(slot)
      } else if (o.runtime === 'eris' && /^es\.SP\.(X|Y|A|Z|BX|BY)\.SET$/.test(label)) {
        const k = label.split('.')[2],
          value = v(2)
        if (Number.isFinite(value)) {
          properties[{ X: 'x', Y: 'y', A: 'alpha', Z: 'z', BX: 'scaleX', BY: 'scaleY' }[k]] =
            k === 'A' ? Math.max(0, Math.min(1, value / 256)) : k === 'BX' || k === 'BY' ? value / 100 : value
        } else raw(c, 'dynamic-layer-property')
      } else if (o.runtime === 'eris' && label === 'es.WA.SET') {
        emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, Number(v(1)) || 0) / 1000) })
      } else if (d.labels?.some((l) => l.name === label && l.script === d.id)) {
        const target = d.labels.find((l) => l.name === label && l.script === d.id)
        if (c.name === 'GOSUB') stack.push(pc)
        pc = target.pc - 1
      } else if (o.runtime === 'eris' && /^GO\.TITLE(?:\.|$)/i.test(label)) {
        stats.nativeReturn = label
        break
      } else raw(c, 'call:' + label)
    } else if (c.name === 'CG') {
      if (args.FILE) {
        const slot = String(args.ID ?? args.IDNO ?? selected)
        layer(slot, args.FILE, 'stand')
      }
    } else if (c.name === 'CGEND') {
      const slot = String(args.ID ?? args.IDNO ?? selected)
      removeLayer(slot)
    } else if (c.name === 'SOUND') {
      const src = find(args.FILE, o.audioExts)
      if (src) emit({ op: 'se', src })
    } else if (c.name === 'WAIT') {
      emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, Number(args.TIME) || 0) / 1000) })
    } else if (c.name === 'IF' || c.name === 'ELSE' || c.name === 'LOOP') {
      raw(c, 'control-flow:' + c.name)
      break
    } else raw(c, c.name)
  }
  if (end >= o.maxInstructions) raw(d.commands[Math.min(pc, d.commands.length - 1)], 'instruction-limit')
  finish()
  if (!stats.messages)
    throw Error(`YU-RIS ${d.name}: no reachable dialogue; inspect unsupported instruction diagnostics`)
  return { steps, stats }
}
export const yurisAdapter = {
  id: ADAPTER_ID,
  label: 'YU-RIS YSTB / E-ris（开发中）',
  sniff,
  prepare,
  parse,
  contextDirs,
  contextTextFilter,
  catalog,
  sceneInPath: true,
  contextWalkLimit: 800000,
  sceneThumbs: true,
}
