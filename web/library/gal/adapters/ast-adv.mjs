import path from 'node:path'
import { createOptionsReader } from './options-merge.mjs'
import {
  prepareContext,
  contextFiles,
  contextDirs,
  contextTextFilter,
  catalog as nativeCatalog,
  scriptBuilder,
} from './jitaku-common.mjs'
import { nativeExpression, nativeAssignment, nativeSetCommand, nativeTest } from '../native-expression.mjs'
export const ADAPTER_ID = 'ast::adv'
export const DEFAULT_OPTIONS = {
  dir: 'arc',
  stage: [800, 600],
  maxCommands: 300000,
  frameRate: 60,
  initialVariables: { 本編: 0 },
}
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  variableNames = new WeakMap()
export { contextFiles, contextDirs, contextTextFilter }
export function catalog(ctx) {
  const tree = nativeCatalog(ctx)
  for (const group of tree.children.find((n) => n.id === 'special')?.children || []) {
    const thumbs = [...new Set(group.children.map((n) => n.thumb).filter(Boolean))].slice(0, 6)
    if (thumbs.length) Object.assign(group, { thumb: thumbs[0], thumbs })
  }
  return tree
}
export const sniff = (text) => /^\s*\{\s*"format"\s*:\s*"ast-adv\/1"/.test(String(text))
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'ast')
export function astTokens(source) {
  source = source.replace(/^[\t ]*;[^\r\n]*/gm, (s) => ' '.repeat(s.length))
  const out = []
  let at = 0,
    line = 1
  const re = /<(?:[^"'<>]|"[^"]*"|'[^']*')*>/g
  let m
  const push = (raw, tag = false) => {
    const row = { raw, line, offset: at }
    if (tag) {
      const n = /^<\s*([A-Z_]+)/.exec(raw)
      row.op = n?.[1] || 'UNKNOWN'
      row.args = {}
      for (const a of raw.matchAll(/([A-Z_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
        row.args[a[1]] = a[2] ?? a[3] ?? a[4]
    } else row.op = 'TEXT'
    out.push(row)
    line += (raw.match(/\n/g) || []).length
    at += raw.length
  }
  while ((m = re.exec(source))) {
    if (m.index > at) push(source.slice(at, m.index))
    push(m[0], true)
  }
  if (at < source.length) push(source.slice(at))
  return out
}
const normalize = (n) => path.posix.normalize(String(n).replaceAll('\\', '/'))
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'ast-adv/1') throw Error('AST scene format')
  const b = scriptBuilder(d, ctx),
    o = optionsOf(ctx.opts),
    stage = ctx.stage || o.stage,
    vars = { ...o.initialVariables, ...ctx.initialVariables },
    drawn = new Map(),
    sources = ctx.sources || {}
  let speaker = '',
    paragraph = [],
    voice = '',
    conditions = [],
    executed = 0,
    choiceSerial = 0
  const flush = (line = 0) => {
      if (paragraph.length) {
        b.text(paragraph.join('\n'), speaker, voice, line)
        paragraph = []
        voice = ''
      }
    },
    when = () => b.setWhen(conditions)
  const expr = (s, row) => {
    try {
      return nativeExpression(s, vars)
    } catch {
      b.raw('ast:expression:' + s, row.line)
      return 0
    }
  }
  const resolve = (src, script, exts = []) => {
    const name = normalize(src),
      rel = normalize(path.posix.join(path.posix.dirname(script), name))
    return b.find(rel, exts) || b.find(name, exts) || b.find(name.replace(/^(?:\.\.\/)+/, ''), exts)
  }
  const sourceOf = (src, script) => {
    const name = normalize(src).toLowerCase(),
      rel = normalize(path.posix.join(path.posix.dirname(script), name))
    return Object.hasOwn(sources, rel) ? rel : Object.hasOwn(sources, name) ? name : null
  }
  let names = variableNames.get(sources)
  if (!names) {
    names = new Set()
    for (const source of Object.values(sources))
      for (const row of astTokens(source)) {
        const command = row.op === 'EXP' ? nativeSetCommand(row.args.EXP) : null,
          test = row.op === 'IF' ? nativeTest(row.args.COND) : null
        for (const key of [command?.var, command?.valueVar, test?.var, test?.valueVar].filter(Boolean)) names.add(key)
      }
    variableNames.set(sources, names)
  }
  for (const key of names) if (!Object.hasOwn(vars, key)) vars[key] = 0
  const initialized = new Set(Object.keys(vars))
  for (const [varName, value] of Object.entries(vars)) b.emit({ op: 'set', var: varName, value })
  function run(source, script, startLabel = '', endLimit = null, depth = 0) {
    if (depth > 32) throw Error('AST script recursion limit: ' + script)
    const rows = astTokens(source),
      labels = new Map(rows.flatMap((r, i) => (r.op === 'LABEL' ? [[r.args.LABEL, i]] : [])))
    let pc = startLabel ? (labels.get(startLabel) ?? -1) + 1 : 0
    d.source = script
    if (startLabel && !labels.has(startLabel)) {
      b.raw('ast:label-missing:' + script + '::' + startLabel, 0)
      return
    }
    const boundary = (at) => {
      let nesting = 1
      for (let i = at + 1; i < rows.length; i++) {
        if (['IF', 'SELECT'].includes(rows[i].op)) nesting++
        if (rows[i].op === 'END' && !--nesting) return i
      }
      throw Error('AST block not closed: ' + script + ' @' + rows[at].line)
    }
    const range = (begin, end) => {
      let cursor = begin
      while (cursor < end) {
        d.source = script
        const row = rows[cursor++],
          a = row.args || {},
          op = row.op
        if (++executed > o.maxCommands) throw Error('AST command limit: ' + script)
        when()
        if (op === 'TEXT') {
          const value = row.raw
            .split(/\r?\n/)
            .filter((s) => !/^\s*;/.test(s))
            .join('\n')
            .trim()
          if (value) paragraph.push(value)
          continue
        }
        if (paragraph.length && !['FONT', 'END'].includes(op)) flush(row.line)
        if (op === 'WINDOW') {
          flush(row.line)
          if (a.NAME !== undefined) speaker = a.NAME
          else speaker = ''
          b.emit({ op: 'ui', visible: !/^FALSE|OFF|0$/i.test(a.VISIBLE || '') })
          continue
        }
        if (op === 'IF') {
          const finish = boundary(cursor - 1)
          const test = nativeTest(a.COND)
          if (test) {
            for (const key of [test.var, test.valueVar].filter(Boolean))
              if (!initialized.has(key)) {
                b.emit({ op: 'set', var: key, value: 0 })
                initialized.add(key)
              }
            const saved = conditions
            conditions = [...conditions, test]
            when()
            range(cursor, finish)
            flush(row.line)
            conditions = saved
            when()
          } else if (expr(a.COND, row)) range(cursor, finish)
          cursor = finish + 1
          continue
        }
        if (op === 'SELECT') {
          flush(row.line)
          const branches = []
          let at = cursor - 1
          while (at < end && rows[at].op === 'SELECT') {
            const finish = boundary(at)
            branches.push({ row: rows[at], begin: at + 1, end: finish })
            let next = finish + 1
            while (next < end && rows[next].op === 'TEXT' && !rows[next].raw.trim()) next++
            at = next
          }
          const key = 'ast:choice:' + script + ':' + choiceSerial++
          b.emit({
            op: 'choice',
            id: key,
            var: key,
            options: branches.map((r, i) => ({ value: i, segments: [{ text: r.row.args.TEXT || String(i + 1) }] })),
          })
          b.stats.choices = (b.stats.choices || 0) + 1
          b.flush(row.line)
          const old = conditions,
            oldDrawn = new Map(drawn),
            oldVars = { ...vars },
            oldSpeaker = speaker
          for (let i = 0; i < branches.length; i++) {
            drawn.clear()
            for (const [k, v] of oldDrawn) drawn.set(k, v)
            for (const key of Object.keys(vars)) delete vars[key]
            Object.assign(vars, oldVars)
            speaker = oldSpeaker
            conditions = [...old, { var: key, op: '==', value: i }]
            when()
            range(branches[i].begin, branches[i].end)
            flush(branches[i].row.line)
          }
          conditions = old
          when()
          cursor = at
          continue
        }
        if (op === 'END') return
        if (op === 'LABEL') {
          flush(row.line)
          b.emit({ op: 'label', name: a.LABEL })
          continue
        }
        if (op === 'EXP') {
          try {
            const command = nativeSetCommand(a.EXP)
            if (command) {
              b.emit(command)
              initialized.add(command.var)
            } else b.raw('ast:assignment:' + a.EXP, row.line)
            nativeAssignment(a.EXP, vars)
          } catch {
            b.raw('ast:assignment:' + a.EXP, row.line)
          }
          continue
        }
        if (op === 'SCRIPT') {
          flush(row.line)
          const target = sourceOf(a.SRC || '', script)
          if (target) run(sources[target], target, a.LABEL || '', null, depth + 1)
          else b.missing('script:' + a.SRC, row.line)
          continue
        }
        if (op === 'JUMP') {
          flush(row.line)
          if (a.SRC) {
            const target = sourceOf(a.SRC, script),
              scene = ctx.scenes.find((s) => s.id === target)
            if (scene)
              b.emit({ op: 'goto', script: scene.script + (a.LABEL ? '::' + a.LABEL : ''), preservePresentation: true })
            else b.missing('script:' + a.SRC, row.line)
            return
          }
          if (conditions.length) {
            const target = labels.get(a.LABEL)
            if (target === undefined) b.raw('ast:jump-label:' + a.LABEL, row.line)
            else if (target < cursor) b.raw('ast:backward-branch:' + a.LABEL, row.line)
            return
          }
          const target = labels.get(a.LABEL)
          if (target === undefined) b.raw('ast:jump-label:' + a.LABEL, row.line)
          else cursor = target + 1
          continue
        }
        if (op === 'EXIT') {
          flush(row.line)
          return
        }
        if (op === 'SOUND') {
          const channel = Number(a.CHANNEL || 1),
            kind = channel === 3 ? 'voice' : channel === 1 ? 'bgm' : 'se',
            src = a.SRC ? resolve(a.SRC, script) : ''
          if (a.SRC && !src) b.missing(a.SRC, row.line)
          if (kind === 'voice') {
            voice = src
            continue
          }
          if (src)
            b.emit({
              op: kind,
              src,
              loop: a.LOOP === 'ON',
              ...(a.VOLUME !== undefined ? { volume: Number(a.VOLUME) / 100 } : {}),
            })
          else if (!a.SRC) b.emit({ op: kind === 'bgm' ? 'bgmStop' : 'seStop' })
          continue
        }
        if (op === 'IMG') {
          const slot = 'ast:' + String(a.PLACE || 'BG'),
            old = drawn.get(slot) || {},
            src = a.SRC ? resolve(a.SRC, script) : ''
          if (!a.SRC) {
            drawn.delete(slot)
            b.emit({ op: 'overlayOff', slot })
            continue
          }
          if (!src) {
            b.missing(a.SRC, row.line)
            continue
          }
          const file = normalize(a.SRC).toLowerCase(),
            cg = /(?:^|\/)(ev|飛ばしcg)\//.test(file),
            x = a.X === undefined ? (old.x === undefined ? 0 : old.x + stage[0] / 2) : Number(a.X),
            y = a.Y === undefined ? (old.y === undefined ? 0 : old.y + stage[1] / 2) : Number(a.Y),
            spec = {
              op: 'overlay',
              slot,
              src,
              stage,
              fit: 'none',
              anchor: [0, 0],
              x: x - stage[0] / 2,
              y: y - stage[1] / 2,
              scaleX: a.ZOOM === undefined ? (old.scaleX ?? 1) : Number(a.ZOOM) / 100,
              scaleY: a.ZOOM === undefined ? (old.scaleY ?? 1) : Number(a.ZOOM) / 100,
              z:
                a.PRIORITY === undefined
                  ? a.PLACE
                    ? 100 + Number(String(a.PLACE).match(/\d+/)?.[0] || 0)
                    : 0
                  : Number(a.PRIORITY),
              cg,
              kind: cg ? 'still' : a.PLACE ? 'character' : 'background',
              fade: Math.min(3, Number(a.TIME || 0) / o.frameRate),
              crossfade: true,
              flipX: /ON|TRUE|1/i.test(a.FLIP_X || ''),
            }
          const animationId = sourceOf(a.SRC, script)
          if (ctx.animations?.[animationId]) spec.animation = ctx.animations[animationId]
          drawn.set(slot, spec)
          b.emit(spec)
          b.stats.images++
          continue
        }
        if (op === 'SCROLL') {
          const slot = 'ast:' + String(a.PLACE || 'BG'),
            old = drawn.get(slot)
          if (old) {
            const spec = { ...old, x: old.x + Number(a.OFFSETX || 0), y: old.y + Number(a.OFFSETY || 0) }
            drawn.set(slot, spec)
            b.emit({
              ...spec,
              motion: {
                key: script + ':' + row.offset,
                from: [old.x, old.y],
                to: [spec.x, spec.y],
                seconds: Number(a.TIME || 0) / o.frameRate,
              },
            })
          }
          continue
        }
        if (op === 'SCREEN') {
          const seconds = Math.min(5, Number(a.TIME || 0) / o.frameRate)
          if (a.EFFECT === 'FADE') b.emit({ op: 'fade', to: a.DIR === 'OUT' ? 'black' : 'clear', seconds })
          else if (a.EFFECT === 'NONE') {
          } else if (a.EFFECT === 'FLASH') b.emit({ op: 'flash', color: a.COLOR ? '#' + a.COLOR : '#fff', seconds })
          else if (a.EFFECT?.startsWith('VIBRATION')) b.emit({ op: 'shake', x: 3, y: 3, seconds })
          else b.raw('ast:screen:' + a.EFFECT, row.line)
          continue
        }
        if (op === 'WAIT') {
          b.emit({ op: 'wait', seconds: Math.min(5, Number(a.TIME || 0) / o.frameRate) })
          continue
        }
        if (op === 'KEYWAIT') {
          flush(row.line)
          continue
        }
        if (op === 'MOVIE') {
          const src = resolve(a.SRC || '', script, ['mp4'])
          if (src) {
            b.emit({ op: 'movie', srcs: [src], loop: false, fade: 0.25 })
            b.stats.videos = (b.stats.videos || 0) + 1
          } else b.missing(a.SRC, row.line)
          continue
        }
        if (['FONT', 'DEMO'].includes(op)) continue
        b.raw('ast:' + op, row.line)
      }
    }
    range(pc, endLimit ?? rows.length)
    flush(rows.at(-1)?.line || 0)
  }
  run(d.text, d.id, meta.scene || '')
  return b.result()
}
export const astAdvAdapter = {
  id: ADAPTER_ID,
  label: 'AST / ARC2 ADV',
  DEFAULT_OPTIONS,
  sniff,
  parse,
  contextFiles,
  contextDirs,
  contextTextFilter,
  prepare,
  catalog,
}
