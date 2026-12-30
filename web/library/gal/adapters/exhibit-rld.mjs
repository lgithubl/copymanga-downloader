import { exhibitParams, exhibitLabels, exhibitCondition } from '../exhibit-control.mjs'
import { createOptionsReader } from './options-merge.mjs'
import { exhibitCharacterPaths, exhibitCharacterPosition } from '../exhibit-character.mjs'
export const ADAPTER_ID = 'exhibit::rld',
  DEFAULT_OPTIONS = { dir: 'arc', maxCommands: 100000, stage: [1920, 1080] }
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  seg = (text) => [{ text }],
  numeric = (v) => (/^-?(?:\d+|0x[\da-f]+)$/i.test(String(v)) ? Number(v) : null)
export const sniff = (text) => /^\s*\{\s*"format"\s*:\s*"exhibit-rld\/1"/.test(text),
  contextFiles = (o) => [(o?.dir || 'arc') + '/native.json'],
  contextDirs = (o) => [(o?.dir || 'arc') + '/res'],
  contextTextFilter = () => () => false
export function prepare({ texts = {}, options }) {
  const o = optionsOf(options),
    d = JSON.parse(texts[contextFiles(o)[0]] || 'null')
  if (d?.format !== 'exhibit-context/1') throw Error('ExHIBIT context missing; run gal-layout')
  return { ...d, options: o, byId: Object.fromEntries(d.scenes.map((s) => [s.id.toLowerCase(), s])) }
}
export function catalog(ctx) {
  const special = new Set(ctx.gallery.map((g) => g.scene)),
    node = (s) => ({ id: s.script, script: s.script, title: s.id })
  return {
    title: 'ExHIBIT',
    children: [
      {
        id: 'special',
        title: '特殊场景',
        children: ctx.gallery
          .map((g) => ctx.byId[g.scene.toLowerCase()])
          .filter(Boolean)
          .map(node),
      },
      {
        id: 'story',
        title: '剧情',
        children: ctx.scenes.filter((s) => /^\d/.test(s.id) && !special.has(s.id)).map(node),
      },
    ],
  }
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'exhibit-rld/1') throw Error('ExHIBIT script format')
  const stage = ctx.options.stage,
    steps = [],
    stats = { messages: 0, voices: 0, raw: {}, unresolved: {}, warnings: (ctx.skipped || []).slice(0, 20).map((x) => ({ script: x.source, reason: 'native RLD skipped: ' + x.error })) },
    actors = new Map(),
    overlays = new Map(),
    replay = ctx.gallery.some((g) => g.scene.toLowerCase() === d.id.toLowerCase()),
    variables = new Map(Object.entries(replay ? ctx.replayState || {} : {})),
    library = ctx.library || []
  let commands = [],
    serial = 0,
    budget = 0,
    source = d.source
  const emit = (c) => commands.push(c),
    raw = (r, reason) => {
      const key = r.op + ':' + reason
      stats.raw[key] = (stats.raw[key] || 0) + 1
      const item = { script: source, offset: r.offset, opcode: r.op, step: steps.length, reason }
      if (stats.warnings.length < 200) stats.warnings.push(item)
      emit({ op: 'raw', cmd: 'ExHIBIT ' + reason, args: item })
    },
    resource = (name, r) => {
      const k = String(name).replaceAll('\\', '/').toLowerCase(),
        src = ctx.media[k]
      if (!src) {
        stats.unresolved[k] = (stats.unresolved[k] || 0) + 1
        raw(r, 'resource-missing:' + name)
      }
      return src || ''
    },
    params = exhibitParams,
    cgPath = (id) =>
      'res/g/ev/' + String(Math.floor(id / 100)).padStart(2, '0') + '/' + String(id).padStart(4, '0') + '.gyu',
    flush = () => {
      if (commands.length) {
        steps.push({ index: steps.length, commands })
        commands = []
      }
    },
    remove = (prefix) => emit({ op: 'overlayOff', prefix }),
    drawActor = (r, id, body, face, pos, key) => {
      const old = actors.get(key)
      id = id === -1 ? old?.id : id
      body = body === -1 ? old?.body : body
      face = face === -1 ? old?.face : face
      pos = pos === -12345 ? (old?.pos ?? 0x1010000) : pos
      const pose = ctx.characters.poses[id + ':' + body]
      if (!pose) {
        raw(r, 'character-pose-missing:' + id + ':' + body)
        return
      }
      const paths = exhibitCharacterPaths(id, body),
        image = ctx.images[paths.body.toLowerCase()]
      if (!image) {
        raw(r, 'character-body-missing:' + paths.body)
        return
      }
      let point
      try {
        point = exhibitCharacterPosition(pose, image, pos, stage)
      } catch (e) {
        raw(r, e.message)
        return
      }
      const prefix = 'exhibit:actor:' + key + ':',
        src = resource(paths.body, r)
      if (!src) return
      remove(prefix)
      const spec = { stage, anchor: [0, 0], x: point.x - stage[0] / 2, y: point.y - stage[1] / 2, z: 100 }
      emit({ op: 'overlay', slot: prefix + 'body', src, ...spec })
      actors.set(key, { id, body, face, pos })
      if (face > 0 || pose.faceCount) {
        const f = ctx.images[paths.face.toLowerCase()]
        if (f && Number.isInteger(face) && face >= 0 && face < pose.faceCount && f.w % pose.faceCount === 0) {
          const width = f.w / pose.faceCount,
            src = resource(paths.face, r)
          emit({
            op: 'overlay',
            slot: prefix + 'face',
            src,
            ...spec,
            x: spec.x + pose.faceX,
            y: spec.y + pose.faceY,
            crop: [face * width, 0, width, f.h],
            z: 101,
          })
        } else if (face > 0) raw(r, 'character-face-missing:' + id + ':' + body + ':' + face)
      }
      if (pose.hairCount || pose.otherCount) raw(r, 'character-extra-parts-not-yet-rendered:' + id + ':' + body)
    }
  function execute(records, start = 0, depth = 0) {
    if (depth > 12) throw Error('ExHIBIT library call depth')
    const labelIndex = exhibitLabels(records),
      localLabels = labelIndex.targets
    for (let pc = start; pc < records.length; pc++) {
      if (++budget > ctx.options.maxCommands) throw Error('ExHIBIT command budget exceeded')
      const r = records[pc],
        p = params(r).map((v) => numeric(v) ?? v),
        n = p.map(Number)
      switch (r.op) {
        case 5:
          if (!depth) emit({ op: 'label', name: String(labelIndex.at.get(pc)) })
          break
        case 28: {
          const speaker = r.strings[0],
            body = r.strings.slice(1).join('\n')
          if (!body) {
            raw(r, 'message-layout')
            break
          }
          emit({
            op: 'speaker',
            segments: seg(
              speaker && speaker !== '*' && speaker !== '$noname$' ? speaker : ctx.characters.names[r.ints[0]] || '',
            ),
          })
          const voice = ctx.audio[r.ints[1]]
          if (voice) {
            emit({ op: 'voice', src: voice })
            stats.voices++
          }
          emit({ op: 'text', segments: seg(body) })
          stats.messages++
          flush()
          break
        }
        case 81: {
          const [x, y, w, h] = n
          if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) {
            const z = stage[0] / w
            emit({
              op: 'bgZoom',
              scale: z,
              x: ((stage[0] / 2 - x - w / 2) * z * 720) / stage[1],
              y: ((stage[1] / 2 - y - h / 2) * z * 720) / stage[1],
            })
          } else raw(r, 'clip-geometry')
          break
        }
        case 82:
          emit({ op: 'bgZoom', scale: 1, x: 0, y: 0 })
          break
        case 74: {
          const id = n[0],
            file = cgPath(id),
            src = resource(file, r)
          if (src) emit({ op: 'bg', src, cg: true })
          break
        }
        case 94: {
          const kind = n[0],
            id = n[1],
            slot = 'exhibit:billboard:' + id,
            name = String(p[20] || ''),
            rect = [n[4], n[5], n[6], n[7]],
            spec = {
              op: 'overlay',
              slot,
              stage,
              z: n[8],
              anchor: [0, 0],
              x: n[4] - stage[0] / 2,
              y: n[5] - stage[1] / 2,
            }
          if (!rect.every(Number.isFinite)) {
            raw(r, 'billboard-geometry')
            break
          }
          if ((kind === 2 && name !== '*') || kind === 0) {
            const src = resource(kind === 0 ? cgPath(n[2]) : name, r)
            if (src) {
              const command = { ...spec, src }
              emit(command)
              overlays.set(id, command)
            }
          } else if (kind === 1) {
            const c = n[3] >>> 0,
              color = '#' + (c & 0xffffff).toString(16).padStart(6, '0')
            const command = { ...spec, x: 0, y: 0, rect, color }
            emit(command)
            overlays.set(id, command)
          } else if (name === '*' && overlays.has(id)) emit(spec)
          else {
            emit({ op: 'overlayOff', slot })
            overlays.delete(id)
            raw(r, 'billboard-kind:' + kind)
          }
          break
        }
        case 95:
          if (n[0] === -1) {
            remove('exhibit:billboard:')
            overlays.clear()
          } else {
            emit({ op: 'overlayOff', slot: 'exhibit:billboard:' + n[0] })
            overlays.delete(n[0])
          }
          break
        case 37:
          drawActor(r, n[0], n[1], n[2], n[3], 'regular-' + n[0])
          break
        case 38:
          remove('exhibit:actor:regular-' + n[0] + ':')
          actors.delete('regular-' + n[0])
          break
        case 33:
          remove('exhibit:actor:regular-')
          for (const k of actors.keys()) if (k.startsWith('regular-')) actors.delete(k)
          break
        case 252:
          drawActor(r, n[1], n[2], n[3], n[4], 'cutin-' + n[0])
          break
        case 253:
          remove('exhibit:actor:cutin-' + n[0] + ':')
          actors.delete('cutin-' + n[0])
          break
        case 112:
        case 113: {
          const name = String(p[9] || ''),
            src = resource(name, r)
          if (src) {
            emit({ op: 'movie', srcs: [src], loop: false })
            if (r.op === 112) flush()
          }
          break
        }
        case 114:
          emit({ op: 'movieOff' })
          break
        case 50: {
          const name = 'res/s/m/' + String(n[0]).padStart(3, '0') + '.ogg',
            src = resource(name, r)
          if (src) emit({ op: 'bgm', src })
          break
        }
        case 51:
          emit({ op: 'bgmStop' })
          break
        case 54:
        case 56:
        case 58: {
          const name = 'res/s/e/' + String(n[0]).padStart(3, '0') + '.wav',
            src = resource(name, r)
          if (src) emit({ op: r.op === 54 ? 'bgse' : 'se', slot: 'exhibit:se', src })
          break
        }
        case 55:
        case 57:
          emit({ op: 'bgseStop', slot: 'exhibit:se' })
          break
        case 240: {
          const src = ctx.audio[n[1]]
          if (src) emit({ op: 'bgvoice', slot: 'exhibit:voice:' + n[0], src })
          else raw(r, 'environment-voice-missing:' + n[1])
          break
        }
        case 241:
          emit({ op: 'bgvoiceOff', slot: 'exhibit:voice:' + n[0] })
          break
        case 13:
          emit({ op: 'wait', seconds: Math.min(10, Math.max(0, n[0] / 1000)) })
          break
        case 17: {
          const parts = (r.strings[0] || '').split(','),
            id = parts[0],
            selected = exhibitCondition(parts[1], variables)
          if (selected === false) break
          if (selected === undefined) {
            raw(r, 'condition-expression:' + parts[1])
            break
          }
          if (/^(?:exit|exitReplay)$/i.test(id || '')) {
            flush()
            return
          }
          const target = ctx.byId[id?.toLowerCase()]
          if (target) emit({ op: 'goto', script: target.script })
          else if (!/^(?:exit|exitReplay|title)$/i.test(id || '')) raw(r, 'scenario-target:' + id)
          flush()
          return
        }
        case 6:
        case 8: {
          const selected = exhibitCondition(p[4], variables)
          if (selected === false) break
          if (selected === true && n[0] === 0 && n[2] === 0 && Number.isFinite(n[1]) && Number.isFinite(n[3])) {
            variables.set('R' + n[1], n[3])
            emit({ op: 'set', var: 'exhibit:R' + n[1], value: n[3] })
          } else raw(r, 'register-operation')
          break
        }
        case 20: {
          const id = r.ints[0],
            expr = r.strings[0] || '*',
            target = localLabels.get(id)
          if (target === undefined) {
            raw(r, 'jump-label-missing:' + id)
            break
          }
          const selected = exhibitCondition(expr, variables)
          if (selected === true) pc = target - 1
          else if (selected === undefined) raw(r, 'condition-expression:' + expr)
          break
        }
        case 22: {
          const id = Number(p[0]),
            at = localLabels.get(id),
            external = library.findIndex((r) => r.op === 47 && r.ints[0] === id)
          if (at !== undefined) execute(records, at + 1, depth + 1)
          else if (external >= 0) {
            const old = source
            source = 'rld/library.rld'
            execute(library, external + 1, depth + 1)
            source = old
          } else raw(r, 'call-target:' + id)
          break
        }
        case 23:
          if (depth) return
          break
        case 47:
          if (!depth) emit({ op: 'label', name: String(r.ints[0]) })
          break
        case 30:
          emit({ op: 'text', segments: [] })
          break
        case 100: {
          for (let i = 4; i + 3 < p.length; i += 4) {
            const id = Number(p[i])
            if (id < 0) continue
            const old = overlays.get(id)
            if (!old) continue
            const x = Number(p[i + 1]) - stage[0] / 2,
              y = Number(p[i + 2]) - stage[1] / 2
            if (Number.isFinite(x) && Number.isFinite(y)) {
              emit({
                op: 'overlayMove',
                slot: old.slot,
                key: 'exhibit-move-' + serial++,
                to: [x, y],
                seconds: Math.max(0, Math.min(120, n[1] / 1000)),
              })
              overlays.set(id, { ...old, x, y })
            }
          }
          break
        }
        case 105: {
          for (let i = 2; i + 3 < p.length; i += 4) {
            const id = Number(p[i])
            if (id < 0) continue
            const alpha = Number(p[i + 1])
            if (!Number.isFinite(id) || !Number.isFinite(alpha) || alpha < 0 || alpha > 16) {
              raw(r, 'fade-expression')
              continue
            }
            const slot = 'exhibit:billboard:' + id
            emit({ op: 'overlay', slot, alpha: alpha / 16, fade: Math.max(0, Math.min(120, Number(p[i + 2]) / 1000)) })
            const old = overlays.get(id)
            if (old) overlays.set(id, { ...old, alpha: alpha / 16 })
          }
          break
        }
        case 101:
        case 106:
        case 48:
        case 49:
        case 64:
        case 66:
        case 249:
        case 250:
          break
        default:
          raw(r, 'opcode-' + r.op)
          break
      }
    }
  }
  for (const [name, value] of variables) emit({ op: 'set', var: 'exhibit:' + name, value })
  if (variables.size) stats.notes = ['回想状态来自原生 replay 菜单赋值、exitReplay 条件及复位；不读写游戏存档']
  execute(d.records)
  flush()
  if (!steps.length) steps.push({ index: 0, commands: [] })
  if (meta.scene && meta.scene !== 'cover') {
    const label = /^label-(-?\d+)$/.exec(meta.scene)?.[1]
    if (label === undefined) throw Error('ExHIBIT scene label invalid: ' + meta.scene)
    const at = steps.findIndex((s) => s.commands.some((c) => c.op === 'label' && c.name === label))
    if (at < 0) throw Error('ExHIBIT scene label missing: ' + label)
    const prefix = steps
      .slice(0, at)
      .flatMap((s) => s.commands)
      .filter((c) => !['text', 'speaker', 'voice', 'voiceStop', 'wait', 'raw', 'goto', 'label'].includes(c.op))
    const selected = steps
      .slice(at)
      .map((s, i) => ({ ...s, index: i, commands: i ? s.commands : [...prefix, ...s.commands] }))
    return { steps: selected, stats }
  }
  return { steps, stats }
}
export const exhibitRldAdapter = {
  id: ADAPTER_ID,
  label: 'ExHIBIT RLD v3 / GYU',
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
