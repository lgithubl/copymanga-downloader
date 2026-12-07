// Native SC preprocessing preserves empty ASCII fields (voice and speaker slots).
import { nativeExpression } from './native-expression.mjs'
export const musicaToken = (s) => String(s).split(/[ \t]/)
export const musicaClean = (s) => String(s || '').replace(/^(?:\[[^\]]*\])+/, '')
export function musicaRows(source, name) {
  return String(source)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((text, i) => ({ source: name, line: i + 1, text }))
    .filter((r) => r.text.trim())
}
export function musicaExpand(programs, name, stack = []) {
  const key = name.replaceAll('\\', '/').toLowerCase()
  if (stack.includes(key) || stack.length >= 32) throw Error('Musica include recursion: ' + [...stack, key].join(' > '))
  if (!programs[key]) throw Error('Musica included script absent: ' + name)
  const out = []
  for (const r of musicaRows(programs[key], key)) {
    const m = /^\s*#include\s+([^\s;]+)/i.exec(r.text)
    if (m) out.push(...musicaExpand(programs, m[1], [...stack, key]))
    else out.push(r)
    if (out.length > 200000) throw Error('Musica expanded source limit')
  }
  return out
}
export function musicaStage(tokens) {
  const t = [...tokens]
  if (t.at(-1) === '') t.pop()
  let i = 1,
    reference = [0, 0]
  const integer = (s) => /^[+-]?\d/.test(s || '')
  if (t.length >= 6 && !t[1].includes('.') && !t[2].includes('.') && integer(t[1]) && integer(t[2])) {
    reference = [parseInt(t[1]), parseInt(t[2])]
    i = 3
  }
  if (t.length < i + 3 || (t.length - i - 3) % 2) throw Error('Musica stage operands')
  const raw = musicaClean(t[0]),
    colon = raw.indexOf(':'),
    prefix = colon >= 0 ? raw.slice(0, colon) : '',
    tail = colon >= 0 ? raw.slice(colon + 1) : raw,
    plus = tail.indexOf('+'),
    main = plus >= 0 ? tail.slice(0, plus) : tail,
    extra = plus >= 0 ? tail.slice(plus + 1) : '',
    fg = main.split(','),
    layers = []
  const add = (role, name, type, x = 0, y = 0) => {
    name = musicaClean(name)
    if (name && name !== '*') layers.push({ role, name, type, x, y })
  }
  add('bg', t[i], 'base', parseInt(t[i + 1]) || 0, parseInt(t[i + 2]) || 0)
  i += 3
  for (; i < t.length; i += 2) {
    const [pos, parameter] = (t[i + 1] || '').split(',').map((v) => parseInt(v) || 0)
    add('st', t[i], 'stand', pos, parameter || 0)
  }
  fg.forEach((n, i) => add('bg', n, 'foreground', i === 0 ? reference[0] : 0, i === 0 ? reference[1] : 0))
  add('bg', prefix, 'foreground')
  add('bg', extra, 'foreground')
  if (layers.length > 20) throw Error('Musica stage layer limit')
  return layers
}
export function musicaRun(entry, ctx, meta = {}, hooks = {}) {
  let script = String(entry.source).toLowerCase(),
    rows = musicaExpand(ctx.programs, script),
    labels = new Map(),
    pc = 0,
    count = 0,
    messages = 0,
    choices = 0,
    ended = false,
    source = { source: script, line: 1 }
  const vars = { ...ctx.options.initialVariables },
    visits = new Map(),
    chars = new Map()
  let layers = [],
    symbols = new Map()
  const relabel = () => {
      labels = new Map()
      let lexical = new Map()
      rows.forEach((r, i) => {
        const def = /^\s*@define\s+(\S+)\s+(-?\d+)\s+(-?\d+)\s+(-?\d+)/i.exec(r.text)
        if (def) {
          lexical = new Map(lexical)
          lexical.set(def[1].replace(/^@@?/, '').toLowerCase(), {
            id: String(Math.abs(Number(def[2]))),
            x: Number(def[3]),
            y: Number(def[4]),
          })
          if (lexical.size > 256) throw Error('Musica macro alias limit')
        }
        r.bindings = lexical
        const m = /^\s*\.label\s+(\S+)/i.exec(r.text)
        if (m) labels.set(m[1].toLowerCase(), i)
      })
    },
    warn = (cmd, detail = '') => hooks.raw?.(cmd, { ...source, detail }),
    jump = (n) => {
      const p = labels.get(String(n).toLowerCase())
      if (p === undefined) {
        warn('label', n)
        ended = true
      } else pc = p
    },
    value = (s) => {
      try {
        const or = String(s).split(/(?<![|])\|(?![|])/)
        if (or.length > 1) return or.reduce((v, part) => v | Number(value(part)), 0)
        const and = String(s).split(/(?<![&])&(?![&])/)
        if (and.length > 1) return and.reduce((v, part) => v & Number(value(part)), -1)
        return nativeExpression(s, vars)
      } catch {
        warn('expression', s)
        return 0
      }
    },
    draw = () =>
      hooks.stage?.(
        [
          ...layers,
          ...[...chars.values()]
            .filter((c) => c.visible !== false)
            .sort((a, b) => a.z - b.z)
            .map((c) => ({ ...c, type: 'character' })),
        ],
        source,
      )
  relabel()
  const start = meta.scene || entry.label
  if (start) {
    if (!labels.has(start.toLowerCase())) throw Error('Musica scene label absent: ' + start)
    jump(start)
  }
  while (!ended && pc < rows.length && count++ < ctx.options.maxCommands) {
    source = rows[pc++]
    symbols = source.bindings
    const raw = source.text.trimStart(),
      m = /^([.@])([a-zA-Z_][a-zA-Z_0-9]*)[ \t]*(.*)$/.exec(raw)
    if (!m) {
      if (!/^\s*(;|#|\/\/)/.test(raw)) warn('source', raw)
      continue
    }
    const macro = m[1] === '@',
      cmd = m[2].toLowerCase(),
      a = musicaToken(m[3]),
      n = a[0],
      num = (v) => parseInt(v) || 0,
      key = (s) => String(s).replace(/^@@?/, '').toLowerCase(),
      charId = (s) => symbols.get(key(s))?.id ?? String(Math.abs(num(s)))
    const vkey = script + ':' + pc,
      seen = (visits.get(vkey) || 0) + 1
    visits.set(vkey, seen)
    if (seen > ctx.options.maxVisits) {
      warn('loop-limit', vkey)
      break
    }
    if (cmd === 'message') {
      const text = a
          .slice(3)
          .join(' ')
          .replace(/\{[^{}]*\}/g, '')
          .replace(/\\n/g, '\n'),
        voice = a[1] || '',
        speaker = (a[2] || '').replace(/　/g, '').trim()
      hooks.message?.({ text, voice, speaker, id: num(a[0]), source })
      messages++
      if (ctx.options.previewMessages && messages >= ctx.options.previewMessages) break
      continue
    }
    if (cmd === 'stage') {
      if (a.some((t) => /^\[(?!noblink(?::|\]))/i.test(t))) warn('image-modifier', m[3])
      try {
        const stageArgs = macro && a.length === 5 ? (warn('macro-stage-tail', a[4]), a.slice(0, 4)) : a
        layers = musicaStage(stageArgs)
        for (const [id, c] of chars) {
          if (macro || c.pending || c.keep) {
            c.pending = false
            c.keep = false
          } else chars.delete(id)
        }
        draw()
      } catch (e) {
        warn('stage', e.message + ' ' + m[3])
      }
      continue
    }
    if (macro) {
      if (cmd === 'define') continue
      if (cmd === 'load') {
        const spec = symbols.get(key(n))
        if (!spec) {
          warn('macro-undefined', n)
          continue
        }
        const old = chars.get(spec.id)
        chars.set(spec.id, {
          id: spec.id,
          role: 'st',
          name: musicaClean(a[1]),
          x: spec.x,
          y: spec.y,
          z: num(spec.id),
          alpha: 1,
          pending: true,
          macro: true,
          ...(old ? { z: old.z } : {}),
        })
        continue
      }
      if (cmd === 'finish_all') {
        for (const [id, c] of chars) if (c.macro) chars.delete(id)
        draw()
        continue
      }
      if (cmd === 'finish') {
        chars.delete(charId(n))
        draw()
        continue
      }
      if (cmd === 'update') {
        draw()
        continue
      }
      if (cmd === 'moveofs') {
        const c = chars.get(charId(n))
        if (c) {
          c.x += num(a[1])
          c.y += num(a[2])
          if (a[7] !== undefined) c.alpha = Math.max(0, Math.min(1, num(a[7]) / 255))
          draw()
        } else warn('macro-undefined', n)
        continue
      }
      warn('@' + cmd, m[3])
      continue
    }
    if (cmd === 'char') {
      const sub = n?.toLowerCase(),
        id = charId(a[1]),
        old = chars.get(id)
      if (sub === 'load') {
        chars.set(id, { id, role: 'st', name: musicaClean(a[2]), x: 0, y: 0, z: num(id), alpha: 1, pending: true })
        continue
      }
      if (sub === 'movie') {
        if (old) {
          old.movie = a[2]
          old.pending = true
        } else chars.set(id, { id, name: '', role: 'st', x: 0, y: 0, z: num(id), alpha: 1, pending: true, movie: a[2] })
        continue
      }
      if (sub === 'clear') {
        chars.delete(id)
        draw()
        continue
      }
      if (sub === 'keep') {
        if (old) old.keep = true
        continue
      }
      if (!old) {
        warn('char-slot', m[3])
        continue
      }
      if (sub === 'pos') {
        old.x = num(a[2])
        old.y = num(a[3])
      } else if (sub === 'order2') old.z = num(a[2])
      else if (sub === 'visible' || sub === 'vis') old.visible = !/^(0|off|false)$/i.test(a[2])
      else if (sub === 'blendrate') old.alpha = Math.max(0, Math.min(1, num(a[2]) / 100))
      else if (sub === 'available') old.visible = true
      else if (sub === 'moveofs') {
        old.x += num(a[2])
        old.y += num(a[3])
        if (a[8] !== undefined) old.alpha = Math.max(0, Math.min(1, num(a[8]) / 255))
      } else {
        warn('char-' + sub, m[3])
        continue
      }
      draw()
      continue
    }
    if (cmd === 'transition') {
      hooks.transition?.(a, source)
      continue
    }
    if (cmd === 'panel') {
      hooks.panel?.(num(n), source)
      continue
    }
    if (/^play(bgm|se|voice)\d*$/.test(cmd)) {
      hooks.audio?.(cmd, a, source)
      continue
    }
    if (cmd === 'movie') {
      hooks.movie?.(a[1], false, source, n)
      continue
    }
    if (cmd === 'wait') {
      hooks.wait?.(Math.min(ctx.options.maxWait, Math.max(0, num(n) / 1000)), source)
      continue
    }
    if (cmd === 'set' || cmd === 'setglobal') {
      const set = /^(\w+)\s*=\s*(.*)$/.exec(m[3])
      if (set) vars[set[1]] = value(set[2])
      else warn('assignment', m[3])
      continue
    }
    if (cmd === 'label') {
      hooks.label?.(n, source)
      continue
    }
    if (cmd === 'goto') {
      jump(n)
      continue
    }
    if (cmd === 'if') {
      const v = /^(.+)\s+(\S+)\s*$/.exec(m[3])
      if (!v) {
        warn('condition', m[3])
        ended = true
      } else if (value(v[1])) jump(v[2])
      continue
    }
    if (cmd === 'select') {
      const options = a.filter(Boolean).map((t) => {
        const i = t.lastIndexOf(':')
        return { text: t.slice(0, i), label: t.slice(i + 1) }
      })
      if (!options.length || options.some((o) => !labels.has(o.label.toLowerCase()))) {
        warn('selection-target', m[3])
        ended = true
        continue
      }
      const chosen = hooks.choice?.(options, choices++, source) ?? 0
      jump(options[Math.max(0, Math.min(options.length - 1, chosen))].label)
      continue
    }
    if (cmd === 'chain') {
      if (ctx.options.followChain === false) break
      const [next, label] = n.split(':')
      script = next.toLowerCase()
      try {
        rows = musicaExpand(ctx.programs, script)
        pc = 0
        relabel()
        if (label) jump(label)
      } catch (e) {
        warn('chain', e.message)
        ended = true
      }
      continue
    }
    if (cmd === 'end') {
      ended = true
      continue
    }
    if (cmd === 'pragma') continue
    if (cmd === 'shakeScreen'.toLowerCase()) {
      hooks.shake?.(a, source)
      continue
    }
    if (cmd === 'endscroll') continue
    // Preserve source positions for effects not reproduced by this bounded viewer.
    warn(cmd, m[3])
  }
  if (count >= ctx.options.maxCommands) warn('command-limit', String(ctx.options.maxCommands))
  return { messages, commands: count, choices, ended, source }
}
