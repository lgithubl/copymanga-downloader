// YU-RIS >=300: self-describing command slots (YSCM), script names (YSTL),
// labels (YSLB) and independently XOR-encrypted YSTB sections.
const sjis = new TextDecoder('shift-jis'), utf8 = new TextDecoder('utf-8', {fatal:true})
const decoder = encoding => encoding === 'utf-8' ? utf8 : sjis
export function yurisEncoding(b) {
  try { const names=yurisScriptNames(b,'utf-8'); return names.some(n=>/[^\x00-\x7f]/.test(n.name))?'utf-8':'shift_jis' } catch { return 'shift_jis' }
}
function z(b, at) {
  const end = b.indexOf(0, at)
  if (end < 0) throw Error('YU-RIS unterminated name')
  return [sjis.decode(b.subarray(at, end)), end + 1]
}
export function yurisCommands(b) {
  if (b.toString('ascii', 0, 4) !== 'YSCM') throw Error('Missing YSCM')
  let p = 16
  const out = [],
    count = b.readUInt32LE(8)
  if (count > 256) throw Error('YSCM command count')
  for (let i = 0; i < count; i++) {
    let name
    ;[name, p] = z(b, p)
    const n = b[p++],
      params = []
    for (let j = 0; j < n; j++) {
      let s
      ;[s, p] = z(b, p)
      params.push(s)
      p += 2
    }
    out.push({ name, params })
  }
  return out
}
export function yurisScriptNames(b, encoding='shift_jis') {
  if (b.toString('ascii', 0, 4) !== 'YSTL') throw Error('Missing YSTL')
  let p = 12
  const out = [],
    version = b.readUInt32LE(4)
  for (let i = 0; i < b.readUInt32LE(8); i++) {
    const id = b.readUInt32LE(p),
      n = b.readUInt32LE(p + 4)
    p += 8
    if (n > 4096 || p + n + 16 > b.length) throw Error('YSTL bad source path')
    const name = decoder(encoding).decode(b.subarray(p, p + n)).replace(/\\/g, '/')
    p += n + 8
    const vars = b.readInt32LE(p)
    p += 8 + (version >= 477 ? 4 : 0)
    out.push({ id, name, vars })
  }
  return out
}
export function yurisLabels(b, encoding='shift_jis') {
  if (b.toString('ascii', 0, 4) !== 'YSLB') throw Error('Missing YSLB')
  let p = 1036
  const out = []
  for (let i = 0; i < b.readUInt32LE(8); i++) {
    const n = b[p++]
    if (p + n + 12 > b.length) throw Error('YSLB truncated')
    const name = decoder(encoding).decode(b.subarray(p, p + n))
    p += n
    out.push({ name, pc: b.readUInt32LE(p + 4), script: b.readUInt16LE(p + 8) })
    p += 12
  }
  return out
}
function crypt(b, k) {
  const o = Buffer.alloc(b.length)
  for (let i = 0; i < b.length; i++) o[i] = b[i] ^ k[i % 4]
  return o
}
const mode = (vals) => {
  const m = new Map()
  for (const v of vals) m.set(v, (m.get(v) || 0) + 1)
  return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] || 0
}
export function yurisKeyCandidates(b, defs, labelNames = []) {
  if (b.length < 32 || b.toString('ascii', 0, 4) !== 'YSTB') throw Error('Missing YSTB key sample')
  const count = b.readUInt32LE(8),
    cs = b.readUInt32LE(12),
    as = b.readUInt32LE(16),
    es = b.readUInt32LE(20)
  if (!count || !as) return [] // An empty program cannot establish an archive key.
  if (count > 500000 || cs !== count * 4 || as % 12 || 32 + cs + as + es > b.length)
    throw Error('Invalid YU-RIS key sample sections')
  const a = b.subarray(32 + cs, 32 + cs + as)
  const key = [
    mode(Array.from({ length: as / 12 }, (_, i) => a[i * 12 + 8])),
    mode(Array.from({ length: as / 12 }, (_, i) => a[i * 12 + 1])),
    mode(Array.from({ length: as / 12 }, (_, i) => a[i * 12 + 6])),
    mode(Array.from({ length: as / 12 }, (_, i) => a[i * 12 + 7])),
  ]
  // The lowest offset byte is not necessarily zero. Try all possibilities and
  // validate the complete command/descriptor structure, not readable text.
  const valid = (k) => {
    const c = crypt(b.subarray(32, 32 + cs), k),
      arg = crypt(a, k)
    let used = 0
    for (let i = 0; i < count; i++) {
      if (!defs[c[i * 4]]) return false
      used += c[i * 4 + 1]
    }
    if (used * 12 !== as) return false
    for (let p = 0; p < as; p += 12) {
      if (arg[p + 2] > 3 || arg[p + 3] > 8) return false
      const n = arg.readUInt32LE(p + 4),
        off = arg.readUInt32LE(p + 8)
      if (n > Math.max(es, count) || off > es) return false
    }
    const expr = crypt(b.subarray(32 + cs + as, 32 + cs + as + es), k)
    let q = 0,
      calls = 0
    for (let i = 0; i < count; i++) {
      const d = defs[c[i * 4]]
      for (let j = 0; j < c[i * 4 + 1]; j++, q += 12) {
        if (d.name !== 'GOSUB') continue
        calls++
        const slot = arg.readUInt16LE(q),
          n = arg.readUInt32LE(q + 4),
          off = arg.readUInt32LE(q + 8)
        if (slot === 0 && labelNames.length) {
          try {
            const target = yurisExpr(expr.subarray(off, off + n).toString('hex'))
            if (typeof target === 'string' && !labelNames.includes(target)) return false
          } catch {
            return false
          }
        }
        if (
          !d.params[slot] ||
          off + n > es ||
          n < 3 ||
          ![0x42, 0x46, 0x48, 0x49, 0x4c, 0x4d, 0x56, 0x57, 0x76].includes(expr[off])
        )
          return false
      }
    }
    return calls > 0
  }
  if (valid([0, 0, 0, 0])) return [[0, 0, 0, 0]]
  const candidates = []
  for (let a0 = 0; a0 < 256; a0++) {
    const k = [a0, key[1], key[2], key[3]]
    if (valid(k)) candidates.push(k)
  }
  return candidates
}
export function guessYurisKey(b, defs, labelNames = []) {
  const candidates = yurisKeyCandidates(b, defs, labelNames)
  if (!b.readUInt32LE(8) || !b.readUInt32LE(16)) return [0, 0, 0, 0]
  if (candidates.length !== 1) throw Error(`YU-RIS XOR key ambiguous (${candidates.length}); provide a verified key`)
  return candidates[0]
}

export function intersectYurisKeys(current, next) {
  if (!next.length) throw Error('YU-RIS key sample has no structurally valid candidates')
  if (current === null) return next
  const allowed = new Set(next.map((k) => k.join(',')))
  const common = current.filter((k) => allowed.has(k.join(',')))
  if (!common.length) throw Error('YU-RIS script key samples disagree')
  return common
}
export function decodeYurisScript(b, defs, { name = '', id = 0, key, labels = [] } = {}) {
  if (b.toString('ascii', 0, 4) !== 'YSTB' || b.readUInt32LE(4) < 300) throw Error('Only YSTB >=300 supported')
  const count = b.readUInt32LE(8),
    cs = b.readUInt32LE(12),
    as = b.readUInt32LE(16),
    es = b.readUInt32LE(20),
    ls = b.readUInt32LE(24)
  if (count > 500000 || cs !== count * 4 || as % 12 || ls !== count * 4 || 32 + cs + as + es + ls !== b.length)
    throw Error('YSTB invalid section sizes')
  key =
    key ||
    guessYurisKey(
      b,
      defs,
      labels.map((x) => x.name),
    )
  const c = crypt(b.subarray(32, 32 + cs), key),
    a = crypt(b.subarray(32 + cs, 32 + cs + as), key),
    e = crypt(b.subarray(32 + cs + as, 32 + cs + as + es), key),
    lines = crypt(b.subarray(-ls), key),
    commands = []
  let p = 0
  for (let i = 0; i < count; i++) {
    const op = c[i * 4],
      n = c[i * 4 + 1],
      def = defs[op]
    if (!def || p + n * 12 > a.length) throw Error(`YSTB command slot invalid at ${i}`)
    const args = []
    for (let j = 0; j < n; j++) {
      const slot = a.readUInt16LE(p),
        type = a[p + 2],
        assign = a[p + 3],
        size = a.readUInt32LE(p + 4),
        off = a.readUInt32LE(p + 8)
      p += 12
      const special = (['IF', 'ELSE', 'LOOP'].includes(def.name) && j >= 1) || def.name === 'RETURNCODE'
      if (!special && off + size > e.length) throw Error(`YSTB expression outside section at ${i}`)
      args.push({
        name: def.params[slot] ?? '#' + slot,
        slot,
        type,
        assign,
        size,
        offset: off,
        hex: !special && off + size <= e.length ? e.subarray(off, off + size).toString('hex') : '',
      })
    }
    commands.push({ op, name: def.name, args, at: 32 + i * 4, line: lines.readUInt32LE(i * 4), pc: i })
  }
  if (p !== a.length) throw Error('YSTB unused descriptor bytes')
  return { format: 'yuris-ystb/1', name, id, key: key.map((n) => n.toString(16).padStart(2, '0')).join(''), commands }
}
export function yurisExpr(hex, variables = {}, { reference = false, encoding = 'shift_jis' } = {}) {
  const b = Buffer.from(hex, 'hex'),
    s = []
  let p = 0
  while (p < b.length) {
    if (p + 3 > b.length) throw Error('YU-RIS expression truncated')
    const op = b[p],
      n = b.readUInt16LE(p + 1)
    p += 3
    if (p + n > b.length) throw Error('YU-RIS expression outside bounds')
    const v = b.subarray(p, p + n)
    p += n
    if (op === 0x42 && n === 1) s.push(v.readUInt8(0))
    else if (op === 0x57 && n === 2) s.push(v.readInt16LE(0))
    else if (op === 0x49 && n === 4) s.push(v.readInt32LE(0))
    else if (op === 0x4c && n === 8) s.push(Number(v.readBigInt64LE(0)))
    else if (op === 0x46 && n === 8) s.push(v.readDoubleLE(0))
    else if (op === 0x4d) {
      const t = decoder(encoding).decode(v)
      s.push(t.slice(1, -1).replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\'))
    } else if (op === 0x48 && n === 3) {
      const key = v[0] + ':' + v.readUInt16LE(1)
      // An assignment's array indices are ordinary value expressions. Only a
      // terminal scalar operand denotes the assignment destination itself.
      if (reference && p === b.length) s.push({ ref: key })
      else {
        if (!(key in variables)) throw Error('Unresolved YU-RIS variable ' + key)
        s.push(variables[key])
      }
    } else if (op === 0x56 && n === 3) {
      s.push({ ref: v[0] + ':' + v.readUInt16LE(1) })
    } else if (op === 0x29) {
      const indices = []
      while (s.length && !s.at(-1)?.ref) indices.unshift(s.pop())
      const base = s.pop()?.ref
      if (!base || indices.some((n) => !Number.isSafeInteger(n))) throw Error('YU-RIS array reference')
      const key = base + '[' + indices.join(',') + ']'
      if (reference) s.push({ ref: key })
      else if (key in variables) s.push(variables[key])
      else if (base in variables) s.push(variables[base])
      else throw Error('Unresolved YU-RIS variable ' + key)
    } else if (op === 0x2c) continue
    else if (op === 0x52) s.push(-s.pop())
    else if (op === 0x69) s.push(Number(s.pop()))
    else if (op === 0x73) s.push(String(s.pop()))
    else {
      const b = s.pop(),
        a = s.pop()
      if (a === undefined || b === undefined) throw Error(`Unsupported YU-RIS expression opcode ${op.toString(16)}`)
      switch (op) {
        case 0x2b:
          s.push(a + b)
          break
        case 0x2d:
          s.push(a - b)
          break
        case 0x2a:
          s.push(a * b)
          break
        case 0x2f:
          s.push(a / b)
          break
        case 0x3d:
          s.push(a === b ? 1 : 0)
          break
        case 0x21:
          s.push(a !== b ? 1 : 0)
          break
        case 0x3c:
          s.push(a < b ? 1 : 0)
          break
        case 0x3e:
          s.push(a > b ? 1 : 0)
          break
        case 0x53:
          s.push(a <= b ? 1 : 0)
          break
        case 0x5a:
          s.push(a >= b ? 1 : 0)
          break
        case 0x26:
          s.push(a && b ? 1 : 0)
          break
        case 0x7c:
          s.push(a || b ? 1 : 0)
          break
        case 0x25:
          s.push(a % b)
          break
        case 0x41:
          s.push(a & b)
          break
        case 0x4f:
          s.push(a | b)
          break
        case 0x5e:
          s.push(a ^ b)
          break
        default:
          throw Error(`Unsupported YU-RIS expression opcode ${op.toString(16)}`)
      }
    }
  }
  if (s.length !== 1) throw Error('YU-RIS expression stack not scalar')
  return reference ? s[0]?.ref : s[0]
}

export function yurisVariables(b) {
  if (b.toString('ascii', 0, 4) !== 'YSVR') throw Error('Missing YSVR')
  const version = b.readUInt32LE(4),
    count = b.readUInt16LE(8),
    values = {}
  let p = 10
  for (let i = 0; i < count; i++) {
    if (p + (version >= 481 ? 8 : 7) > b.length) throw Error('YSVR truncated')
    p++
    if (version >= 481) p++
    p += 2
    const id = b.readUInt16LE(p)
    p += 2
    const type = b[p++],
      dims = b[p++]
    if (dims > 16 || p + dims * 4 > b.length) throw Error('YSVR dimensions')
    p += dims * 4
    let value
    if (type && p + (type === 3 ? 2 : 8) > b.length) throw Error('YSVR value truncated')
    if (type === 1) {
      value = Number(b.readBigInt64LE(p))
      p += 8
    } else if (type === 2) {
      value = b.readDoubleLE(p)
      p += 8
    } else if (type === 3) {
      const n = b.readUInt16LE(p)
      p += 2
      if (p + n > b.length) throw Error('YSVR string truncated')
      try {
        value = yurisExpr(b.subarray(p, p + n).toString('hex'), values)
      } catch {
        value = ''
      }
      p += n
    } else if (type !== 0) throw Error('YSVR type')
    if (type) values[(type === 3 ? 36 : 64) + ':' + id] = value
  }
  return values
}
