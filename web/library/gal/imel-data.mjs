// iMel data only. Never invoke Lua, game code, closures or bytecode calls.
import { parseLua, LuaTable } from './artemis-lua.mjs'
import { kagTokens } from './kag-data.mjs'
export function plain(v) {
  if (!(v instanceof LuaTable)) return v
  const out = Object.create(null)
  for (const [i, x] of v.list.entries()) out[i + 1] = plain(x)
  for (const [k, x] of v.map) out[typeof k === 'number' && v.map.has(String(k)) ? '#' + k : k] = plain(x)
  return out
}
export function lua51Tables(bytes, encoding = 'shift_jis') {
  const b = Buffer.from(bytes)
  let p = 12,
    budget = 0
  if (b.subarray(0, 12).toString('hex') !== '1b4c75615100010404040800') throw Error('iMel Lua 5.1 layout unsupported')
  const take = (n) => {
      if (n < 0 || p + n > b.length) throw Error('iMel Lua data truncated')
      const v = b.subarray(p, p + n)
      p += n
      return v
    },
    u = () => take(4).readUInt32LE(),
    str = () => {
      const n = u()
      return n ? new TextDecoder(encoding, { fatal: true }).decode(take(n).subarray(0, n - 1)) : ''
    }
  function proto(depth = 0) {
    if (depth > 64) throw Error('Lua prototype depth')
    str()
    u()
    u()
    take(4)
    let n = u()
    if (n > 1000000 || (budget += n) > 2000000) throw Error('Lua instruction limit')
    const ops = Array.from({ length: n }, u)
    n = u()
    if (n > 200000) throw Error('Lua constant limit')
    const constants = Array.from({ length: n }, () => {
      const t = take(1)[0]
      if (t === 0) return null
      if (t === 1) return !!take(1)[0]
      if (t === 3) return take(8).readDoubleLE()
      if (t === 4) return str()
      throw Error('Lua constant type ' + t)
    })
    n = u()
    if (n > 10000) throw Error('Lua prototype count')
    for (let i = 0; i < n; i++) proto(depth + 1)
    n = u()
    take(n * 4)
    n = u()
    for (let i = 0; i < n; i++) {
      str()
      u()
      u()
    }
    n = u()
    for (let i = 0; i < n; i++) str()
    return { ops, constants }
  }
  const { ops, constants: k } = proto()
  if (p !== b.length) throw Error('Lua trailing data')
  const regs = [],
    globals = Object.create(null),
    rk = (i) => (i >= 256 ? k[i - 256] : regs[i])
  for (const w of ops) {
    const op = w & 63,
      a = (w >>> 6) & 255,
      bb = w >>> 23,
      c = (w >>> 14) & 511,
      bx = w >>> 14
    if (op === 1) regs[a] = k[bx]
    else if (op === 5) regs[a] = globals[k[bx]] ??= Object.create(null)
    else if (op === 7) globals[k[bx]] = regs[a]
    else if (op === 10) regs[a] = Object.create(null)
    else if (op === 9) {
      if (!regs[a] || typeof regs[a] !== 'object') throw Error('Lua table target')
      regs[a][rk(bb)] = rk(c)
    } else if (op === 34) {
      if (!bb || !c) throw Error('Lua extended SETLIST unsupported')
      for (let i = 1; i <= bb; i++) regs[a][(c - 1) * 50 + i] = regs[a + i]
    } else if (op === 36) regs[a] = { opaqueFunction: bx }
    else if (op === 30) break
    else throw Error('Non-declarative Lua initializer opcode ' + op)
  }
  return globals
}
export function imelConfig(source) {
  return plain(parseLua(source.split(/^tags\[/m)[0], { longStrings: true }))
}
export function imelScenario(source, id, profile) {
  if (profile === 'imel-lua-v1') {
    const t = plain(
      parseLua(source.replace(/^\s*scenario\["[^"]+"\]\s*=/, 'scenario='), { longStrings: true }),
    ).scenario
    if (!t) throw Error('iMel scenario table absent: ' + id)
    return Object.entries(t)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([index, v]) => ({
        line: Number(index),
        text: Object.values(v.text || {}).join(''),
        tags: Object.values(v.tag || {}).map((t) => {
          const op = t['#1'] ?? t['1']
          return {
            op,
            ...Object.fromEntries(
              Object.entries(t).filter(([k]) => k !== '#1' && (k !== '1' || t['#1'] !== undefined)),
            ),
          }
        }),
      }))
  }
  const out = []
  let tags = [],
    line = 1,
    buffer = ''
  const flush = () => {
    const text = buffer.trim()
    if (text) out.push({ line, text, tags: tags.splice(0) })
    buffer = ''
  }
  // These scripts use one dialogue per source line. Tokenise tags before text;
  // do not split attributes/quoted brackets with a regular expression.
  for (const raw of source.split(/\r?\n/)) {
    if (raw.trim().startsWith('//')) {
      line++
      continue
    }
    if (raw.trim().startsWith('*')) {
      tags.push({ op: 'label', name: raw.trim().slice(1).split('|')[0] })
      line++
      continue
    }
    for (const token of kagTokens(raw)) {
      if (token.tag) {
        tags.push({ op: token.tag, ...token.args, ...Object.fromEntries((token.bare || []).map((v, i) => [i, v])) })
      } else if (token.text) buffer += token.text
    }
    flush()
    line++
  }
  if (tags.length) out.push({ line, text: '', tags })
  return out
}
