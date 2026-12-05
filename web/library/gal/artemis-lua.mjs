// Declarative Lua tables only; never evaluates Lua. Long strings are opt-in for Reaani2.
export class LuaTable {
  constructor() { this.list = []; this.map = new Map() }
  get(key) { return this.map.get(key) }
}
export function parseLua(text, { longStrings = false } = {}) {
  const src = String(text)
  const n = src.length
  let i = 0
  const fail = (msg) => { throw new Error(`Lua 解析：${msg}（第 ${src.slice(0, i).split('\n').length} 行）`) }
  const longOpen = () => longStrings && /^\[(=*)\[/.exec(src.slice(i, i + 64))
  const readLong = () => {
    const head = longOpen(), close = ']' + head[1] + ']'
    i += head[0].length
    if (src[i] === '\r') { i++; if (src[i] === '\n') i++ } else if (src[i] === '\n') i++
    const end = src.indexOf(close, i)
    if (end < 0) fail('长字符串没有结束')
    const value = src.slice(i, end).replace(/\r\n?/g, '\n'); i = end + close.length
    return value
  }
  const skip = () => {
    for (;;) {
      while (i < n && /\s/.test(src[i])) i++
      if (longStrings && src[i] === '-' && src[i + 1] === '-' && /^\[(=*)\[/.test(src.slice(i + 2, i + 66))) { i += 2; readLong(); continue }
      if (src[i] === '-' && src[i + 1] === '-') { while (i < n && src[i] !== '\n') i++; continue }
      return
    }
  }
  const ESC = { n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', "'": "'", a: '\x07', b: '\b', f: '\f', v: '\v', 0: '\0' }
  const readString = (quote) => {
    i++
    let out = ''
    while (i < n && src[i] !== quote) {
      if (src[i] === '\\') {
        i++
        const c = src[i]
        if (/[0-9]/.test(c) && c !== '0') { let d = ''; while (d.length < 3 && /[0-9]/.test(src[i])) d += src[i++]; out += String.fromCharCode(Number(d)); continue }
        out += c in ESC ? ESC[c] : c
        i++
      } else out += src[i++]
    }
    if (i >= n) fail('字符串没有结束')
    i++
    return out
  }
  const readValue = () => {
    skip()
    const c = src[i]
    if (c === '{') return readTable()
    if (longOpen()) return readLong()
    if (c === '"' || c === "'") return readString(c)
    const m = /^(?:-?(?:0[xX][0-9a-fA-F]+|\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+)|[A-Za-z_][A-Za-z0-9_]*)/.exec(src.slice(i, i + 64))
    if (!m) fail(`看不懂的字符 ${JSON.stringify(c)}`)
    i += m[0].length
    const t = m[0]
    if (t === 'true') return true
    if (t === 'false') return false
    if (t === 'nil') return null
    if (/^[-\d.]/.test(t)) return Number(t)
    return { ident: t }
  }
  const readTable = () => {
    i++
    const table = new LuaTable()
    for (;;) {
      skip()
      if (i >= n) fail('表没有结束')
      if (src[i] === '}') { i++; return table }
      if (src[i] === ',' || src[i] === ';') { i++; continue }
      // 键 = 值：标识符 / [表达式] 后面跟 =（不是 ==）
      const save = i
      let key
      if (src[i] === '[' && !longOpen()) {
        i++
        key = readValue()
        skip()
        if (src[i] !== ']') fail('缺 ]')
        i++
        skip()
        if (src[i] !== '=') fail('缺 =')
        i++
        table.map.set(key, readValue())
        continue
      }
      const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i, i + 128))
      if (id) {
        i += id[0].length
        skip()
        if (src[i] === '=' && src[i + 1] !== '=') { i++; table.map.set(id[0], readValue()); continue }
        i = save
      }
      table.list.push(readValue())
    }
  }
  const root = new LuaTable()
  for (;;) {
    skip()
    if (i >= n) break
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i, i + 128))
    if (!id) fail('顶层应该是 名字 = 值')
    i += id[0].length
    skip()
    if (src[i] !== '=') fail('顶层缺 =')
    i++
    root.map.set(id[0], readValue())
  }
  return root
}

