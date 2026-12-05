// Bounded data-only native script expressions; never JavaScript eval/Function.
export function nativeExpression(source, vars = {}, unknown = () => {}) {
  const text = String(source ?? '0'),
    re =
      /\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\$[0-9a-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)|[#_\p{L}\uFF10-\uFF19][#\w\p{L}\p{N}]*(?:\[[^\]]+\])?|==|!=|>=|<=|&&|\|\||[()+\-*/%!<>,])/uy,
    tokens = []
  let at = 0,
    m
  while (at < text.length) {
    re.lastIndex = at
    m = re.exec(text)
    if (!m) {
      if (!text.slice(at).trim()) break
      throw Error('Unsupported native expression: ' + text)
    }
    tokens.push(m[1])
    at = re.lastIndex
    if (tokens.length > 2048) throw Error('Native expression token limit')
  }
  let p = 0,
    depth = 0
  const precedence = {
    '||': 1,
    '&&': 2,
    '==': 3,
    '!=': 3,
    '>': 4,
    '<': 4,
    '>=': 4,
    '<=': 4,
    '+': 5,
    '-': 5,
    '*': 6,
    '/': 6,
    '%': 6,
  }
  const atom = () => {
    if (++depth > 128) throw Error('Native expression nesting limit')
    const t = tokens[p++]
    let v
    if (t === undefined) throw Error('Native expression missing operand')
    if (t === '!') v = !atom()
    else if (t === '-') v = -Number(atom())
    else if (t === '+') v = Number(atom())
    else if (t === '(') {
      v = expr(0)
      if (tokens[p++] !== ')') throw Error('Native expression unclosed bracket')
    } else if (/^['"]/.test(t)) v = t.slice(1, -1).replace(/\\(["'\\])/g, '$1')
    else if (/^\$/.test(t)) v = parseInt(t.slice(1), 16)
    else if (/^(?:\d|\.\d)/.test(t)) v = Number(t)
    else if (/^(true|false|null)$/i.test(t))
      v = t.toLowerCase() === 'true' ? true : t.toLowerCase() === 'false' ? false : null
    else if (Object.hasOwn(vars, t)) v = vars[t]
    else {
      unknown(t)
      v = 0
    }
    depth--
    return v
  }
  const expr = (min) => {
    let a = atom()
    while (p < tokens.length && (precedence[tokens[p]] || 0) > min) {
      const op = tokens[p++],
        b = expr(precedence[op])
      a =
        op === '||'
          ? a || b
          : op === '&&'
            ? a && b
            : op === '=='
              ? String(a) === String(b)
              : op === '!='
                ? String(a) !== String(b)
                : op === '>'
                  ? a > b
                  : op === '<'
                    ? a < b
                    : op === '>='
                      ? a >= b
                      : op === '<='
                        ? a <= b
                        : op === '+'
                          ? typeof a === 'string' || typeof b === 'string'
                            ? String(a) + String(b)
                            : Number(a) + Number(b)
                          : op === '-'
                            ? Number(a) - Number(b)
                            : op === '*'
                              ? Number(a) * Number(b)
                              : op === '/'
                                ? b
                                  ? Number(a) / Number(b)
                                  : 0
                                : b
                                  ? Number(a) % Number(b)
                                  : 0
    }
    return a
  }
  const v = expr(0)
  if (p !== tokens.length) throw Error('Native expression trailing data')
  return v
}
export function nativeAssignment(source, vars, unknown) {
  const s = String(source).trim()
  let m = /^([#_\p{L}\uFF10-\uFF19][#\w\p{L}\p{N}]*(?:\[[^\]]+\])?)\s*(\+\+|--|[+\-*/]?=)\s*(.*)$/u.exec(s)
  if (!m) throw Error('Unsupported native assignment: ' + s)
  const [, key, op, rest] = m,
    old = vars[key] ?? 0,
    v = op === '++' ? old + 1 : op === '--' ? old - 1 : nativeExpression(rest, vars, unknown)
  vars[key] =
    op === '=' || op === '++' || op === '--'
      ? v
      : op === '+='
        ? old + v
        : op === '-='
          ? old - v
          : op === '*='
            ? old * v
            : op === '/='
              ? v
                ? old / v
                : 0
              : v
  return vars[key]
}
// Translate the native simple variable operations to the player's data-only VM.
// Complex expressions remain explicitly diagnosed by the caller.
export function nativeSetCommand(source) {
  const m = /^([#_\p{L}\p{N}][#\w\p{L}\p{N}]*)\s*(\+\+|--|[+\-*/]?=)\s*(.*)$/u.exec(String(source).trim())
  if (!m) return null
  const [, key, op, right] = m,
    calc = { '=': 'set', '+=': 'add', '-=': 'sub', '*=': 'mul', '/=': 'div', '++': 'add', '--': 'sub' }[op]
  if (op === '++' || op === '--') return { op: 'set', var: key, calc, value: 1 }
  if (/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$|^['"][\s\S]*['"]$|^(?:true|false)$/i.test(right))
    return { op: 'set', var: key, calc, value: nativeExpression(right) }
  if (/^[#_\p{L}\p{N}][#\w\p{L}\p{N}]*$/u.test(right)) return { op: 'set', var: key, calc, valueVar: right }
  return null
}
export function nativeTest(source) {
  const m = /^\s*([#_\p{L}\p{N}][#\w\p{L}\p{N}]*)\s*(===|!==|==|!=|>=|<=|>|<)\s*(.*?)\s*$/u.exec(String(source))
  if (!m) return null
  const [, key, op, right] = m
  if (/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$|^['"][\s\S]*['"]$|^(?:true|false)$/i.test(right))
    return { var: key, op, value: nativeExpression(right) }
  if (/^[#_\p{L}\p{N}][#\w\p{L}\p{N}]*$/u.test(right)) return { var: key, op, valueVar: right }
  return null
}
