// Ciel text/command tokenizer. Data only; no native libraries or script execution.
export function cielArguments(source) {
  const result = []
  let start = 0,
    depth = 0,
    quote = ''
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (quote) {
      if (c === quote && source[i - 1] !== '\\') quote = ''
      continue
    }
    if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && depth === 0) {
      result.push(source.slice(start, i).trim())
      start = i + 1
    }
    if (depth < 0 || depth > 128) throw Error('Ciel command argument nesting')
  }
  if (depth || quote) throw Error('Ciel command arguments not closed')
  result.push(source.slice(start).trim())
  return result.map((s) => (/^(["'])[\s\S]*\1$/.test(s) ? s.slice(1, -1) : s))
}
export function cielProgram(text, source = '') {
  if (typeof text !== 'string' || text.length > 16 * 1024 * 1024) throw Error('Ciel text bounds')
  const rows = [],
    labels = {},
    lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  for (let line = 1; line <= lines.length; line++) {
    const raw = lines[line - 1],
      code = raw.split('//', 1)[0].trim()
    if (!code) continue
    const label = /^\[([^\]\r\n]+)\]$/.exec(code)
    if (label) {
      if (Object.hasOwn(labels, label[1].toLowerCase())) throw Error('Ciel duplicate label ' + source + ':' + line)
      labels[label[1].toLowerCase()] = rows.length
      rows.push({ op: 'label', args: [label[1]], line, source })
      continue
    }
    let at = 0
    while (at < code.length) {
      const start = code.indexOf('<', at)
      if (start < 0) {
        if (code.slice(at).trim()) rows.push({ op: 'text', args: [code.slice(at)], line, source })
        break
      }
      if (start > at && code.slice(at, start).trim())
        rows.push({ op: 'text', args: [code.slice(at, start)], line, source })
      let end = start + 1,
        depth = 0,
        quote = ''
      for (; end < code.length; end++) {
        const c = code[end]
        if (quote) {
          if (c === quote && code[end - 1] !== '\\') quote = ''
          continue
        }
        if (c === '"' || c === "'") quote = c
        else if (c === '(') depth++
        else if (c === ')') depth--
        else if (c === '>' && depth === 0) break
      }
      const recovered = end >= code.length && !depth && !quote && /^[A-Za-z]\w*$/.test(code.slice(start + 1))
      if ((end >= code.length && !recovered) || depth || quote)
        throw Error('Ciel command not closed ' + source + ':' + line)
      const command = /^(\/?[A-Za-z]\w*)(?:\s+([\s\S]*))?$/.exec(code.slice(start + 1, end).trim())
      if (!command) throw Error('Ciel command syntax ' + source + ':' + line)
      rows.push({
        op: command[1].toLowerCase(),
        args: command[2] === undefined ? [] : cielArguments(command[2]),
        line,
        source,
        ...(recovered ? { recovered: 'missing >' } : {}),
      })
      at = end + 1
      if (rows.length > 500000) throw Error('Ciel instruction budget ' + source)
    }
  }
  return { rows, labels }
}
