import path from 'node:path'
import { createOptionsReader } from './options-merge.mjs'
import {
  prepareContext,
  contextFiles,
  contextDirs,
  contextTextFilter,
  catalog,
  scriptBuilder,
} from './jitaku-common.mjs'
import { nativeExpression, nativeAssignment } from '../native-expression.mjs'
export const ADAPTER_ID = 'qlie::scene'
export const DEFAULT_OPTIONS = { dir: 'arc', stage: [1280, 720], maxCommands: 300000, maxWait: 5, initialVariables: {} }
const optionsOf = createOptionsReader(DEFAULT_OPTIONS),
  suffixIndexes = new WeakMap()
export { contextFiles, contextDirs, contextTextFilter, catalog }
export const sniff = (t) => /^\s*\{\s*"format"\s*:\s*"qlie-scene\/1"/.test(String(t))
export const prepare = (args) => prepareContext(args, DEFAULT_OPTIONS, 'qlie')
export function parse(text, ctx, meta = {}) {
  const d = JSON.parse(text)
  if (d.format !== 'qlie-scene/1') throw Error('QLIE scene format')
  const b = scriptBuilder(d, ctx),
    o = optionsOf(ctx.opts),
    stage = ctx.stage || o.stage,
    drawn = new Map(),
    hidden = new Set(),
    prefix = new Map(),
    fileParts = new Map(),
    macros = new Map(),
    vars = { ...o.initialVariables },
    sources = ctx.sources || {},
    media = ctx.media || {}
  let suffixIndex = suffixIndexes.get(media)
  if (!suffixIndex) {
    suffixIndex = new Map()
    for (const [k, value] of Object.entries(media)) {
      const pieces = k.split('/')
      for (let n = 0; n < pieces.length; n++) {
        const suffix = pieces.slice(n).join('/'),
          old = suffixIndex.get(suffix)
        suffixIndex.set(suffix, old === undefined || old === value ? value : null)
      }
    }
    suffixIndexes.set(media, suffixIndex)
  }
  const legacyCharacters = new Map()
  let legacyId = '',
    legacyFade = 0.3
  let speaker = '',
    voice = '',
    count = 0,
    wait = 0,
    stopped = false,
    conditions = [],
    choiceSerial = 0
  const clean = (s) =>
    s
      .replace(/\[(?:r|ruby),([^,\]]+),[^\]]*\]/gi, '$1')
      .replace(/\[(?:spd|wait|pc|size|color|font|speed|shake|style)(?:,[^\]]*)?\]/gi, '')
      .replace(/\[n\]/gi, '\n')
  const number = (value, fallback = 0) => {
    const n = typeof value === 'string' && /^\$[0-9a-f]+$/i.test(value) ? parseInt(value.slice(1), 16) : Number(value)
    return Number.isFinite(n) ? n : fallback
  }
  const lookup = (name, type = 'image') => {
    name = String(name || '')
      .replaceAll('\\', '/')
      .toLowerCase()
    const dirs =
      type === 'voice'
        ? ['voice', 'sound/voice']
        : type === 'music'
          ? ['bgm', 'music', 'sound/bgm']
          : type === 'sound'
            ? ['se', 'sound', 'sound/se']
            : ['', 'image', '画像', 'chara', '立ち絵', 'charaimage']
    for (const dir of dirs) {
      const n = dir ? dir + '/' + name : name
      const r = b.find(
        n,
        type === 'image' ? ['png', 'jpg', 'jpeg', 'bmp', 'b', 'ogv', 'mp4'] : ['ogg', 'wav', 'mp3', 'ogv', 'mp4'],
      )
      if (r) return r
    }
    const suffixes = [
      name,
      ...(type === 'image' ? ['png', 'jpg', 'jpeg', 'bmp', 'b', 'ogv', 'mp4'] : ['ogg', 'wav']).map(
        (e) => name + '.' + e,
      ),
    ]
    const matches = new Set(suffixes.map((s) => suffixIndex.get(s)).filter(Boolean))
    return matches.size === 1 ? [...matches][0] : ''
  }
  for (const [id, source] of Object.entries(sources))
    if (/template_.*\.txt$/.test(id))
      for (const line of source.split(/\r?\n/)) {
        const m = /^\$([^=]+)=(.*)$/.exec(line)
        if (m)
          macros.set(
            id
              .split('/')
              .at(-1)
              .replace(/^imoscripter_template_|\.txt$/g, '')
              .replace(/^(chara|face|image|sound|music|sentence|format).*/, '$1') +
              ':' +
              m[1],
            m[2],
          )
      }
  const expand = (s, type, depth = 0) =>
    depth > 8
      ? s
      : s.replace(/\$([\w]+)/g, (all, k) => {
          const v = macros.get(type + ':' + k) ?? macros.get('image:' + k) ?? macros.get('chara:' + k)
          return v === undefined ? all : expand(v, type, depth + 1)
        })
  function run(source, id, label = '', depth = 0) {
    if (depth > 24) throw Error('QLIE call depth: ' + id)
    const rows = source
        .replace(/^\ufeff/, '')
        .split(/\r?\n/)
        .flatMap((raw, i) => {
          if (!raw.trimStart().startsWith('^')) return [{ raw, line: i + 1 }]
          const out = []
          let from = 0,
            quoted = false
          for (let p = 0; p < raw.length; p++) {
            if (raw[p] === '"') quoted = !quoted
            if (p > from && raw[p] === '^' && !quoted && /^[a-z]\w*(?:,|$)/i.test(raw.slice(p + 1))) {
              out.push({ raw: raw.slice(from, p), line: i + 1 })
              from = p
            }
          }
          out.push({ raw: raw.slice(from), line: i + 1 })
          return out
        }),
      labels = new Map(
        rows.flatMap((r, i) => (/^@@(?!@)/.test(r.raw) ? [[r.raw.slice(2).trim().toLowerCase(), i]] : [])),
      )
    const branches = new Map(),
      joins = new Map(),
      ifStack = []
    let pendingChoice = null
    let pc = label ? (labels.get(label.toLowerCase()) ?? -1) + 1 : 0
    d.source = id
    if (label && !labels.has(label.toLowerCase())) {
      b.raw('qlie:label-missing:' + label, 0)
      return
    }
    while (pc < rows.length && !stopped) {
      d.source = id
      const row = rows[pc++],
        line = row.line,
        r = row.raw.trim()
      if (++count > o.maxCommands) throw Error('QLIE command limit: ' + id)
      if (!r || r.startsWith(';') || r.startsWith('//') || r.startsWith('@@@')) continue
      if (r.startsWith('\\if,')) {
        const expression = r.slice(4).split('\\then')[0]
        for (const m of expression.matchAll(/[A-Za-z_][\w]*(?:\[[^\]]+\])?/g))
          if (!Object.hasOwn(vars, m[0])) vars[m[0]] = /str/i.test(m[0]) ? '' : 0
        let value = false
        try {
          value = Boolean(nativeExpression(expression, vars))
        } catch {
          b.raw('qlie:condition:' + expression, line)
        }
        ifStack.push(ifStack.every(Boolean) && value)
        continue
      }
      if (r === '\\end') {
        if (ifStack.length) ifStack.pop()
        else b.raw('qlie:unmatched-end', line)
        continue
      }
      if (r === '\\else') {
        if (ifStack.length) {
          const parent = ifStack.slice(0, -1).every(Boolean)
          ifStack[ifStack.length - 1] = parent && !ifStack.at(-1)
        }
        continue
      }
      if (ifStack.some((v) => !v)) continue

      if (/^@@/.test(r)) {
        const labelName = r.slice(2).trim().toLowerCase()
        if (branches.has(labelName)) conditions = branches.get(labelName)
        else if (joins.has(labelName)) conditions = joins.get(labelName)
        b.setWhen(conditions)
        b.emit({ op: 'label', name: r.slice(2) })
        continue
      }
      b.setWhen(conditions)
      const name = /^【(.*)】$/.exec(r)
      if (name) {
        speaker = name[1]
        continue
      }
      const audio = /^[％%]([^％%\s]+)[％%]?$/.exec(r)
      if (audio) {
        voice = lookup(audio[1], 'voice')
        if (!voice) b.missing(audio[1], line)
        continue
      }
      if (r[0] === '^') {
        const m = /^\^([^,]+),?(.*)$/.exec(r),
          cmd = m[1].toLowerCase(),
          type = /^(chara|face)/.test(cmd) ? 'chara' : /^(bg|env|effect)/.test(cmd) ? 'image' : cmd,
          parts = expand(m[2], type).split(','),
          a = Object.fromEntries(
            parts.map((v) => {
              const n = v.indexOf(':')
              return n < 0 ? [v, true] : [v.slice(0, n), v.slice(n + 1)]
            }),
          )
        if (cmd === 'select') {
          const key = 'qlie:choice:' + id + ':' + choiceSerial++
          pendingChoice = { key, options: parts.map((v) => v.replace(/^"|"$/g, '')), base: [...conditions] }
          b.emit({
            op: 'choice',
            id: key,
            var: key,
            options: pendingChoice.options.map((text, i) => ({ value: i + 1, segments: [{ text }] })),
          })
          b.flush(line)
          b.stats.choices = (b.stats.choices || 0) + 1
          continue
        }
        if (cmd === 'selectlabel' || cmd === 'selectjmp') {
          if (!pendingChoice) {
            b.raw('qlie:choice-without-options', line)
            continue
          }
          let targets =
            cmd === 'selectlabel'
              ? parts.map((v) => v.replace(/^"|"$/g, '').replace(/^@@/, '').toLowerCase())
              : [...labels]
                  .filter(([name, at]) => at >= pc && /_sel\d+_\d+$/.test(name))
                  .slice(0, pendingChoice.options.length)
                  .map(([name]) => name)
          if (targets.length !== pendingChoice.options.length) {
            b.raw('qlie:choice-target-count', line)
            continue
          }
          targets.forEach((name, i) =>
            branches.set(name, [...pendingChoice.base, { var: pendingChoice.key, op: '==', value: i + 1 }]),
          )
          continue
        }
        if (/^selectset\d+$/.test(cmd)) continue
        if (['iload', 'mload', 'sload'].includes(cmd)) {
          const slot = parts[0],
            name = parts[1] || '',
            kind = cmd === 'mload' ? 'bgm' : cmd === 'sload' ? 'se' : 'overlay',
            src = lookup(name, kind === 'bgm' ? 'music' : kind === 'se' ? 'sound' : 'image')
          if (src) {
            if (kind === 'overlay') {
              b.emit({
                op: 'overlay',
                slot: 'qlie:' + slot,
                src,
                stage,
                fit: 'none',
                anchor: [0.5, 0.5],
                x: 0,
                y: 0,
                z: 0,
                fade: legacyFade,
                crossfade: true,
                cg: /cg|event|ev\//i.test(src),
                kind: 'background',
              })
              b.stats.images++
            } else b.emit({ op: kind, src, loop: /^Env/i.test(slot) })
          } else b.missing(name, line)
          continue
        }
        if (cmd === 'ffade') {
          legacyFade = Math.min(o.maxWait, Number(parts[2] || 300) / 1000)
          continue
        }
        if (['cadd', 'cbase', 'cface', 'ce', 'cd', 'cdel'].includes(cmd)) {
          if (parts[0]) legacyId = parts[0]
          const character = legacyCharacters.get(legacyId) || { distance: '中', clothes: '', face: '', show: false }
          legacyCharacters.set(legacyId, character)
          if (cmd === 'cbase') {
            if (parts[1]) character.distance = parts[1]
            if (parts[2]) character.clothes = parts[2].replaceAll(':', '_')
          }
          if (cmd === 'cface' && parts[1]) character.face = parts[1]
          if (cmd === 'ce') character.show = true
          if (cmd === 'cd' || cmd === 'cdel') character.show = false
          const slot = 'qlie:character:' + legacyId
          if (!character.show) {
            b.emit({ op: 'overlayOff', slot })
            continue
          }
          const file =
              'charaimage/' +
              legacyId +
              '/' +
              legacyId +
              '_' +
              character.distance +
              '_' +
              character.clothes +
              '_' +
              character.face,
            src = lookup(file)
          if (src) {
            b.emit({
              op: 'overlay',
              slot,
              src,
              stage,
              fit: 'none',
              anchor: [0.5, 1],
              x: 0,
              y: stage[1] / 2,
              z: 500,
              kind: 'character',
              fade: legacyFade,
              crossfade: true,
            })
            b.stats.images++
          } else b.missing(file, line)
          continue
        }
        if (cmd === 'include') {
          const n = parts[0],
            target = Object.keys(sources).find((k) => k === 'include/' + n + '.txt')
          if (target) run(sources[target], target, '', depth + 1)
          else b.raw('qlie:include:' + n, line)
          continue
        }
        if (cmd === 'sentence') {
          wait = Number(a.time || 0) / 1000
          continue
        }
        if (cmd === 'message') {
          if (a.show !== undefined) b.emit({ op: 'ui', visible: a.show !== 'false' })
          continue
        }
        if (/^(music|se)\d*$|^sebgv$/.test(cmd)) {
          const kind = cmd.startsWith('music') ? 'bgm' : 'se'
          if (a.file === 'none' || a.vol === '0') {
            b.emit({ op: kind === 'bgm' ? 'bgmStop' : 'seStop' })
            continue
          }
          if (a.file) {
            const src = lookup(a.file, kind === 'bgm' ? 'music' : 'sound')
            if (src) b.emit({ op: kind, src, loop: a.loop === 'true', volume: Number(a.vol ?? 100) / 100 })
            else b.missing(a.file, line)
          }
          continue
        }
        if (/^(bg\d+|chara\d+|face|env|ef\d+)$/.test(cmd)) {
          if (Object.keys(a).some((k) => /^file\d+$/.test(k)) || (a.show === 'true' && fileParts.has(cmd))) {
            const fragments = fileParts.get(cmd) || []
            for (const [k, v] of Object.entries(a)) if (/^file\d+$/.test(k)) fragments[Number(k.slice(4))] = v
            fileParts.set(cmd, fragments)
            a.file = fragments.includes('none') ? 'none' : fragments.join('')
          }

          if (a.file?.startsWith('none')) {
            b.emit({ op: 'overlayOff', slot: 'qlie:' + cmd })
            drawn.delete(cmd)
            continue
          }
          if (a.show === 'false') {
            hidden.add(cmd)
            b.emit({ op: 'overlayOff', slot: 'qlie:' + cmd })
          }
          if (a.show === 'true') hidden.delete(cmd)
          const old = drawn.get(cmd) || {},
            isChar = /chara|face/.test(cmd),
            spec = {
              ...old,
              op: 'overlay',
              slot: 'qlie:' + cmd,
              stage,
              fit: 'none',
              anchor: old.anchor || (isChar ? [0.5, 1] : [0.5, 0.5]),
              z: Number(a.pri ?? old.z ?? (isChar ? 500 : cmd === 'bg01' ? 0 : 200)),
              fade: Math.min(o.maxWait, Number(a.time ?? wait * 1000) / 1000),
              crossfade: true,
            }
          if (a.file) {
            const split = a.file.split(':')
            if (isChar && split[1]) prefix.set(cmd, split[1])
            const file = (isChar ? prefix.get(cmd) || '' : '') + split[0],
              src = lookup(file)
            if (src) {
              spec.src = src
              spec.cg = /\/(?:ev|cg|event)\/|[cｃ][gｇ]/i.test(src)
              spec.video = /\.(?:ogv|mp4)(?:\.mp4)?$/i.test(src)
              spec.kind = isChar ? 'character' : spec.cg ? 'still' : 'background'
            } else {
              b.missing(file, line)
              continue
            }
          }
          spec.x = a.x === undefined ? (old.x ?? 0) : number(a.x) - stage[0] / 2
          spec.y = a.y === undefined ? (old.y ?? (isChar ? stage[1] / 2 : 0)) : number(a.y) - stage[1] / 2
          spec.scaleX = a.scalex === undefined ? (old.scaleX ?? 1) : Number(a.scalex) / 100
          spec.scaleY = a.scaley === undefined ? (old.scaleY ?? 1) : Number(a.scaley) / 100
          if (a.alpha !== undefined) spec.alpha = number(a.alpha, 255) / 255
          if (a.alignx !== undefined || a.aligny !== undefined) {
            const axis = (v) => ({ left: 0, top: 0, center: 0.5, right: 1, bottom: 1 })[v] ?? number(v, 0.5)
            spec.anchor = [
              a.alignx === undefined ? spec.anchor[0] : axis(a.alignx),
              a.aligny === undefined ? spec.anchor[1] : axis(a.aligny),
            ]
          }
          if (a.align) {
            const [x, y] = a.align.split(':')
            spec.anchor = [{ left: 0, center: 0.5, right: 1 }[x] ?? 0.5, { top: 0, center: 0.5, bottom: 1 }[y] ?? 0.5]
          }
          if (old.src && Number(a.time) > 0 && (a.x !== undefined || a.y !== undefined))
            spec.motion = {
              key: id + ':' + line,
              from: [old.x, old.y],
              to: [spec.x, spec.y],
              seconds: Number(a.time) / 1000,
            }
          drawn.set(cmd, spec)
          if (spec.src && !hidden.has(cmd)) b.emit(spec)
          if (spec.src) b.stats.images++
          continue
        }
        if (cmd === 'movie') {
          const n = parts[0].replace(/^"|"$/g, ''),
            src = lookup(n, 'movie')
          if (src) b.emit({ op: 'movie', srcs: [src], loop: false })
          else b.missing(n, line)
          continue
        }
        b.raw('qlie:' + cmd, line)
        continue
      }
      if (r[0] === '\\') {
        const m = /^\\(\w+),?(.*)$/.exec(r)
        if (!m) {
          b.raw('qlie:native:' + r, line)
          continue
        }
        const op = m[1].toLowerCase(),
          a = m[2].split(',').map((v) => v.replace(/^"|"$/g, ''))
        if (op === 'scp' && /\\\?sr\b/.test(m[2])) {
          vars['ResultStr[0]'] = meta.scene || /_replay\d+\.s$/i.test(d.id) ? 'replay' : ''
          continue
        }
        if (op === 'ret') return
        if (op === 'cal') {
          try {
            nativeAssignment(a.join(','), vars)
          } catch {
            b.raw('qlie:cal:' + a.join(','), line)
          }
          continue
        }
        if (['jmp', 'sub', 'go'].includes(op)) {
          const targetLabel = (a[0] || '').replace(/^@@/, '').toLowerCase(),
            target = a[1]
              ? path.posix.normalize(path.posix.join(path.posix.dirname(id), a[1].replaceAll('\\', '/'))).toLowerCase()
              : id
          const indexed = /^"@@([^"\r\n]+)"\+ResultBtnInt\[0\]$/i.exec(m[2].split(',')[0])
          if (indexed && pendingChoice) {
            pendingChoice.options.forEach((_, i) =>
              branches.set((indexed[1] + i).toLowerCase(), [
                ...pendingChoice.base,
                { var: pendingChoice.key, op: '==', value: i + 1 },
              ]),
            )
            continue
          }
          if (targetLabel === 'avg_selectcurlabel' && pendingChoice) continue
          if (target === id && op !== 'sub') {
            if (conditions.length && labels.has(targetLabel)) {
              joins.set(targetLabel, pendingChoice?.base || [])
              const targetAt = labels.get(targetLabel),
                nextBranch = [...branches]
                  .map(([name]) => labels.get(name))
                  .filter((at) => at >= pc && at < targetAt)
                  .sort((a, b) => a - b)[0]
              pc = nextBranch ?? targetAt
              continue
            }

            if (labels.has(targetLabel)) pc = labels.get(targetLabel) + 1
            else b.raw('qlie:jump:' + targetLabel, line)
          } else if (sources[target]) {
            run(sources[target], target, targetLabel, depth + 1)
            if (op !== 'sub') return
          } else b.raw('qlie:call:' + a.join(','), line)
          continue
        }
        b.raw('qlie:native:' + op, line)
        continue
      }
      if (r[0] === '[' && /^\[(?:[^\]]+)\]$/.test(r) && !/^\[(?:r|ruby|pc),/i.test(r)) {
        b.raw('qlie:inline:' + r, line)
        continue
      }
      b.text(clean(r), speaker, voice, line)
      speaker = ''
      voice = ''
    }
  }
  run(d.text, d.id, meta.scene || '')
  return b.result()
}
export const qlieSceneAdapter = {
  id: ADAPTER_ID,
  label: 'QLIE / FilePack / ImoScripter',
  sceneInPath: true,
  DEFAULT_OPTIONS,
  sniff,
  prepare,
  parse,
  contextFiles,
  contextDirs,
  contextTextFilter,
  catalog,
}
