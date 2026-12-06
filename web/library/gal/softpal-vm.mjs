// Bounded Sv20 interpreter. Operand/call contracts: SoftPAL and sena-rs reverse notes.
// Host calls are data operations only: no native executable, DLL, filesystem writes or external processes.
const ARITY = [0, 2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 1, 2, 2, 2, 2, 2, 2, 2, 2, 1, 0, 0, 2, 0, 0, 2, 2, 2, 1, 1, 1, 1, 1]
export function softpalProgram(code, point, file, text, memory, encoding = 'shift_jis') {
  if (
    code.toString('ascii', 0, 4) !== 'Sv20' ||
    point.length < 16 ||
    point.length % 4 ||
    !/^[$_]POINT_LIST_$/.test(point.toString('ascii', 0, 12)) ||
    file.length < 16 ||
    text.length < 16 ||
    memory.length % 4
  )
    throw Error('Softpal native table signature')
  const decode = new TextDecoder(encoding, { fatal: true }),
    string = (b, off) => {
      if (!Number.isInteger(off) || off < 0 || off >= b.length) return ''
      const end = b.indexOf(0, off)
      if (end < 0) throw Error('Softpal unterminated string @' + off)
      return decode.decode(b.subarray(off, end))
    },
    words = (b, start = 0) => Array.from({ length: (b.length - start) / 4 }, (_, i) => b.readInt32LE(start + i * 4)),
    names = Array.from(
      { length: file.readUInt32LE(12) },
      (_, i) => decode.decode(file.subarray(16 + i * 32, 48 + i * 32)).split('\0')[0],
    ),
    instructions = new Map(),
    points = words(point, 16)
      .reverse()
      .map((n) => (n === -1 ? null : n + 12))
  if (file.length !== 16 + names.length * 32) throw Error('Softpal FILE layout unsupported')
  for (let at = 12; at < code.length; ) {
    const pc = at,
      word = code.readUInt32LE(at),
      op = word & 65535,
      n = ARITY[op]
    at += 4
    if (word >>> 16 !== 1 || n === undefined || at + n * 4 > code.length)
      throw Error('Softpal opcode bounds @0x' + pc.toString(16))
    const args = Array.from({ length: n }, (_, i) => code.readUInt32LE(at + 4 * i))
    at += n * 4
    instructions.set(pc, { pc, op, args, next: at })
  }
  // -1 is an unused label slot, not address 11. Keep its number for all later references.
  for (const pc of points)
    if (pc !== null && !instructions.has(pc)) throw Error('Softpal POINT target outside code: ' + pc)
  return {
    instructions,
    points,
    names,
    memory: words(memory),
    entry: code.readUInt32LE(8),
    text: (n) => (n === 0xfffffff || n < 0 ? '' : string(text, n + 4)),
  }
}
export function softpalRun(
  program,
  { entry = program.entry, host = () => 0, maxCommands = 500000, initialState, stopAt, maxCalls = 128 } = {},
) {
  const state = initialState
      ? structuredClone(initialState)
      : { vars: [], user: [], system: [], temp: [], memory: [...program.memory], stack: [], arguments: [], base: 0 },
    s = state,
    returns = [],
    counts = {}
  let pc = entry,
    executed = 0,
    halt = 'return'
  const bounded = (n) => {
      if (!Number.isInteger(n) || n < 0 || n > 2000000)
        throw Error('Softpal memory bounds ' + n + ' @0x' + pc.toString(16))
      return n
    },
    pop = () => {
      if (!s.stack.length) throw Error('Softpal stack underflow @0x' + pc.toString(16))
      return s.stack.pop()
    },
    loc = (raw) => {
      const type = raw >>> 28,
        lo = raw & 65535,
        bank = (raw >>> 16) & 4095,
        v = s.vars[lo] || 0
      if (type === 1) return [s.user, bounded(v)]
      if (type === 2) return [s.system, bounded(v)]
      if (type === 3) return [s.stack, bounded(lo)]
      if (type === 4) return [s.vars, lo]
      if (type === 5) return [s.temp, bounded((bank ? bank + s.base : 0) + v)]
      if (type === 6 || type === 7) {
        const b = type === 7 ? ((s.memory[bank + 4] || 0) >>> 16) & 4095 : bank
        return [s.memory, bounded(b + v + 4)]
      }
      if (type === 8) {
        if (lo < 1 || lo > s.arguments.length) throw Error('Softpal argument bounds @0x' + pc.toString(16))
        return [s.arguments, s.arguments.length - lo]
      }
      if (type === 9) return [s, 'base']
      return null
    },
    get = (raw) => {
      const a = loc(raw)
      return a ? a[0][a[1]] || 0 : raw | 0
    },
    set = (raw, value) => {
      const a = loc(raw)
      if (a) a[0][a[1]] = value | 0
    },
    jump = (id) => {
      const target = program.points[id - 1]
      if (target === null) throw Error('Softpal unused point ' + id + ' @0x' + pc.toString(16))
      if (target === undefined) throw Error('Softpal point ' + id + ' @0x' + pc.toString(16))
      pc = target
    },
    binary = (op, a, b) => {
      switch (op) {
        case 2:
          return a + b
        case 3:
          return a - b
        case 4:
          return Math.imul(a, b)
        case 5:
          if (!b) throw Error('Softpal division by zero')
          return Math.trunc(a / b)
        case 6:
          return a & b
        case 7:
          return a | b
        case 8:
          return a ^ b
        case 12:
          return +(a === b)
        case 13:
          return +(a !== b)
        case 14:
          return +(a <= b)
        case 15:
          return +(a >= b)
        case 16:
          return +(a < b)
        case 17:
          return +(a > b)
        case 18:
          return +(!!a || !!b)
        case 19:
          return +(!!a && !!b)
        case 26:
          if (!b) throw Error('Softpal modulo by zero')
          return a % b
        case 27:
          return a << b
        case 28:
          return a >>> b
        default:
          throw Error('Softpal binary opcode')
      }
    }
  const api = {
    state: s,
    get,
    set,
    pop,
    push: (n) => s.stack.push(n | 0),
    program,
    jump,
    call: (id) => {
      returns.push(pc)
      jump(id)
    },
    return: () => {
      if (returns.length) pc = returns.pop()
      else pc = -1
    },
    stop: (reason) => {
      pc = -1
      halt = reason
    },
    get pc() {
      return pc
    },
    get depth() {
      return returns.length
    },
  }
  while (pc >= 0) {
    if (++executed > maxCommands) throw Error('Softpal command budget @0x' + pc.toString(16))
    if (returns.length > maxCalls || s.stack.length > 100000) throw Error('Softpal call/stack limit')
    const ins = program.instructions.get(pc)
    if (!ins) throw Error('Softpal missing instruction @0x' + pc.toString(16))
    if (stopAt?.(ins, api)) {
      halt = 'boundary'
      break
    }
    pc = ins.next
    const { op, args: a } = ins
    if (op === 1) set(a[0], get(a[1]))
    else if ((op >= 2 && op <= 8) || (op >= 12 && op <= 19) || (op >= 26 && op <= 28))
      set(a[0], binary(op, get(a[0]), get(a[1])))
    else if (op === 9) jump(get(a[0]))
    else if (op === 10) {
      if (!get(a[1])) jump(a[0])
    } else if (op === 11) {
      returns.push(pc)
      jump(get(a[0]))
    } else if (op === 20) s.vars[a[0] & 65535] = +!(s.vars[a[0] & 65535] || 0)
    else if (op === 21) {
      halt = 'end'
      break
    } else if (op === 22 || op === 25) {
    } else if (op === 23) {
      counts[a[0]] = (counts[a[0]] || 0) + 1
      const result = host(a[0], api, ins)
      if (result !== undefined) s.vars[bounded(a[1])] = result | 0
    } else if (op === 24) {
      if (!returns.length) break
      pc = returns.pop()
    } else if (op === 29) s.vars[a[0] & 65535] = -(s.vars[a[0] & 65535] || 0)
    else if (op === 30) set(a[0], pop())
    else if (op === 31) s.stack.push(get(a[0]))
    else if (op === 32) {
      const n = bounded(get(a[0]))
      if (n > s.stack.length) throw Error('Softpal enter stack')
      for (let i = 0; i < n; i++) s.arguments.push(pop())
      s.stack.push(s.arguments.length)
    } else if (op === 33) {
      const n = bounded(get(a[0]))
      if (n > s.arguments.length) throw Error('Softpal leave stack')
      const marker = pop()
      if (marker !== s.arguments.length)
        throw Error(
          'Softpal frame stack mismatch @0x' + ins.pc.toString(16) + ': ' + marker + ' != ' + s.arguments.length,
        )
      s.arguments.length -= n
    }
  }
  return { state: s, executed, counts, halt, pc }
}
