// SAS5 110000 data reader. No evaluation of native code or host calls.
// Binary layout cross-checked against GARbro Sas5 and real SEC5/CZIT/DTDE records.
export class SasReader {
  constructor(data, encoding = 'shift_jis') {
    this.b = Buffer.isBuffer(data) ? data : Buffer.from(data)
    this.p = 0
    this.decoder = new TextDecoder(encoding, { fatal: true })
  }
  take(n) {
    if (!Number.isSafeInteger(n) || n < 0 || n > this.b.length - this.p) throw Error('SAS5 truncated at ' + this.p)
    const b = this.b.subarray(this.p, this.p + n)
    this.p += n
    return b
  }
  byte() {
    return this.take(1)[0]
  }
  u16() {
    return this.take(2).readUInt16LE()
  }
  u32() {
    return this.take(4).readUInt32LE()
  }
  i32() {
    return this.take(4).readInt32LE()
  }
  str() {
    return this.decoder.decode(this.take(this.count(16 * 1024 * 1024)))
  }
  cstr() {
    const n = this.b.indexOf(0, this.p)
    if (n < this.p) throw Error('SAS5 string unterminated')
    const s = this.decoder.decode(this.take(n - this.p))
    this.byte()
    return s
  }
  count(max = 300000) {
    const n = this.u32()
    if (n > max) throw Error('SAS5 count limit')
    return n
  }
  option(depth = 0) {
    if (depth > 48) throw Error('SAS5 option depth')
    const t = this.byte()
    if (t === 0) {
      const o = Object.create(null),
        n = this.count()
      for (let i = 0; i < n; i++) {
        const k = this.str()
        o[k] = this.option(depth + 1)
      }
      return o
    }
    if (t === 1) return Array.from({ length: this.count() }, () => this.option(depth + 1))
    if (t === 2) return this.i32()
    if (t === 3) return this.str()
    if (t === 4 || t === 5) return { [t === 4 ? 'resource' : 'label']: this.u32() }
    if (t === 6) return this.take(this.count(32 * 1024 * 1024)).toString('base64')
    throw Error('SAS5 option type ' + t)
  }
}
export function sasSections(data, magic = 'SEC5') {
  const r = new SasReader(data)
  if (r.take(4).toString() !== magic) throw Error('SAS5 expected ' + magic)
  const version = r.u32()
  if (version !== 110000) throw Error('SAS5 version unsupported: ' + version)
  const sections = Object.create(null)
  while (r.p < r.b.length) {
    const k = r.take(4).toString('ascii'),
      n = r.u32()
    if (sections[k]) throw Error('SAS5 duplicate section ' + k)
    sections[k] = r.take(n)
    if (k === 'ENDS') break
  }
  if (r.p !== r.b.length || !sections.ENDS) throw Error('SAS5 section termination')
  return { version, sections }
}
export function sasTypes(b, encoding) {
  const r = new SasReader(b, encoding),
    list = [],
    size = (t) => t.size
  const read = (depth = 0) => {
    if (depth > 48) throw Error('SAS5 type depth')
    const k = r.byte()
    if (k === 255) {
      const i = r.u32()
      if (!list[i]) throw Error('SAS5 type reference ' + i)
      return list[i].type
    }
    if (k === 0) {
      const primitive = r.byte(),
        n = [1, 2, 4, 8, 4, 8, 0, 0, 4][primitive]
      if (n === undefined) throw Error('SAS5 primitive ' + primitive)
      return { primitive, size: n }
    }
    if (k === 1) {
      const count = r.count(10000000),
        elem = read(depth + 1)
      return { count, elem, size: count * size(elem) }
    }
    if (k === 3) {
      const fields = Array.from({ length: r.count(10000) }, () => ({ name: r.cstr(), type: read(depth + 1) }))
      return { fields, size: fields.reduce((n, f) => n + size(f.type), 0) }
    }
    throw Error('SAS5 type ' + k)
  }
  const count = r.count(20000)
  for (let i = 0; i < count; i++) {
    const name = r.cstr()
    list.push({ name, type: read() })
  }
  if (r.p !== r.b.length) throw Error('SAS5 type trailing data')
  return list
}
export function sasResources(b, encoding) {
  const r = new SasReader(b, encoding),
    pool = r.take(r.count(64 * 1024 * 1024)),
    out = []
  const obj = () => {
    const t = r.byte()
    if ((t & 0xe0) === 0) return (t & 15) - (t & 16)
    const n = (t & 7) + 1
    if (n > 4) throw Error('SAS5 RES2 integer')
    const v = r.take(n).readIntLE(0, n)
    if ((t & 0xf8) === 0x80) return v
    if ((t & 0xf8) === 0x90) {
      const s = new SasReader(pool, encoding)
      s.p = v
      return s.str()
    }
    throw Error('SAS5 RES2 tag ' + t)
  }
  const count = r.count(500000)
  for (let i = 0; i < count; i++) {
    const name = obj(),
      type = obj(),
      kind = obj(),
      n = obj(),
      props = Object.create(null)
    if (!Number.isInteger(n) || n < 0 || n > 1000) throw Error('SAS5 resource properties')
    for (let j = 0; j < n; j++) {
      const k = obj()
      props[k] = obj()
    }
    out.push({ name, type, kind, props })
  }
  if (r.p !== r.b.length) throw Error('SAS5 RES2 trailing data')
  return out
}
export function sasProgram(data, encoding = 'shift_jis') {
  const { sections: s, version } = sasSections(data),
    code = Buffer.from(s.CODE || [])
  let key = 0
  for (let i = 0; i < code.length; i++) {
    const v = code[i]
    code[i] ^= key
    key = (key + v + 18) & 255
  }
  const r = new SasReader(s.CZIT, encoding),
    count = r.count(10000),
    sources = []
  for (let i = 0; i < count; i++) {
    const name = r.cstr(),
      offset = r.u32()
    if (offset >= code.length) throw Error('SAS5 source bounds')
    sources.push({ name, offset })
  }
  for (let i = 0; i < sources.length; i++) {
    sources[i].end = sources[i + 1]?.offset ?? code.length
    if (sources[i].end < sources[i].offset) throw Error('SAS5 source order')
  }
  return {
    version,
    code,
    sources,
    types: sasTypes(s.DTDE, encoding),
    resources: sasResources(s.RES2, encoding),
    options: new SasReader(s.OPTN, encoding).option(),
    encoding,
  }
}
// Parse expression boundaries even when its execution semantics are unknown.
const fixed = new Map([
  [8, 4],
  [9, 4],
  [11, 4],
  [12, 4],
  [14, 4],
  [15, 4],
  [18, 4],
  [19, 1],
  [20, 2],
  [21, 4],
  [22, 8],
  [23, 1],
  [24, 2],
  [25, 4],
  [26, 8],
  [27, 4],
  [28, 8],
  [32, 4],
  [41, 1],
  [42, 1],
  [83, 1],
  [85, 1],
  [88, 1],
  [89, 1],
  [90, 4],
  [96, 1],
  [97, 1],
  [112, 4],
  [120, 4],
  [121, 1],
  [123, 1],
  [254, 5],
])
export function sasExpression(data, base = 0, types = [], encoding = 'shift_jis', stopAtReturn = false) {
  const r = new SasReader(data, encoding),
    ops = []
  while (r.p < r.b.length) {
    const at = r.p,
      op = r.byte()
    let value = null
    if (fixed.has(op)) {
      const n = fixed.get(op),
        b = r.take(n)
      value =
        n === 1
          ? b.readUInt8()
          : n === 2
            ? b.readUInt16LE()
            : n === 4
              ? b.readUInt32LE()
              : n === 8
                ? Number(b.readBigInt64LE())
                : b.toString('hex')
      if (op === 19) value = b.readInt8()
      if (op === 20) value = b.readInt16LE()
      if ([9, 12, 15, 18, 21].includes(op)) value = b.readInt32LE()
      if (op === 27) value = b.readFloatLE()
      if (op === 28) value = b.readDoubleLE()
      if ([9, 12, 15, 18].includes(op)) value += base + r.p
    } else if (op === 122) {
      if (r.byte() !== 0) throw Error('SAS5 string expression type')
      value = r.decoder.decode(r.take(r.byte()))
    } else if (op === 29 || op === 30) {
      const type = r.u32(),
        t = types[type]?.type
      if (!t) throw Error('SAS5 expression type ' + type)
      const count = op === 30 ? r.count(10000000) : 1,
        raw = r.take(t.size * count)
      value = { type, count, raw: raw.toString('base64') }
      if (op === 30 && t.primitive === 0) value = r.decoder.decode(raw)
    } else if (
      !(
        [
          10, 13, 16, 17, 33, 35, 36, 37, 38, 40, 68, 80, 81, 82, 84, 86, 87, 91, 92, 93, 94, 98, 99, 100, 101, 113,
          114, 115, 116, 117, 255,
        ].includes(op) ||
        (op >= 48 && op <= 67) ||
        (op >= 128 && op <= 229)
      )
    )
      throw Error('SAS5 expression opcode 0x' + op.toString(16) + ' @' + (base + at))
    ops.push({ op, value, at: base + at, next: base + r.p })
    if (stopAtReturn && [10, 17].includes(op)) break
  }
  return ops
}
export function sasInstruction(p, at) {
  const r = new SasReader(p.code, p.encoding)
  r.p = at
  const op = r.byte()
  if (op === 0x1b) {
    const executor = r.u16(),
      args = {},
      argumentsList = []
    let n = 0
    while (true) {
      const id = r.byte()
      if (id === 255) break
      if (++n > 10000) throw Error('SAS5 argument limit')
      const len = r.u16(),
        base = r.p
      const ops = sasExpression(r.take(len), base, p.types, p.encoding)
      args[id] = ops
      argumentsList.push({ id, ops })
    }
    return { at, next: r.p, executor, args, arguments: argumentsList }
  }
  if (op === 0x1a || op === 255 || op === 0x69) return { at, next: r.p, control: op }
  r.p = at
  // At top level only Japanese/ASCII-space message bytes are text. Library
  // expressions are not turned into garbage dialogue.
  if (op !== 32 && !(op >= 0x81 && op <= 0xfd)) {
    try {
      const ops = sasExpression(p.code.subarray(at, Math.min(at + 65536, p.code.length)), at, p.types, p.encoding, true)
      if (![10, 17].includes(ops.at(-1)?.op)) throw Error('SAS5 orphan return absent @' + at)
      return { at, next: ops.at(-1).next, expression: ops }
    } catch (error) {
      let end = at
      while (end < p.code.length && ![0, 26, 27].includes(p.code[end])) end++
      const b = p.code.subarray(at, end)
      if (!b.length || [...b].some((v) => v < 32 && v !== 9 && v !== 10 && v !== 13)) throw error
      r.decoder.decode(b)
    }
  }
  while (r.p < r.b.length && ![0, 26, 27].includes(r.b[r.p])) r.p++
  const text = r.decoder.decode(r.b.subarray(at, r.p))
  if (r.b[r.p] === 0) r.p++
  return { at, next: r.p, text }
}
// Symbolic argument records use DTDE field names, not per-game numeric IDs.
export function sasValue(ops, types, variables = {}, frame = null, functions = {}, depth = 0, sharedStack = null) {
  const stack = sharedStack || []
  let fp = stack.length + 1
  const read = (x) => (x?.ref ? x.obj[x.key] : x),
    root = []
  let last
  const sequence = ops || [],
    positions = new Map(sequence.map((o, i) => [o.at, i]))
  let budget = 0
  for (let ip = 0; ip < sequence.length; ip++) {
    if (++budget > 10000) throw Error('SAS5 expression instruction limit')
    const { op, value } = sequence[ip]
    if (op === 255 || op === 10 || op === 17) break
    if (depth > 24) throw Error('SAS5 function recursion budget')
    if ([14, 15].includes(op)) {
      const fn = functions[value]
      if (!fn) throw Error('SAS5 expression function absent: ' + value)
      sasValue(fn, types, variables, null, functions, depth + 1, stack)
      continue
    }
    if (op === 86) {
      fp = stack.length + 1
      continue
    }
    if (op === 87) continue
    if (op === 88) {
      const index = fp + (value > 127 ? value - 256 : value)
      if (index < 0 || index >= stack.length) throw Error('SAS5 local argument bounds')
      stack.push(stack[index])
      continue
    }
    if (op === 89) {
      const v = stack.pop(),
        index = fp + (value > 127 ? value - 256 : value)
      if (index < 0 || index >= stack.length) throw Error('SAS5 return slot bounds')
      stack[index] = v
      continue
    }
    if ((op >= 19 && op <= 28) || op === 112 || op === 18 || op === 122) stack.push(value)
    else if (op === 29 || op === 30) stack.push(value)
    else if (op === 84) stack.push(0)
    else if (op === 32 || op === 120) {
      const t = types[value]
      if (!t) throw Error('SAS5 record type ' + value)
      const obj = { __type: value }
      root.push(obj)
      stack.push(obj)
      last = obj
    } else if (op === 41 || op === 42) stack.push(value === 2 && frame ? frame : (variables[value] ??= {}))
    else if (op === 121) {
      const obj = read(stack.at(-1))
      if (!obj || typeof obj !== 'object') throw Error('SAS5 record target')
      const fields = types[obj.__type]?.type.fields
      stack.push({ ref: true, obj, key: fields?.[value]?.name?.split('::').pop() ?? String(value) })
    } else if (op === 36 || op === 37 || op === 38) {
      let key = read(stack.pop())
      const obj = read(stack.pop())
      key = types[obj?.__type]?.type.fields?.[key]?.name?.split('::').pop() ?? key
      stack.push({ ref: true, obj: obj || {}, key })
    } else if ((op >= 48 && op <= 59) || op === 113) {
      const ref = stack.pop()
      let v = read(ref)
      if (v === undefined && [58, 59].includes(op) && ref?.ref) {
        v = {}
        ref.obj[ref.key] = v
      }
      stack.push(v ?? 0)
    } else if ((op >= 60 && op <= 68) || op === 114) {
      const raw = stack.pop(),
        v = op === 67 ? raw : read(raw),
        ref = stack.at(-1)
      if (!ref?.ref) throw Error('SAS5 property assignment')
      ref.obj[ref.key] = v
      stack.pop()
      last = ref.obj
    } else if (op === 123) {
      const obj = read(stack.at(-1)),
        field = types[obj?.__type]?.type.fields?.[value]?.name?.split('::').pop() ?? String(value)
      if (!obj) throw Error('SAS5 flag target')
      obj[field] = 1
    } else if (op === 82) stack.pop()
    else if (op === 80) stack.push(stack.at(-1))
    else if (op === 81) {
      const a = stack.pop(),
        b = stack.pop()
      stack.push(a, b)
    } else if (op === 33 || op === 35) {
    } else if (op === 40) stack.push(null)
    else if ([8, 9, 11, 12].includes(op)) {
      const jump = op === 8 || op === 9 || !!read(stack.pop())
      if (jump) {
        if (!positions.has(value)) throw Error('SAS5 expression jump outside argument')
        ip = positions.get(value) - 1
      }
    } else if (op >= 170 && op <= 197) {
      const b = read(stack.pop()),
        a = read(stack.pop())
      stack.push(
        op < 176 ? a === b : op < 182 ? a !== b : op < 186 ? a < b : op < 190 ? a > b : op < 194 ? a <= b : a >= b,
      )
    } else if (op >= 200 && op <= 203) stack.push(-Number(read(stack.pop())))
    else if (op === 204 || op === 205) stack.push(~Number(read(stack.pop())))
    else if (op === 206 || op === 207) stack.push(!read(stack.pop()))
    else if (op >= 208 && op <= 217) {
      const v = read(stack.pop())
      stack.push(op <= 212 ? !v : !!v)
    } else if (op >= 128 && op <= 147) {
      const b = Number(read(stack.pop())),
        a = Number(read(stack.pop()))
      const group = Math.floor((op - 128) / 4)
      stack.push(group === 0 ? a + b : group === 1 ? a - b : group === 2 ? a * b : group === 3 ? a / b : a % b)
    } else if (op === 116 || op === 117) {
      const b = read(stack.pop()),
        a = read(stack.pop())
      stack.push(op === 116 ? a === b : a !== b)
    } else if (op >= 218 && op <= 229) stack.push(Number(read(stack.pop())))
    else throw Error('SAS5 expression execution 0x' + op.toString(16))
  }
  return read(stack.at(-1)) ?? last ?? root.at(-1)
}
export function sasRecord(p, ins, variables = {}) {
  const record = sasValue(ins.args[1], p.types, variables),
    type = p.types[record?.__type]
  return { name: type?.name || '', record: record || {}, target: sasValue(ins.args[2], p.types, variables) }
}

export function sasMacroDefaults(p, target, record) {
  // The library's initial CalcCmd fills omitted c_/v_ arguments. Evaluate only
  // this bounded expression, never execute its native procedure or host calls.
  if (!Number.isInteger(target) || target < 0 || target >= p.code.length) return record
  try {
    const first = sasInstruction(p, target)
    if (first.executor === 16) {
      let condition = true
      for (const arg of first.arguments) {
        if (arg.id === 0) condition = !!sasValue(arg.ops, p.types, {}, record)
        else if (condition) sasValue(arg.ops, p.types, {}, record)
      }
    }
  } catch {}
  return record
}
