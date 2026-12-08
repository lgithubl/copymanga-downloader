import { createOptionsReader } from './options-merge.mjs'
import { utageExpression } from '../utage-expression.mjs'
export const ADAPTER_ID = 'catsystem::cstx',
  DEFAULT_OPTIONS = { dir: 'arc', maxCommands: 300000, stage: [1920, 1080] }
const optionsOf = createOptionsReader(DEFAULT_OPTIONS)
export const sniff = (text) => /^\s*\{\s*"format"\s*:\s*"catsystem-scene\/1"/.test(text),
  contextFiles = (o) => [(o?.dir || 'arc') + '/native.json'],
  contextDirs = () => [],
  contextTextFilter = () => () => false
export function prepare({ texts = {}, options }) {
  const o = optionsOf(options),
    d = JSON.parse(texts[contextFiles(o)[0]] || 'null')
  if (d?.format !== 'catsystem-context/1') throw Error('CatSystem context missing; run gal-layout')
  const byMedia = {}
  for (const [n, src] of Object.entries(d.media)) {
    const b = n.split('/').at(-1)
    if (byMedia[b] && byMedia[b] !== src) byMedia[b] = null
    else if (byMedia[b] !== null) byMedia[b] = src
  }
  const profileFiles = Object.fromEntries(
    Object.keys(d.profiles)
      .filter((n) => n.endsWith('.pfl'))
      .map((n) => [n.slice(0, -4), n]),
  )
  for (const row of d.profiles['m2view.cnf']?.profile || []) {
    const p = row.split(/\s+/)
    if (p.length > 1) profileFiles[p[0].toLowerCase()] = p[1].toLowerCase()
  }
  return {
    ...d,
    options: o,
    byMedia,
    profileFiles,
    byId: Object.fromEntries(d.scenes.map((s) => [s.id.toLowerCase(), s])),
  }
}
export function catalog(ctx) {
  const leaf = (s) => ({ id: s.id, script: s.script, title: s.title === s.id ? s.id : s.id + ' · ' + s.title }),
    special = ctx.scenes.filter((s) => s.special)
  return {
    title: 'CatSystem',
    children: [
      { id: 'special', title: '特殊场景', children: special.map(leaf) },
      { id: 'story', title: '剧情', children: ctx.scenes.filter((s) => !s.special && !s.internal).map(leaf) },
    ],
  }
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'catsystem-scene/1') throw Error('CatSystem scene format')
  const steps = [],
    stats = { messages: 0, voices: 0, raw: {}, unresolved: {}, warnings: [] },
    stage = ctx.stage || ctx.options.stage,
    planes = new Map(),
    models = new Map(),
    strings = {},
    regs = {},
    rows = [...d.rows, ...(d.sub || [])],
    labels = new Map(),
    stack = []
  rows.forEach((r, i) => {
    const m = /^#([^\s=]+)(?:\s|$)/.exec(r.text)
    if (m) labels.set(m[1].toLowerCase(), i)
  })
  let commands = [],
    speaker = '',
    paragraph = [],
    pendingVoice = '',
    at = {},
    pc = 0,
    executed = 0,
    ended = false
  const emit = (c) => commands.push(c),
    raw = (cmd, detail = '') => {
      stats.raw[cmd] = (stats.raw[cmd] || 0) + 1
      emit({
        op: 'raw',
        cmd: (ctx.native ? 'catsystem2:' : 'catsystem:') + cmd,
        args: { script: at.source || d.source, offset: at.offset, step: steps.length, detail },
      })
    },
    clear = (map, slot, op) => {
      if (slot === undefined) {
        for (const id of map.keys()) emit({ op: op === 'stand' ? 'standOff' : 'overlayOff', slot: 'cat:' + id })
        map.clear()
      } else {
        map.delete(String(slot))
        emit({ op: op === 'stand' ? 'standOff' : 'overlayOff', slot: 'cat:' + slot })
      }
    }
  const expr = (s, current = 0) => {
    if (ctx.native && /#\d+/.test(String(s))) { raw('uninitialized-register', String(s)); return current }
    try {
      return Number(
        utageExpression(
          String(s ?? 0)
            .replace(/@/g, String(current))
            .replace(/#(\d+)/g, (_, n) => String(regs[n] || 0))
            .replace(/\$([\da-f]+)/gi, (_, n) => String(parseInt(n, 16)))
            .replace(/(\d+(?:\.\d+)?)%/g, '($1/100)'),
        ),
      )
    } catch (e) {
      raw('expression', String(s))
      return 0
    }
  }
  const resolve = (name, exts) => {
    const n = String(name || '').toLowerCase()
    let hits = []
    for (const ext of exts) {
      const key = n + (n.endsWith(ext) ? '' : ext),
        direct = ctx.media[key] || ctx.byMedia[key]
      if (direct) return direct
    }
    hits = [...new Set(hits)]
    if (hits.length === 1) return hits[0]
    if (n) {
      stats.unresolved[n] = (stats.unresolved[n] || 0) + 1
      raw('resource', n + (hits.length ? ' (ambiguous)' : ''))
    }
    return ''
  }
  const flush = () => {
    if (!paragraph.length) return
    if (pendingVoice) {
      emit({ op: 'voice', src: pendingVoice })
      stats.voices++
      pendingVoice = ''
    }
    emit({ op: 'speaker', segments: [{ text: speaker }] })
    emit({ op: 'text', segments: [{ text: paragraph.join('\n') }] })
    steps.push({ index: steps.length, sourceLine: at.offset, commands })
    commands = []
    paragraph = []
    speaker = ''
    stats.messages++
  }
  const draw = (p) => {
    if ((!p.src && !p.color) || p.alpha === 0) return emit({ op: 'overlayOff', slot: 'cat:' + p.id })
    emit({
      op: 'overlay',
      slot: 'cat:' + p.id,
      src: p.src,
      ...(p.color ? { color: p.color } : {}),
      stage,
      fit: 'none',
      ...(ctx.native ? { anchor: [0, 0], rect: [0, 0, ...stage] } : {}),
      under: p.z < 10000,
      x: p.x - stage[0] / (ctx.native ? 1 : 2) + (p.ix || 0) * p.sx,
      y: p.y - stage[1] / (ctx.native ? 1 : 2) + (p.iy || 0) * p.sy,
      scaleX: p.sx,
      scaleY: p.sy,
      rotation: p.rot,
      alpha: p.alpha,
      z: p.z,
      kind: p.cg ? 'cg' : 'bg',
    })
  }
  const model = (m) => {
    if (!m.profile) return
    const profileFile = ctx.profileFiles[m.profile] || m.profile + '.pfl',
      profile = ctx.profiles[profileFile]
    if (!profile) {
      raw('profile', m.profile)
      return
    }
    const char = profile.charaname?.map((s) => s.split(/\s+/)).find((p) => p[0] === m.pattern),
      mot = profile.motname?.map((s) => s.split(/\s+/)).find((p) => p[0] === m.pattern)
    if (!char || !mot) {
      raw('profile-pattern', m.profile + ',' + m.pattern)
      return
    }
    const diff = ctx.profiles[ctx.native ? mot[3].toLowerCase() : mot[3]],
      inc = ctx.profiles[diff?.include?.[0]?.toLowerCase()],
      variables = {}
    for (const section of [inc, diff]) {
      let active = false
      for (const line of section?.pattern || []) {
        const match = /^%(\d+)\s+(\S+)/.exec(line)
        if (match) {
          active = m.expressions[+match[1] - 1] === match[2]
          continue
        }
        if (active) {
          const [k, v] = line.split(/\s+/)
          if (!k.startsWith('&')) variables[k] = expr(v)
        }
      }
    }
    const pos = (diff?.position?.[0] || '0 0').split(/\s+/).map(Number),
      src = resolve(char[2], ['.psz'])
    if (!src) return
    stats.emote ||= { referenced: 0, resolved: 0 }
    stats.emote.referenced++
    stats.emote.resolved++
    emit({
      op: 'stand',
      slot: 'cat:' + m.id,
      stage,
      parts: [
        {
          emote: {
            slot: 'cat:' + m.id,
            src,
            main: '',
            variables,
            opacity: m.alpha,
            native: { x: m.x, y: m.y, origin: pos, scale: m.sx, rotation: m.rot, stage },
          },
          src: '',
        },
      ],
    })
  }
  const defaults = (id, kind) => ({
    id: String(id),
    kind,
    x: stage[0] / 2,
    y: stage[1] / 2,
    sx: 1,
    sy: 1,
    alpha: 1,
    z: Number(id),
    rot: 0,
  })
  const modify = (obj, action, p, isModel = false) => {
    const old = { ...obj }
    if (action === 'pos') {
      obj.x = p.length ? expr(p[0], old.x) : isModel ? ctx.modelDefaults?.[obj.id]?.[0] || 0 : stage[0] / 2
      obj.y = p.length > 1 ? expr(p[1], old.y) : isModel ? ctx.modelDefaults?.[obj.id]?.[1] || 0 : stage[1] / 2
    } else if (action === 'scale') {
      obj.sx = p.length ? expr(p[0], old.sx) : 1
      obj.sy = p.length > 1 ? expr(p[1], old.sy) : obj.sx
    } else if (action === 'rot') obj.rot = expr(p[2] ?? 0)
    else if (action === 'blend') obj.alpha = expr(p[0] ?? 255) / 255
    else if (action === 'disp') obj.alpha = expr(p[0] ?? 1) ? 1 : 0
    else if (action === 'pri') obj.z = expr(p[0])
    else if (action === 'm2rot') obj.rot = expr(p.at(-1))
    else if (action === 'm2fade') obj.alpha = expr(p.at(-1)) / 255
    else if (action === 'm2scale') {
      obj.sx = expr(p[1], old.sx)
      obj.sy = expr(p[2] ?? p[1], old.sy)
    } else if (action === 'fade') obj.alpha = expr(p.at(-1)) / 255
    else if (/^(?:m2)?(?:a?move[123]?|[axy]?scale)$/.test(action)) {
      if (action.includes('scale')) obj.sx = obj.sy = expr(p.at(-1), old.sx)
      else if (ctx.native) {
        obj.x = p.length > 1 ? expr(p[1], old.x) : old.x
        obj.y = p.length > 2 ? expr(p[2], old.y) : old.y
      } else {
        obj.x = expr(p.at(-2), old.x)
        obj.y = expr(p.at(-1), old.y)
      }
    } else if (!['mode', 'stop', 'shift', 'blur'].includes(action)) {
      raw((isModel ? 'mpl:' : 'pl:') + action)
      return
    }
    if (isModel) model(obj)
    else draw(obj)
  }
  const property = new Set([
    'pos',
    'scale',
    'rot',
    'blend',
    'disp',
    'pri',
    'fade',
    'mode',
    'stop',
    'shift',
    'move',
    'amove',
    'amove1',
    'amove2',
    'amove3',
    'm2amove1',
    'm2amove2',
    'm2amove3',
    'm2scale',
    'm2move',
    'm2fade',
    'm2rot',
    'blur',
  ])
  if (ctx.native) for (const name of ['quake', 'arc', 'attr_def', 'm2att', 'm2dyna', 'setatt']) property.add(name)
  if (meta.scene) {
    const label = labels.get(String(meta.scene).toLowerCase())
    if (label === undefined) throw Error('CatSystem entry label absent: ' + meta.scene)
    pc = label + 1
  }
  let block = []
  while (pc < rows.length && !ended && executed++ < ctx.options.maxCommands) {
    at = rows[pc++]
    if (ctx.native && at.choiceBoundary) {
      flush()
      if (commands.length) { steps.push({ index: steps.length, commands }); commands = [] }
      continue
    }
    // Native CatScene records are explicitly typed; never infer speaker/body from punctuation.
    if (ctx.native && at.type !== undefined && at.type !== 48) {
      if (at.type === 2) flush()
      else if (at.type === 33) speaker = at.text
      else if (at.type === 32) paragraph.push(at.text.replace(/\\n/g, '\n').replace(/\[([^\]/]+)\/[^\]]+\]/g, '$1').replace(/\\@/g, ''))
      else raw('record-type', String(at.type))
      continue
    }
    let source = at.text,
      s = source.replace(/\/\/.*$/, '').trim()
    if (!s) continue
    if (s === '@cat-page') {
      flush()
      continue
    }
    if (s.startsWith('#') && !/^#\d+\s*[+\-*/]?=/.test(s)) {
      if (stack.length) {
        pc = stack.pop()
        continue
      }
      if (at === rows[d.rows.length]) break
      emit({ op: 'label', name: s.slice(1).split(/\s/)[0] })
      continue
    }
    let m = /^if\s*\((.*?)\)\s*(.*)$/.exec(s)
    if (m) {
      if (!m[2]) {
        block.push(!!expr(m[1]))
        continue
      }
      if (block.includes(false) || !expr(m[1])) continue
      s = m[2]
    } else if (s === 'endif') {
      block.pop()
      continue
    } else if (s === 'else') {
      if (block.length) block[block.length - 1] = !block.at(-1)
      continue
    } else if (block.includes(false)) continue
    s = s.replace(/\$str(\d+)/gi, (_, n) => strings[n] || '')
    if ((m = /^#(\d+)\s*([+\-*/]?)=\s*(.*)$/.exec(s))) {
      const value = expr(m[3])
      regs[m[1]] = m[2] ? expr((regs[m[1]] || 0) + m[2] + value) : value
      continue
    }
    const p = s.split(/\s+/),
      op = p.shift().toLowerCase()
    if (op === 'str') {
      strings[p.shift()] = p.join(' ')
      continue
    }
    if (op === 'strcmp') {
      regs[p[0]] = p[1] === p[2] ? 0 : 1
      continue
    }
    if (op === 'call') {
      const dest = labels.get(p[0]?.toLowerCase())
      if (dest !== undefined && stack.length < 32) {
        stack.push(pc)
        pc = dest + 1
      } else raw('call', p[0])
      continue
    }
    if (op === 'ret' || op === 'return') {
      if (stack.length) pc = stack.pop()
      else ended = true
      continue
    }
    if (op === 'next') {
      const label = p[0]?.toLowerCase()
      if (/^rc_end\d+$/.test(label)) {
        ended = true
        continue
      }
      const dest = labels.get(label)
      if (dest !== undefined) pc = dest + 1
      else {
        const scene = ctx.byId[label]
        if (scene) emit({ op: 'goto', script: scene.script })
        else raw('next', label)
        ended = true
      }
      continue
    }
    if (ctx.native && op === 'movie') {
      if (!p.length || ['stop', 'end', 'off'].includes(p[0])) emit({ op: 'movieOff' })
      else { const src = resolve(p[0], ['.mpg', '.wmv', '.avi', '.mp4']); if (src) emit({ op: 'movie', src, loop: false, stage }) }
      continue
    }
    if (op === 'pcm' || op === 'voice') {
      if (ctx.native && /^\d+$/.test(p[0]) && p.length > 1) p.shift()
      if (!p.length || ['0', 'stop', 'off'].includes(p[0]) || (ctx.native && p[0] === 'end')) {
        pendingVoice = ''
        emit({ op: 'voiceStop' })
      } else pendingVoice = resolve(p[0], ['.ogg', '.wav'])
      continue
    }
    if (op === 'bgm' || /^se\d*$/.test(op)) {
      if (/^(?:\d+|\[[\d,]+\])$/.test(p[0])) p.shift()
      if (!p.length) {
        emit(ctx.native && op !== 'bgm' ? { op: 'seStop' } : { op: op === 'bgm' ? 'bgm' : 'se', src: '' })
        continue
      }
      if (!['vol', 'fade', 'stop', 'end', 'loop', 'pause', 'resume'].includes(p[0])) {
        const src = resolve(p[0], ['.ogg', '.wav'])
        if (src) emit({ op: op === 'bgm' ? 'bgm' : 'se', src })
      } else if (['stop', 'end'].includes(p[0])) emit(ctx.native && op !== 'bgm' ? { op: 'seStop' } : { op: op === 'bgm' ? 'bgm' : 'se', src: '' })
      continue
    }
    if (['bg', 'cg', 'fg', 'eg', 'pl', 'mpl'].includes(op)) {
      const map = op === 'mpl' ? models : planes,
        global = property.has(p[0]),
        array = /^\[([\d,]+)\]$/.exec(p[0] || '')
      if (global || array) {
        const action = global ? p.shift() : p[1],
          args = global ? p : p.slice(2),
          ids = array
            ? array[1].split(',')
            : [...map.keys()].filter((id) => ['pl', 'mpl'].includes(op) || map.get(id).kind === op)
        for (const id of ids) {
          const object = map.get(String(id))
          if (!action) clear(map, id, op === 'mpl' ? 'stand' : 'overlay')
          else if (object) modify(object, action, args, op === 'mpl')
        }
        continue
      }
      if (p.length === 1 && ['tone', 'delay'].includes(p[0])) continue
    }
    if (['bg', 'cg', 'fg', 'eg'].includes(op)) {
      if (!p.length) {
        for (const [id, g] of planes) if (g.kind === op) clear(planes, id, 'overlay')
        continue
      }
      if (!/^\d+$/.test(p[0])) {
        if (!['shift', 'stop'].includes(p[0])) raw(op, s)
        continue
      }
      const id = p.shift(),
        g = planes.get(id) || defaults(id, op)
      planes.set(id, g)
      if (property.has(p[0])) {
        const action = p.shift()
        if (action === 'pos') {
          g.ix = p.length ? expr(p[0], g.ix || 0) : 0
          g.iy = p.length > 1 ? expr(p[1], g.iy || 0) : 0
          draw(g)
        } else modify(g, action, p)
        continue
      }
      const name = p.shift()
      if (!name) {
        clear(planes, id, 'overlay')
        continue
      }
      g.kind = op
      g.cg = /^(?:ev|h(?!ome))/i.test(name) || (ctx.native && /^e_/i.test(name))
      if (ctx.native && /^\$[\da-f]{8}$/i.test(name)) {
        g.color = '#' + name.slice(3)
        g.src = ''
        g.alpha = parseInt(name.slice(1, 3), 16) / 255
        draw(g)
        continue
      }
      if (ctx.native) {
        if (p.length >= 2 && p.slice(0, 2).every(v => /^[-+@\d().*/%]+$/.test(v))) { g.ix = expr(p[0], g.ix || 0); g.iy = expr(p[1], g.iy || 0) }
        delete g.color
        const recipe = name.toLowerCase().split(',').map((v, i) => v === '@' ? g.recipe?.[i] || '0' : v || '0')
        if (recipe.length > 1 && recipe.slice(1).every(v => v === '0')) { g.src = ''; g.recipe = recipe; draw(g); continue }
        g.src = ctx.imageRecipe(recipe)
        g.recipe = recipe
        if (!g.src) { stats.unresolved[name] = (stats.unresolved[name] || 0) + 1; raw('resource', name) }
        draw(g)
        continue
      }
      const parts = name.toLowerCase().split(',')
      if (parts.length > 1) {
        g.recipe = parts.slice(1).map((v, i) => (v === '@' ? g.recipe?.[i] || '0' : v))
        const base = resolve(parts[0] + g.recipe[0], ['.atx'])
        g.src = base ? base.replace(/\.png$/, ',' + g.recipe.join(',') + '.png') : ''
      } else g.src = resolve(name, ['.atx'])
      planes.set(id, g)
      draw(g)
      continue
    }
    if (op === 'mpl') {
      if (!p.length) {
        clear(models, undefined, 'stand')
        continue
      }
      const id = p.shift()
      if (!/^\d+$/.test(id)) {
        if (id !== 'stop') raw('mpl', s)
        continue
      }
      let obj = models.get(id)
      if (!p.length) {
        clear(models, id, 'stand')
        continue
      }
      if (property.has(p[0])) {
        if (!obj && ctx.native) { obj = defaults(id, 'mpl'); obj.x = ctx.modelDefaults?.[id]?.[0] || 0; obj.y = ctx.modelDefaults?.[id]?.[1] || 0; models.set(id, obj) }
        if (obj) modify(obj, p.shift(), p, true)
        continue
      }
      const args = (ctx.native ? p[0] : p.join('')).split(',')
      if (args.length < 2 || !ctx.profileFiles[args[0].toLowerCase()]) {
        raw('mpl:' + p[0], s)
        continue
      }
      obj = {
        ...defaults(id, 'mpl'),
        x: ctx.modelDefaults?.[id]?.[0] || 0,
        y: ctx.modelDefaults?.[id]?.[1] || 0,
        ...(obj || {}),
        profile: args[0].toLowerCase(),
        pattern: args[1],
        expressions: args.slice(2),
      }
      if (ctx.native) { if (p.length > 1) obj.x = expr(p[1], obj.x); if (p.length > 2) obj.y = expr(p[2], obj.y) }
      models.set(id, obj)
      model(obj)
      continue
    }
    if (op === 'pl') {
      if (!p.length) {
        clear(planes, undefined, 'overlay')
        continue
      }
      const id = p.shift()
      if (id.startsWith('[')) {
        for (const n of id.replace(/[\[\]]/g, '').split(',')) clear(planes, n, 'overlay')
        continue
      }
      if (!/^\d+$/.test(id)) {
        if (id !== 'stop') raw('pl', s)
        continue
      }
      let g = planes.get(id)
      if (/^\$[\da-f]{8}$/i.test(p[0])) {
        g = { ...defaults(id, 'color'), color: '#' + p[0].slice(3) }
        planes.set(id, g)
        draw(g)
        continue
      }
      if (!p.length) {
        clear(planes, id, 'overlay')
        continue
      }
      if (!g) {
        g = defaults(id, 'pl')
        planes.set(id, g)
      }
      modify(g, p.shift(), p)
      continue
    }
    if (['getfbit', 'setfbit'].includes(op)) {
      const mask = 2 ** expr(p[2])
      if (op === 'getfbit') regs[p[0]] = Math.floor((regs[p[1]] || 0) / mask) % 2
      else regs[p[0]] = (regs[p[0]] || 0) | (expr(p[2]) ? mask : 0)
      continue
    }
    if (op === 'end_of_kaisou') continue
    if (['exit', 'end', 'endkcs'].includes(op)) {
      flush()
      ended = true
      continue
    }
    if (['fw', 'fmpl', 'cam', 'particle', 'particle2', 'particle3'].includes(op)) {
      if (p.length && !['stop', '0', 'tone'].includes(p[0]) && !(op === 'cam' && /^\d+$/.test(p[0]) && p.length <= 2))
        raw(op, s)
      continue
    }
    if (
      [
        'wait',
        'rdraw',
        'rwipe',
        'draw',
        'rw',
        'novel',
        'view',
        'frameon',
        'frameoff',
        'mesdraw',
        'forcemesdel',
        'keyskip',
        'skipstop',
        'jumpstop',
        'initialize_header',
        'autoface',
        'drawdef',
        'wipedef',
        'fesds',
        'tonetbl',
        'thumbnail',
        'cgflag',
        'str_name',
        'strvar',
        'getatt',
        'emoinfo_getinfo',
        'rs',
        'epl',
      ].includes(op)
    ) {
      continue
    }
    if (s === '\\k') {
      flush()
      continue
    }
    if (s === '\\n') {
      paragraph.push('')
      continue
    }
    if (/^\[[^\]]+[:/][^\]]+\]/.test(s) || /[^\x00-\x7f]/u.test(s[0]) || /^[「『（…]/u.test(s) || /^\\[nr]/.test(s)) {
      const cleaned = s
        .replace(/\[([^\]:]+):[^\]]+\]/g, '$1')
        .replace(/\[([^\]/]+)\/[^\]]+\]/g, '$1')
        .replace(/\\@/g, '')
        .replace(/\\n/g, '\n')
        .replace(/\\[a-z](?:\[[^\]]*\])?/gi, '')
      if (!/^\s/.test(source) && !/[「『（。！？…]/u.test(s)) {
        speaker = cleaned
      } else paragraph.push(cleaned)
      if (s.includes('\\@')) flush()
      continue
    }
    raw(op, s)
  }
  if (executed >= ctx.options.maxCommands) raw('execution-limit', String(ctx.options.maxCommands))
  flush()
  if (commands.length) steps.push({ index: steps.length, commands })
  return { steps, stats }
}
export const catsystemCstxAdapter = {
  id: ADAPTER_ID,
  label: 'CatSystem CSTX / ATX / E-mote',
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
