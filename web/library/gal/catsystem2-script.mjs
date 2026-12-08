import { utageExpression } from './utage-expression.mjs'
// Native CatScene call/next and register semantics, bounded and without eval.
export function executeCatScene(entry, ctx, { maxMessages = 0, choices = {}, onChoice, onExecuted } = {}) {
  const regs = {
      512: entry.replay ? -2 : 0,
      498: entry.replay ? 1 : 0,
      499: entry.replay ? 1 : 0,
      900: entry.recall || 0,
      ...ctx.options.initialVariables,
    },
    strings = { ...ctx.initialStrings, ...ctx.options.initialStrings },
    output = [],
    stack = [],
    visits = new Map(),
    banks = new Map(),
    bankPlanes = new Map(),
    planePriorities = new Map(),
    choiceVisits = new Map()
  let name = entry.source.toLowerCase().replace(/\.cst$/, ''),
    rows = ctx.program(name),
    pc = 0,
    executed = 0,
    messages = 0,
    blocks = [],
    ended = false
  const diagnostic = (row, cmd, detail) =>
      output.push({ ...row, type: 48, text: 'native_diagnostic ' + cmd + ' ' + detail }),
    expand = (s) =>
      String(s).replace(/\$str(\d+)/gi, (all, n) => (Object.hasOwn(strings, n) ? strings[n] : all)),
    value = (s, row, current = 0) => {
      try {
        const text = expand(s)
          .replace(/#(\d+)/g, (_, n) => String(regs[n] || 0))
          .replace(/@/g, String(current))
          .replace(/\$([\da-f]{8})\b/gi, (_, n) => String(parseInt(n, 16)))
        const n = Number(utageExpression(text))
        if (!Number.isFinite(n)) throw Error('nonfinite')
        return n
      } catch {
        diagnostic(row, 'expression', String(s))
        return 0
      }
    },
    target = (s, row) => {
      const n = expand(s)
        .replace(/\.cst$/i, '')
        .toLowerCase()
      if (!ctx.hasProgram(n)) {
        diagnostic(row, 'script', n)
        return null
      }
      return n
    },
    jump = (dest, row, call = false) => {
      const n = target(dest, row)
      if (!n) return false
      const visitsNow = (visits.get(n) || 0) + 1
      visits.set(n, visitsNow)
      if (visitsNow > ctx.options.maxVisits || stack.length >= 64) {
        diagnostic(row, 'loop-or-call-limit', n)
        ended = true
        return false
      }
      if (call) stack.push({ name, rows, pc, blocks })
      name = n
      rows = ctx.program(n)
      pc = 0
      blocks = []
      return true
    }
  if (!rows) throw Error('CatSystem2 entry absent: ' + name)
  while (!ended && executed++ < ctx.options.maxCommands) {
    if (pc >= rows.length) {
      if (stack.length) {
        ;({ name, rows, pc, blocks } = stack.pop())
        continue
      }
      break
    }
    const row = rows[pc++],
      source = { source: name + '.cst', offset: row.offset, type: row.type }
    if (row.type !== 48) {
      if (row.type === 32 || row.type === 33) output.push({ ...source, text: expand(row.text) })
      else if (row.type === 2) {
        output.push({ ...source, text: '' })
        messages++
        if (maxMessages && messages >= maxMessages) break
      } else diagnostic(source, 'record-type', String(row.type))
      continue
    }
    let s = row.text.trim()
    // Native conditions may contain nested parentheses and inline assignments.
    if (/^if\s*\(/i.test(s)) {
      const start = s.indexOf('(')
      let depth = 1,
        end = start + 1
      for (; end < s.length && depth; end++) {
        if (s[end] === '(') depth++
        else if (s[end] === ')') depth--
      }
      if (depth) {
        diagnostic(source, 'condition', s)
        continue
      }
      const yes = !!value(s.slice(start + 1, end - 1), source),
        rest = s.slice(end).trim()
      if (!rest) {
        blocks.push(yes)
        continue
      }
      if (blocks.includes(false) || !yes) continue
      s = rest
    } else if (/^endif\b/i.test(s)) {
      if (!blocks.length) diagnostic(source, 'endif', 'unmatched')
      else blocks.pop()
      continue
    } else if (/^else\b/i.test(s)) {
      if (blocks.length) blocks[blocks.length - 1] = !blocks.at(-1)
      else diagnostic(source, 'else', 'unmatched')
      continue
    } else if (blocks.includes(false)) continue
    if (s.startsWith('(') && s.endsWith(')')) s = s.slice(1, -1).trim()
    let m = /^#(\d+)\s*(\+\+|--)$/.exec(s)
    if (m) {
      regs[m[1]] = (regs[m[1]] || 0) + (m[2] === '++' ? 1 : -1)
      continue
    }
    m = /^#(\d+)\s*([+\-*/%]?)=\s*(.*)$/.exec(s)
    if (m) {
      const n = value(m[3], source)
      regs[m[1]] = m[2] ? value((regs[m[1]] || 0) + m[2] + n, source) : n
      continue
    }
    s = expand(s)
    const args = s.split(/\s+/),
      op = args.shift().toLowerCase()
    if (op === 'fselect') {
      const options = []
      while (pc < rows.length && rows[pc].type === 48) {
        const m = /^\s*(\d+)\s+(\S+)\s+(.+?)\s*$/.exec(rows[pc].text)
        if (!m) break
        options.push({ value: Number(m[1]), target: expand(m[2]), text: expand(m[3]) })
        pc++
        if (options.length > 32) break
      }
      if (args.length || !options.length || options.length > 32 || options.some(o => !Number.isSafeInteger(o.value)) || new Set(options.map(o => o.value)).size !== options.length) {
        diagnostic(source, 'fselect-invalid', s)
        break
      }
      const site = name + ':' + row.offset, visit = (choiceVisits.get(site) || 0) + 1
      choiceVisits.set(site, visit)
      const choice = { key: site + ':' + visit, source: name + '.cst', offset: row.offset, options }
      // The selected and unselected runs flush at exactly the same boundary,
      // including pending image/audio commands without a new paragraph.
      output.push({ ...source, text: '', choiceBoundary: true })
      if (!Object.hasOwn(choices, choice.key)) {
        if (onChoice) onChoice(choice)
        else diagnostic(source, 'choice-selection-needed', choice.key)
        break
      }
      const selected = options.find(o => o.value === choices[choice.key])
      if (!selected) { diagnostic(source, 'fselect-value', String(choices[choice.key])); break }
      if (!jump(selected.target, source)) break
      continue
    }
    if (op === 'str' || op === 'strvar') {
      strings[args.shift()] = args.join(' ')
      continue
    }
    if (op === 'strcmp') {
      regs[args[0]] = String(args[1] ?? '') === String(args[2] ?? '') ? 0 : 1
      continue
    }
    if (op === 'call') {
      jump(args[0], source, true)
      continue
    }
    if (op === 'ret' || op === 'return') {
      if (stack.length) ({ name, rows, pc, blocks } = stack.pop())
      else ended = true
      continue
    }
    if (op === 'next') {
      const n = target(args[0], source)
      if (!n) break
      // Keep narrative boundaries; implementation fragments and replay helpers stay inline.
      if (!entry.replay && !n.startsWith('sw_') && ctx.sceneIds.has(n) && n !== entry.source.toLowerCase()) {
        output.push({ ...source, text: 'next ' + n })
        break
      }
      jump(n, source)
      continue
    }
    if (op === 'end_of_kaisou') {
      if (entry.replay) {
        ended = true
        continue
      }
      continue
    }
    if (['exit', 'end', 'endkcs'].includes(op)) {
      ended = true
      continue
    }
    if (op === 'getfbit') {
      const [dest, bits, index] = args
      regs[dest] = ((regs[bits] || 0) >>> value(index, source)) & 1
      continue
    }
    if (op === 'setfbit') {
      const [dest, index, bit] = args,
        mask = 2 ** value(index, source)
      regs[dest] = value(bit, source) ? (regs[dest] || 0) | mask : (regs[dest] || 0) & ~mask
      continue
    }
    if (op === 'initialize_header') {
      diagnostic(source, 'native-initializer', 'KCS helper not executed; configured defaults retained')
      continue
    }
    if (op === 'cgreg') continue
    if (
      ['pcm', 'bgm', 'se'].includes(op) &&
      (args[0] === 'arc' || (/^\d+$/.test(args[0]) && args[1] === 'arc'))
    )
      continue
    let translated = s.replace(/#(\d+)/g, (_, n) => (Object.hasOwn(regs, n) ? String(regs[n]) : '#' + n))
    translated = translated.replace(/^(bg|cg|fg|eg)\s+(\d+)\s+(\d+)\s+fade\s+/, '$1 $2 m2fade $3 ')
    const bank = /^(bg|cg|fg|eg)\s+(\d+)\b(.*)$/.exec(translated)
    if (bank) {
      const base = { bg: 0, cg: 1000, fg: 20000, eg: 30000 }[bank[1]],
        id = base + Number(bank[2])
      const key = bank[1] + ':' + bank[2],
        rest = bank[3].trim().split(/\s+/)
      banks.set(key, id)
      if (!bankPlanes.has(key) || !bank[3].trim()) bankPlanes.set(key, ctx.imagePlanes?.[key] ?? 0)
      // The collected native CST dialect uses load(name, x, y, plane).
      // Keep a bank's explicit parent for subsequent plane commands.
      if (
        rest.length >= 4 &&
        (ctx.media?.[rest[0]?.toLowerCase() + '.hg3'] || rest[0]?.includes(',')) &&
        /^\d+$/.test(rest[3])
      )
        bankPlanes.set(key, Number(rest[3]))
      const priority = planePriorities.get(bankPlanes.get(key))
      if (priority !== undefined) output.push({ ...source, text: 'pl ' + id + ' pri ' + priority })
      translated = bank[1] + ' ' + id + bank[3]
    }
    // Image banks are distinct even when the native bank numbers match. pl acts on their parent plane.
    const plane = /^pl\s+(\d+)\s*(.*)$/.exec(translated)
    if (plane && !/^\$[\da-f]{8}/i.test(plane[2])) {
      const priority = /^pri\s+(.+)$/.exec(plane[2])
      if (priority) planePriorities.set(Number(plane[1]), value(priority[1], source))
      for (const [bank, id] of banks)
        if ((bankPlanes.get(bank) ?? ctx.imagePlanes?.[bank] ?? 0) === Number(plane[1]))
          output.push({ ...source, text: 'pl ' + id + (plane[2] ? ' ' + plane[2] : '') })
      continue
    }
    output.push({ ...source, text: translated })
  }
  if (executed >= ctx.options.maxCommands)
    diagnostic(
      { source: name + '.cst', offset: rows[Math.max(0, pc - 1)]?.offset },
      'execution-limit',
      String(ctx.options.maxCommands),
    )
  onExecuted?.(Math.min(executed, ctx.options.maxCommands))
  return output
}
