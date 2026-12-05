import { createOptionsReader } from './options-merge.mjs'
import {
  prepareContext,
  contextFiles,
  contextDirs,
  contextTextFilter,
  catalog,
  scriptBuilder,
} from './jitaku-common.mjs'
import { fvpProgram, runFvp } from '../fvp-bytecode.mjs'
export const ADAPTER_ID = 'fvp::hcb'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  stage: [800, 600],
  maxCommands: 20000000,
  bodyTextSlot: 0,
  speakerTextSlot: 5,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  programs = new Map(),
  boots = new WeakMap(),
  choiceFunctions = new WeakMap()
export { contextFiles, contextDirs, contextTextFilter, catalog }
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"fvp-scene\/1"/.test(String(t))
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'fvp')
// Expand native menu branches into player choices. Every path starts from a
// cloned boot snapshot, so the native globals and drawings cannot leak between
// alternatives. Bound the branch tree independently from the VM instruction cap.
export function parse(text, ctx) {
  let paths = 0
  const expand = (decisions, start = 0, conditions = []) => {
    const path = parsePath(text, ctx, decisions),
      result = path.result,
      steps = result.steps
        .slice(start)
        .map((s) => ({
          ...s,
          commands: s.commands.map((c) => ({
            ...c,
            ...(conditions.length ? { when: [...conditions, ...(c.when || [])] } : {}),
          })),
        }))
    if (path.waiting) {
      const w = path.waiting,
        key = 'fvp:choice:' + w.at + ':' + decisions.join('.'),
        choice = {
          op: 'choice',
          id: key,
          var: key,
          options: w.labels.map((label, i) => ({ value: i + 1, segments: [{ text: label }] })),
          ...(conditions.length ? { when: conditions } : {}),
        }
      steps.push({ sourceLine: w.at, commands: [choice] })
      if (++paths > 64 || decisions.length >= 12) {
        const reason = 'fvp:choice-tree-limit @' + w.at
        result.stats.raw[reason] = 1
        result.stats.warnings.push(reason)
        steps.push({
          sourceLine: w.at,
          commands: [
            { op: 'raw', cmd: reason, args: { script: JSON.parse(text).source, line: w.at }, when: conditions },
          ],
        })
      } else
        for (let i = 0; i < w.labels.length; i++) {
          const branch = expand([...decisions, i + 1], result.steps.length, [
            ...conditions,
            { var: key, op: '==', value: i + 1 },
          ])
          steps.push(...branch.steps)
          Object.assign(result.stats.raw, branch.stats.raw)
          Object.assign(result.stats.unresolved, branch.stats.unresolved)
          result.stats.warnings = [...new Set([...result.stats.warnings, ...branch.stats.warnings])]
        }
    }
    return { steps, stats: result.stats }
  }
  const result = expand([])
  result.steps.forEach((s, i) => (s.index = i))
  const all = result.steps.flatMap((s) => s.commands)
  for (const [key, op] of [
    ['messages', 'text'],
    ['voices', 'voice'],
    ['images', 'overlay'],
    ['choices', 'choice'],
  ])
    result.stats[key] = all.filter((c) => c.op === op).length
  return result
}
function parsePath(text, ctx, decisions) {
  const d = JSON.parse(text)
  if (d.format !== 'fvp-scene/1') throw Error('FVP scene format')
  const o = optionsOf(ctx.opts),
    b = scriptBuilder(d, ctx),
    stage = ctx.stage || o.stage,
    key = ctx.hcb
  let program = programs.get(key)
  if (!program) {
    program = fvpProgram(Buffer.from(key, 'base64'))
    programs.set(key, program)
    while (programs.size > 2) programs.delete(programs.keys().next().value)
  }
  let collectors = choiceFunctions.get(program)
  if (!collectors) {
    collectors = new Set(
      program.functions
        .filter(
          (fn) =>
            fn.args >= 1 &&
            fn.syscalls.some((c) => c.name === 'TextPrint') &&
            fn.strings.some((s) => /^sel_/i.test(s.text)),
        )
        .map((fn) => fn.at),
    )
    choiceFunctions.set(program, collectors)
  }
  let pendingLabels = [],
    choiceIndex = 0,
    waiting = null
  const onFunction = (call, vm) => {
    if (collectors.has(call.entry) && typeof call.args[0] === 'string') {
      pendingLabels.push(call.args[0])
      return { handled: true }
    }
    // Native menu returns its selection via a global read immediately after
    // the call. Match that bytecode contract; no per-game function offsets.
    const next = program.instructions.get(call.next)
    if (pendingLabels.length && !call.args.length && next?.op === 15) {
      const labels = pendingLabels
      pendingLabels = []
      const value = decisions[choiceIndex++]
      if (value == null) {
        b.flush(call.at)
        waiting = { labels, at: call.at }
        throw waiting
      }
      vm.globals.set(next.args[0], value)
      return { handled: true }
    }
    return null
  }
  let clock = 0,
    speaker = '',
    voice = '',
    ready = false,
    order = 0,
    camera = { x: 0, y: 0, z: 0 }
  const prims = new Map([
      [0, { type: 'group', show: true, x: 0, y: 0, alpha: 255, sx: 1, sy: 1, parent: null, z: 0, order: 0 }],
    ]),
    graphs = new Map(),
    parts = new Map(),
    sounds = new Map(),
    colors = new Map(),
    visible = new Map(),
    activeGraphs = new Set(),
    timers = new Map(),
    unknown = new Set()
  const prim = (id) => {
    if (!prims.has(id))
      prims.set(id, {
        type: 'null',
        show: false,
        x: 0,
        y: 0,
        alpha: 0,
        sx: 1,
        sy: 1,
        parent: null,
        z: 1000,
        order: ++order,
        ox: 0,
        oy: 0,
      })
    return prims.get(id)
  }
  const resource = (n) => b.find(n, ['png', 'ogg', 'wav', 'mp3']),
    world = (id, seen = new Set()) => {
      const p = prim(id)
      if (seen.has(id)) throw Error('FVP primitive parent cycle')
      if (p.parent === null)
        return { x: p.x, y: p.y, sx: p.sx, sy: p.sy, alpha: p.alpha / 255, show: p.show && id === 0, z: p.z }
      seen.add(id)
      const a = world(p.parent, seen)
      return {
        x: a.x + p.x,
        y: a.y + p.y,
        sx: p.sx,
        sy: p.sy,
        alpha: p.alpha / 255,
        show: a.show && p.show,
        z: a.z + p.z / 10000,
      }
    }
  const draw = () => {
    const next = new Map()
    for (const [id, p] of prims) {
      if (p.type !== 'sprite' || !activeGraphs.has(p.texture)) continue
      const g = graphs.get(p.texture),
        name = typeof g === 'string' ? g : g?.name,
        src = resource(name)
      if (!src) continue
      const w = world(id)
      if (!w.show || w.alpha <= 0) continue
      const info = ctx.imageInfo?.[name?.toLowerCase()] || {},
        ox = p.explicitOrigin ? p.ox : info.u || 0,
        oy = p.explicitOrigin ? p.oy : info.v || 0,
        depth = p.z - camera.z || 1,
        sx = p.projection ? (p.sx * 1000) / depth : p.sx,
        sy = p.projection ? (p.sy * 1000) / depth : p.sy,
        spec = {
          op: 'overlay',
          slot: 'fvp:' + id,
          src,
          stage,
          fit: 'none',
          anchor: [0, 0],
          x: p.projection
            ? (w.x - camera.x / (p.sx || 1) + (info.x || 0) - ox) * sx
            : w.x + ox + ((info.x || 0) - ox) * sx - stage[0] / 2,
          y: p.projection
            ? (w.y - camera.y / (p.sy || 1) + (info.y || 0) - oy) * sy
            : w.y + oy + ((info.y || 0) - oy) * sy - stage[1] / 2,
          scaleX: sx,
          scaleY: sy,
          alpha: w.alpha,
          z: w.z + p.order / 100000000,
          cg: /graph_vis/i.test(name),
          kind: /graph_vis/i.test(name) ? 'still' : /graph_bs/i.test(name) ? 'character' : 'background',
          crossfade: true,
          fade: 0.15,
        }
      next.set(id, spec)
      if (JSON.stringify(visible.get(id)) !== JSON.stringify(spec)) {
        b.emit(spec)
        b.stats.images++
      }
    }
    for (const id of visible.keys()) if (!next.has(id)) b.emit({ op: 'overlayOff', slot: 'fvp:' + id })
    visible.clear()
    for (const [id, s] of next) visible.set(id, s)
  }
  function host(c) {
    const a = c.args,
      n = c.name,
      id = a[0],
      p = () => prim(id)
    clock += 20
    if (n === 'TimerGet') return clock - (timers.get(id) || 0)
    if (n === 'TimerSet') {
      timers.set(id, clock - Number(a[1] || 0))
      return null
    }
    if (n === 'IntToText') return String(a[0] ?? 0).padStart(Math.max(0, Math.min(16, Number(a[1]) || 0)), '0')
    if (n === 'TextFontCount') return 1
    if (n === 'TextFontGet') return 'sans-serif'
    if (n === 'InputGetDown' || n === 'InputGetUp' || n === 'InputGetRepeat') return 4
    if (n === 'InputGetState' || n === 'InputGetEvent') return 0
    if (n.startsWith('InputGet')) return 0
    if (n === 'GraphLoad') {
      graphs.set(id, String(a[1] || '').replaceAll('\\', '/'))
      if (ready) activeGraphs.add(id)
      return true
    }
    if (n === 'GraphUnload') {
      graphs.delete(id)
      return null
    }
    if (n === 'PartsLoad') {
      parts.set(id, { name: String(a[1] || '').replaceAll('\\', '/'), frame: 0 })
      return true
    }
    if (n === 'PartsAssign') {
      const v = parts.get(id)
      if (v) v.prim = a[1]
      return null
    }
    if (n === 'PartsSelect' || n === 'PartsMotion') {
      const v = parts.get(id)
      if (v) {
        v.frame = Number(a[1] || 0)
        const name = v.name + (v.frame ? '~' + v.frame + '.png' : '')
        if (v.prim !== undefined) {
          const p = prim(v.prim)
          p.type = 'sprite'
          p.texture = 'parts:' + id
          graphs.set(p.texture, name)
          if (ready) activeGraphs.add(p.texture)
        }
      }
      return null
    }
    if (n === 'PrimSetSprt') {
      if (p().type !== 'sprite') p().show = true
      Object.assign(p(), {
        type: 'sprite',
        projection: false,
        explicitOrigin: false,
        texture: a[1],
        x: Number(a[2] || 0),
        y: Number(a[3] || 0),
        sx: 1,
        sy: 1,
        alpha: 255,
        ox: 0,
        oy: 0,
      })
      return null
    }
    if (n === 'PrimSetNull') {
      p().type = 'null'
      return null
    }
    if (n === 'PrimSetXY') {
      p().x = Number(a[1] || 0)
      p().y = Number(a[2] || 0)
      return null
    }
    if (n === 'V3DSet' || n === 'V3DMotion') {
      for (const [i, k] of ['x', 'y', 'z'].entries()) if (a[i] !== null) camera[k] = Number(a[i])
      return null
    }
    if (n === 'PrimSetOP') {
      p().explicitOrigin = true
      p().ox = Number(a[1] || 0)
      p().oy = Number(a[2] || 0)
      return null
    }
    if (n === 'PrimSetRS' || n === 'PrimSetRS2') {
      if (a[1] !== null) p().rotation = (Number(a[1]) * 360) / 6400
      if (a[2] !== null) p().sx = Number(a[2]) / 1000
      if (n === 'PrimSetRS') p().sy = p().sx
      else if (a[3] !== null) p().sy = Number(a[3]) / 1000
      return null
    }
    if (n === 'PrimSetAlpha') {
      p().alpha = Number(a[1] ?? 255)
      return null
    }
    if (n === 'PrimSetDraw') {
      p().show = a[1] !== null && a[1] !== false && a[1] !== 0
      return null
    }
    if (n === 'PrimSetZ') {
      p().projection = a[1] !== null
      p().z = Math.max(100, Math.min(10000, Number(a[1] ?? p().z)))
      return null
    }
    if (n === 'PrimGroupIn') {
      if (id >= 1 && a[1] >= 0) {
        const group = prim(a[1])
        if (group.type !== 'group') Object.assign(group, { type: 'group', x: 0, y: 0, show: true })
        p().parent = a[1]
        p().order = ++order
      }
      return null
    }
    if (n === 'PrimGroupOut') {
      p().parent = null
      return null
    }
    if (n === 'PrimExitGroup') {
      for (const q of prims.values()) if (q.parent === id) q.show = false
      return null
    }
    if (n === 'MotionAlpha') {
      p().alpha = Number(a[2] ?? a[1] ?? 255)
      return null
    }
    if (n === 'MotionMove') {
      if (a[3] !== null) p().x = Number(a[3])
      if (a[4] !== null) p().y = Number(a[4])
      return null
    }
    if (n === 'MotionMoveS2') {
      if (a[2] !== null) p().sx = Number(a[2]) / 1000
      if (a[4] !== null) p().sy = Number(a[4]) / 1000
      return null
    }
    if (n === 'MotionMoveZ') {
      if (a[2] !== null) p().z = Number(a[2])
      return null
    }
    if (n === 'ColorSet') {
      colors.set(id, a.slice(1))
      return null
    }
    if (n === 'SoundLoad' || n === 'AudioLoad') {
      sounds.set((n === 'AudioLoad' ? 'audio:' : 'sound:') + id, String(a[1] || '').replaceAll('\\', '/'))
      return true
    }
    if (n === 'SoundPlay' || n === 'AudioPlay') {
      const name = sounds.get((n === 'AudioPlay' ? 'audio:' : 'sound:') + id)
      if (name && ready) {
        const src = resource(name)
        if (src) {
          if (/^voice\//i.test(name)) {
            voice = src
          } else
            b.emit({
              op: n === 'AudioPlay' || /^bgm\//i.test(name) ? 'bgm' : 'se',
              src,
              loop: a[1] !== null && a[1] !== false,
            })
        } else b.missing(name, c.at)
      }
      return null
    }
    if (n === 'TextPrint') {
      if (!ready) return null
      if (id === o.speakerTextSlot) {
        speaker = String(a[1] || '').replace(/^【|】$/g, '')
        return null
      }
      if (id === o.bodyTextSlot) {
        draw()
        const value = String(a[1] || '')
          .replace(/\\[nN]/g, '\n')
          .replace(/\{([^|{}]+)\|[^{}]+\}/g, '$1')
        if (value) b.text(value, speaker, voice, c.at)
        voice = ''
        return null
      }
    }
    if (n.endsWith('Test') || n.endsWith('Playing') || n.endsWith('Status')) return null
    if (
      /^(?:Text|Timer|Input|Thread|Flag|History|Save|Load|Window|Title|Cursor|VSync|Font|Config|System|Random|Debmess|BREAKPOINT|ExitMode|GraphTone|GraphRGB|Motion.*(?:Stop|Test)|Audio.*(?:Volume|Pan|Fade|Stop)|Sound.*(?:Volume|Pan|Fade|Stop))/.test(
        n,
      )
    )
      return null
    if (ready && !unknown.has(n)) {
      unknown.add(n)
      b.raw('fvp:syscall:' + n, c.at)
    }
    return null
  }
  let snapshot = boots.get(program),
    globals
  if (snapshot) {
    const saved = structuredClone(snapshot)
    globals = saved.globals
    clock = saved.clock
    camera = saved.camera
    for (const [name, map] of Object.entries({ prims, graphs, parts, sounds, colors, timers })) {
      map.clear()
      for (const [k, v] of saved[name]) map.set(k, v)
    }
    order = saved.order
  } else {
    const boot = runFvp(program, {
      onCall: host,
      stop: (c) => c.name === 'InputGetCursX',
      maxOps: o.maxCommands,
      captureCalls: false,
    })
    globals = boot.globals
    boots.set(program, structuredClone({ globals, clock, order, camera, prims, graphs, parts, sounds, colors, timers }))
  }
  ready = true
  try {
    const result = runFvp(program, {
      entry: d.entry,
      globals,
      onFunction,
      onCall: host,
      maxOps: o.maxCommands,
      captureCalls: false,
    })
    b.stats.instructions = result.ops
  } catch (error) {
    if (error !== waiting) {
      b.raw('fvp:execution:' + error.message, 0)
      b.stats.warnings.push(error.message)
    }
  }
  if (!waiting) draw()
  return { result: b.result(), waiting }
}
export const fvpHcbAdapter = {
  id: ADAPTER_ID,
  label: 'FAVORITE / FVP HCB',
  DEFAULT_OPTIONS,
  sniff,
  prepare,
  parse,
  contextFiles,
  contextDirs,
  contextTextFilter,
  catalog,
}
