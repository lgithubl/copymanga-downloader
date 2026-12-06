// NEKOPACK/1 text/Squirrel-macro family. Native tables are data, never executed.
import { createOptionsReader } from './options-merge.mjs'
import { completeJsonSamples } from '../context-complete-json.mjs'
import { nativeExpression } from '../native-expression.mjs'
import { neko1Hash } from '../nekopack1.mjs'
import { neko1Priority } from '../nekopack1-containers.mjs'
import { scriptBuilder } from './jitaku-common.mjs'
export const ADAPTER_ID = 'nekopack::text'
export const DEFAULT_OPTIONS = {
  resDir: 'arc/res',
  stage: [1600, 900],
  maxInstructions: 300000,
  maxWait: 5,
  positionStep: 160,
  initialVariables: {},
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  hex = (n) => (n >>> 0).toString(16).padStart(8, '0')
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"nekopack1-text\/1"/.test(String(t))
export const contextDirs = (o) => [optionsOf(o).resDir]
export const contextTextFilter = () => (rel) => /native-catalog\.json$/i.test(rel)
const tableRows = (t) =>
  String(t || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/;.*$/, '').trim())
    .filter(Boolean)
    .map((l) => l.split(/\s+/))
const ini = (t) =>
  Object.fromEntries(
    String(t || '')
      .split(/\r?\n/)
      .filter((l) => l.includes('='))
      .map((l) => {
        const p = l.indexOf('=')
        return [l.slice(0, p).trim(), l.slice(p + 1).trim()]
      }),
  )
export function neko1Program(text) {
  const commands = [],
    labels = {}
  let paragraph = [],
    speaker = '',
    voice = '',
    start = 1
  const flush = () => {
    if (paragraph.length) {
      commands.push({ op: 'text', text: paragraph.join('\n'), speaker, voice, line: start })
      paragraph = []
      speaker = ''
      voice = ''
    }
  }
  const lines = String(text).split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim(),
      line = i + 1
    if (!s) {
      flush()
      continue
    }
    if (s.startsWith(';')) continue
    if (s.startsWith('#')) {
      flush()
      labels[s.slice(1).trim()] = commands.length
      continue
    }
    if (s.startsWith(':')) {
      flush()
      const a = s.split(':')
      speaker = a[1] || ''
      voice = a[2] || ''
      continue
    }
    if (s[0] === '.' || s[0] === '@') {
      flush()
      const match = /^([.@])\s*([^\s]*)(?:\s+(.*))?$/.exec(s),
        op = match?.[1] === '@' ? '@' : match?.[2],
        body = match?.[1] === '@' ? (match[2] + ' ' + (match[3] || '')).trim() : match?.[3] || ''
      if (op === 'select') {
        const choices = []
        while (i + 1 < lines.length && !/^\s*[.@#]/.test(lines[i + 1])) {
          const t = lines[++i].trim()
          if (t && !t.startsWith(';')) choices.push(t)
        }
        commands.push({ op, choices, line })
        continue
      }
      commands.push({ op, body, line })
      continue
    }
    if (!paragraph.length) start = line
    paragraph.push(s)
  }
  flush()
  return { commands, labels }
}
export async function prepare({ options, files = [], texts = {}, mediaDir, toResourcePath = String }) {
  const opts = optionsOf(options)
  if (mediaDir) texts = await completeJsonSamples({ texts, files, mediaDir }, (r) => /native-catalog\.json$/i.test(r))
  const catalogs = []
  for (const text of Object.values(texts))
    try {
      const d = JSON.parse(text)
      if (d.format === 'nekopack1-catalog/1') catalogs.push(d)
    } catch {}
  catalogs.sort((a, b) => neko1Priority(a.archive) - neko1Priority(b.archive) || a.archive.localeCompare(b.archive))
  const programs = new Map(),
    tables = {}
  let seed
  for (const c of catalogs) {
    seed = c.seed
    Object.assign(tables, c.tables)
    for (const p of c.programs) programs.set(p.source, p)
  }
  if (!catalogs.length) throw Error('NEKOPACK/1 context missing; run gal-layout')
  const resources = new Map(
      files.map((f) => {
        const rel = toResourcePath(f),
          suffix = String(rel)
            .toLowerCase()
            .match(/(?:^|\/)((?:image\/[^/]+(?:\/[^/]+)?|sound\/[^/]+|voice|system)\/[a-f0-9]{8}\.(?:png|ogg))$/)?.[1]
        return [suffix || String(rel).toLowerCase(), rel]
      }),
    ),
    asset = (dirs, name, { layers = [], trim = false, audio = false } = {}) => {
      if (!name) return ''
      for (const dir of dirs)
        for (const ext of audio ? ['.ogg', '.wav', '.mp3'] : ['.mng', '.png', '.jpg', '.bmp']) {
          const hash = hex(neko1Hash(seed, /\.[A-Za-z0-9]+$/.test(name) ? name : name + ext)),
            suffix = `${dir}/${hash}.${audio ? 'ogg' : 'png'}`.toLowerCase(),
            hit = resources.get(suffix)
          if (hit)
            return layers.length || trim
              ? hit.replace(
                  /\.png$/,
                  '.sel-' + Buffer.from(JSON.stringify({ layers: layers.map(String), trim })).toString('hex') + '.png',
                )
              : hit
        }
      return ''
    },
    roles = Object.fromEntries(tableRows(tables['voicemap.txt']).map((a) => [a[0], a[1]])),
    names = new Map(),
    special = [],
    groups = new Map()
  for (const p of programs.values())
    for (const m of p.text.matchAll(/^\s*\.(?:call|load)\s+([^\s#]+)/gm))
      names.set(hex(neko1Hash(seed, m[1] + '.txt')), m[1])
  const scripts = [...programs.values()].filter((p) =>
    neko1Program(p.text).commands.some((c) => c.op === 'text' && /[。！？「」]/u.test(c.text)),
  )
  for (const row of tableRows(tables['x_scene_list.txt'])) {
    if (row.length < 2) continue
    const [icon, entry] = row,
      [filename, label] = entry.split('#'),
      p = programs.get(hex(neko1Hash(seed, filename + '.txt')))
    if (!p) continue
    const role = Object.keys(roles).find((r) => icon.startsWith(r)) || 'other',
      title = roles[role] || '其他场景'
    if (!groups.has(role)) {
      const g = { id: 'role:' + role, title, children: [] }
      groups.set(role, g)
      special.push(g)
    }
    const thumb = asset(['system'], 'thumbnail', { layers: [icon], trim: true }),
      scene = label || '__replay__'
    groups.get(role).children.push({
      id: p.rel + '::' + scene,
      title: filename,
      script: p.rel + '::' + scene,
      ...(thumb ? { thumb } : {}),
    })
  }
  for (const g of special) {
    const thumbs = g.children
      .map((s) => s.thumb)
      .filter(Boolean)
      .slice(0, 6)
    if (thumbs.length) Object.assign(g, { thumb: thumbs[0], thumbs })
  }
  return {
    opts,
    programs,
    tables,
    roles,
    names,
    asset,
    seed,
    catalogTree: {
      children: [
        { id: 'special', title: '特殊场景', children: special },
        {
          id: 'story',
          title: '剧情',
          children: scripts.map((p) => ({
            id: p.rel,
            title: names.get(p.source) || /;[＝=]+([^＝=\r\n]+)/.exec(p.text)?.[1]?.trim() || p.source,
            script: p.rel,
          })),
        },
      ],
    },
  }
}
export const catalog = (ctx) => ctx?.catalogTree
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'nekopack1-text/1') throw Error('Not NEKOPACK/1 text')
  const o = ctx.opts || optionsOf(meta.options),
    b = scriptBuilder(d, ctx),
    compiled = new Map(),
    actors = new Map(),
    visuals = new Map(),
    stack = [],
    flags = { シーン回想: meta.scene ? 1 : 0, ...o.initialVariables },
    conditions = [],
    choiceStack = []
  let program = d,
    pc = 0,
    line = 0,
    count = 0,
    choiceSerial = 0,
    fade = 0.2,
    pan = { x: 0, y: 0, from: [0, 0], seconds: 0, key: 'initial' }
  const code = (p) => {
      if (!compiled.has(p.source)) compiled.set(p.source, neko1Program(p.text))
      return compiled.get(p.source)
    },
    raw = (name) => b.raw('neko1:' + program.source + ':' + name, line),
    find = (dirs, name, options) => {
      const src = ctx.asset(dirs, name, options)
      if (!src && name) b.missing(dirs.join('|') + ':' + name, line)
      return src
    },
    clear = (resetActors = false) => {
      b.emit({ op: 'overlayOff', prefix: 'neko1:' })
      b.emit({ op: 'bgoff' })
      if (resetActors) actors.clear()
      visuals.clear()
    },
    destination = (target, call = false) => {
      const [name, label] = target.split('#'),
        next = name ? ctx.programs.get(hex(neko1Hash(ctx.seed, name.replace(/\.txt$/i, '') + '.txt'))) : program
      if (!next) {
        raw('script-missing:' + target)
        return false
      }
      const nextPc = label ? code(next).labels[label] : 0
      if (nextPc === undefined) {
        raw('label-missing:' + target)
        return false
      }
      if (call) stack.push({ program, pc })
      program = next
      pc = nextPc
      return true
    },
    draw = (slot, name, { kind = 'cg', layers = [], x = 0, front = false, dir = 'image/visual', scale = 1 } = {}) => {
      const src = find([dir], name, { layers })
      if (!src) return
      const baseY = kind === 'stand' ? -o.stage[1] / 2 : o.stage[1] / 2
      visuals.set(slot, { x, y: baseY })
      b.emit({ op: 'fade', to: 'clear', seconds: 0 })
      b.emit({
        op: 'overlay',
        slot: 'neko1:' + slot,
        src,
        stage: o.stage,
        fit: 'none',
        x: x + pan.x,
        y: baseY + pan.y,
        ...(pan.seconds > 0
          ? {
              motion: {
                key: pan.key,
                from: [x + pan.from[0], baseY + pan.from[1]],
                to: [x + pan.x, baseY + pan.y],
                seconds: pan.seconds,
              },
            }
          : {}),
        anchor: kind === 'stand' ? [0.5, 0] : [0.5, 1],
        scaleX: scale,
        scaleY: scale,
        z: front ? 30 : kind === 'stand' ? 10 : 1,
        kind,
        cg: kind === 'cg',
        crossfade: true,
        fade,
      })
    }
  if (meta.scene) {
    const p =
      meta.scene === '__replay__' ? (code(program).labels['シーン回想開始'] ?? 0) : code(program).labels[meta.scene]
    if (p === undefined) throw Error('NEKOPACK/1 replay label absent: ' + meta.scene)
    pc = p
  }
  while (count++ < o.maxInstructions) {
    const c = code(program).commands[pc++]
    if (!c) {
      if (stack.length) {
        const ret = stack.pop()
        program = ret.program
        pc = ret.pc
        continue
      }
      break
    }
    line = c.line
    const a = String(c.body || '')
      .split(/\s+/)
      .filter(Boolean)
    if (c.op === 'text') {
      const voice = c.voice ? find(['voice'], c.voice, { audio: true }) : ''
      b.text(c.text, c.speaker, voice, line)
      continue
    }
    if (c.op === '@') {
      const [id, ...tokens] = a
      if (id === 'bg') {
        clear(true)
        const src = find(['image/back'], tokens[0])
        if (src) {
          visuals.set('BG', null)
          b.emit({ op: 'bg', src })
          b.emit({ op: 'fade', to: 'clear', seconds: 0 })
        }
        continue
      }
      if (id === 'fadd') {
        const key = String(tokens[0] || '').replace(/^\$/, '')
        flags[key] = (flags[key] || 0) + 1
        continue
      }
      if (id === 'bgm') {
        const src = find(['sound/bgm'], tokens[0], { audio: true })
        if (src) b.emit({ op: 'bgm', src })
        continue
      }
      if (ctx.roles[id]) {
        const slot = 'actor:' + id
        if (!tokens.length) {
          b.emit({ op: 'overlayOff', slot: 'neko1:' + slot })
          actors.delete(id)
          visuals.delete(slot)
          continue
        }
        const state = actors.get(id) || {
            pose: '',
            body: '',
            face: '',
            x: 0,
            front: false,
            dir: 'image/actor',
            scale: 1,
          },
          extras = []
        for (const token of tokens) {
          if (/^\d$/.test(token)) state.pose = token
          else if (/^c\d$/.test(token)) state.body = token
          else if (/^\d\d$/.test(token)) state.face = token
          else if (token === 'tere') extras.push(token)
          else {
            const action = ini(ctx.tables['list_act.txt'])[token] || token
            for (const act of action.split(/\s+/)) {
              if (act === 'center') state.x = 0
              else if (/^(left|right)[1-5]$/.test(act))
                state.x = (act.startsWith('left') ? -1 : 1) * Number(act.at(-1)) * o.positionStep
              else if (act === 'front') state.front = true
              else if (act === 'back') state.front = false
              else if (act.startsWith('/')) state.dir = 'image/actor' + (act === '/' ? '' : act)
              else if (act !== '_') raw('actor-action:' + act)
            }
          }
        }
        actors.set(id, state)
        if (!state.pose || !state.body || !state.face) {
          raw('incomplete-actor:' + id)
          continue
        }
        draw(slot, id + state.pose, { ...state, kind: 'stand', layers: [state.body, state.face, ...extras] })
        continue
      }
      if (id === 'pan') {
        const x = Number(tokens[0] || 0),
          y = Number(tokens[1] || 0),
          ms = Number(tokens[2] || 0)
        if (![x, y, ms].every(Number.isFinite)) {
          raw('invalid-pan')
          continue
        }
        pan = {
          x: -x || 0,
          y: -y || 0,
          from: [pan.x, pan.y],
          seconds: Math.max(0, Math.min(120, ms / 1000)),
          key: program.source + ':pan:' + line,
        }
        // Move original images inside the canvas. Translating the finished
        // viewport would discard the offscreen pixels needed by a tall CG.
        for (const [slot, origin] of visuals)
          if (origin)
            b.emit({
              op: 'overlayMove',
              slot: 'neko1:' + slot,
              key: pan.key,
              to: [origin.x + pan.x, origin.y + pan.y],
              seconds: pan.seconds,
            })
        if ((pan.x || pan.y) && visuals.has('BG')) raw('pan-background')
        continue
      }
      raw('@' + id)
      continue
    }
    if (c.op === 'img') {
      if (!a.length) {
        clear()
        continue
      }
      const explicit = /^\d+$/.test(a[0]),
        slot = explicit ? a.shift() : '0',
        name = a.shift()
      if (!name) {
        b.emit({ op: 'overlayOff', slot: 'neko1:' + slot })
        visuals.delete(slot)
        continue
      }
      const [base, ...layers] = name.replace(/^#/, '').split('&')
      // Primary scene images replace the displayed scene, but the Squirrel
      // actor macro definitions are cleared only by @bg or an explicit @role.
      if (slot === '0') clear()
      draw(slot, base, { layers })
      if (a.length) raw('image-action:' + a.join(' '))
      continue
    }
    if (['bgm', 'se', 'bgv', 'env'].includes(c.op)) {
      const stop = !a.length || a[0] === 'fade'
      if (stop) {
        b.emit({
          op: c.op === 'bgm' ? 'bgmStop' : c.op === 'se' ? 'seStop' : 'bgvoiceOff',
          ...(c.op === 'bgv' ? { prefix: 'neko1:bgv:' } : c.op === 'env' ? { slot: 'neko1:env' } : {}),
        })
        continue
      }
      const file = c.op === 'bgv' ? a[1] : a[0],
        src = find(['sound/' + c.op], file, { audio: true })
      if (src)
        b.emit(
          c.op === 'bgv'
            ? { op: 'bgvoice', slot: 'neko1:bgv:' + a[0], src, loop: true }
            : {
                op: c.op === 'env' ? 'bgvoice' : c.op,
                src,
                ...(c.op === 'env' ? { slot: 'neko1:env', loop: true } : {}),
              },
        )
      continue
    }
    if (c.op === 'wait') {
      b.emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, Number(a[0]) || 0)) })
      continue
    }
    if (c.op === 'fade') {
      fade = Math.max(0, Number(a[0]) || 0.2)
      b.emit({ op: 'fade', to: visuals.size ? 'clear' : 'black', seconds: Math.min(o.maxWait, fade) })
      continue
    }
    if (c.op === 'wipe') {
      b.emit({ op: 'fade', to: 'clear', seconds: Math.min(o.maxWait, Number(a[1]) || fade) })
      if (!['c', 'fade'].includes(a[0])) raw('wipe-mask:' + a[0])
      continue
    }
    if (c.op === 'call') {
      destination(a[0], true)
      continue
    }
    if (c.op === 'load') {
      b.stats.nativeReturn = a[0]
      break
    }
    if (c.op === 'goto') {
      const pos = a.indexOf('if')
      let yes = true
      if (pos >= 0)
        try {
          yes = Boolean(nativeExpression(a.slice(pos + 1).join(' '), flags, (n) => raw('variable:' + n)))
        } catch {
          raw('condition:' + c.body)
          break
        }
      if (yes && !destination(a[0])) break
      continue
    }
    if (c.op === 'return') {
      if (stack.length) {
        const r = stack.pop()
        program = r.program
        pc = r.pc
      } else break
      continue
    }
    if (c.op === 'select') {
      const variable = 'neko1:choice:' + program.source + ':' + choiceSerial++
      choiceStack.push({ variable, index: conditions.length })
      b.emit({
        op: 'choice',
        id: variable,
        var: variable,
        options: c.choices.map((text, i) => ({ value: i + 1, segments: [{ text }] })),
      })
      b.flush(line)
      continue
    }
    if (c.op === 'case') {
      const q = choiceStack.at(-1)
      if (!q) {
        raw('case-without-select')
        continue
      }
      conditions.splice(q.index)
      conditions.push({ var: q.variable, op: '==', value: Number(a[0]) })
      b.setWhen(conditions)
      continue
    }
    if (c.op === 'end') {
      const q = choiceStack.pop()
      if (q) conditions.splice(q.index)
      b.setWhen(conditions)
      continue
    }
    if (c.op === 'route') {
      flags.route = a.join(' ')
      continue
    }
    if (c.op === 'def') {
      if (a.length >= 2) flags[a[0]] = Number(a[1]) || 0
      continue
    }
    if (c.op === 'var') {
      for (const key of a.slice(1)) if (!(key in flags)) flags[key] = 0
      continue
    }
    if (['reset', 'title', 'ClearScene'].includes(c.op)) continue
    raw(c.op + ':' + a.join(' '))
  }
  if (count >= o.maxInstructions) raw('instruction-limit')
  return b.result()
}
export const nekopackTextAdapter = {
  id: ADAPTER_ID,
  label: 'NEKOPACK/1 文本／MNG（开发中）',
  sniff,
  prepare,
  parse,
  catalog,
  contextDirs,
  contextTextFilter,
  sceneInPath: true,
  sceneThumbs: true,
  contextWalkLimit: 800000,
}
