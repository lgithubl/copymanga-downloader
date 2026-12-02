import { nekoMotion } from '../nekosdk-animation.mjs'
import { nativeVoiceCommands } from '../native-vn-scene.mjs'
import { completeJsonSamples } from '../context-complete-json.mjs'
import { createOptionsReader } from './options-merge.mjs'
import { createIndexResolver } from '../resolve.mjs'
export const ADAPTER_ID = 'nekosdk::advscript2'
export const DEFAULT_OPTIONS = {
  resDir: 'arc/res',
  scriptDir: 'arc/script',
  stage: [1920, 1080],
  fps: 60,
  maxNodes: 100000,
  maxWait: 5,
  imageExts: ['png', 'bmp'],
  audioExts: ['ogg', 'wav'],
  entryNode: 1,
  replay: true,
}
const opts = createOptionsReader(DEFAULT_OPTIONS)
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"nekosdk-advscript2\/1"/.test(String(t))
export const contextDirs = (o) => [opts(o).resDir, opts(o).scriptDir]
export async function prepare({ options, files = [], texts = {}, toResourcePath = String, resourceResolve, mediaDir }) {
  if (mediaDir) texts = await completeJsonSamples({ texts, files, mediaDir }, (r) => /native-catalog\.json$/i.test(r))
  let metadata = null
  for (const text of Object.values(texts)) {
    try {
      const d = JSON.parse(text)
      if (d.format === 'nekosdk-catalog/1') metadata = d
    } catch {}
  }
  const scripts = files.filter((r) => /\.neko$/i.test(r)),
    groups = new Map(),
    special = []
  const scriptFor = (name) =>
    scripts
      .filter((p) => p.split('/').at(-1) === name + '.neko')
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0]
  for (const s of metadata?.scenes || []) {
    const f = metadata.flows.find((f) => f.name === s.flow),
      rel = f && scriptFor(f.calls[0])
    if (!rel) continue
    const node = { id: rel, title: s.group + ' · ' + s.episode, script: rel }
    if (!groups.has(s.group)) groups.set(s.group, [])
    groups.get(s.group).push(node)
    if (s.special) special.push({ ...node, id: 'special:' + rel })
  }
  return {
    catalogTree: metadata
      ? {
          warnings: metadata.warnings || [],
          children: [
            {
              id: 'all',
              title: '全部脚本',
              children: scripts.map((rel) => ({
                id: rel,
                title: rel
                  .split('/')
                  .at(-1)
                  .replace(/\.neko$/i, ''),
                script: rel,
              })),
            },
            { id: 'special', title: '特殊场景', children: special },
            ...[...groups].map(([title, children], i) => ({ id: 'character-' + i, title, children })),
          ],
        }
      : null,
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
  if (d.format !== 'nekosdk-advscript2/1' || !Array.isArray(d.nodes)) throw Error('Not a NekoSDK scene')
  const o = ctx.opts || opts(meta.options),
    stats = { messages: 0, raw: {}, unresolved: {}, warnings: [] },
    steps = [],
    byId = new Map(d.nodes.map((n) => [n.id, n])),
    visits = new Map()
  let pending = [],
    pc = o.entryNode,
    slot = 0
  const sprites = new Map()
  const emit = (c) => pending.push(c),
    finish = () => {
      if (pending.length) {
        steps.push({ index: steps.length, commands: nativeVoiceCommands(pending, 'neko:line:', steps.length) })
        pending = []
      }
    },
    raw = (n, cmd) => {
      stats.raw[cmd] = (stats.raw[cmd] || 0) + 1
      emit({ op: 'raw', cmd: 'nekosdk:' + cmd, args: `${d.name} node ${n.id} @${n.at} opcode ${n.op}` })
      if (stats.warnings.length < 200)
        stats.warnings.push({ script: d.name, node: n.id, offset: n.at, opcode: n.op, step: steps.length })
    }
  const find = (name, exts) => {
    name = String(name || '').replace(/\\/g, '/')
    if (!name) return ''
    for (const n of [name, ...exts.map((e) => name.replace(/\.[^/.]+$/, '') + '.' + e)]) {
      const hit = ctx.resolver?.resolve(n) || ctx.resolver?.resolveByName(n)
      if (hit) return hit
    }
    if (!ctx.hasIndex) return name
    stats.unresolved[name] = (stats.unresolved[name] || 0) + 1
    return ''
  }
  for (let run = 0; pc && run < o.maxNodes; run++) {
    const n = byId.get(pc)
    if (!n) {
      if (pc !== -1) raw({ id: pc, at: -1, op: -1 }, 'missing-node')
      break
    }
    const v = (visits.get(pc) || 0) + 1
    visits.set(pc, v)
    if (v > 1) {
      raw(n, 'loop-or-branch-requires-state')
      break
    }
    const s = n.strings,
      u = n.fields
    pc = n.next
    switch (n.op) {
      case 0:
      case 1:
        break // native labels / editor comments, never dialogue
      case 2:
        emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, u[4] / 1000)) })
        break
      case 4:
        emit({ op: 'ui', visible: false })
        break
      case 5: {
        emit({ op: 'ui', visible: true })
        emit({ op: 'speaker', segments: s[1] ? [{ text: s[1] }] : [] })
        if (s[3]) {
          const src = find(s[3], o.audioExts)
          if (src) emit({ op: 'voice', src })
        }
        emit({ op: 'text', segments: [{ text: s[2] }] })
        stats.messages++
        finish()
        break
      }
      case 15:
      case 23: {
        const src = find(s[1], o.imageExts)
        if (!src) {
          raw(n, 'image-missing')
          break
        }
        const key = u[7] || 0,
          kind = /(?:^|[/\\])cg[/\\]/i.test(s[1]) ? 'cg' : /(?:^|[/\\])bg[/\\]/i.test(s[1]) ? 'bg' : 'stand'
        const old = sprites.get(key)
        if (n.op === 23 && !old) {
          raw(n, 'difference-before-load')
          break
        }
        const spec =
          n.op === 23
            ? { ...old, src }
            : {
                op: 'overlay',
                slot: 'neko:image:' + key,
                src,
                kind,
                cg: kind === 'cg',
                stage: o.stage,
                fit: 'none',
                x: u[5] || 0,
                y: u[6] || 0,
                z: key,
              }
        sprites.set(key, spec)
        emit(spec)
        break
      }
      case 17:
        emit({ op: 'overlayOff', slot: 'neko:image:' + u[4] })
        sprites.delete(u[4])
        break
      case 22:
        emit({ op: 'overlayOff', prefix: 'neko:image:' })
        sprites.clear()
        break
      case 18:
      case 25: {
        const key = u[7],
          old = sprites.get(key)
        if (!old) {
          raw(n, 'transform-before-load')
          break
        }
        const spec = { ...old }
        spec.motion = null
        if (u[20]) {
          spec.x = u[5]
          spec.y = u[6]
        }
        if (u[21]) {
          spec.scaleX = u[8] / 1000
          spec.scaleY = u[9] / 1000
        }
        if (u[23]) spec.alpha = u[19] / 256
        // Native CTransChangeSpriteInfo scales the selected angle by100;
        // CTalkCgImage converts centi-units to radians with pi/512 (1024 units/turn).
        // The rotation center is separate from the scaling center. Preserve an
        // explicit diagnostic for custom pivots until both can be represented.
        const rotate = !!u[22] && !!u[17] && !!u[18]
        if (rotate) spec.rotation = (u[14] * 360) / 1024
        else if (u[22]) raw(n, 'transform-rotation-custom-center')
        if (n.op === 25) {
          const seconds = u[29] / (Number(o.fps) || 60)
          if (seconds > 0 && seconds <= 120) {
            spec.motion = {
              key: 'neko:ex:' + d.name + ':' + n.id + ':' + steps.length,
              from: [Number(old.x) || 0, Number(old.y) || 0],
              to: [Number(spec.x) || 0, Number(spec.y) || 0],
              seconds,
              ...(u[21] ? { fromScale: [old.scaleX ?? 1, old.scaleY ?? 1], toScale: [spec.scaleX, spec.scaleY] } : {}),
              ...(u[23] ? { fromAlpha: old.alpha ?? 1, toAlpha: spec.alpha } : {}),
              ...(rotate ? { fromRotation: old.rotation ?? 0, toRotation: spec.rotation } : {}),
            }
          } else if (u[29]) raw(n, 'transform-ex-duration')
        }
        sprites.set(key, spec)
        emit(spec)
        break
      }
      case 20: {
        const old = sprites.get(u[4])
        if (old) {
          const spec = { ...old, cycle: null }
          sprites.set(u[4], spec)
          emit(spec)
        }
        break
      }
      case 26: {
        const old = sprites.get(u[4])
        if (old?.motion) {
          // Keep a diagnosable terminal pose until native mid-frame freeze is
          // supported, rather than continuing an explicitly cancelled pan.
          const spec = { ...old, motion: null }
          sprites.set(u[4], spec)
          emit(spec)
          raw(n, 'transform-ex-cancel-terminal-pose')
        }
        break
      }
      case 9:
        break // commit already accumulated native layer updates at next text
      case 3:
        emit({ op: 'ui', visible: true })
        break
      case 30: {
        const src = find(s[1], o.audioExts)
        if (src) emit({ op: 'bgm', src })
        else if (!s[1]) emit({ op: 'bgmStop' })
        break
      }
      case 31:
      case 32:
        emit({ op: 'bgmStop', fade: Math.min(o.maxWait, u[5] / 1000) })
        break
      case 35:
      case 41: {
        const src = find(s[1], o.audioExts)
        if (src) {
          if (n.op === 35 || u[8] > 0)
            emit({
              op: 'bgvoice',
              slot: 'neko:' + (n.op === 41 ? 'voice:' : 'se:') + u[4],
              src,
              loop: u[8] > 0,
              volume: Math.max(0, Math.min(1, u[5] / 100)),
              kind: n.op === 41 ? 'voice' : 'se',
            })
          else emit({ op: 'voice', src })
        }
        break
      }
      case 36:
      case 42:
        emit({ op: 'bgvoiceOff', slot: 'neko:' + (n.op === 42 ? 'voice:' : 'se:') + u[4] })
        break
      case 37:
      case 43:
        emit({ op: 'bgvoiceOff', prefix: 'neko:' + (n.op === 43 ? 'voice:' : 'se:') })
        break
      case 40:
        emit({ op: 'bgmStop' })
        emit({ op: 'bgvoiceOff', prefix: 'neko:' })
        break
      case 60:
        pc = o.replay ? n.fields[36] : n.fields[37]
        break
      case 156:
      case 157:
        raw(n, 'balloon-clear')
        break
      case 19: {
        const old = sprites.get(u[4])
        if (!old) {
          raw(n, 'motion-before-load')
          break
        }
        try {
          const motion = nekoMotion(s[1], old, {
            key: 'neko:' + d.name + ':' + n.id + ':' + steps.length,
            loop: !!u[5],
          })
          if (motion.cycle) {
            const spec = { ...old, cycle: motion.cycle }
            sprites.set(u[4], spec)
            emit(spec)
            stats.animations = (stats.animations || 0) + 1
          }
          for (const kind of motion.unsupported) raw(n, 'motion-property:' + kind)
        } catch (error) {
          raw(n, 'motion:' + error.message)
        }
        break
      }
      case 53:
      case 140:
        raw(n, 'presentation-' + n.op)
        break
      default:
        raw(n, 'opcode-' + n.op)
    }
  }
  finish()
  if (!stats.messages) throw Error(`NekoSDK ${d.name}: no reachable dialogue; unsupported nodes are recorded`)
  return { steps, stats, ...(d.next ? { next: { script: d.next } } : {}) }
}
export const nekosdkAdapter = {
  id: ADAPTER_ID,
  label: 'NekoSDK ADVScript2（开发中）',
  sniff,
  parse,
  prepare,
  contextDirs,
  contextTextFilter,
  catalog,
  sceneThumbs: true,
  contextWalkLimit: 800000,
}
