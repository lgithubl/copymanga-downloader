import { bishopTimeline } from '../bishop-animation.mjs'
import { nativeVoiceCommands } from '../native-vn-scene.mjs'
import { createOptionsReader, safeRegex } from './options-merge.mjs'
import { createIndexResolver } from '../resolve.mjs'
import { completeJsonSamples } from '../context-complete-json.mjs'
export const ADAPTER_ID = 'bishop::bsx'
export const DEFAULT_OPTIONS = {
  resDir: 'arc/res',
  scriptDir: 'arc/script',
  stage: [1024, 768],
  maxInstructions: 300000,
  maxWait: 5,
  initialVariables: {},
  exitLabels: ['boot', 'title', 'Main', 'Map'],
  portrait: {
    match: '^(bu[0-9]{2}[a-z][0-9]{2})([0-9]{2})([a-z])([0-9]{2})$',
    body: '${1}${2}${3}',
    face: '${1}01${3}${4}',
    hairSuffix: '_hair',
  },
}
const opts = createOptionsReader(DEFAULT_OPTIONS),
  json = (t) => {
    try {
      return JSON.parse(t)
    } catch {
      return null
    }
  }
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"bishop-bsx\/1"/.test(String(t))
export const contextDirs = (o) => [opts(o).resDir, opts(o).scriptDir]
export const contextTextFilter = () => (rel) => /\.(?:bishop|pos\.json|txt)$/i.test(rel)
export async function prepare({ options, files = [], texts = {}, toResourcePath = String, resourceResolve, mediaDir }) {
  if (mediaDir) texts = await completeJsonSamples({ texts, files, mediaDir }, (r) => /\.bishop$/i.test(r))
  const o = opts(options),
    info = new Map(),
    scripts = [],
    animations = new Map()
  for (const [rel, text] of Object.entries(texts)) {
    if (/\.txt$/i.test(rel) && /<layer\b/i.test(text))
      animations.set(
        rel
          .split('/')
          .at(-1)
          .replace(/\.txt$/i, '')
          .toLowerCase(),
        text,
      )
    const d = json(text)
    if (d?.format === 'bishop-bsx/1') scripts.push({ rel, d })
    else if (d?.width && d?.height)
      info.set(
        toResourcePath(rel)
          .replace(/\.pos\.json$/, '')
          .toLowerCase(),
        d,
      )
  }
  const resolver = createIndexResolver({
      index: new Set(files.map(toResourcePath)),
      cfg: { ...resourceResolve, caseInsensitive: true },
    }),
    children = [],
    special = []
  for (const { rel, d } of scripts) {
    for (const id of new Set(d.records.filter((r) => r.op === 0x36 && r.target >= 0).map((r) => r.target))) {
      const f = d.functions[id]
      if (f) special.push({ id: rel + '::' + f.name, title: f.name, script: rel + '::' + f.name })
    }
    const next = d.functions.map((f) => f.at).sort((a, b) => a - b)
    for (const f of d.functions) {
      const stop = next.find((x) => x > f.at) ?? Infinity
      if (d.records.some((r) => r.at >= f.at && r.at < stop && r.op === 29))
        children.push({ id: rel + '::' + f.name, title: f.name, script: rel + '::' + f.name })
    }
  }
  return {
    opts: o,
    animations,
    resolver,
    info,
    hasIndex: files.length > 0,
    catalogTree: {
      children: [
        { id: 'special', title: '特殊场景', children: special },
        { id: 'story', title: '剧情', children },
      ],
    },
  }
}
export const catalog = (ctx) => ctx?.catalogTree
export function parse(text, ctx = {}, meta = {}) {
  const d = json(text)
  if (d?.format !== 'bishop-bsx/1') throw Error('Not BSX scene')
  const o = ctx.opts || opts(meta.options),
    stats = { messages: 0, raw: {}, unresolved: {}, warnings: [] },
    steps = [],
    byAt = new Map(d.records.map((r) => [r.at, r])),
    calls = [],
    vars = new Map(Object.entries(o.initialVariables)),
    registers = new Map(),
    seen = new Map(),
    layers = new Map(),
    imageList = []
  let pending = [],
    pc = 0,
    result = 0
  const label = d.functions.find((f) => f.name === (meta.scene || 'opening')) || (!meta.scene ? d.functions[0] : null)
  if (!label) throw Error('BSX function missing')
  pc = label.at
  const emit = (c) => pending.push(c),
    finish = () => {
      if (pending.length) {
        steps.push({ index: steps.length, commands: nativeVoiceCommands(pending, 'bishop:line:', steps.length) })
        pending = []
      }
    },
    raw = (r, what) => {
      stats.raw[what] = (stats.raw[what] || 0) + 1
      emit({ op: 'raw', cmd: 'bishop:' + what, args: `${d.name} @${r.at} opcode 0x${r.op.toString(16)}` })
      if (stats.warnings.length < 200)
        stats.warnings.push({ script: d.name, offset: r.at, opcode: r.op, step: steps.length, reason: what })
    }
  const find = (name, exts, quiet = false) => {
    if (!name) return ''
    for (const n of [name, ...exts.map((e) => String(name).replace(/\.[^/.]+$/, '') + '.' + e)]) {
      const hit = ctx.resolver?.resolve(n) || ctx.resolver?.resolveByName(n)
      if (hit) return hit
    }
    if (ctx.hasIndex && !quiet) stats.unresolved[name] = (stats.unresolved[name] || 0) + 1
    return ctx.hasIndex ? '' : String(name)
  }
  const get = ([type, n] = []) =>
      type === 256
        ? n
        : type === 257
          ? d.strings[n]
          : type === 259
            ? Number(vars.get(String(n)) || 0)
            : (registers.get(type + ':' + n) ?? 0),
    set = ([type, n], v) => {
      if (type === 259) vars.set(String(n), v)
      else registers.set(type + ':' + n, v)
    },
    reg = (n) => registers.get('260:' + n) ?? 0
  // BSX load modes are not layer IDs. In particular mode 16 appends another
  // patch, while opcode 0x21 addresses the resulting ordered image list.
  function image(file, mode, r, position = null, replaceIndex = null) {
    let slot = replaceIndex
    if (slot === null) {
      if (mode === 1) {
        emit({ op: 'overlayOff', prefix: 'bishop:' })
        layers.clear()
        imageList.length = 0
      }
      // A new standing portrait at the same placement replaces that portrait;
      // separate placements remain independent for multi-character dialogue.
      if (mode === 3)
        slot = imageList.findIndex(
          (item) =>
            item?.mode === mode &&
            (item.position?.[0] ?? 0) === (position?.[0] ?? 0) &&
            (item.position?.[1] ?? 0) === (position?.[1] ?? 0),
        )
      if (slot === null || slot < 0) slot = imageList.length
    }
    if (!Number.isSafeInteger(slot) || slot < 0 || slot > imageList.length) {
      raw(r, 'image-index-invalid:' + slot)
      return
    }
    const previous = imageList[slot]
    if (replaceIndex !== null && !previous) {
      raw(r, 'image-index-missing:' + slot)
      return
    }
    position ??= previous?.position ?? null
    imageList[slot] = { mode: replaceIndex === null ? mode : previous.mode, position }
    stats.images ??= []
    if (stats.images.length < 200) stats.images.push({ file, slot, position, step: steps.length, offset: r.at })
    if (typeof file !== 'string') {
      raw(r, 'image-register-not-string')
      return
    }
    const prefix = 'bishop:' + slot + ':'
    emit({ op: 'overlayOff', prefix })
    for (const key of layers.keys()) if (key.startsWith(prefix)) layers.delete(key)
    if (/^(black|white)$/i.test(file)) {
      emit({
        op: 'overlay',
        slot: prefix + '0',
        color: file.toLowerCase(),
        rect: [0, 0, ...o.stage],
        stage: o.stage,
        z: slot,
        kind: 'bg',
      })
      return
    }
    let src = find(file, ['png'], true),
      names = [file]
    const pattern = safeRegex(o.portrait.match, 'i'),
      m = pattern?.exec(file),
      template = (t) => String(t).replace(/\$\{(\d+)\}/g, (_, n) => m?.[Number(n)] || '')
    if (!src && m) {
      names = [template(o.portrait.body), template(o.portrait.face)]
      const hair = find(names[0] + o.portrait.hairSuffix, ['png'], true)
      if (hair) names.push(names[0] + o.portrait.hairSuffix)
    }
    names.forEach((name, i) => {
      const hit = i === 0 && src ? src : find(name, ['png']),
        info = ctx.info?.get(hit.toLowerCase())
      if (!hit || !info) {
        raw(r, hit ? 'image-origin-missing' : 'image-missing')
        return
      }
      const kind = /^(?:gb|bg)/i.test(file) ? 'bg' : /^bu/i.test(file) ? 'stand' : 'cg'
      const spec = {
        op: 'overlay',
        slot: prefix + i,
        src: hit,
        kind,
        cg: kind === 'cg',
        stage: o.stage,
        fit: 'none',
        anchor: [0, 0],
        x: (position?.[0] ?? info.x) - o.stage[0] / 2,
        y: (position?.[1] ?? info.y) - o.stage[1] / 2,
        z: slot + i * 0.01,
      }
      layers.set(spec.slot, { file: name, info, spec })
      emit(spec)
    })
  }
  let count = 0
  while (pc >= 0 && count++ < o.maxInstructions) {
    const r = byAt.get(pc)
    if (!r) {
      raw({ at: pc, op: 0 }, 'target-not-instruction')
      break
    }
    if ((seen.get(pc) || 0) > 20) {
      raw(r, 'loop-limit')
      break
    }
    seen.set(pc, (seen.get(pc) || 0) + 1)
    pc = r.next
    if (r.op === 0x12) {
      set(r.a, get(r.b))
      continue
    }
    if ((r.op >= 0xc && r.op <= 0x19 && r.op !== 0x12) || (r.op >= 0x3a && r.op <= 0x3c)) {
      const a = get(r.a),
        b = get(r.b)
      result =
        {
          12: () => a > b,
          13: () => a < b,
          14: () => a >= b,
          15: () => a <= b,
          16: () => a !== b,
          17: () => a === b,
          19: () => a | b,
          20: () => a & b,
          21: () => a + b,
          22: () => a - b,
          23: () => a * b,
          24: () => a / b,
          25: () => a % b,
          58: () => a ^ b,
          59: () => a << b,
          60: () => a >> b,
        }[r.op]?.() ?? 0
      continue
    }
    if (r.op === 0x1d) {
      for (const file of r.voices || []) {
        const src = find(file, ['ogg', 'wav'])
        if (src) emit({ op: 'voice', src })
      }
      emit({ op: 'speaker', segments: r.speaker ? [{ text: r.speaker }] : [] })
      emit({ op: 'text', segments: [{ text: r.text }] })
      stats.messages++
      finish()
      continue
    }
    if ([3, 7, 8, 9].includes(r.op)) {
      const target = d.functions[r.target]
      if (!target) {
        raw(r, 'label-missing')
        break
      }
      if (r.op !== 9 && o.exitLabels.includes(target.name) && target.name !== label.name) break
      if (r.op === 9) calls.push(pc)
      pc = target.at
      continue
    }
    if (r.op === 4) {
      pc = r.target
      continue
    }
    if (r.op === 5) {
      if (result) pc = r.target
      continue
    }
    if (r.op === 6) {
      if (!result) pc = r.target
      continue
    }
    if (r.op === 0xa) {
      if (!calls.length) break
      pc = calls.pop()
      continue
    }
    if (r.op === 0x1b || r.op === 0x1c) {
      set(r.a, Number(get(r.a)) + (r.op === 0x1b ? 1 : -1))
      continue
    }
    if (r.op === 0x1e || r.op === 0x1f) {
      image(reg(1), reg(2), r, r.op === 0x1f ? [Number(reg(3)), Number(reg(4))] : null)
      continue
    }
    if (r.op === 0x21) {
      image(reg(2), null, r, null, Number(reg(1)))
      continue
    }
    if (r.op === 0x22) {
      const first = Number(reg(1)),
        last = Number(reg(2)) < 0 ? imageList.length - 1 : Number(reg(2))
      if (!Number.isSafeInteger(first) || first < 0 || !Number.isSafeInteger(last)) {
        raw(r, 'image-delete-range-invalid')
        continue
      }
      for (let i = first; i <= Math.min(last, imageList.length - 1); i++) {
        const prefix = 'bishop:' + i + ':'
        emit({ op: 'overlayOff', prefix })
        for (const key of layers.keys()) if (key.startsWith(prefix)) layers.delete(key)
        imageList[i] = null
      }
      while (imageList.length && !imageList.at(-1)) imageList.pop()
      continue
    }
    if (r.op === 0x3f) {
      const definition = String(reg(2)),
        text = ctx.animations?.get(definition.toLowerCase()),
        base = definition.replace(/_sc$/i, ''),
        target = [...layers.values()].find((l) => l.file.toLowerCase() === base.toLowerCase())
      if (!text || !target?.info?.frames?.length) {
        raw(
          r,
          'animation-definition-or-frames-missing:' +
            definition +
            (target?.info?.animationError ? ': ' + target.info.animationError : ''),
        )
        continue
      }
      try {
        const timeline = bishopTimeline(text, target.info.frames)
        timeline.key = 'bishop:' + d.name + ':' + r.at + ':' + count
        for (const frame of timeline.frames) {
          frame.placement.x -= o.stage[0] / 2
          frame.placement.y -= o.stage[1] / 2
        }
        target.spec = { ...target.spec, animation: timeline }
        emit(target.spec)
        stats.animations = (stats.animations || 0) + 1
      } catch (error) {
        raw(r, 'animation:' + error.message)
      }
      continue
    }
    if (r.op === 0x26) {
      emit({ op: 'ui', visible: !!reg(2) })
      continue
    }
    if (r.op === 0x27 || r.op === 0x28) {
      stats.transitions = (stats.transitions || 0) + 1
      continue
    }
    if (r.op === 0x2c) {
      const src = find(reg(2), ['ogg', 'wav'])
      if (src) emit({ op: 'bgm', src })
      continue
    }
    if (r.op === 0x2d) {
      emit({ op: 'bgmStop', fade: Math.min(o.maxWait, Number(reg(1)) || 0) })
      continue
    }
    if (r.op === 0x2e) {
      const src = find(reg(1), ['ogg', 'wav'])
      if (src) emit({ op: 'bgvoice', slot: 'bishop:bgse', kind: 'se', src, loop: true })
      continue
    }
    if (r.op === 0x2f) {
      emit({ op: 'bgvoiceOff', slot: 'bishop:bgse' })
      continue
    }
    if (r.op === 0x32) {
      const src = find(reg(1), ['ogg', 'wav'])
      if (src) emit({ op: 'se', src })
      continue
    }
    if (r.op === 0x33) {
      const options = [r]
      while (byAt.get(pc)?.op === 0x33) {
        options.push(byAt.get(pc))
        pc = byAt.get(pc).next
      }
      const v = 'bishop:choice:' + r.at
      emit({
        op: 'choice',
        var: v,
        options: options.map((x, i) => ({ value: i, segments: [{ text: x.text || String(i + 1) }] })),
      })
      finish()
      for (const [x, i] of options.map((x, i) => [x, i])) {
        const target = d.functions[x.target]
        if (target)
          emit({ op: 'goto', script: meta.stem || 'bsxx', scene: target.name, when: [{ var: v, op: '==', value: i }] })
      }
      break
    }
    if ([0x38, 0x41, 1, 2, 0xb].includes(r.op)) continue
    if (r.op === 0x36) {
      if (r.target < 0) break
      continue
    }
    raw(r, 'opcode-' + r.op.toString(16))
  }
  if (count >= o.maxInstructions) raw({ at: pc, op: 0 }, 'instruction-limit')
  finish()
  if (!stats.messages) throw Error(`BSX ${label.name}: no dialogue; inspect unsupported opcodes`)
  return { steps, stats }
}
export const bishopAdapter = {
  id: ADAPTER_ID,
  label: 'BISHOP BSXScript 3.x（开发中）',
  sniff,
  prepare,
  parse,
  catalog,
  sceneInPath: true,
  sceneThumbs: true,
  contextDirs,
  contextTextFilter,
  contextWalkLimit: 800000,
  contextSampleLimit: 20000,
}
