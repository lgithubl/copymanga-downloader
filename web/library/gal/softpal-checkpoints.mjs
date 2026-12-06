// Conservative data-flow for checkpoint names: literals, register copies and
// forwarded function arguments only. No native host calls or game execution.
import { SOFTPAL_CALLS, SOFTPAL_REGISTERED_CALLS } from './softpal-calls.mjs'
export function softpalCheckpoints(program, functions, callableNarrative) {
  const byEntry = new Map(functions.map((f) => [f.entry, f])),
    summaries = new Map(),
    visiting = new Set(),
    hits = []
  const parameter = (n) => ({ parameter: n }),
    substitute = (value, args) => (value?.parameter ? args[value.parameter - 1] : value)
  const scan = (fn, depth = 0) => {
    if (!fn || depth > 32 || visiting.has(fn.entry)) return []
    if (summaries.has(fn.entry)) return summaries.get(fn.entry)
    visiting.add(fn.entry)
    const registers = new Map(),
      stack = [],
      effects = [],
      joins = new Set()
    for (const r of fn.rows)
      if ([9, 10].includes(r.op) && r.args[0] >>> 28 === 0) joins.add(program.points[r.args[0] - 1])
    const get = (raw) =>
        raw >>> 28 === 0
          ? raw
          : raw >>> 28 === 8
            ? parameter(raw & 65535)
            : raw >>> 28 === 4
              ? registers.get(raw)
              : undefined,
      set = (raw, value) => {
        if (raw >>> 28 === 4) {
          if (value === undefined) registers.delete(raw)
          else registers.set(raw, value)
        }
      },
      clear = () => {
        registers.clear()
        stack.length = 0
      },
      pop = (n) => {
        const args = stack.splice(Math.max(0, stack.length - n))
        return args.length === n
          ? args
          : Array(n - args.length)
              .fill(undefined)
              .concat(args)
      }
    for (const r of fn.rows) {
      if (joins.has(r.pc)) clear()
      const a = r.args
      if (r.op === 1) set(a[0], get(a[1]))
      else if (r.op === 31) {
        stack.push(get(a[0]))
        if (stack.length > 100000) throw Error('Softpal checkpoint abstract stack limit')
      } else if (r.op === 30) set(a[0], stack.pop())
      else if (r.op === 32) clear()
      else if (r.op === 11) {
        const callee = byEntry.get(program.points[a[0] - 1]),
          arity = callee?.rows[0]?.args[0]
        if (!Number.isInteger(arity) || arity < 0 || arity > 128) {
          clear()
          continue
        }
        const args = pop(arity)
        // A helper may forward a checkpoint; never lift a whole story or a
        // bulk-unlock routine's checkpoints into its caller as replay entries.
        if (!callableNarrative(callee)) {
          const nested = scan(callee, depth + 1)
          if (nested.length === 1)
            effects.push({
              ...nested[0],
              value: substitute(nested[0].value, args),
              pc: r.pc,
              origin: nested[0].origin ?? nested[0].pc,
            })
        }
        registers.clear()
      } else if (r.op === 23) {
        const signature = SOFTPAL_REGISTERED_CALLS[a[0]] || SOFTPAL_CALLS[a[0]]
        if (!signature) {
          clear()
          continue
        }
        const args = pop(signature[1])
        if (a[0] === 0x12000d) effects.push({ value: args.at(-1), pc: r.pc })
        registers.delete((0x40000000 | a[1]) >>> 0)
      } else if ([9, 10, 21, 24, 33].includes(r.op)) clear()
      else if (r.op === 8 && a[0] === a[1]) set(a[0], 0)
      else if (r.op !== 22 && r.op !== 25) set(a[0], undefined)
    }
    visiting.delete(fn.entry)
    summaries.set(fn.entry, effects)
    return effects
  }
  for (const fn of functions)
    for (const effect of scan(fn)) {
      const name = typeof effect.value === 'number' ? program.names[effect.value] : null
      if (!/^REP_LABEL\d+$/.test(name || '')) continue
      hits.push({
        name,
        pc: effect.pc,
        origin: effect.origin,
        fn,
        previousCalls: fn.rows.filter((r) => r.pc < effect.pc && r.op === 11),
      })
    }
  return hits
}
