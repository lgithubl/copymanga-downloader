// Declarative TJS values only. Never evaluate game code or arbitrary expressions.
function arithmetic(s) {
  const m = /^([+-]?(?:0x[0-9a-f]+|\d+(?:\.\d+)?))/i.exec(s)
  let values = [Number(m[1])],
    ops = []
  for (const t of s.slice(m[0].length).matchAll(/([-+*/])\s*(0x[0-9a-f]+|\d+(?:\.\d+)?)/gi)) {
    const n = Number(t[2])
    if (t[1] === '*') values[values.length - 1] *= n
    else if (t[1] === '/') values[values.length - 1] /= n
    else {
      ops.push(t[1])
      values.push(n)
    }
  }
  return values.slice(1).reduce((v, n, i) => (ops[i] === '+' ? v + n : v - n), values[0])
}
export function parseKagData(source) {
  const s = String(source).replace(/^\uFEFF/, ''),
    constants = { 'KAGEnvImage.SHOW': 3, 'KAGEnvImage.CLEAR': 0, 'KAGEnvImage.INVISIBLE': 1, FLAG_STAND: 1 }
  let p = 0,
    nodes = 0
  const fail = (message) => {
    throw Error('KAG data @' + p + ': ' + message)
  }
  function skip() {
    for (;;) {
      while (/\s/.test(s[p] || '') && p < s.length) p++
      if (s.startsWith('//', p)) {
        p = s.indexOf('\n', p)
        if (p < 0) p = s.length
      } else if (s.startsWith('/*', p)) {
        const end = s.indexOf('*/', p + 2)
        if (end < 0) fail('comment truncated')
        p = end + 2
      } else break
    }
  }
  function string() {
    const q = s[p++]
    let out = ''
    while (p < s.length) {
      const c = s[p++]
      if (c === q) return out
      if (c === '\\') {
        const v = s[p++]
        out += { n: '\n', r: '\r', t: '\t' }[v] ?? v
      } else out += c
    }
    fail('string truncated')
  }
  function value(depth = 0) {
    skip()
    if (++nodes > 300000 || depth > 64) fail('limits')
    const c = s[p]
    if (c === '"' || c === "'") return string()
    if (c === '[' || s.startsWith('%[', p)) {
      const dict = c === '%'
      p += dict ? 2 : 1
      const out = dict ? Object.create(null) : []
      skip()
      while (s[p] !== ']') {
        if (p >= s.length) fail('collection truncated')
        if (dict) {
          let key = value(depth + 1)
          skip()
          if (s.startsWith('=>', p)) p += 2
          else if (s[p] === ':' || s[p] === ',') p++
          else fail('dictionary separator')
          const v = value(depth + 1)
          out[typeof key === 'object' ? key.$expr || key.$regex : String(key)] = v
        } else out.push(value(depth + 1))
        skip()
        if (s[p] === ',') {
          p++
          skip()
        } else if (s[p] !== ']') fail('item separator')
      }
      p++
      return out
    }
    const number = /^[+-]?(?:0x[0-9a-f]+|\d+(?:\.\d+)?)(?:\s*[-+*/]\s*(?:0x[0-9a-f]+|\d+(?:\.\d+)?))*/i.exec(s.slice(p))
    if (number) {
      p += number[0].length
      return arithmetic(number[0])
    }
    if (c === '/') {
      let q = '',
        pattern = ''
      p++
      while (p < s.length) {
        const ch = s[p++]
        if (ch === '/' && !q) {
          const flags = /^[imgsu]*/.exec(s.slice(p))[0]
          p += flags.length
          return { $regex: pattern, flags }
        }
        pattern += ch
        q = ch === '\\' && !q ? '\\' : ''
      }
      fail('regex truncated')
    }
    const ident = /^[\p{L}\p{N}_$.]+/u.exec(s.slice(p))
    if (ident) {
      p += ident[0].length
      let id = ident[0]
      skip()
      while (s[p] === '|') {
        p++
        skip()
        const rhs = /^[\p{L}\p{N}_$.]+/u.exec(s.slice(p))
        if (!rhs) fail('flag expression')
        id += '|' + rhs[0]
        p += rhs[0].length
        skip()
      }
      if (id === 'int' || id === 'real') return Number(value(depth + 1))
      if (id === 'string') return String(value(depth + 1))
      if (id === 'true') return true
      if (id === 'false') return false
      if (id === 'null' || id === 'void') return null
      return constants[id] ?? { $expr: id }
    }
    fail('unsupported value ' + s.slice(p, p + 40))
  }
  const result = value()
  skip()
  if (s[p] === ';') p++
  skip()
  if (p !== s.length) fail('trailing code')
  return result
}

export function kagTokens(text) {
  const out = []
  let lineNo = 0,
    comment = false,
    script = false
  for (const raw of String(text)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)) {
    lineNo++
    let line = raw.trim()
    if (comment) {
      const at = line.indexOf('*/')
      if (at < 0) continue
      line = line.slice(at + 2).trim()
      comment = false
    }
    if (line.startsWith('/*')) {
      const at = line.indexOf('*/', 2)
      if (at < 0) {
        comment = true
        continue
      }
      line = line.slice(at + 2).trim()
    }
    if (!line || line.startsWith(';')) continue
    if (/^\[(?:iscript|endscript)\]/i.test(line)) {
      script = !/^\[endscript/i.test(line)
      out.push({ tag: 'code', line: lineNo, body: line })
      continue
    }
    if (script) continue
    if (line.startsWith('*')) {
      const [label, title] = line.slice(1).split('|')
      out.push({ label: label.trim(), title: title || '', line: lineNo })
      continue
    }
    if (line.startsWith('@')) {
      out.push(kagTag(line.slice(1), lineNo))
      continue
    }
    let p = 0,
      start = 0
    while (p < line.length) {
      if (line[p] !== '[' || line[p + 1] === '[') {
        p += line[p + 1] === '[' ? 2 : 1
        continue
      }
      if (p > start) out.push({ text: line.slice(start, p).replaceAll('[[', '['), line: lineNo })
      let q = '',
        end = p + 1
      for (; end < line.length; end++) {
        const c = line[end]
        if (q) {
          if (c === '\\') end++
          else if (c === q) q = ''
        } else if (c === '"' || c === "'") q = c
        else if (c === ']') break
      }
      if (end === line.length) {
        out.push({ tag: 'malformed', body: line.slice(p), line: lineNo })
        start = end
        break
      }
      out.push(kagTag(line.slice(p + 1, end), lineNo))
      p = end + 1
      start = p
    }
    if (start < line.length) out.push({ text: line.slice(start).replaceAll('[[', '['), line: lineNo })
    out.push({ newline: true, line: lineNo })
  }
  return out
}
export function kagTag(body, line = 0) {
  const words = []
  let value = '',
    quote = ''
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (quote) {
      value += c
      if (c === '\\') value += body[++i] || ''
      else if (c === quote) quote = ''
    } else if (c === '"' || c === "'") {
      quote = c
      value += c
    } else if (/\s/.test(c)) {
      if (value) words.push(value)
      value = ''
    } else value += c
  }
  if (value) words.push(value)
  const tag = words.shift() || '',
    args = Object.create(null),
    bare = []
  for (const word of words) {
    const at = word.indexOf('=')
    if (at < 0) {
      bare.push(word)
      continue
    }
    let v = word.slice(at + 1)
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))
      v = v.slice(1, -1).replace(/\\(["'\\])/g, '$1')
    args[word.slice(0, at)] = v
  }
  return { tag, args, bare, body, line }
}
