// HCB bytecode layout and instruction semantics checked against akerou/fvp,
// rfvp and jfvp development references; no external VM/runtime is used.
const SIZES = [
  [640, 480],
  [800, 600],
  [1024, 768],
  [1280, 960],
  [1600, 1200],
  [640, 480],
  [1024, 576],
  [1024, 640],
  [1280, 720],
  [1280, 800],
  [1440, 810],
  [1440, 900],
  [1680, 945],
  [1680, 1050],
  [1920, 1080],
  [1920, 1200],
]
export function fvpProgram(b, { encoding = 'shift_jis' } = {}) {
  const decoder = new TextDecoder(encoding, { fatal: true }),
    end = b.readUInt32LE(0)
  if (end < 4 || end + 13 > b.length) throw Error('HCB header bounds')
  let p = end
  const entry = b.readUInt32LE(p),
    globals = b.readUInt16LE(p + 4) + b.readUInt16LE(p + 6),
    mode = b[p + 8]
  p += 10
  const str = () => {
      const n = b[p++]
      if (p + n > b.length) throw Error('HCB string bounds')
      const s = decoder.decode(b.subarray(p, p + n)).replace(/\0.*$/s, '')
      p += n
      return s
    },
    title = str(),
    count = b.readUInt16LE(p)
  p += 2
  if (count > 4096) throw Error('HCB syscall count')
  const syscalls = Array.from({ length: count }, () => {
      const args = b[p++],
        name = str()
      return { args, name }
    }),
    instructions = new Map(),
    functions = [],
    strings = []
  let fn
  for (p = 4; p < end; ) {
    const at = p,
      op = b[p++],
      args = []
    if (op === 1) {
      args.push(b[p++], b[p++])
      fn = { at, args: args[0], locals: args[1], strings: [], syscalls: [] }
      functions.push(fn)
    } else if ([2, 6, 7, 10].includes(op)) {
      args.push(b.readInt32LE(p))
      p += 4
    } else if ([3, 11, 15, 17, 21, 23].includes(op)) {
      args.push(op === 11 ? b.readInt16LE(p) : b.readUInt16LE(p))
      p += 2
    } else if ([12, 16, 18, 22, 24].includes(op)) args.push(b.readInt8(p++))
    else if (op === 13) {
      args.push(b.readFloatLE(p))
      p += 4
    } else if (op === 14) {
      args.push(str())
      strings.push({ at, text: args[0] })
      fn?.strings.push({ at, text: args[0] })
    } else if (op > 39) throw Error(`HCB opcode unsupported @${at}: 0x${op.toString(16)}`)
    if (p > end) throw Error('HCB instruction truncated @' + at)
    if (op === 3) {
      if (!syscalls[args[0]]) throw Error('HCB unknown syscall @' + at)
      fn?.syscalls.push({ at, ...syscalls[args[0]] })
    }
    instructions.set(at, { at, op, args, next: p, function: fn?.at ?? 4 })
  }
  if (!instructions.has(entry)) throw Error('HCB entry not an instruction')
  return { entry, globals, title, stage: SIZES[mode] || [1280, 720], mode, syscalls, instructions, functions, strings }
}
export function runFvp(
  program,
  {
    entry = program.entry,
    globals = new Map(),
    onCall = () => null,
    onFunction = null,
    maxOps = 2000000,
    maxCalls = 100000,
    args = [],
    stop = null,
    captureCalls = true,
  } = {},
) {
  const code = program.instructions,
    stack = [...args, { base: 0, sp: args.length, args: args.length, ret: null }],
    calls = []
  let base = stack.length,
    pc = entry,
    result = null,
    ops = 0,
    callCount = 0,
    halted = false
  const pop = () => {
      if (stack.length <= base) throw Error('HCB stack underflow @' + pc)
      return stack.pop()
    },
    get = (i) => stack[base + i] ?? null,
    set = (i, v) => {
      if (base + i < 0 || base + i > 32768) throw Error('HCB local bounds @' + pc)
      stack[base + i] = v
    },
    truth = (v) => v !== null && v !== false && v !== undefined,
    table = (v) => (v instanceof Map ? v : new Map())
  while (pc !== null && !halted) {
    if (++ops > maxOps)
      throw Error('HCB operation limit @' + pc + ' function ' + program.instructions.get(pc)?.function)
    if (stack.length > 32768) throw Error('HCB stack size limit')
    const ins = code.get(pc)
    if (!ins) throw Error('HCB invalid jump @' + pc)
    pc = ins.next
    const a = ins.args[0],
      op = ins.op
    if (op === 0) continue
    if (op === 1) {
      const frame = stack[base - 1]
      if (!frame || typeof frame !== 'object') throw Error('HCB frame invalid')
      frame.args = a
      for (let i = 0; i < ins.args[1]; i++) stack.push(null)
    } else if (op === 2) {
      const argc = code.get(a)?.args[0] || 0,
        override = onFunction?.(
          { entry: a, args: stack.slice(stack.length - argc), at: ins.at, next: pc },
          { globals, program },
        )
      if (override?.handled) {
        stack.length -= argc
        result = override.result ?? null
        continue
      }
      stack.push({ base, sp: stack.length, ret: pc, args: 0 })
      base = stack.length
      pc = a
    } else if (op === 3) {
      const def = program.syscalls[a]
      if (def.args > stack.length - base) throw Error('HCB syscall argument underflow @' + ins.at)
      const values = stack.splice(stack.length - def.args, def.args)
      const call = { ...def, args: values, at: ins.at, function: ins.function }
      if (captureCalls && ++callCount > maxCalls) throw Error('HCB captured syscall count limit @' + ins.at)
      if (captureCalls) calls.push(call)
      result = onCall(call, { globals, program }) ?? null
      if (stop?.(call)) halted = true
    } else if (op === 4 || op === 5) {
      result = op === 5 ? pop() : null
      const frame = stack[base - 1]
      if (!frame || typeof frame !== 'object') throw Error('HCB return frame invalid')
      stack.length = frame.sp - frame.args
      pc = frame.ret
      base = frame.base
    } else if (op === 6) pc = a
    else if (op === 7) {
      if (!truth(pop())) pc = a
    } else if (op === 8) stack.push(null)
    else if (op === 9) stack.push(true)
    else if (op >= 10 && op <= 14) stack.push(a)
    else if (op === 15) stack.push(globals.get(a) ?? null)
    else if (op === 16) stack.push(get(a))
    else if (op === 17) {
      const key = pop()
      stack.push(table(globals.get(a)).get(key) ?? null)
    } else if (op === 18) {
      const key = pop()
      stack.push(table(get(a)).get(key) ?? null)
    } else if (op === 19) stack.push(stack.at(-1) ?? null)
    else if (op === 20) {
      stack.push(result)
      result = null
    } else if (op === 21) globals.set(a, pop())
    else if (op === 22) set(a, pop())
    else if (op === 23 || op === 24) {
      const value = pop(),
        key = pop(),
        t = table(op === 23 ? globals.get(a) : get(a))
      t.set(key, value)
      if (op === 23) globals.set(a, t)
      else set(a, t)
    } else if (op === 25) {
      const v = pop()
      stack.push(typeof v === 'number' ? -v : v)
    } else {
      const b = pop(),
        a = pop()
      let v
      if (op === 26)
        v =
          typeof a === 'string' || typeof b === 'string'
            ? String(a ?? '') + String(b ?? '')
            : (Number(a) || 0) + (Number(b) || 0)
      else if (op === 27) v = (Number(a) || 0) - (Number(b) || 0)
      else if (op === 28) v = (Number(a) || 0) * (Number(b) || 0)
      else if (op === 29) v = b ? (Number.isInteger(a) && Number.isInteger(b) ? Math.trunc(a / b) : a / b) : null
      else if (op === 30) v = b ? a % b : null
      else if (op === 31) v = ((Number(a) || 0) & (1 << (Number(b) || 0))) !== 0 ? true : null
      else if (op === 32) v = truth(a) && truth(b) ? true : null
      else if (op === 33) v = truth(a) || truth(b) ? true : null
      else if (op === 34) v = a === b ? true : null
      else if (op === 35) v = a !== b ? true : null
      else if (op === 36) v = a > b ? true : null
      else if (op === 37) v = a >= b ? true : null
      else if (op === 38) v = a < b ? true : null
      else if (op === 39) v = a <= b ? true : null
      stack.push(v ?? null)
    }
  }
  return { calls, globals, result, ops, halted, pc }
}
