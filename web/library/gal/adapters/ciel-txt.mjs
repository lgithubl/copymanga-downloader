// Ciel/RPM data-only scene interpreter. Source: actual native TXT/CSV/ANI.
// Coordinates are top-left native pixels; ANI timing uses configurable 60 Hz.
// Shake/weather/colour filters remain explicit raw diagnostics, not approximations.
import { createOptionsReader } from './options-merge.mjs'
import { prepareContext, contextFiles, contextDirs, contextTextFilter, scriptBuilder } from './jitaku-common.mjs'
import { cielProgram } from '../ciel-script.mjs'
import { nativeExpression } from '../native-expression.mjs'
export const ADAPTER_ID = 'ciel::txt'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  stage: [1024, 768],
  encoding: 'shift_jis',
  indexKeys: ['FaultSA', 'while'],
  sharedResources: {},
  maxCommands: 150000,
  maxBranches: 128,
  animationFps: 60,
  maxWait: 3,
  initialVariables: {},
  animation: true,
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  programs = new WeakMap()
export { contextFiles, contextDirs, contextTextFilter }
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'ciel')
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"ciel-scene\/1"/.test(String(t))
export function catalog(ctx) {
  const nodes = (rows, profile) =>
    rows
      .filter((s) => s.profile === profile.id)
      .map((s) => ({ id: s.id, title: s.title, script: s.script, ...(s.thumbnail ? { thumb: s.thumbnail } : {}) }))
  const children = []
  for (const [id, title, key] of [
    ['special', '特殊场景', 'special'],
    ['animation', '动态 CG', 'movies'],
    ['cinematics', '片头 / 片尾', 'cinematics'],
    ['girls', 'GirlsSide', 'girls'],
    ['story', '剧情', 'scenes'],
  ]) {
    const groups = ctx.profiles
      .map((p) => {
        const children = nodes(ctx[key] || [], p)
        const thumbs = [...new Set(children.map((c) => c.thumb).filter(Boolean))].slice(0, 6)
        return { id: id + ':' + p.id, title: p.title, children, thumb: thumbs[0] || '', thumbs }
      })
      .filter((g) => g.children.length)
    if (groups.length) children.push({ id, title, children: groups })
  }
  return { children }
}
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'ciel-scene/1') throw Error('Ciel scene format')
  const o = optionsOf(ctx.opts),
    b = scriptBuilder(d, ctx),
    stage = o.stage,
    vars = { g_scene_mode: d.replay ? 1 : 0, g_anime_skip: 0, ...o.initialVariables },
    drawn = new Map(),
    sounds = new Map(),
    loops = new Map(),
    choices = [],
    forks = [],
    selections = meta._choices || []
  let cache = programs.get(ctx)
  if (!cache) {
    cache = new Map()
    programs.set(ctx, cache)
  }
  const program = (name) => {
    if (!ctx.sources[name]) throw Error('Ciel source absent: ' + name)
    if (!cache.has(name)) cache.set(name, cielProgram(ctx.sources[name], name))
    return cache.get(name)
  }
  let source = d.source,
    profile = d.profile,
    p = program(source),
    pc = d.label ? p.labels[d.label.toLowerCase()] : 0,
    line = 0,
    body = '',
    speaker = '',
    voice = '',
    count = 0,
    depth = 0,
    cut = 0,
    next = '',
    halt = false
  if (pc === undefined) throw Error('Ciel entry label absent: ' + d.label)
  const raw = (name) => b.raw('ciel:' + source + ':' + name, line),
    value = (s) => {
      try {
        return nativeExpression(
          String(s)
            .replace(/,\s*&\s*,/g, '&&')
            .replace(/,\s*\|\s*,/g, '||'),
          vars,
        )
      } catch {
        raw('expression:' + s)
        return 0
      }
    },
    find = (name, kind = 'image') => {
      const key = String(name || '')
          .replaceAll('\\', '/')
          .toLowerCase(),
        table = kind === 'movie' ? ctx.videos : ctx.media,
        src = table?.[profile + '/' + key]
      if (!src && key) b.missing(profile + '/' + key, line)
      return src || ''
    },
    flush = () => {
      if (body.trim()) b.text(body.trim(), speaker, voice, line)
      else b.flush(line)
      body = ''
      speaker = ''
      voice = ''
    },
    off = (slot) => {
      for (const key of [...drawn.keys()])
        if (key === String(slot) || key.startsWith(slot + ':')) {
          b.emit({ op: 'overlayOff', slot: 'ciel:' + key })
          drawn.delete(key)
        }
    },
    clear = () => {
      for (const key of [...drawn.keys()]) off(key)
    },
    emit = (key) => {
      const s = drawn.get(String(key))
      if (!s) return
      const parent = s.parent !== undefined ? drawn.get(String(s.parent)) : null,
        x = s.x * (parent?.scale ?? 1) + (parent?.x || 0),
        y = s.y * (parent?.scale ?? 1) + (parent?.y || 0)
      b.emit({
        op: 'overlay',
        slot: 'ciel:' + key,
        src: s.src,
        stage,
        fit: 'none',
        anchor: [0, 0],
        x: x - stage[0] / 2,
        y: y - stage[1] / 2,
        z: s.z,
        alpha: s.alpha * (parent?.alpha ?? 1),
        scaleX: s.scale * (parent?.scale ?? 1),
        scaleY: s.scale * (parent?.scale ?? 1),
        kind: s.cg ? 'cg' : 'character',
        cg: s.cg,
        fade: 0.2,
        crossfade: true,
        ...(s.crop ? { crop: s.crop } : {}),
        ...(s.animation ? { animation: s.animation } : {}),
      })
      b.stats.images++
    },
    place = (slot, name, x = 0, y = 0, parent) => {
      const src = find(name)
      if (!src) return
      const id = parent === undefined ? String(slot) : parent + ':' + slot,
        info = ctx.imageInfo?.[src] || {},
        cg = /^(?:fa_|fs_)?(?:cg|ed)/i.test(name)
      if (parent === undefined) off(slot)
      drawn.set(id, {
        src,
        x,
        y,
        z: parent === undefined ? Number(slot) : Number(parent) + 0.01,
        parent,
        alpha: 1,
        scale: 1,
        cg,
        ...(info.crop ? { crop: info.crop } : {}),
      })
      emit(id)
    },
    destination = (file, label) => {
      const name = file ? profile + '/' + file.toLowerCase() : source,
        pr = program(name),
        at = label ? pr.labels[label.toLowerCase()] : 0
      if (at === undefined) throw Error('Ciel jump label absent: ' + name + '::' + label)
      source = name
      p = pr
      pc = at
    }
  const conditions = []
  try {
    while (pc < p.rows.length && !halt) {
      if (++count > o.maxCommands) throw Error('Ciel instruction budget')
      const r = p.rows[pc++]
      line = r.line
      const a = r.args,
        n = a.map((x) => Number(x))
      if (r.recovered) raw('source-repair:' + r.recovered)
      switch (r.op) {
        case 'label':
          b.emit({ op: 'label', name: a[0] })
          break
        case 'text': {
          let text = a[0],
            m = /^【([^】]+)】\s*/.exec(text)
          if (m) {
            speaker = m[1] === 'ト書き' ? '' : m[1]
            text = text.slice(m[0].length)
          }
          if (text) body += (body ? '\n' : '') + text
          break
        }
        case 'winrubi':
          body += a[0] || ''
          break
        case 'kw':
          flush()
          if (b.stats.messages >= Number(o.maxMessages || Infinity)) halt = true
          break
        case 'winclear':
          flush()
          break
        case 'mov':
          vars[a[0]] = value(a[1])
          break
        case 'add':
          vars[a[0]] = (vars[a[0]] || 0) + Number(value(a[1]))
          break
        case 'if': {
          const external = /\.txt$/i.test(a[0])
          if (value(a.slice(external ? 2 : 1).join(','))) destination(external ? a[0] : '', a[external ? 1 : 0])
          break
        }
        case 'jump':
        case 'jumpr': {
          const external = a.length > 1 && /\.txt$/i.test(a[0])
          if (external && source !== profile + '/' + a[0].toLowerCase() && b.stats.messages && !d.replay) {
            next = a[0]
            raw('next-script:' + next)
            halt = true
          } else destination(external ? a[0] : '', external ? a[1] : a[0])
          break
        }
        case 'return':
        case 'titlereturn':
          halt = true
          break
        case 'chrinit':
        case 'chrinti':
          for (const key of [...drawn.keys()]) if (Number(key.split(':')[0]) >= 3) off(key)
          break
        case 'imageinit':
          if (a.length) off(a[0])
          else clear()
          break
        case 'imageload':
          place(a[0], a[1])
          break
        case 'imageparts':
          if (/^OFF$/i.test(a[1])) off(a[0] + ':part')
          else place('part', a[1], n[2] || 0, n[3] || 0, a[0])
          break
        case 'imagepos': {
          const s = drawn.get(a[0])
          if (s) {
            s.x = n[1] || 0
            s.y = n[2] || 0
            emit(a[0])
            for (const [k, v] of drawn) if (v.parent === a[0]) emit(k)
          }
          break
        }
        case 'imageloadeye': {
          if (/^OFF$/i.test(a[1])) {
            off(a[0] + ':eye')
            break
          }
          const animation = ctx.animations?.[profile + '/' + a[1].toLowerCase()],
            parent = a[0],
            src = find(animation?.texture || a[1].replace(/\.ani$/i, '.bmp'))
          if (src && animation?.frames?.length) {
            const key = parent + ':eye'
            drawn.set(key, {
              src,
              parent,
              x: n[2] || 0,
              y: n[3] || 0,
              z: Number(parent) + 0.02,
              alpha: 1,
              scale: 1,
              cg: false,
              crop: animation.frames[0].placement.crop,
              ...(o.animation
                ? { animation: { key: src, loop: true, frames: animation.frames.map((f) => ({ ...f, src })) } }
                : {}),
            })
            emit(key)
          } else raw('eye:' + a[1])
          break
        }
        case 'imagefade': {
          const s = drawn.get(a[0])
          if (s) {
            s.alpha = /^ON$/i.test(a[2]) ? 1 : 0
            emit(a[0])
            for (const [k, v] of drawn) if (v.parent === a[0]) emit(k)
          }
          break
        }
        case 'imagemove': {
          const s = drawn.get(a[0])
          if (s) {
            s.x = n[2] || 0
            s.y = n[3] || 0
            for (const [key, item] of drawn) {
              if (key !== a[0] && item.parent !== a[0]) continue
              const parent = item.parent !== undefined ? drawn.get(item.parent) : null
              b.emit({
                op: 'overlayMove',
                slot: 'ciel:' + key,
                key: source + ':' + line + ':' + count + ':' + key,
                to: [
                  item.x * (parent?.scale ?? 1) + (parent?.x || 0) - stage[0] / 2,
                  item.y * (parent?.scale ?? 1) + (parent?.y || 0) - stage[1] / 2,
                ],
                seconds: Math.min(o.maxWait, (n[1] || 0) / o.animationFps),
              })
            }
          }
          break
        }
        case 'imagerate': {
          const s = drawn.get(a[0])
          if (s) {
            s.scale = (n[1] || 100) / 100
            emit(a[0])
            for (const [k, v] of drawn) if (v.parent === a[0]) emit(k)
          }
          break
        }
        case 'imagemovieload': {
          if (!o.animation && a[2]) {
            b.emit({ op: 'movieOff' })
            clear()
            place('0', a[2])
            break
          }
          const src = find(a[0], 'movie')
          if (src) {
            clear()
            b.emit({ op: 'movie', srcs: [src], loop: /^LOOP$/i.test(a[1] || '') })
            if (!/^LOOP$/i.test(a[1] || '')) b.flush(line)
          }
          break
        }
        case 'imagemoviestop':
          b.emit({ op: 'movieOff' })
          break
        case 'voice':
          if (/^OFF$/i.test(a.at(-1))) {
            voice = ''
            b.emit({ op: 'voiceStop' })
          } else voice = find(a.at(-1), 'audio')
          break
        case 'bgm': {
          const name = a.at(-1)
          if (/^OFF$/i.test(name)) {
            b.emit({ op: 'bgmStop' })
            break
          }
          const src = find(name, 'audio')
          if (src) b.emit({ op: 'bgm', src, loop: true })
          break
        }
        case 'se': {
          const src = find(a.at(-1), 'audio')
          if (src) b.emit({ op: 'se', src })
          break
        }
        case 'soundload':
          sounds.set(a[0], { src: find(a[1], 'audio'), kind: ctx.audioKinds?.[profile + '/' + a[1].toLowerCase()] })
          break
        case 'soundloop':
          loops.set(a[0], /^ON$/i.test(a[1]))
          break
        case 'soundrun': {
          const s = sounds.get(a[0])
          if (!s?.src) break
          if (/^PLAY$/i.test(a[1])) {
            if (s.kind === 'voice') voice = s.src
            else b.emit({ op: s.kind === 'bgm' ? 'bgm' : 'se', src: s.src, loop: loops.get(a[0]) || false })
          } else if (s.kind === 'voice') b.emit({ op: 'voiceStop' })
          else if (s.kind === 'bgm') b.emit({ op: 'bgmStop' })
          break
        }
        case 'soundfade':
          if (/^OUT$/i.test(a[1])) b.emit({ op: 'bgmStop', fade: Math.min(o.maxWait, (n[2] || 0) / 1000) })
          else raw(r.op)
          break
        case 'tw':
          b.emit({ op: 'wait', seconds: Math.min(o.maxWait, Math.max(0, (n[0] || 0) / 1000)) })
          b.flush(line)
          break
        case 'sltmaskadd':
          choices.push({ value: a[0], file: '', label: a[1], text: a[1] })
          break
        case 'sltadd':
          choices.push({
            value: a[0],
            file: a.length >= 4 ? a[1] : '',
            label: a.length >= 4 ? a[2] : a[1],
            text: a.length >= 4 ? a[3] : a[2],
          })
          break
        case 'sltdel':
        case 'sltmaskdel':
          choices.length = 0
          break
        case 'sltrun':
        case 'sltmaskrun': {
          if (!choices.length) {
            raw('empty-choice')
            break
          }
          const items = choices.splice(0),
            choiceId = 'ciel:' + d.id + ':' + depth,
            selected = Math.min(items.length - 1, Math.max(0, selections[depth] ?? 0)),
            level = depth++
          if (items.length > 1) {
            b.emit({
              op: 'choice',
              id: choiceId,
              var: choiceId,
              options: items.map((v, i) => ({ value: i, segments: [{ text: v.text }] })),
            })
            b.flush(line)
          }
          if (level === meta._cutDepth) cut = b.steps.length
          if (items.length > 1) {
            if (selections[level] === undefined)
              for (let i = 1; i < items.length; i++)
                forks.push({ path: [...Array.from({ length: level }, (_, n) => selections[n] ?? 0), i], depth: level })
            conditions.push({ var: choiceId, op: '==', value: selected })
            b.setWhen(conditions)
          }
          destination(items[selected].file, items[selected].label)
          break
        }
        case 'update':
        case 'upadate':
        case 'winframe':
        case 'wincurrent':
        case 'winpos':
        case 'winmsghome':
        case 'windeffontcolor':
        case 'windeffontsize':
        case 'systemicon':
        case 'sceneset':
        case '/winfontsize':
        case '/winfontcolor':
          break
        default:
          raw(r.op + ':' + a.join(','))
      }
    }
  } catch (error) {
    raw('halt:' + error.message)
    b.stats.incomplete = true
    b.stats.warnings.push(source + ':' + line + ': ' + error.message)
  }
  flush()
  const result = b.result()
  result.stats.native = { source, executed: count, nextScript: next }
  if (meta._internal) {
    result.steps = result.steps.slice(cut)
    result._forks = forks
    return result
  }
  const pending = [...forks],
    seen = new Set()
  let branches = 0
  while (pending.length) {
    const fork = pending.shift(),
      key = fork.path.join(',')
    if (seen.has(key)) continue
    seen.add(key)
    if (++branches > o.maxBranches || fork.path.length > 12) {
      b.stats.incomplete = true
      b.stats.warnings.push('Ciel branch expansion budget')
      break
    }
    const branch = parse(text, ctx, { _choices: fork.path, _cutDepth: fork.depth, _internal: true })
    result.steps.push(...branch.steps)
    pending.push(...branch._forks)
    for (const [k, v] of Object.entries(branch.stats.raw)) b.stats.raw[k] = (b.stats.raw[k] || 0) + v
    for (const [k, v] of Object.entries(branch.stats.unresolved))
      b.stats.unresolved[k] = (b.stats.unresolved[k] || 0) + v
    if (branch.stats.incomplete) b.stats.incomplete = true
  }
  result.steps.forEach((s, i) => (s.index = i))
  return result
}
export const cielTxtAdapter = {
  id: ADAPTER_ID,
  DEFAULT_OPTIONS,
  label: 'Ciel / RPM',
  sniff,
  prepare,
  parse,
  catalog,
  contextFiles,
  contextDirs,
  contextTextFilter,
  sceneInPath: true,
}
